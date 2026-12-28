using System.Text;
using maxhanna.Infrastructure;
using maxhanna.Server.Controllers;
using maxhanna.Server.Controllers.DataContracts.Calendar;
using maxhanna.Server.Controllers.DataContracts.Crypto;
using maxhanna.Server.Controllers.DataContracts.Meta;
using maxhanna.Server.Controllers.DataContracts.Users;
using maxhanna.Server.Controllers.Helpers;
using MySqlConnector;
using Newtonsoft.Json;
namespace maxhanna.Server.Services
{
    public class SystemBackgroundService : BackgroundService
    {
        private readonly string _apiKey;
        private readonly string _coinwatchUrl = "https://api.livecoinwatch.com/coins/list";
        private readonly string _connectionString;
        private readonly HttpClient _httpClient;
        private readonly DbOperationQueue _dbQueue;
        private readonly WebCrawler _webCrawler;
        private readonly KrakenService _krakenService;
        private readonly AiController _aiController;
        private readonly NewsService _newsService;
        private readonly TradeIndicatorService _indicatorService;
        private readonly MiningApi _miningApiService = new MiningApi();
        private readonly Log _log;
        private readonly IConfiguration _config; // needed for apiKey 
        private readonly RomEnrichmentService _romEnrichmentService;
        private readonly EmailService _emailService;
        private Timer _tenSecondTimer;
        private int _isRunning10SecTasks = 0; // 0 = false, 1 = true
        private Timer _halfMinuteTimer;
        private int _isRunning30SecTasks = 0;
        private Timer _minuteTimer;
        private int _isRunningMinuteTasks = 0;
        private Timer _fiveMinuteTimer;
        private int _isRunningFiveMinuteTasks = 0;
        private Timer _hourlyTimer;
        private int _isRunningHourlyTasks = 0;
        private Timer _threeHourTimer;
        private int _isRunningThreeHourTasks = 0;
        private Timer _sixHourTimer;
        private int _isRunningSixHourTasks = 0;
        private Timer _dailyTimer;
        private int _isRunningDailyTasks = 0;
        private static bool _initialDelayApplied = false;
        private bool isCrawling = false;
        private bool lastWasCrypto = false;
        private static readonly SemaphoreSlim _tradeLock = new SemaphoreSlim(1, 1);
        private static readonly SemaphoreSlim _fileCleanLock = new SemaphoreSlim(1, 1);
        private static readonly SemaphoreSlim _newsAndScrapeLock = new SemaphoreSlim(1, 1);
        private static readonly Dictionary<string, string> CoinNameMap = new(StringComparer.OrdinalIgnoreCase) {
      { "BTC", "Bitcoin" }, { "XBT", "Bitcoin" }, { "ETH", "Ethereum" }, { "XDG", "Dogecoin" }, { "SOL", "Solana" }
    };
        private static readonly Dictionary<string, string> CoinSymbols = new(StringComparer.OrdinalIgnoreCase) {
      { "Bitcoin", "₿" }, { "XBT", "₿" }, { "BTC", "₿" }, { "Ethereum", "Ξ" }, { "ETH", "Ξ" },
      { "Dogecoin", "Ɖ" }, { "XDG", "Ɖ" }, { "Solana", "◎" }, { "SOL", "◎" }
    };
        private readonly string _memeDirectory = "E:/Dev/maxhanna/maxhanna.client/src/assets/Uploads/Meme/";
        public SystemBackgroundService(Log log, IConfiguration config, WebCrawler webCrawler,
        AiController aiController, KrakenService krakenService, NewsService newsService,
        TradeIndicatorService indicatorService, RomEnrichmentService romEnrichmentService, DbOperationQueue queue, EmailService emailService)
        {
            _config = config;
            _dbQueue = queue;
            _romEnrichmentService = romEnrichmentService;
            _emailService = emailService;
            _connectionString = config.GetValue<string>("ConnectionStrings:maxhanna")!;
            _apiKey = config.GetValue<string>("CoinWatch:ApiKey")!;
            _httpClient = new HttpClient();
            _webCrawler = webCrawler;
            _aiController = aiController;
            _log = log;
            _krakenService = krakenService;
            _newsService = newsService;
            _indicatorService = indicatorService;
            _tenSecondTimer = new Timer(async _ => await Run10SecondTasks(), null, Timeout.Infinite, Timeout.Infinite);
            _halfMinuteTimer = new Timer(async _ => await Run30SecondTasks(), null, Timeout.Infinite, Timeout.Infinite);
            _fiveMinuteTimer = new Timer(async _ => await RunFiveMinuteTasks(), null, Timeout.Infinite, Timeout.Infinite);
            _minuteTimer = new Timer(async _ => await RunMinuteTasks(), null, Timeout.Infinite, Timeout.Infinite);
            _hourlyTimer = new Timer(async _ => await RunHourlyTasks(), null, Timeout.Infinite, Timeout.Infinite);
            _threeHourTimer = new Timer(async _ => await RunThreeHourTasks(), null, Timeout.Infinite, Timeout.Infinite);
            _sixHourTimer = new Timer(async _ => await RunSixHourTasks(), null, Timeout.Infinite, Timeout.Infinite);
            _dailyTimer = new Timer(async _ => await RunDailyTasks(), null, Timeout.Infinite, Timeout.Infinite);
            _ = RunSmokeTest();
        }
        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            if (!_initialDelayApplied)
            {
                _initialDelayApplied = true;
                try
                {
                    await Task.Delay(TimeSpan.FromMinutes(5), stoppingToken);
                }
                catch (OperationCanceledException) { }
            }
            var rnd = new Random((int)DateTime.UtcNow.Ticks & 0x0000FFFF);
            // Small randomized delays for first run (only) - compressed so first executions happen sooner
            // Keep jitter to avoid thundering starts but reduce overall span.
            TimeSpan tenSecDelay = TimeSpan.FromSeconds(rnd.Next(1, 3));    // 1-2s
            TimeSpan halfMinDelay = TimeSpan.FromSeconds(rnd.Next(2, 6));   // 2-5s
            TimeSpan minuteDelay = TimeSpan.FromSeconds(rnd.Next(4, 12));   // 4-11s
            TimeSpan fiveMinDelay = TimeSpan.FromSeconds(rnd.Next(8, 25));  // 8-24s
            TimeSpan hourlyDelay = TimeSpan.FromSeconds(rnd.Next(12, 40));  // 12-39s
            TimeSpan threeHourDelay = TimeSpan.FromSeconds(rnd.Next(20, 80)); // 20-79s
            TimeSpan sixHourDelay = TimeSpan.FromSeconds(rnd.Next(30, 120));  // 30-119s
            _tenSecondTimer.Change(tenSecDelay, TimeSpan.FromSeconds(10));
            _halfMinuteTimer.Change(halfMinDelay, TimeSpan.FromSeconds(30));
            _minuteTimer.Change(minuteDelay, TimeSpan.FromMinutes(1));
            _fiveMinuteTimer.Change(fiveMinDelay, TimeSpan.FromMinutes(5));
            _hourlyTimer.Change(hourlyDelay, TimeSpan.FromHours(1));
            _threeHourTimer.Change(threeHourDelay, TimeSpan.FromHours(3));
            _sixHourTimer.Change(sixHourDelay, TimeSpan.FromHours(6));
            _dailyTimer.Change(CalculateNextDailyRun(), TimeSpan.FromHours(24));
            // Keep the service running until cancellation
            while (!stoppingToken.IsCancellationRequested)
            {
                await Task.Delay(1000, stoppingToken);
            }
        }
        private async Task RunSmokeTest()
        {
            Console.WriteLine("Running initial smoke tests (if any) ...");

            // try { await _dbQueue.EnqueueAsync(async () => { await _newsService.CreateDailyNewsStoryAsync(); }); }
            // catch (Exception ex) { _ = _log.Db($"Error in CreateDailyNewsStoryAsync: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
        }
        private async Task Run10SecondTasks()
        {
            // 1. PREVENT OVERLAPPING EXECUTIONS
            // If the previous 10-second task isn't done yet, skip this tick.
            if (Interlocked.CompareExchange(ref _isRunning10SecTasks, 1, 0) != 0)
            {
                return;
            }
            try
            {
                try { await _dbQueue.RunImmediateAsync(async () => { await MakeCryptoTrade(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in MakeCryptoTrade: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
            }
            catch (Exception ex)
            {
                // 3. HANDLE SILENT EXCEPTIONS
                // async void/Timer callbacks swallow exceptions. You must catch and log them,
                // otherwise your background service will silently fail and stop working.
                _ = _log.Db($"Error in Run10SecondTasks {ex.Message}", null, "SYSTEM", outputToConsole: true); // Adjust to your actual _log method
            }
            finally
            {
                // Reset the guard so the next timer tick can run
                Interlocked.Exchange(ref _isRunning10SecTasks, 0);
            }
        }
        private async Task Run30SecondTasks()
        {
            if (Interlocked.CompareExchange(ref _isRunning30SecTasks, 1, 0) != 0)
            {
                return;
            }
            try
            {
                try { await _dbQueue.EnqueueAsync(async () => { await SpawnEncounterMetabots(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in SpawnEncounterMetabots: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
            }
            finally
            {
                Interlocked.Exchange(ref _isRunning30SecTasks, 0);
            }
        }
        private async Task RunMinuteTasks()
        {
            if (Interlocked.CompareExchange(ref _isRunningMinuteTasks, 1, 0) != 0)
            {
                return;
            }
            try
            {
                try { await _dbQueue.EnqueueAsync(async () => { await FetchWebsiteMetadata(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in FetchWebsiteMetadata: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await FlushIdleSocialViewers(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in FlushIdleSocialViewers: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
            }
            finally
            {
                Interlocked.Exchange(ref _isRunningMinuteTasks, 0);
            }
        }
        /// <summary>
        /// Drops the social readers whose page stopped sending heartbeats, so the
        /// sidebar only names people who are on that topic now. The five minutes
        /// match the window the Social controller counts as fresh.
        /// </summary>
        private async Task FlushIdleSocialViewers()
        {
            try
            {
                await using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                const string sql = @"DELETE FROM maxhanna.social_topic_viewers
                  WHERE updated_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 5 MINUTE);";
                await using var cmd = new MySqlCommand(sql, conn);
                await cmd.ExecuteNonQueryAsync();
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error flushing idle social viewers: " + ex.Message, null, "SYSTEM", true);
            }
        }
        private async Task RunFiveMinuteTasks()
        {
            if (Interlocked.CompareExchange(ref _isRunningFiveMinuteTasks, 1, 0) != 0)
            {
                return;
            }
            try
            {
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        await SendCalendarNotifications();
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in SendCalendarNotifications: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        await _aiController.AnalyzeAndRenameFile();
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in AnalyzeAndRenameFile: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        await _aiController.AnalyzeAndTagFile();
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in AnalyzeAndTagFile: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        await CleanOneSluggyFileNameAsync();
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in CleanOneSluggyFileNameAsync: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        try
                        {
                            await FetchAndStoreTopMarketCaps();
                        }
                        catch (Exception e)
                        {
                            _ = _log.Db($"Failure fetching and storying coin values {e.Message}", null, "SYSTEM", outputToConsole: true);
                        }
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in FetchAndStoreTopMarketCaps: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        await UpdateLastBTCWalletInfo();
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in UpdateLastBTCWalletInfo: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        try
                        {
                            await FetchAndStoreCoinValues();
                        }
                        catch (Exception e)
                        {
                            _ = _log.Db($"Failure fetching and storying coin values {e.Message}", null, "SYSTEM", outputToConsole: true);
                        }
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in FetchAndStoreCoinValues: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        _miningApiService.UpdateWalletInDB(_config, _log);
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in UpdateWalletInDB: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        await new FollowNotificationService(_config, _log, _emailService).SendFollowNotifications();
                    });
                }
                catch (Exception ex) { _ = _log.Db("Error in SendFollowNotifications: " + ex.Message, null, "SYSTEM", outputToConsole: true); }
            }
            finally
            {
                Interlocked.Exchange(ref _isRunningFiveMinuteTasks, 0);
            }
        }
        private async Task RunHourlyTasks()
        {
            if (Interlocked.CompareExchange(ref _isRunningHourlyTasks, 1, 0) != 0)
            {
                return;
            }
            try
            {
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        await AssignTrophies();
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in AssignTrophies: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        await _aiController.ProvideMarketAnalysis();
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in ProvideMarketAnalysis: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        await CleanupOrphanedPhotos();
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in CleanupOrphanedPhotos: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        await _log.DeleteOldLogs();
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteOldLogs: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        // Pre-aggregate coin_value into hourly/daily rollups so
                        // long-range crypto graph queries don't scan the huge
                        // raw table. Self-healing: backfills newest-first, a
                        // few days per run, until it catches up.
                        await BuildCoinValueRollups();
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in BuildCoinValueRollups: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        // Same rollup pattern for the fiat graph's
                        // exchange_rates table.
                        await BuildExchangeRateRollups();
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in BuildExchangeRateRollups: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        // Drop expired session tokens (30-day sliding expiry) so the
                        // user_sessions table doesn't grow unbounded.
                        string cs = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
                        int purged = await Log.PurgeExpiredSessions(cs);
                        if (purged > 0)
                        {
                            _ = _log.Db($"Purged {purged} expired user sessions.", null, "SYSTEM", outputToConsole: true);
                        }
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in PurgeExpiredSessions: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        await DeleteExpiredDigCraftDrops();
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteExpiredDigCraftDrops: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        await DeleteExecutedWeaverCommands();
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteExecutedWeaverCommands: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try
                {
                    await _dbQueue.EnqueueAsync(async () =>
                    {
                        await SendWeeklyDigestEmail();
                    });
                }
                catch (Exception ex) { _ = _log.Db($"Error in SendWeeklyDigestEmail: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
            }
            finally
            {
                Interlocked.Exchange(ref _isRunningHourlyTasks, 0);
            }
        }
        private async Task RunSixHourTasks()
        {
            if (Interlocked.CompareExchange(ref _isRunningSixHourTasks, 1, 0) != 0)
            {
                return;
            }
            try
            {
                try { await _dbQueue.EnqueueAsync(async () => { await FetchExchangeRates(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in FetchExchangeRates: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await FetchAndStoreCryptoEvents(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in FetchAndStoreCryptoEvents: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await FetchAndStoreFearGreedAsync(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in FetchAndStoreFearGreedAsync: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await FetchAndStoreGlobalMetricsAsync(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in FetchAndStoreGlobalMetricsAsync: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteOldCalendarNotifications(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteOldCalendarNotifications: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
            }
            finally
            {
                Interlocked.Exchange(ref _isRunningSixHourTasks, 0);
            }
        }
        private async Task RunThreeHourTasks()
        {
            if (Interlocked.CompareExchange(ref _isRunningThreeHourTasks, 1, 0) != 0)
            {
                return;
            }
            try
            {
                try { await _dbQueue.EnqueueAsync(async () => { await MoveInactiveEnderHeroes(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in MoveInactiveEnderHeroes: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteOldTradeVolumesSixMonths(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteOldTradeVolumesSixMonths: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await _romEnrichmentService.RunAsync(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in RomEnrichmentService: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                lastWasCrypto = !lastWasCrypto;
                try { await _dbQueue.EnqueueAsync(async () => { await ScrapeNews(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in ScrapeNews: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
            }
            finally
            {
                Interlocked.Exchange(ref _isRunningThreeHourTasks, 0);
            }
        }
        private async Task RunDailyTasks()
        {
            if (Interlocked.CompareExchange(ref _isRunningDailyTasks, 1, 0) != 0)
            {
                return;
            }
            try
            {
                try { await _dbQueue.EnqueueAsync(async () => { await _newsService.CreateDailyNewsStoryAsync(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in CreateDailyNewsStoryAsync: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteOldBattleReports(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteOldBattleReports: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteOldGuests(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteOldGuests: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteOldSearchQueries(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteOldSearchQueries: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteOldSentimentAnalysis(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteOldSentimentAnalysis: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteOldGlobalMetrics(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteOldGlobalMetrics: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteNotificationRequests(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteNotificationRequests: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteOldCoinValueEntries(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteOldCoinValueEntries: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteOldNews(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteOldNews: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteOldNewsPins(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteOldNewsPins: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteOldCoinMarketCaps(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteOldCoinMarketCaps: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteOldEnderScores(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteOldEnderScores: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteOldFavourites(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteOldFavourites: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteExpiredPasswordResetTokens(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteExpiredPasswordResetTokens: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteOldUserEvents(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteOldUserEvents: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteOldNpcChatMessages(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteOldNpcChatMessages: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await new FollowNotificationService(_config, _log, _emailService).DeleteOldFollowNotifications(); }); }
                catch (Exception ex) { _ = _log.Db("Error in DeleteOldFollowNotifications: " + ex.Message, null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeleteInvalidBenchmarks(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeleteInvalidBenchmarks: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                try { await _dbQueue.EnqueueAsync(async () => { await DeduplicateBenchmarks(); }); }
                catch (Exception ex) { _ = _log.Db($"Error in DeduplicateBenchmarks: {ex.Message}", null, "SYSTEM", outputToConsole: true); }
                _ = Task.Run(async () => { try { await _log.BackupDatabase(); } catch (Exception ex) { _ = _log.Db($"Error in BackupDatabase: {ex.Message}", null, "SYSTEM", outputToConsole: true); } });
            }
            finally
            {
                Interlocked.Exchange(ref _isRunningDailyTasks, 0);
            }
        }
        private TimeSpan CalculateNextDailyRun()
        {
            var now = DateTime.Now;
            var nextRun = new DateTime(now.Year, now.Month, now.Day, 0, 0, 0).AddDays(1);
            return nextRun - now;
        }
        private async Task MoveInactiveEnderHeroes(int recentDisplacementHours = 8)
        {
            await using var conn = new MySqlConnection(_connectionString);
            await conn.OpenAsync();
            using var transaction = await conn.BeginTransactionAsync();
            try
            {
                const string displacementNotificationText = "Your lightcycle was displaced for inactivity and moved to a new sector.";
                // 1. Global throttle: if ANY displacement occurred in the last `recentDisplacementHours`, skip this run entirely.
                if (recentDisplacementHours > 0)
                {
                    string globalScanSql = @"SELECT COUNT(*) FROM maxhanna.notifications 
						WHERE text = @dispText AND date >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL @hrs HOUR);";
                    await using (var gCmd = new MySqlCommand(globalScanSql, conn, transaction))
                    {
                        gCmd.Parameters.AddWithValue("@dispText", displacementNotificationText);
                        gCmd.Parameters.AddWithValue("@hrs", recentDisplacementHours);
                        var recentCountObj = await gCmd.ExecuteScalarAsync();
                        int recentCount = recentCountObj == null ? 0 : Convert.ToInt32(recentCountObj);
                        if (recentCount > 0)
                        {
                            await transaction.CommitAsync();
                            _ = _log.Db($"Skipping displacement run: {recentCount} displacement(s) occurred within last {recentDisplacementHours}h.", null, "SYSTEM", outputToConsole: true);
                            return;
                        }
                    }
                }
                // 2. Build hash of users who already received a displacement notification in the past 8 hours (per-user cooldown)
                var recentlyDisplacedUsers = new HashSet<int>();
                string userScanSql = @"SELECT DISTINCT user_id FROM maxhanna.notifications 
					WHERE text = @dispText AND date >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 8 HOUR) AND user_id IS NOT NULL;";
                await using (var uCmd = new MySqlCommand(userScanSql, conn, transaction))
                {
                    uCmd.Parameters.AddWithValue("@dispText", displacementNotificationText);
                    using var uReader = await uCmd.ExecuteReaderAsync();
                    while (await uReader.ReadAsync())
                    {
                        int uid = uReader.IsDBNull(0) ? 0 : uReader.GetInt32(0);
                        if (uid > 0) recentlyDisplacedUsers.Add(uid);
                    }
                }
                // Find heroes with >=2 total walls but 0 walls in last 8 hours
                const string selectSql = @"
					SELECT h.id as hero_id, h.user_id as user_id, h.level as hero_level
					FROM maxhanna.ender_hero h
					WHERE (
						SELECT COUNT(*) FROM maxhanna.ender_bike_wall w WHERE w.hero_id = h.id
					) >= 2
					AND (
						SELECT COUNT(*) FROM maxhanna.ender_bike_wall w2 WHERE w2.hero_id = h.id AND w2.created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 8 HOUR)
					) = 0;";
                using var selCmd = new MySqlCommand(selectSql, conn, transaction);
                using var reader = await selCmd.ExecuteReaderAsync();
                var victims = new List<(int heroId, int? userId, int level)>();
                while (await reader.ReadAsync())
                {
                    int heroId = Convert.ToInt32(reader["hero_id"]);
                    int? userId = reader.IsDBNull(reader.GetOrdinal("user_id")) ? null : Convert.ToInt32(reader["user_id"]);
                    int level = reader.IsDBNull(reader.GetOrdinal("hero_level")) ? 1 : Convert.ToInt32(reader["hero_level"]);
                    victims.Add((heroId, userId, level));
                }
                reader.Close();
                if (victims.Count == 0)
                {
                    await transaction.CommitAsync();
                    _ = _log.Db("No inactive ender heroes found to relocate.", null, "SYSTEM", outputToConsole: true);
                    return;
                }
                // Gather occupied hero spots (all levels) & wall spots for safety checks
                var occupiedSpots = new Dictionary<int, List<(int X, int Y)>>(); // level -> coords list
                var wallSpots = new Dictionary<int, List<(int X, int Y)>>();
                const string occSql = "SELECT id, level, coordsX, coordsY FROM maxhanna.ender_hero;";
                await using (var occCmd = new MySqlCommand(occSql, conn, transaction))
                await using (var occReader = await occCmd.ExecuteReaderAsync())
                {
                    while (await occReader.ReadAsync())
                    {
                        int lvl = occReader.IsDBNull(occReader.GetOrdinal("level")) ? 1 : occReader.GetInt32("level");
                        int cx = occReader.IsDBNull(occReader.GetOrdinal("coordsX")) ? 0 : occReader.GetInt32("coordsX");
                        int cy = occReader.IsDBNull(occReader.GetOrdinal("coordsY")) ? 0 : occReader.GetInt32("coordsY");
                        if (!occupiedSpots.TryGetValue(lvl, out var list)) { list = new List<(int, int)>(); occupiedSpots[lvl] = list; }
                        list.Add((cx, cy));
                    }
                }
                const string wallSql = "SELECT level, x, y FROM maxhanna.ender_bike_wall;";
                await using (var wallCmd = new MySqlCommand(wallSql, conn, transaction))
                await using (var wallReader = await wallCmd.ExecuteReaderAsync())
                {
                    while (await wallReader.ReadAsync())
                    {
                        int lvl = wallReader.IsDBNull(wallReader.GetOrdinal("level")) ? 1 : wallReader.GetInt32("level");
                        int wx = wallReader.IsDBNull(wallReader.GetOrdinal("x")) ? 0 : wallReader.GetInt32("x");
                        int wy = wallReader.IsDBNull(wallReader.GetOrdinal("y")) ? 0 : wallReader.GetInt32("y");
                        if (!wallSpots.TryGetValue(lvl, out var list)) { list = new List<(int, int)>(); wallSpots[lvl] = list; }
                        list.Add((wx, wy));
                    }
                }
                const int SAFE_DISTANCE = 32; // pixels
                const int MAX_ATTEMPTS = 150;
                const int MAP_SIZE = 1024; // should match hero creation logic
                bool IsSafe(int level, int x, int y)
                {
                    if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) return false;
                    if (occupiedSpots.TryGetValue(level, out var heroes))
                    {
                        foreach (var (hx, hy) in heroes)
                        {
                            if (Math.Abs(hx - x) <= SAFE_DISTANCE && Math.Abs(hy - y) <= SAFE_DISTANCE) return false;
                        }
                    }
                    if (wallSpots.TryGetValue(level, out var walls))
                    {
                        foreach (var (wx, wy) in walls)
                        {
                            if (Math.Abs(wx - x) <= SAFE_DISTANCE && Math.Abs(wy - y) <= SAFE_DISTANCE) return false;
                        }
                    }
                    return true;
                }
                const string updateHeroSql = "UPDATE maxhanna.ender_hero SET coordsX = @X, coordsY = @Y WHERE id = @HeroId;";
                await using var updateHeroCmd = new MySqlCommand(updateHeroSql, conn, transaction);
                updateHeroCmd.Parameters.Add(new MySqlParameter("@X", MySqlDbType.Int32));
                updateHeroCmd.Parameters.Add(new MySqlParameter("@Y", MySqlDbType.Int32));
                updateHeroCmd.Parameters.Add(new MySqlParameter("@HeroId", MySqlDbType.Int32));
                const string insertNotificationSql = @"INSERT INTO maxhanna.notifications (user_id, text, date) VALUES (@userId, @text, UTC_TIMESTAMP());";
                await using var insertNotifCmd = new MySqlCommand(insertNotificationSql, conn, transaction);
                insertNotifCmd.Parameters.Add(new MySqlParameter("@userId", MySqlDbType.Int32));
                insertNotifCmd.Parameters.Add(new MySqlParameter("@text", MySqlDbType.VarChar));
                var rnd = new Random();
                int relocated = 0;
                foreach (var v in victims)
                {
                    int lvl = v.level;
                    int newX = 16; int newY = 16; bool found = false;
                    for (int attempt = 0; attempt < MAX_ATTEMPTS; attempt++)
                    {
                        int x = rnd.Next(32, MAP_SIZE - 32);
                        int y = rnd.Next(32, MAP_SIZE - 32);
                        if (IsSafe(lvl, x, y)) { newX = x; newY = y; found = true; break; }
                    }
                    if (!found)
                    {
                        // fallback small expanding search
                        for (int radius = 16; radius <= 160 && !found; radius += 16)
                        {
                            for (int dx = -radius; dx <= radius && !found; dx += 16)
                            {
                                for (int dy = -radius; dy <= radius && !found; dy += 16)
                                {
                                    int tx = newX + dx; int ty = newY + dy;
                                    if (IsSafe(lvl, tx, ty)) { newX = tx; newY = ty; found = true; }
                                }
                            }
                        }
                    }
                    updateHeroCmd.Parameters["@X"].Value = newX;
                    updateHeroCmd.Parameters["@Y"].Value = newY;
                    updateHeroCmd.Parameters["@HeroId"].Value = v.heroId;
                    await updateHeroCmd.ExecuteNonQueryAsync();
                    if (!occupiedSpots.TryGetValue(lvl, out var heroList)) { heroList = new List<(int, int)>(); occupiedSpots[lvl] = heroList; }
                    heroList.Add((newX, newY));
                    relocated++;
                    if (v.userId.HasValue && v.userId.Value > 0)
                    {
                        // Skip displacement if user recently displaced (per-user cooldown)
                        if (recentlyDisplacedUsers.Contains(v.userId.Value))
                        {
                            _ = _log.Db($"Skipping hero {v.heroId} displacement due to recent per-user cooldown (user {v.userId.Value}).", v.heroId, "SYSTEM", outputToConsole: true);
                            continue; // continue to next victim
                        }
                        // Check user preference: if they disabled ender inactivity notifications, skip inserting notification
                        const string allowSql = "SELECT IFNULL(allow_ender_inactivity_notifications,1) FROM maxhanna.user_settings WHERE user_id = @userId LIMIT 1;";
                        await using (var allowCmd = new MySqlCommand(allowSql, conn, transaction))
                        {
                            allowCmd.Parameters.AddWithValue("@userId", v.userId.Value);
                            var allowObj = await allowCmd.ExecuteScalarAsync();
                            int allowNotifications = allowObj == null ? 1 : Convert.ToInt32(allowObj);
                            if (allowNotifications == 0)
                            {
                                _ = _log.Db($"Skipping notification for displaced hero {v.heroId} because user {v.userId.Value} disabled ender inactivity notifications.", v.heroId, "SYSTEM", outputToConsole: true);
                                recentlyDisplacedUsers.Add(v.userId.Value); // avoid re-checking in this run
                                continue;
                            }
                        }
                        insertNotifCmd.Parameters["@userId"].Value = v.userId.Value;
                        insertNotifCmd.Parameters["@text"].Value = displacementNotificationText;
                        await insertNotifCmd.ExecuteNonQueryAsync();
                        recentlyDisplacedUsers.Add(v.userId.Value); // update runtime set
                    }
                    _ = _log.Db($"Relocated inactive hero {v.heroId} to ({newX},{newY}) on level {lvl}.", v.heroId, "SYSTEM", outputToConsole: true);
                }
                await transaction.CommitAsync();
                _ = _log.Db($"Relocated {relocated} inactive ender heroes.", null, "SYSTEM", outputToConsole: true);
            }
            catch (Exception ex)
            {
                try { await transaction.RollbackAsync(); } catch { }
                _ = _log.Db($"Error relocating inactive ender heroes: {ex.Message}", null, "SYSTEM", outputToConsole: true);
            }
        }
        public override async Task StopAsync(CancellationToken cancellationToken)
        {
            _halfMinuteTimer?.Change(Timeout.Infinite, Timeout.Infinite);
            _minuteTimer?.Change(Timeout.Infinite, Timeout.Infinite);
            _fiveMinuteTimer?.Change(Timeout.Infinite, Timeout.Infinite);
            _hourlyTimer?.Change(Timeout.Infinite, Timeout.Infinite);
            _threeHourTimer?.Change(Timeout.Infinite, Timeout.Infinite);
            _sixHourTimer?.Change(Timeout.Infinite, Timeout.Infinite);
            _dailyTimer?.Change(Timeout.Infinite, Timeout.Infinite);
            await base.StopAsync(cancellationToken);
        }
        private async Task FetchAndStoreFearGreedAsync()
        {
            await _log.Db("Fetching Fear & Greed index...", null, "FGI", outputToConsole: true);

            // Backfill missing history so multi-year ranges on the chart have data.
            var backfillKey = _config.GetValue<string>("CoinMarketCap:ApiKey");
            if (!string.IsNullOrWhiteSpace(backfillKey))
            {
                await BackfillFearGreedHistoryAsync(backfillKey);
            }

            await using (var conn1 = new MySqlConnection(_connectionString))
            {
                await conn1.OpenAsync();
                const string latestSql = "SELECT MAX(updated) FROM crypto_fear_greed;";
                await using var latestCmd = new MySqlCommand(latestSql, conn1);
                var latestObj = await latestCmd.ExecuteScalarAsync();
                if (latestObj is DateTime lastUpdated &&
                  lastUpdated >= DateTime.UtcNow.AddDays(-1))
                {
                    await _log.Db(
                      $"Fear-and-Greed already stored @ {lastUpdated:u}; skipped pull.",
                      null, "FGI", outputToConsole: true);
                    return;
                }
            }
            // 1. Grab the API key you put in appsettings.json
            var apiKey = _config.GetValue<string>("CoinMarketCap:ApiKey");
            if (string.IsNullOrWhiteSpace(apiKey))
            {
                await _log.Db("CoinMarketCap API key missing", null, "FGI", outputToConsole: true);
                return;
            }
            // 2. Call /v3/fear‑and‑greed/latest
            string json;
            using (var http = new HttpClient())
            {
                var req = new HttpRequestMessage
                {
                    Method = HttpMethod.Get,
                    RequestUri = new Uri("https://pro-api.coinmarketcap.com/v3/fear-and-greed/latest"),
                };
                req.Headers.Add("X-CMC_PRO_API_KEY", apiKey);
                req.Headers.Add("Accepts", "application/json");
                using var resp = await http.SendAsync(req);
                resp.EnsureSuccessStatusCode();
                json = await resp.Content.ReadAsStringAsync();
            }
            // 3. Pull out the fields we care about
            var root = Newtonsoft.Json.Linq.JObject.Parse(json);
            var dataToken = root["data"];                 // object, not an array, for “latest”
            var indexValue = dataToken?["value"]?.ToObject<int>() ?? 0;
            var classification = dataToken?["value_classification"]?.ToObject<string>();
            var timestampUtc = dataToken?["timestamp"]?.ToObject<DateTime>() ?? DateTime.UtcNow;
            // 4. Insert / update
            await using var conn = new MySqlConnection(_connectionString);
            await conn.OpenAsync();
            // quick duplicate check (optional)
            const string existsSql = @"SELECT 1 FROM crypto_fear_greed
                               WHERE timestamp_utc = @ts
                                 AND updated >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 3 HOUR)
                               LIMIT 1;";
            await using (var exists = new MySqlCommand(existsSql, conn))
            {
                exists.Parameters.AddWithValue("@ts", timestampUtc);
                if (await exists.ExecuteScalarAsync() is not null)
                {
                    await _log.Db("Fear‑and‑Greed already up‑to‑date, skipping.", null, "FGI", outputToConsole: true);
                    return;
                }
            }
            const string upsertSql = @"
				INSERT INTO crypto_fear_greed (timestamp_utc, value, classification, updated)
				VALUES (@ts, @val, @class, UTC_TIMESTAMP())
				ON DUPLICATE KEY UPDATE
					value          = VALUES (value),
					classification = VALUES (classification),
					updated        = VALUES (updated);";
            await using (var cmd = new MySqlCommand(upsertSql, conn))
            {
                cmd.Parameters.AddWithValue("@ts", timestampUtc);
                cmd.Parameters.AddWithValue("@val", indexValue);
                cmd.Parameters.AddWithValue("@class", classification);
                await cmd.ExecuteNonQueryAsync();
            }
            await _log.Db($"Stored Fear & Greed = {indexValue} ({classification}) @ {timestampUtc:u}", null, "FGI", outputToConsole: true);
        }
        private async Task BackfillFearGreedHistoryAsync(string apiKey)
        {
            try
            {
                DateTime? oldest = null;
                await using (var checkConn = new MySqlConnection(_connectionString))
                {
                    await checkConn.OpenAsync();
                    await using var minCmd = new MySqlCommand("SELECT MIN(timestamp_utc) FROM crypto_fear_greed;", checkConn);
                    var minObj = await minCmd.ExecuteScalarAsync();
                    if (minObj is DateTime dt) oldest = dt;
                }
                // Already have at least 5 years of history; skip backfill.
                if (oldest is DateTime existing && existing <= DateTime.UtcNow.AddYears(-5)) return;

                const int pageSize = 500;
                const int maxPages = 8; // up to ~11 years of daily values
                var rows = new List<(DateTime Ts, int Value, string? Class)>();
                using (var http = new HttpClient())
                {
                    for (int page = 0; page < maxPages; page++)
                    {
                        var req = new HttpRequestMessage(HttpMethod.Get,
                          $"https://pro-api.coinmarketcap.com/v3/fear-and-greed/historical?start={page * pageSize + 1}&limit={pageSize}");
                        req.Headers.Add("X-CMC_PRO_API_KEY", apiKey);
                        req.Headers.Add("Accepts", "application/json");
                        using var resp = await http.SendAsync(req);
                        resp.EnsureSuccessStatusCode();
                        var json = await resp.Content.ReadAsStringAsync();
                        var arr = Newtonsoft.Json.Linq.JObject.Parse(json)["data"] as Newtonsoft.Json.Linq.JArray;
                        if (arr is null || arr.Count == 0) break;
                        foreach (var item in arr)
                        {
                            var ts = ParseFearGreedTimestamp(item["timestamp"]);
                            var val = item["value"]?.ToObject<int>() ?? -1;
                            var cls = item["value_classification"]?.ToObject<string>();
                            if (ts is DateTime tsUtc && val >= 0 && val <= 100)
                            {
                                rows.Add((tsUtc, val, cls));
                            }
                        }
                        if (arr.Count < pageSize) break;
                    }
                }
                if (rows.Count == 0)
                {
                    await _log.Db("Fear-and-Greed backfill returned no rows.", null, "FGI", outputToConsole: true);
                    return;
                }

                int inserted = 0;
                await using (var conn = new MySqlConnection(_connectionString))
                {
                    await conn.OpenAsync();
                    const string insertSql = @"
						INSERT INTO crypto_fear_greed (timestamp_utc, value, classification, updated)
						SELECT @ts, @val, @class, UTC_TIMESTAMP() FROM DUAL
						WHERE NOT EXISTS (SELECT 1 FROM crypto_fear_greed WHERE timestamp_utc = @ts);";
                    foreach (var row in rows)
                    {
                        await using var cmd = new MySqlCommand(insertSql, conn);
                        cmd.Parameters.AddWithValue("@ts", row.Ts);
                        cmd.Parameters.AddWithValue("@val", row.Value);
                        cmd.Parameters.AddWithValue("@class", (object?)row.Class ?? DBNull.Value);
                        inserted += await cmd.ExecuteNonQueryAsync();
                    }
                }
                await _log.Db($"Fear-and-Greed backfill stored {inserted} of {rows.Count} daily values.", null, "FGI", outputToConsole: true);
            }
            catch (Exception ex)
            {
                await _log.Db($"Fear-and-Greed backfill error: {ex.Message}", null, "FGI", outputToConsole: true);
            }
        }

        private static DateTime? ParseFearGreedTimestamp(Newtonsoft.Json.Linq.JToken? token)
        {
            if (token is null || token.Type == Newtonsoft.Json.Linq.JTokenType.Null) return null;
            var raw = token.ToString().Trim();
            if (long.TryParse(raw, out var unix))
            {
                return DateTimeOffset.FromUnixTimeSeconds(unix).UtcDateTime;
            }
            if (DateTime.TryParse(raw, System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal,
                out var dt))
            {
                return dt;
            }
            return null;
        }

        private async Task FetchAndStoreGlobalMetricsAsync()
        {
            await _log.Db("Fetching global metrics from CoinMarketCap...", null, "GMF", outputToConsole: true);
            // First check if we have recent data (within last 3 hours)
            await using (var checkConn = new MySqlConnection(_connectionString))
            {
                await checkConn.OpenAsync();
                const string recentCheckSql = @"
					SELECT 1 FROM crypto_global_metrics 
					WHERE last_updated >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 3 HOUR)
					LIMIT 1;";
                await using var checkCmd = new MySqlCommand(recentCheckSql, checkConn);
                if (await checkCmd.ExecuteScalarAsync() != null)
                {
                    await _log.Db("Recent global metrics already exist (within last 3 hours), skipping update.",
                           null, "GMF", outputToConsole: true);
                    return;
                }
            }
            // Get API key from config
            var apiKey = _config.GetValue<string>("CoinMarketCap:ApiKey");
            if (string.IsNullOrWhiteSpace(apiKey))
            {
                await _log.Db("CoinMarketCap API key missing", null, "GMF", outputToConsole: true);
                return;
            }
            // Call CoinMarketCap API
            string json;
            try
            {
                using var http = new HttpClient();
                var req = new HttpRequestMessage
                {
                    Method = HttpMethod.Get,
                    RequestUri = new Uri("https://pro-api.coinmarketcap.com/v1/global-metrics/quotes/latest"),
                };
                req.Headers.Add("X-CMC_PRO_API_KEY", apiKey);
                req.Headers.Add("Accepts", "application/json");
                using var resp = await http.SendAsync(req);
                resp.EnsureSuccessStatusCode();
                json = await resp.Content.ReadAsStringAsync();
            }
            catch (Exception ex)
            {
                await _log.Db($"Failed to fetch global metrics: {ex.Message}", null, "GMF", outputToConsole: true);
                return;
            }
            // Parse the response
            try
            {
                var root = Newtonsoft.Json.Linq.JObject.Parse(json);
                var data = root["data"] ?? throw new Exception("No data in API response");
                var quote = data["quote"]?["USD"] ?? throw new Exception("No USD quote in API response");
                var timestamp = data["last_updated"]?.ToObject<DateTime>() ?? DateTime.UtcNow;
                // Check if we already have this exact timestamp (redundant check but good for safety)
                await using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                const string existsSql = @"SELECT 1 FROM crypto_global_metrics 
                              WHERE timestamp_utc = @ts LIMIT 1;";
                await using var existsCmd = new MySqlCommand(existsSql, conn);
                existsCmd.Parameters.AddWithValue("@ts", timestamp);
                if (await existsCmd.ExecuteScalarAsync() != null)
                {
                    await _log.Db($"Global metrics already exist @ {timestamp:u}, skipping.", null, "GMF", outputToConsole: true);
                    return;
                }
                // Prepare the insert command
                const string insertSql = @"
					INSERT INTO crypto_global_metrics (
						timestamp_utc, btc_dominance, eth_dominance,
						active_cryptocurrencies, active_exchanges, active_market_pairs,
						total_market_cap, total_volume_24h, total_volume_24h_reported,
						altcoin_market_cap, altcoin_volume_24h, altcoin_volume_24h_reported,
						defi_market_cap, defi_volume_24h, 
						stablecoin_market_cap, stablecoin_volume_24h,
						derivatives_volume_24h, last_updated
					) VALUES (
						@ts, @btcDom, @ethDom,
						@activeCryptos, @activeExchanges, @activePairs,
						@totalCap, @totalVol, @totalVolReported,
						@altcoinCap, @altcoinVol, @altcoinVolReported,
						@defiCap, @defiVol,
						@stablecoinCap, @stablecoinVol,
						@derivativesVol, @lastUpdated
					)";
                await using var cmd = new MySqlCommand(insertSql, conn);
                // Add parameters
                cmd.Parameters.AddWithValue("@ts", timestamp);
                cmd.Parameters.AddWithValue("@btcDom", data["btc_dominance"]?.ToObject<decimal>() ?? 0m);
                cmd.Parameters.AddWithValue("@ethDom", data["eth_dominance"]?.ToObject<decimal>() ?? 0m);
                cmd.Parameters.AddWithValue("@activeCryptos", data["active_cryptocurrencies"]?.ToObject<int>() ?? 0);
                cmd.Parameters.AddWithValue("@activeExchanges", data["active_exchanges"]?.ToObject<int>() ?? 0);
                cmd.Parameters.AddWithValue("@activePairs", data["active_market_pairs"]?.ToObject<int>() ?? 0);
                cmd.Parameters.AddWithValue("@totalCap", quote["total_market_cap"]?.ToObject<decimal>() ?? 0m);
                cmd.Parameters.AddWithValue("@totalVol", quote["total_volume_24h"]?.ToObject<decimal>() ?? 0m);
                cmd.Parameters.AddWithValue("@totalVolReported", quote["total_volume_24h_reported"]?.ToObject<decimal>() ?? 0m);
                cmd.Parameters.AddWithValue("@altcoinCap", quote["altcoin_market_cap"]?.ToObject<decimal>() ?? 0m);
                cmd.Parameters.AddWithValue("@altcoinVol", quote["altcoin_volume_24h"]?.ToObject<decimal>() ?? 0m);
                cmd.Parameters.AddWithValue("@altcoinVolReported", quote["altcoin_volume_24h_reported"]?.ToObject<decimal>() ?? 0m);
                cmd.Parameters.AddWithValue("@defiCap", quote["defi_market_cap"]?.ToObject<decimal>() ?? 0m);
                cmd.Parameters.AddWithValue("@defiVol", quote["defi_volume_24h"]?.ToObject<decimal>() ?? 0m);
                cmd.Parameters.AddWithValue("@stablecoinCap", quote["stablecoin_market_cap"]?.ToObject<decimal>() ?? 0m);
                cmd.Parameters.AddWithValue("@stablecoinVol", quote["stablecoin_volume_24h"]?.ToObject<decimal>() ?? 0m);
                cmd.Parameters.AddWithValue("@derivativesVol", quote["derivatives_volume_24h"]?.ToObject<decimal>() ?? 0m);
                cmd.Parameters.AddWithValue("@lastUpdated", data["last_updated"]?.ToObject<DateTime>() ?? DateTime.UtcNow);
                var affectedRows = await cmd.ExecuteNonQueryAsync();
                if (affectedRows > 0)
                {
                    await _log.Db($"Successfully stored global metrics @ {timestamp:u}", null, "GMF", outputToConsole: true);
                }
                else
                {
                    await _log.Db("Failed to store global metrics (no rows affected)", null, "GMF", outputToConsole: true);
                }
            }
            catch (Exception ex)
            {
                await _log.Db($"Failed to process global metrics: {ex.Message}", null, "GMF", outputToConsole: true);
            }
        }
        private async Task FetchAndStoreCryptoEvents()
        {
            await _log.Db("Fetching Crypto Calendar of events...", null, "CCS", outputToConsole: true);
            try
            {
                var apiKey = _config.GetValue<string>("CoinMarketCal:ApiKey");
                if (string.IsNullOrEmpty(apiKey))
                {
                    await _log.Db("CoinMarketCal API key is missing in configuration", null, "CCS", outputToConsole: true);
                    return;
                }
                using var httpClient = new HttpClient();
                // Step 1: fetch list of events to get IDs
                var listRequest = new HttpRequestMessage
                {
                    Method = HttpMethod.Get,
                    RequestUri = new Uri("https://api.coinmarketcal.com/v2/events?limit=100"),
                    Headers =
          {
            { "Accept", "application/json" },
            { "x-api-key", apiKey },
          },
                };
                using var listResponse = await httpClient.SendAsync(listRequest);
                listResponse.EnsureSuccessStatusCode();
                var listBody = await listResponse.Content.ReadAsStringAsync();
                var eventsResponse = JsonConvert.DeserializeObject<CoinMarketCalResponse>(listBody);
                if (eventsResponse?.Data == null || eventsResponse.Data.Count == 0)
                {
                    await _log.Db("No events found in CoinMarketCal response", null, "CCS", outputToConsole: true);
                    return;
                }
                await _log.Db($"Fetched {eventsResponse.Data.Count} events from list. Fetching details...", null, "CCS", outputToConsole: true);
                await using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                var deleteOldSql = "DELETE FROM crypto_calendar_events WHERE event_date < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 10 YEAR);";
                await using (var deleteCmd = new MySqlCommand(deleteOldSql, conn))
                {
                    await deleteCmd.ExecuteNonQueryAsync();
                }
                await _log.Db($"Deleted old events (10 years +)...", null, "CCS", outputToConsole: true);

                var storedCount = 0;
                // Cache aggressively: skip detail fetches for events already updated in the last 24 h.
                // This keeps the daily sync cheap and lets a partially failed run retry only the missing events.
                var freshEventIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                var listIds = eventsResponse.Data.Where(i => !string.IsNullOrEmpty(i?.Id)).Select(i => i!.Id!).ToList();
                if (listIds.Count > 0)
                {
                    var inClause = string.Join(",", listIds.Select((_, i) => $"@id{i}"));
                    var freshSql = $@"
						SELECT event_id
						FROM crypto_calendar_events
						WHERE event_id IN ({inClause})
						  AND updated >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 DAY);";
                    await using (var freshCmd = new MySqlCommand(freshSql, conn))
                    {
                        for (var i = 0; i < listIds.Count; i++)
                        {
                            freshCmd.Parameters.AddWithValue($"@id{i}", listIds[i]);
                        }
                        await using var freshReader = await freshCmd.ExecuteReaderAsync();
                        while (await freshReader.ReadAsync())
                        {
                            freshEventIds.Add(freshReader.GetString(0));
                        }
                    }
                    await _log.Db($"Found {freshEventIds.Count} events already fresh (updated in last 24h), skipping detail fetch for those.", null, "CCS", outputToConsole: true);
                }
                foreach (var listItem in eventsResponse.Data)
                {
                    var eventId = listItem?.Id;
                    if (string.IsNullOrEmpty(eventId)) continue;
                    try
                    {
                        if (freshEventIds.Contains(eventId))
                        {
                            // already fresh from a previous run - no detail call needed
                            continue;
                        }
                        // Step 2: fetch detail for each event (with rate-limit backoff)
                        var eventItem = await FetchCryptoEventDetailAsync(httpClient, apiKey, eventId);
                        if (eventItem == null) continue;
                        var categoriesStr = eventItem.Categories != null ? string.Join(",", eventItem.Categories) : null;
                        DateTime? dateEnd = null;
                        if (DateTime.TryParse(eventItem.DateEnd, out var parsedEnd)) dateEnd = parsedEnd;
                        var insertSql = @"
							INSERT INTO crypto_calendar_events 
							(event_id, slug, title, coin_symbol, coin_name, event_date, date_end, date_type, is_estimated,
							 created_date, source, description, is_hot, impact, impact_summary, proof_url, snapshot_url,
							 last_verified_at, updated_at, categories, updated)
							VALUES (@eventId, @slug, @title, @coinSymbol, @coinName, @eventDate, @dateEnd, @dateType, @isEstimated,
							 @createdDate, @source, @description, @isHot, @impact, @impactSummary, @proofUrl, @snapshotUrl,
							 @lastVerifiedAt, @updatedAt, @categories, UTC_TIMESTAMP())
							ON DUPLICATE KEY UPDATE 
								slug = VALUES (slug),
								title = VALUES (title),
								coin_symbol = VALUES (coin_symbol),
								coin_name = VALUES (coin_name),
								event_date = VALUES (event_date),
								date_end = VALUES (date_end),
								date_type = VALUES (date_type),
								is_estimated = VALUES (is_estimated),
								created_date = VALUES (created_date),
								source = VALUES (source),
								description = VALUES (description),
								is_hot = VALUES (is_hot),
								impact = VALUES (impact),
								impact_summary = VALUES (impact_summary),
								proof_url = VALUES (proof_url),
								snapshot_url = VALUES (snapshot_url),
								last_verified_at = VALUES (last_verified_at),
								updated_at = VALUES (updated_at),
								categories = VALUES (categories);";
                        await using (var insertCmd = new MySqlCommand(insertSql, conn))
                        {
                            insertCmd.Parameters.AddWithValue("@eventId", eventItem.Id);
                            insertCmd.Parameters.AddWithValue("@slug", eventItem.Slug);
                            insertCmd.Parameters.AddWithValue("@title", eventItem.TitleText);
                            insertCmd.Parameters.AddWithValue("@coinSymbol", eventItem.Coins?[0]?.Symbol);
                            insertCmd.Parameters.AddWithValue("@coinName", eventItem.Coins?[0]?.Name);
                            insertCmd.Parameters.AddWithValue("@eventDate", eventItem.Date ?? (object)DBNull.Value);
                            insertCmd.Parameters.AddWithValue("@dateEnd", dateEnd ?? (object)DBNull.Value);
                            insertCmd.Parameters.AddWithValue("@dateType", eventItem.DateType);
                            insertCmd.Parameters.AddWithValue("@isEstimated", eventItem.IsEstimated);
                            insertCmd.Parameters.AddWithValue("@createdDate", eventItem.CreatedAt ?? (object)DBNull.Value);
                            insertCmd.Parameters.AddWithValue("@source", eventItem.SourceUrl);
                            insertCmd.Parameters.AddWithValue("@description", eventItem.Description);
                            insertCmd.Parameters.AddWithValue("@isHot", false);
                            insertCmd.Parameters.AddWithValue("@impact", eventItem.Impact ?? (object)DBNull.Value);
                            insertCmd.Parameters.AddWithValue("@impactSummary", eventItem.ImpactSummary);
                            insertCmd.Parameters.AddWithValue("@proofUrl", eventItem.SourceUrl);
                            insertCmd.Parameters.AddWithValue("@snapshotUrl", eventItem.SnapshotUrl);
                            insertCmd.Parameters.AddWithValue("@lastVerifiedAt", eventItem.LastVerifiedAt ?? (object)DBNull.Value);
                            insertCmd.Parameters.AddWithValue("@updatedAt", eventItem.UpdatedAt ?? (object)DBNull.Value);
                            insertCmd.Parameters.AddWithValue("@categories", categoriesStr);
                            await insertCmd.ExecuteNonQueryAsync();
                            storedCount++;
                        }
                        // polite pacing between detail requests
                        double tsDelaySeconds = Math.Max(1, _config.GetValue<double?>("CoinMarketCal:PacingDelaySeconds") ?? 5);
                        await _log.Db($"Stored event {eventId} ({eventItem.TitleText}). Fetching next event in {tsDelaySeconds} seconds...", null, "CCS", outputToConsole: true);
                        await Task.Delay(TimeSpan.FromSeconds(tsDelaySeconds));
                    }
                    catch (Exception ex)
                    {
                        await _log.Db($"Error fetching/storing event {eventId}: {ex.Message}", null, "CCS", outputToConsole: true);
                    }
                }
                await _log.Db($"Successfully stored {storedCount} crypto events from CoinMarketCal v2 API (skipped {freshEventIds.Count} already fresh)", null, "CCS", outputToConsole: true);
            }
            catch (Exception ex)
            {
                await _log.Db($"Error fetching crypto events: {ex.Message}", null, "CCS", outputToConsole: true);
            }
        }
        private async Task<CryptoEvent?> FetchCryptoEventDetailAsync(HttpClient httpClient, string apiKey, string eventId)
        {
            const int maxRetries = 5;
            for (var attempt = 1; attempt <= maxRetries; attempt++)
            {
                using var detailRequest = new HttpRequestMessage
                {
                    Method = HttpMethod.Get,
                    RequestUri = new Uri($"https://api.coinmarketcal.com/v2/events/{eventId}"),
                    Headers =
                    {
                        { "Accept", "application/json" },
                        { "x-api-key", apiKey },
                    },
                };
                using var detailResponse = await httpClient.SendAsync(detailRequest);
                if (detailResponse.StatusCode == System.Net.HttpStatusCode.TooManyRequests)
                {
                    // Honor Retry-After when the API provides it; otherwise use exponential backoff.
                    var waitSeconds = Math.Min(120, Math.Pow(2, attempt));
                    if (detailResponse.Headers.TryGetValues("Retry-After", out var retryValues))
                    {
                        var retryAfter = retryValues.FirstOrDefault();
                        if (double.TryParse(retryAfter, out var retrySeconds))
                        {
                            waitSeconds = Math.Max(waitSeconds, retrySeconds + 1);
                        }
                        else if (DateTime.TryParse(retryAfter, out var retryDate))
                        {
                            var fromNow = (retryDate - DateTime.UtcNow).TotalSeconds;
                            if (fromNow > 0)
                            {
                                waitSeconds = Math.Max(waitSeconds, fromNow + 1);
                            }
                        }
                    }
                    await _log.Db($"Rate limited fetching event {eventId} (attempt {attempt}/{maxRetries}); waiting {waitSeconds:F0}s", null, "CCS", outputToConsole: true);
                    await Task.Delay(TimeSpan.FromSeconds(waitSeconds));
                    continue;
                }
                detailResponse.EnsureSuccessStatusCode();
                var detailBody = await detailResponse.Content.ReadAsStringAsync();
                return JsonConvert.DeserializeObject<CryptoEvent>(detailBody);
            }
            throw new HttpRequestException($"CoinMarketCal rate limit persisted for event {eventId} after {maxRetries} attempts.");
        }
        private async Task FetchWebsiteMetadata()
        {
            if (!isCrawling)
            {
                try
                {
                    this.isCrawling = true;
                    await _webCrawler.StartBackgroundScrape();
                }
                catch (Exception ex)
                {
                    _ = _log.Db("Exception while crawling : " + ex.Message, null);
                }
            }
            this.isCrawling = false;
        }
        private async Task MakeCryptoTrade()
        {
            if (!await _tradeLock.WaitAsync(0))
            {
                return;
            }
            try
            {
                // Get owner keys
                UserKrakenApiKey? ownerKeys = await _krakenService.GetApiKey(1).ConfigureAwait(false);
                if (ownerKeys?.ApiKey == null || ownerKeys.PrivateKey == null)
                {
                    await _log.Db("No Kraken API keys found for userId: 1", 1, "SYSTEM", true).ConfigureAwait(false);
                    return;
                }
                try
                {
                    var volumePairs = new[] { "XBTUSDC", "XRPUSDC", "XDGUSDC", "ETHUSDC", "SOLUSDC" };
                    var volumeTasks = new List<Task>();
                    foreach (var pair in volumePairs)
                    {
                        volumeTasks.Add(SaveVolumeDataAsync(1, pair, ownerKeys).ContinueWith(t =>
                        {
                            if (t.IsFaulted)
                            {
                                _ = _log.Db($"Volume save failed for {pair}: {t.Exception?.InnerException?.Message}",
                          1, "TRADE", true);
                            }
                        }));
                    }
                    await Task.WhenAll(volumeTasks).ConfigureAwait(false);
                }
                catch (Exception ex)
                {
                    await _log.Db($"Volume data error: {ex.Message}", 1, "TRADE", true).ConfigureAwait(false);
                    return;
                }
                // Collect trade task delegates
                var tradeTaskDelegates = new List<(Func<Task> TaskDelegate, string Crypto, int UserId, string Strategy)>();
                var cryptocurrencies = new[] { "BTC", "XRP", "SOL", "XDG", "ETH" };
                var strategies = new[] { "HFT", "DCA", "IND" };
                foreach (var crypto in cryptocurrencies)
                {
                    foreach (var strategy in strategies)
                    {
                        var activeUsers = await _krakenService.GetActiveTradeBotUsers(crypto, strategy, null);
                        foreach (var userId in activeUsers)
                        {
                            UserKrakenApiKey? keys = await _krakenService.GetApiKey(userId);
                            if (keys == null || string.IsNullOrEmpty(keys.ApiKey) || string.IsNullOrEmpty(keys.PrivateKey))
                            {
                                await _log.Db($"No Kraken API keys found for userId: {userId}", userId, "SYSTEM", true);
                                continue;
                            }
                            // Capture keys in a local variable to avoid closure issues
                            UserKrakenApiKey capturedKeys = keys;
                            tradeTaskDelegates.Add((
                              () => _krakenService.MakeATrade(userId, crypto, capturedKeys, strategy),
                              crypto,
                              userId,
                              strategy
                            ));
                        }
                    }
                }
                // Process tasks sequentially with 0.5-second delay
                //await _log.Db($"Starting execution of {tradeTaskDelegates.Count} trade tasks", null, "TRADE", true);
                foreach (var (taskDelegate, crypto, userId, strategy) in tradeTaskDelegates)
                {
                    var startTime = DateTime.UtcNow;
                    //await _log.Db($"Executing trade for userId={userId}, crypto={crypto}, strategy={strategy} at {startTime:u}", userId, "TRADE", true);
                    try
                    {
                        await taskDelegate().ConfigureAwait(false);
                    }
                    catch (Exception ex)
                    {
                        await _log.Db($"Error executing trade for userId={userId}, crypto={crypto}, strategy={strategy}: {ex.Message}", userId, "TRADE", true);
                    }
                    var endTime = DateTime.UtcNow;
                    var elapsedMs = (endTime - startTime).TotalMilliseconds;
                    //await _log.Db($"Trade for userId={userId}, crypto={crypto}, strategy={strategy} completed in {elapsedMs:F2}ms", userId, "TRADE", true);
                    await Task.Delay(1000).ConfigureAwait(false);
                }
                //await _log.Db($"Completed execution of {tradeTaskDelegates.Count} trade tasks for users: {string.Join(", ", tradeTaskDelegates.Select (t => t.UserId))}", null, "TRADE", true);
            }
            catch (Exception ex)
            {
                await _log.Db($"Exception while trading: {ex.Message}", null, "TRADE", true);
            }
            finally
            {
                _tradeLock.Release();
            }
        }
        private async Task UpdateLastBTCWalletInfo()
        {
            try
            {
                using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                // Fetch the most recently updated BTC wallet where the last_fetched timestamp is older than 1 hour
                string fetchWalletSql = @"
					SELECT id, user_id, btc_address, last_fetched 
					FROM user_btc_wallet_info 
					WHERE last_fetched < UTC_TIMESTAMP() - INTERVAL 1 HOUR
					ORDER BY last_fetched DESC
					LIMIT 1;";
                WalletInfo? wallet = null;
                using (var cmd = new MySqlCommand(fetchWalletSql, conn))
                using (var reader = await cmd.ExecuteReaderAsync())
                {
                    if (await reader.ReadAsync())
                    {
                        wallet = new WalletInfo
                        {
                            Id = reader.GetInt32("id"),
                            UserId = reader.GetInt32("user_id"),
                            BtcAddress = reader.GetString("btc_address")
                        };
                    }
                }
                if (wallet == null)
                {
                    _ = _log.Db("No BTC wallets found to update or all wallets are up to date.", null);
                    return;
                }
                // Fetch wallet data from Blockchain.com API
                var walletData = await FetchBTCWalletData(wallet.BtcAddress);
                if (walletData == null)
                {
                    _ = _log.Db($"Failed to update wallet info for address: {wallet.BtcAddress}", null);
                    return;
                }
                // Insert the new wallet balance data into user_btc_wallet_balance
                string insertSql = @"
					INSERT INTO user_btc_wallet_balance (wallet_id, balance, fetched_at)
					VALUES (@WalletId, @FinalBalance, UTC_TIMESTAMP());";
                using (var insertCmd = new MySqlCommand(insertSql, conn))
                {
                    decimal btc = walletData.FinalBalance / 100_000_000m;
                    insertCmd.Parameters.AddWithValue("@WalletId", wallet.Id);
                    insertCmd.Parameters.AddWithValue("@FinalBalance", btc);
                    await insertCmd.ExecuteNonQueryAsync();
                }
                // Update the last_fetched timestamp in user_btc_wallet_info
                string updateLastFetchedSql = @"
					UPDATE user_btc_wallet_info 
					SET last_fetched = UTC_TIMESTAMP() 
					WHERE id = @WalletId;";
                using (var updateCmd = new MySqlCommand(updateLastFetchedSql, conn))
                {
                    updateCmd.Parameters.AddWithValue("@WalletId", wallet.Id);
                    await updateCmd.ExecuteNonQueryAsync();
                }
                //_ = _log.Db($"Successfully inserted wallet balance data and updated last_fetched for address: {wallet.BtcAddress}");
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error occurred while updating BTC wallet info. " + ex.Message, null);
            }
        }
        private async Task<BTCWalletData?> FetchBTCWalletData(string btcAddress)
        {
            string apiUrl = $"https://blockchain.info/rawaddr/{btcAddress}";
            try
            {
                var response = await _httpClient.GetAsync(apiUrl);
                if (response.IsSuccessStatusCode)
                {
                    var responseContent = await response.Content.ReadAsStringAsync();
                    return JsonConvert.DeserializeObject<BTCWalletData>(responseContent);
                }
                else
                {
                    _ = _log.Db($"Failed to fetch BTC wallet data for address {btcAddress}: {response.StatusCode}", null);
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db($"Error fetching BTC wallet data for address {btcAddress}. " + ex.Message, null);
            }
            return null;
        }
        private async Task SendWeeklyDigestEmail()
        {
            try
            {
                using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                using var pickCmd = new MySqlCommand(@"
          SELECT u.id, ua.email
          FROM users u
          JOIN user_about ua ON ua.user_id = u.id
          WHERE ua.email IS NOT NULL AND ua.email != ''
            AND(SELECT COALESCE(us.weekly_digest_enabled, 1) FROM user_settings us WHERE us.user_id = u.id) = 1
            AND u.id NOT IN (
              SELECT user_id FROM weekly_email_sent
              WHERE month_key = DATE_FORMAT(UTC_DATE(), '%Y-%m')
            )
          ORDER BY u.id ASC
          LIMIT 1", conn);
                int? userId = null;
                string? email = null;
                using (var reader = await pickCmd.ExecuteReaderAsync())
                {
                    if (await reader.ReadAsync())
                    {
                        userId = reader.GetInt32("id");
                        email = reader.IsDBNull(reader.GetOrdinal("email")) ? null : reader.GetString(reader.GetOrdinal("email"));
                    }
                }
                if (userId == null || string.IsNullOrWhiteSpace(email))
                    return;
                string notifCount = "0";
                using (var notifCmd = new MySqlCommand(
                  "SELECT COUNT(*) FROM notifications WHERE user_id = @uid AND (is_read IS NULL OR is_read = 0)", conn))
                {
                    notifCmd.Parameters.AddWithValue("@uid", userId.Value);
                    notifCount = (await notifCmd.ExecuteScalarAsync())?.ToString() ?? "0";
                }
                var storiesHtml = new StringBuilder();
                using (var storyCmd = new MySqlCommand(@"
          SELECT s.story_text, s.date, u.username
          FROM stories s
          JOIN users u ON u.id = s.user_id
          WHERE s.user_id IN (SELECT friend_id FROM friends WHERE user_id = @uid)
            AND s.date >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 7 DAY)
          ORDER BY s.date DESC
          LIMIT 3", conn))
                {
                    storyCmd.Parameters.AddWithValue("@uid", userId.Value);
                    using var rdr = await storyCmd.ExecuteReaderAsync();
                    while (await rdr.ReadAsync())
                    {
                        var text = rdr.IsDBNull(rdr.GetOrdinal("story_text")) ? "" : rdr.GetString("story_text");
                        var username = rdr.IsDBNull(rdr.GetOrdinal("username")) ? "someone" : rdr.GetString("username");
                        var date = rdr.GetDateTime("date").ToString("MMM dd");
                        var snippet = text.Length > 100 ? text[..100] + "..." : text;
                        storiesHtml.Append($"<li><b>{username}</b> ({date}): {snippet}</li>");
                    }
                }
                string memeHtml = "";
                using (var memeCmd = new MySqlCommand(@"
          SELECT f.id, COALESCE(f.given_file_name, f.file_name) AS name,
            COALESCE(AVG(r.rating), 0) AS avg_rating,
            COALESCE((SELECT COUNT(*) FROM reactions re WHERE re.file_id = f.id), 0) AS reaction_count,
            COALESCE((SELECT COUNT(*) FROM comments c WHERE c.file_id = f.id), 0) AS comment_count
          FROM file_uploads f
          LEFT JOIN ratings r ON r.file_id = f.id
          WHERE f.folder_path LIKE '%/Meme/%' AND f.is_folder = 0
          GROUP BY f.id
          ORDER BY avg_rating * reaction_count * comment_count DESC, avg_rating DESC, reaction_count DESC, comment_count DESC
          LIMIT 1", conn))
                {
                    using var rdr = await memeCmd.ExecuteReaderAsync();
                    if (await rdr.ReadAsync())
                    {
                        var memeId = rdr.GetInt32("id");
                        var memeName = rdr.IsDBNull(rdr.GetOrdinal("name")) ? "Meme" : rdr.GetString("name");
                        var rating = rdr.GetDouble("avg_rating").ToString("F1");
                        var reactions = rdr.GetInt32("reaction_count");
                        var comments = rdr.GetInt32("comment_count");
                        // Link straight to the meme in the gallery so the reader can open it from the email.
                        memeHtml = $"<a href='https://bughosted.com/Memes/{memeId}' style='color:#1a73e8'><b>{memeName}</b></a> (avg rating: {rating}/5, {reactions} reactions, {comments} comments)";
                    }
                }
                var songsHtml = new StringBuilder();
                using (var songCmd = new MySqlCommand(@"
          SELECT t.todo, t.date, COALESCE(u.username, 'Anonymous') AS username
          FROM todo t
          LEFT JOIN users u ON u.id = t.ownership
          WHERE t.type = 'music'
            AND t.date >= DATE_FORMAT(UTC_DATE(), '%Y-%m-01')
          ORDER BY t.date DESC
          LIMIT 5", conn))
                {
                    using var rdr = await songCmd.ExecuteReaderAsync();
                    while (await rdr.ReadAsync())
                    {
                        var title = rdr.IsDBNull(rdr.GetOrdinal("todo")) ? "Untitled" : rdr.GetString("todo");
                        var username = rdr.IsDBNull(rdr.GetOrdinal("username")) ? "Anonymous" : rdr.GetString("username");
                        var date = rdr.GetDateTime("date").ToString("MMM dd");
                        songsHtml.Append($"<li><b>{title}</b> by {username} ({date})</li>");
                    }
                }
                var filesThisWeekHtml = new StringBuilder();
                using (var weekFileCmd = new MySqlCommand(@"
          SELECT f.id, COALESCE(f.given_file_name, f.file_name) AS name, f.upload_date
          FROM file_uploads f
          WHERE f.user_id = @uid
            AND f.is_folder = 0
            AND f.upload_date >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 7 DAY)
          ORDER BY f.upload_date DESC
          LIMIT 5", conn))
                {
                    weekFileCmd.Parameters.AddWithValue("@uid", userId.Value);
                    using var rdr = await weekFileCmd.ExecuteReaderAsync();
                    while (await rdr.ReadAsync())
                    {
                        int fileId = rdr.GetInt32("id");
                        var name = rdr.IsDBNull(rdr.GetOrdinal("name")) ? "File" : rdr.GetString("name");
                        var date = rdr.GetDateTime("upload_date").ToString("MMM dd");
                        filesThisWeekHtml.Append($"<li><a href='https://bughosted.com/File/{fileId}' style='color:#1a73e8'>{name}</a> <span style='color:#999'>({date})</span></li>");
                    }
                }
                // Trophies awarded in the last 7 days, read from the award time
                // stored on user_trophy.date.
                var trophiesThisWeekHtml = new StringBuilder();
                using (var trophyCmd = new MySqlCommand(@"
          SELECT tt.name AS trophy_name, ut.date
          FROM user_trophy ut
          JOIN user_trophy_type tt ON tt.id = ut.trophy_id
          WHERE ut.user_id = @uid
            AND ut.date IS NOT NULL
            AND ut.date >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 7 DAY)
          ORDER BY ut.date DESC
          LIMIT 10", conn))
                {
                    trophyCmd.Parameters.AddWithValue("@uid", userId.Value);
                    using var rdr = await trophyCmd.ExecuteReaderAsync();
                    while (await rdr.ReadAsync())
                    {
                        var name = rdr.IsDBNull(rdr.GetOrdinal("trophy_name")) ? "Trophy" : rdr.GetString(rdr.GetOrdinal("trophy_name"));
                        var date = rdr.GetDateTime("date").ToString("MMM dd");
                        trophiesThisWeekHtml.Append($"<li>🏆 <b>{name}</b> <span style='color:#999'>({date})</span></li>");
                    }
                }
                var today = DateTime.UtcNow.Date;
                var windowEnd = today.AddDays(14);
                var thisWeekEnd = today.AddDays(7 - (int)today.DayOfWeek);
                var nextWeekEnd = thisWeekEnd.AddDays(7);
                var calThisWeekHtml = new StringBuilder();
                var calNextWeekHtml = new StringBuilder();
                using (var calCmd = new MySqlCommand(@"
          SELECT Id, Type, Note, Date, Ownership FROM maxhanna.calendar
          WHERE Ownership = @Owner
            AND (
              (Date BETWEEN @WindowStart AND @WindowEndWithTime) -- explicit entries in the range
              OR (Type = 'Daily')
              OR (Type = 'Weekly')
              OR (Type = 'BiWeekly')
              OR (Type = 'Monthly')
              OR (Type = 'BiMonthly')
              OR (Type IN ('Annually','Birthday','Milestone','Newyears','Christmas','Anniversary'))
            )
          UNION
          SELECT user_id AS Id, 'Birthday' AS Type, description AS Note, birthday AS Date, @Owner AS Ownership
          FROM user_about
          WHERE user_id = @Owner AND birthday IS NOT NULL", conn))
                {
                    calCmd.Parameters.AddWithValue("@Owner", userId.Value);
                    calCmd.Parameters.AddWithValue("@WindowStart", today);
                    calCmd.Parameters.AddWithValue("@WindowEndWithTime", windowEnd.AddDays(1).AddSeconds(-1));
                    var seen = new HashSet<string>();
                    using var rdr = await calCmd.ExecuteReaderAsync();
                    while (await rdr.ReadAsync())
                    {
                        var type = rdr.IsDBNull(rdr.GetOrdinal("Type")) ? "" : rdr.GetString("Type");
                        var note = rdr.IsDBNull(rdr.GetOrdinal("Note")) ? "" : rdr.GetString("Note");
                        var date = rdr.GetDateTime("Date");
                        var occ = NextCalendarOccurrence(type, date, today, windowEnd);
                        if (occ == null) continue;
                        var key = type + "|" + note + "|" + occ.Value.ToString("yyyy-MM-dd");
                        if (!seen.Add(key)) continue;
                        var icon = type switch
                        {
                            "Birthday" => "🎂",
                            "Anniversary" => "💞",
                            "Christmas" => "🎄",
                            "Newyears" => "🎉",
                            "Milestone" => "🏆",
                            "Daily" => "🔁",
                            _ => "📅"
                        };
                        var when = occ.Value.TimeOfDay == TimeSpan.Zero
                            ? occ.Value.ToString("ddd MMM d")
                            : occ.Value.ToString("ddd MMM d 'at' HH:mm");
                        var line = $"<li>{icon} <b>{(note.Length > 0 ? note : "Untitled event")}</b> <span style='color:#999'>{when} UTC</span></li>";
                        if (occ.Value < thisWeekEnd)
                            calThisWeekHtml.Append(line);
                        else if (occ.Value < nextWeekEnd)
                            calNextWeekHtml.Append(line);
                    }
                }
                // ── "This Time Last Year" — what the user shared in the same
                // ISO week, one calendar year ago (social posts, files,
                // comments, recipes).
                var lastYearHtml = new StringBuilder();
                using (var lyStoryCmd = new MySqlCommand(@"
          SELECT s.id, s.story_text, s.date
          FROM stories s
          WHERE s.user_id = @uid
            AND YEARWEEK(s.date, 1) = YEARWEEK(DATE_SUB(UTC_DATE(), INTERVAL 1 YEAR), 1)
          ORDER BY s.date DESC
          LIMIT 3", conn))
                {
                    lyStoryCmd.Parameters.AddWithValue("@uid", userId.Value);
                    using var rdr = await lyStoryCmd.ExecuteReaderAsync();
                    while (await rdr.ReadAsync())
                    {
                        var text = rdr.IsDBNull(rdr.GetOrdinal("story_text")) ? "" : rdr.GetString("story_text");
                        var date = rdr.GetDateTime("date").ToString("MMM dd");
                        var storyId = rdr.GetInt32("id");
                        var snippet = text.Length > 90 ? text[..90] + "..." : text;
                        // Link the post so the reader can open the original thread.
                        lastYearHtml.Append($"<li><b>Social:</b> <a href='https://bughosted.com/Social/{storyId}' style='color:#1a73e8'>{snippet}</a> <span style='color:#999'>({date})</span></li>");
                    }
                }
                using (var lyFileCmd = new MySqlCommand(@"
          SELECT f.id, f.file_name, f.upload_date
          FROM file_uploads f
          WHERE f.user_id = @uid
            AND f.is_folder = 0
            AND YEARWEEK(f.upload_date, 1) = YEARWEEK(DATE_SUB(UTC_DATE(), INTERVAL 1 YEAR), 1)
          ORDER BY f.upload_date DESC
          LIMIT 3", conn))
                {
                    lyFileCmd.Parameters.AddWithValue("@uid", userId.Value);
                    using var rdr = await lyFileCmd.ExecuteReaderAsync();
                    while (await rdr.ReadAsync())
                    {
                        var fileId = rdr.GetInt32("id");
                        var name = rdr.IsDBNull(rdr.GetOrdinal("file_name")) ? "File" : rdr.GetString("file_name");
                        var date = rdr.GetDateTime("upload_date").ToString("MMM dd");
                        // /Media/{id} opens the file itself, not just the folder it lives in.
                        lastYearHtml.Append($"<li><b>File:</b> <a href='https://bughosted.com/Media/{fileId}' style='color:#1a73e8'>{name}</a> <span style='color:#999'>({date})</span></li>");
                    }
                }
                using (var lyCommentCmd = new MySqlCommand(@"
          SELECT c.comment, c.date, c.user_id, c.file_id, c.story_id, c.recipe_id
          FROM comments c
          WHERE c.user_id = @uid
            AND YEARWEEK(c.date, 1) = YEARWEEK(DATE_SUB(UTC_DATE(), INTERVAL 1 YEAR), 1)
          ORDER BY c.date DESC
          LIMIT 3", conn))
                {
                    lyCommentCmd.Parameters.AddWithValue("@uid", userId.Value);
                    using var rdr = await lyCommentCmd.ExecuteReaderAsync();
                    while (await rdr.ReadAsync())
                    {
                        // Comments are stored hex-encrypted with the commenter's user id as
                        // the key (the client encrypts before posting; see text-input.component).
                        // Decrypt before putting them in the email. DecryptContent is a safe
                        // no-op on plaintext, so legacy unencrypted rows still pass through.
                        var text = rdr.IsDBNull(rdr.GetOrdinal("comment")) ? "" : rdr.GetString("comment");
                        var commenterId = rdr.IsDBNull(rdr.GetOrdinal("user_id")) ? 0 : rdr.GetInt32("user_id");
                        text = _log.DecryptContent(text, commenterId + "");
                        var date = rdr.GetDateTime("date").ToString("MMM dd");
                        var snippet = text.Length > 90 ? text[..90] + "..." : text;
                        // A comment has no page of its own: link whatever it hangs off.
                        int? commentStoryId = rdr.IsDBNull(rdr.GetOrdinal("story_id")) ? null : rdr.GetInt32("story_id");
                        int? commentFileId = rdr.IsDBNull(rdr.GetOrdinal("file_id")) ? null : rdr.GetInt32("file_id");
                        int? commentRecipeId = rdr.IsDBNull(rdr.GetOrdinal("recipe_id")) ? null : rdr.GetInt32("recipe_id");
                        var commentLink = commentStoryId is int commentStory
                            ? $"https://bughosted.com/Social/{commentStory}"
                            : commentFileId is int commentFile
                                ? $"https://bughosted.com/Media/{commentFile}"
                                : commentRecipeId is int commentRecipe ? $"https://bughosted.com/Recipe/{commentRecipe}" : null;
                        var commentHtml = commentLink == null ? snippet : $"<a href='{commentLink}' style='color:#1a73e8'>{snippet}</a>";
                        lastYearHtml.Append($"<li><b>Comment:</b> {commentHtml} <span style='color:#999'>({date})</span></li>");
                    }
                }
                using (var lyRecipeCmd = new MySqlCommand(@"
          SELECT r.id, r.name, r.created_at
          FROM recipes r
          WHERE r.user_id = @uid
            AND YEARWEEK(r.created_at, 1) = YEARWEEK(DATE_SUB(UTC_DATE(), INTERVAL 1 YEAR), 1)
          ORDER BY r.created_at DESC
          LIMIT 3", conn))
                {
                    lyRecipeCmd.Parameters.AddWithValue("@uid", userId.Value);
                    using var rdr = await lyRecipeCmd.ExecuteReaderAsync();
                    while (await rdr.ReadAsync())
                    {
                        var recipeId = rdr.GetInt32("id");
                        var name = rdr.IsDBNull(rdr.GetOrdinal("name")) ? "Recipe" : rdr.GetString("name");
                        var date = rdr.GetDateTime("created_at").ToString("MMM dd");
                        lastYearHtml.Append($"<li><b>Recipe:</b> <a href='https://bughosted.com/Recipe/{recipeId}' style='color:#1a73e8'>{name}</a> <span style='color:#999'>({date})</span></li>");
                    }
                }
                var body = $@"
<html>
<body style='font-family:Arial,sans-serif;background:#f5f5f5;padding:20px'>
<div style='max-width:600px;margin:auto;background:white;border-radius:8px;padding:24px'>
<h2 style='color:#333'>Your BugHosted Weekly Digest</h2>
<p style='color:#666'>Here's what you missed this week.</p>
<table style='width:100%;border-collapse:collapse;margin:16px 0'>
<tr><td style='padding:12px;background:#e8f4fd;border-radius:6px'>
<b>Notifications</b>: {notifCount} unread
</td></tr>
</table>
{(storiesHtml.Length > 0 ? $@"
<h3>Stories from Friends</h3>
<ul>{storiesHtml}</ul>" : "")}
{(memeHtml.Length > 0 ? $@"
<h3>Highest Rated Meme</h3>
<p>{memeHtml}</p>" : "")}
{(songsHtml.Length > 0 ? $@"
<h3>Songs Added This Month</h3>
<ul>{songsHtml}</ul>" : "")}
{(filesThisWeekHtml.Length > 0 ? $@"
<h3>Files Uploaded This Week</h3>
<ul>{filesThisWeekHtml}</ul>" : "")}
{(trophiesThisWeekHtml.Length > 0 ? $@"
<h3>Trophies Earned This Week</h3>
<p style='color:#666'>New trophies on your profile.</p>
<ul>{trophiesThisWeekHtml}</ul>" : "")}
{(calThisWeekHtml.Length > 0 || calNextWeekHtml.Length > 0 ? $@"
<h3>Upcoming Calendar Events</h3>
{(calThisWeekHtml.Length > 0 ? $@"
<p style='color:#666'>This week</p>
<ul>{calThisWeekHtml}</ul>" : "")}
{(calNextWeekHtml.Length > 0 ? $@"
<p style='color:#666'>Next week</p>
<ul>{calNextWeekHtml}</ul>" : "")}" : "")}
{(lastYearHtml.Length > 0 ? $@"
<h3>This Time Last Year</h3>
<p style='color:#666'>What you shared this same week, one year ago.</p>
<ul>{lastYearHtml}</ul>" : "")}
<p style='color:#999;font-size:12px;margin-top:24px'>
You're receiving this because you have an email on your BugHosted account.
To unsubscribe, visit Settings &gt; About You and uncheck the Weekly Email Digest option.
</p>
</div>
</body>
</html>";
                var sent = await _emailService.SendHtmlEmailAsync(email, "BugHosted Weekly Digest", body);
                if (sent)
                {
                    using var insertCmd = new MySqlCommand(@"
            INSERT INTO weekly_email_sent (user_id, sent_date, month_key)
            VALUES (@uid, UTC_TIMESTAMP(), DATE_FORMAT(UTC_DATE(), '%Y-%m'))", conn);
                    insertCmd.Parameters.AddWithValue("@uid", userId.Value);
                    await insertCmd.ExecuteNonQueryAsync();
                    _ = _log.Db($"Weekly digest sent to user {userId} ({email})", userId.Value, "EMAIL");
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db($"Error in SendWeeklyDigestEmail: {ex.Message}", 0, "EMAIL", true);
            }
        }
        /// <summary>
        /// Projects a calendar template (explicit or recurring) into its next
        /// real occurrence on/after <paramref name="today"/> that falls before
        /// <paramref name="windowEnd"/>, mirroring the recurrence rules the
        /// calendar UI uses. Returns null when no occurrence is in the window.
        /// </summary>
        private static DateTime? NextCalendarOccurrence(string type, DateTime template, DateTime today, DateTime windowEnd)
        {
            var t = template.Date;
            var day = today.Date;
            var time = template.TimeOfDay;
            DateTime next;
            switch (type)
            {
                case "Daily":
                    next = t >= day ? t : day;
                    break;
                case "Weekly":
                    next = day.AddDays(((int)t.DayOfWeek - (int)day.DayOfWeek + 7) % 7);
                    break;
                case "BiWeekly":
                    next = day.AddDays(((int)t.DayOfWeek - (int)day.DayOfWeek + 7) % 7);
                    while (((next - t).Days % 14) != 0) next = next.AddDays(7);
                    break;
                case "Monthly":
                    next = NextSameDayOfMonth(t, day, 1);
                    break;
                case "BiMonthly":
                    next = NextSameDayOfMonth(t, day, 2);
                    break;
                case "Annually":
                case "Birthday":
                case "Milestone":
                case "Newyears":
                case "Christmas":
                case "Anniversary":
                    next = NextSameMonthDay(t, day);
                    break;
                default:
                    next = t; // explicit one-off entry (query already bounds it to the window)
                    break;
            }
            next = next.Add(time);
            return next >= day && next < windowEnd ? next : (DateTime?)null;
        }
        /// <summary>
        /// First date on/after <paramref name="day"/> that has the same
        /// day-of-month as <paramref name="t"/> and sits on the same
        /// <paramref name="stepMonths"/>-month cycle (1 = monthly, 2 = bi-monthly).
        /// Out-of-range days (e.g. Jan 31) clamp to the month's last day.
        /// </summary>
        private static DateTime NextSameDayOfMonth(DateTime t, DateTime day, int stepMonths)
        {
            var year = day.Year;
            var month = day.Month;
            var offset = (year - t.Year) * 12 + (month - t.Month);
            while (offset % stepMonths != 0)
            {
                month++;
                if (month > 12) { month = 1; year++; }
                offset = (year - t.Year) * 12 + (month - t.Month);
            }
            var candidate = new DateTime(year, month, Math.Min(t.Day, DateTime.DaysInMonth(year, month)));
            if (candidate < day)
            {
                month += stepMonths;
                while (month > 12) { month -= 12; year++; }
                candidate = new DateTime(year, month, Math.Min(t.Day, DateTime.DaysInMonth(year, month)));
            }
            return candidate;
        }
        /// <summary>
        /// Next date on/after <paramref name="day"/> with the same month/day as
        /// <paramref name="t"/> (annual events). Feb 29 clamps to Feb 28.
        /// </summary>
        private static DateTime NextSameMonthDay(DateTime t, DateTime day)
        {
            var candidate = new DateTime(day.Year, t.Month, Math.Min(t.Day, DateTime.DaysInMonth(day.Year, t.Month)));
            if (candidate < day)
                candidate = new DateTime(day.Year + 1, t.Month, Math.Min(t.Day, DateTime.DaysInMonth(day.Year + 1, t.Month)));
            return candidate;
        }
        private async Task DeleteOldBattleReports()
        {
            try
            {
                await using MySqlConnection conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                await using MySqlTransaction transaction = await conn.BeginTransactionAsync();
                try
                {
                    string deleteSqlReportsAndBattles = @"
                        DELETE rd, b
                        FROM nexus_reports_deleted rd
                        JOIN nexus_battles b ON rd.battle_id = b.battle_id
                        WHERE b.timestamp < NOW() - INTERVAL 10 DAY;";
                    await using (var deleteCmd = new MySqlCommand(deleteSqlReportsAndBattles, conn, transaction))
                    {
                        int affectedRows = await deleteCmd.ExecuteNonQueryAsync();
                        _ = _log.Db($"Deleted {affectedRows} old battle reports and references.", null);
                    }
                    string deleteSqlBaseUpgrades = @"
                        DELETE FROM nexus_base_upgrades
                        WHERE command_center_upgraded IS NULL
                        AND mines_upgraded IS NULL
                        AND supply_depot_upgraded IS NULL
                        AND factory_upgraded IS NULL
                        AND starport_upgraded IS NULL
                        AND engineering_bay_upgraded IS NULL
                        AND warehouse_upgraded IS NULL;";
                    await using (var deleteCmd = new MySqlCommand(deleteSqlBaseUpgrades, conn, transaction))
                    {
                        int affectedRows = await deleteCmd.ExecuteNonQueryAsync();
                        _ = _log.Db($"Deleted {affectedRows} null nexus base upgrade rows.", null);
                    }
                    await transaction.CommitAsync();
                }
                catch (Exception ex)
                {
                    _ = _log.Db("Error occurred while deleting old battle reports or base upgrades. Rolling back transaction. " + ex.Message, null);
                    await transaction.RollbackAsync();
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error occurred while establishing the database connection or transaction." + ex.Message, null);
            }
        }
        private async Task DeleteNotificationRequests()
        {
            try
            {
                await using MySqlConnection conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                await using MySqlTransaction transaction = await conn.BeginTransactionAsync();
                try
                {
                    string deleteSql = @"
						UPDATE maxhanna.user_settings 
            SET notifications_enabled = NULL, 
                notifications_changed_date = UTC_TIMESTAMP() 
            WHERE notifications_changed_date < DATE_SUB(NOW(), INTERVAL 1 MONTH);";
                    await using (var deleteCmd = new MySqlCommand(deleteSql, conn, transaction))
                    {
                        int affectedRows = await deleteCmd.ExecuteNonQueryAsync();
                        _ = _log.Db($"Deleted {affectedRows} notification settings.", null);
                    }
                    await transaction.CommitAsync();
                }
                catch (Exception ex)
                {
                    _ = _log.Db("Error occurred while deleting notification settings. Rolling back transaction." + ex.Message, null);
                    await transaction.RollbackAsync();
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error occurred while establishing the database connection or transaction." + ex.Message, null);
            }
        }
       
        private async Task DeleteExpiredDigCraftDrops()
        {
            try
            {
                await using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                var sql = "DELETE FROM maxhanna.digcraft_dropped_items WHERE despawns_at IS NOT NULL AND despawns_at <= UTC_TIMESTAMP()";
                await using var cmd = new MySqlCommand(sql, conn);
                int rows = await cmd.ExecuteNonQueryAsync();
                if (rows > 0)
                    _ = _log.Db($"Deleted {rows} expired DigCraft dropped items.", null);
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error deleting expired DigCraft drops: " + ex.Message, null, "DIGCRAFT", true);
            }
        }
        private async Task DeleteOldNews()
        {
            try
            {
                await using MySqlConnection conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                await using MySqlTransaction transaction = await conn.BeginTransactionAsync();
                try
                {
                    var deleteSql = @"
						DELETE FROM maxhanna.news_headlines 
						WHERE saved_at < UTC_TIMESTAMP() - INTERVAL 5 YEAR;";
                    await using (var deleteCmd = new MySqlCommand(deleteSql, conn, transaction))
                    {
                        int affectedRows = await deleteCmd.ExecuteNonQueryAsync();
                        _ = _log.Db($"Deleted {affectedRows} news headlines.", null);
                    }
                    await transaction.CommitAsync();
                }
                catch (Exception ex)
                {
                    _ = _log.Db("Error occurred while deleting old news headlines. Rolling back transaction." + ex.Message, null);
                    await transaction.RollbackAsync();
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error occurred while establishing the database connection or transaction." + ex.Message, null);
            }
        }
        private async Task SpawnEncounterMetabots()
        {
            int spawnCount = 0;
            try
            {
                await using MySqlConnection conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                await using MySqlTransaction transaction = await conn.BeginTransactionAsync();
                try
                {
                    // Get dead metabots that need respawning
                    var getDeadMetabotsSql = @"
                SELECT hero_id, map, coordsX, coordsY, bot_types, level, hp,
                       head_part_type, legs_part_type, left_arm_part_type, right_arm_part_type
                FROM meta_encounter 
                WHERE last_killed < UTC_TIMESTAMP() - INTERVAL 30 SECOND;";
                    List<MetabotEncounter> deadEncounters = new();
                    await using (var getCmd = new MySqlCommand(getDeadMetabotsSql, conn, transaction))
                    {
                        await using var reader = await getCmd.ExecuteReaderAsync();
                        while (await reader.ReadAsync())
                        {
                            deadEncounters.Add(new MetabotEncounter(
                              reader.GetInt32("hero_id"),
                              reader.GetString("map"),
                              reader.GetInt32("coordsX"),
                              reader.GetInt32("coordsY"),
                              reader.GetString("bot_types"),
                              reader.GetInt32("level"),
                              reader.GetInt32("hp"),
                              reader.GetInt32("head_part_type"),
                              reader.GetInt32("legs_part_type"),
                              reader.GetInt32("left_arm_part_type"),
                              reader.GetInt32("right_arm_part_type")
                            ));
                        }
                    }
                    // Respawn each dead metabot
                    if (deadEncounters.Count > 0)
                    {
                        var random = new Random();
                        foreach (var encounter in deadEncounters)
                        {
                            // Check if bot already exists
                            string checkSql = "SELECT COUNT(*) FROM maxhanna.meta_bot WHERE hero_id = @HeroId;";
                            int existingBotCount = 0;
                            using (var command = new MySqlCommand(checkSql, conn, transaction))
                            {
                                command.Parameters.AddWithValue("@HeroId", encounter.HeroId);
                                existingBotCount = Convert.ToInt32(await command.ExecuteScalarAsync());
                            }
                            if (existingBotCount > 0)
                            {
                                //_ = _log.Db($"Bot with hero_id {encounter.HeroId} already exists. Skipping.", null, "META", true);
                                continue;
                            }
                            //Console.WriteLine("inserting encounterid: " + encounter.HeroId);
                            // Select random bot type
                            string[] botTypeArray = encounter.BotTypes.Split(',')
                              .Select(bt => bt.Trim())
                              .Where(bt => !string.IsNullOrEmpty(bt))
                              .ToArray();
                            if (botTypeArray.Length == 0)
                            {
                                _ = _log.Db($"No valid bot types for hero {encounter.HeroId}. Skipping.", null, outputToConsole: true);
                                continue;
                            }
                            string selectedBotType = botTypeArray[random.Next(botTypeArray.Length)];
                            int typeId = await GetBotTypeId(selectedBotType, conn, transaction);
                            if (typeId == 0)
                            {
                                _ = _log.Db($"Invalid bot type '{selectedBotType}' for hero {encounter.HeroId}. Skipping.", null, outputToConsole: true);
                                continue;
                            }
                            // Insert new metabot and get its ID
                            int newBotId = 0;
                            try
                            {
                                string insertSql = @"
									INSERT INTO maxhanna.meta_bot 
									(hero_id, name, type, hp, exp, level, is_deployed) 
									VALUES (@HeroId, @Name, @Type, @Hp, @Exp, @Level, @IsDeployed);
									SELECT LAST_INSERT_ID();";
                                using (var command = new MySqlCommand(insertSql, conn, transaction))
                                {
                                    command.Parameters.AddWithValue("@HeroId", encounter.HeroId);
                                    command.Parameters.AddWithValue("@Name", selectedBotType);
                                    command.Parameters.AddWithValue("@Type", typeId);
                                    command.Parameters.AddWithValue("@Hp", encounter.Hp);
                                    command.Parameters.AddWithValue("@Exp", 0);
                                    command.Parameters.AddWithValue("@Level", encounter.Level);
                                    command.Parameters.AddWithValue("@IsDeployed", true);
                                    newBotId = Convert.ToInt32(await command.ExecuteScalarAsync());
                                }
                            }
                            catch (Exception ex)
                            {
                                _ = _log.Db($"Exception while respawning {selectedBotType} (ID: {encounter.HeroId}) at {encounter.Map}({encounter.CoordsX},{encounter.CoordsY}). " + ex.Message, null, outputToConsole: true);
                                continue;
                            }
                            // Insert metabot parts into meta_encounter_bot_part
                            var parts = new Dictionary<string, int>
              {
                { "head", encounter.HeadPartType },
                { "legs", encounter.LegsPartType },
                { "left_arm", encounter.LeftArmPartType },
                { "right_arm", encounter.RightArmPartType }
              };
                            foreach (var part in parts)
                            {
                                try
                                {
                                    // Get part details from meta_bot_part_type using part type as id
                                    string getPartSql = @"
                                SELECT damage_mod_min, damage_mod_max, skill 
                                FROM meta_bot_part_type 
                                WHERE id = @PartTypeId;";
                                    int damageMod = 0;
                                    string? skill = null;
                                    using (var command = new MySqlCommand(getPartSql, conn, transaction))
                                    {
                                        command.Parameters.AddWithValue("@PartTypeId", part.Value);
                                        await using var reader = await command.ExecuteReaderAsync();
                                        if (await reader.ReadAsync())
                                        {
                                            int minDamage = reader.GetInt32("damage_mod_min");
                                            int maxDamage = reader.GetInt32("damage_mod_max");
                                            damageMod = random.Next(minDamage, maxDamage + 1);
                                            skill = reader.IsDBNull(reader.GetOrdinal("skill")) ? "Sting" : reader.GetString("skill");
                                        }
                                        else
                                        {
                                            _ = _log.Db($"No part type found for {part.Key} with id {part.Value} for hero {encounter.HeroId}. Skipping part.", null, outputToConsole: true);
                                            continue;
                                        }
                                    }
                                    // Insert the part into meta_encounter_bot_part
                                    string insertPartSql = @"
										INSERT INTO maxhanna.meta_encounter_bot_part 
										(hero_id, part_name, type, damage_mod, skill) 
										VALUES (@HeroId, @PartName, @Type, @DamageMod, @Skill);";
                                    using (var command = new MySqlCommand(insertPartSql, conn, transaction))
                                    {
                                        command.Parameters.AddWithValue("@HeroId", encounter.HeroId);
                                        command.Parameters.AddWithValue("@PartName", part.Key.ToUpper());
                                        command.Parameters.AddWithValue("@Type", part.Value);
                                        command.Parameters.AddWithValue("@DamageMod", damageMod);
                                        command.Parameters.AddWithValue("@Skill", skill ?? (object)DBNull.Value);
                                        await command.ExecuteNonQueryAsync();
                                    }
                                }
                                catch (Exception ex)
                                {
                                    _ = _log.Db($"Exception while inserting part {part.Key} for hero {encounter.HeroId}: {ex.Message}", null, outputToConsole: true);
                                    continue;
                                }
                            }
                            // Update spawn time
                            var updateSql = "UPDATE meta_encounter SET last_spawn = UTC_TIMESTAMP() WHERE hero_id = @heroId;";
                            using (var updateCmd = new MySqlCommand(updateSql, conn, transaction))
                            {
                                updateCmd.Parameters.AddWithValue("@heroId", encounter.HeroId);
                                await updateCmd.ExecuteNonQueryAsync();
                            }
                            spawnCount++;
                            //	_ = _log.Db($"Respawned {selectedBotType} (ID: {newBotId}, HeroID: {encounter.HeroId}) at {encounter.Map}({encounter.CoordsX},{encounter.CoordsY})", null, outputToConsole: true);
                        }
                    }
                    await transaction.CommitAsync();
                    _ = _log.Db($"Processed {spawnCount} metabot respawns.", null, outputToConsole: spawnCount > 0);
                }
                catch (Exception ex)
                {
                    _ = _log.Db("Error in metabot respawn transaction: " + ex.Message, null, outputToConsole: true);
                    await transaction.RollbackAsync();
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("Database connection error: " + ex.Message, null, outputToConsole: true);
            }
        }
        private async Task FetchAndStoreTopMarketCaps()
        {
            // await _log.Db("Fetching top market caps from CoinMarketCap...", null, "MCS", outputToConsole: true);
            try
            {
                await using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                const string recentCheckSql = @"
					SELECT recorded_at FROM coin_market_caps 
					WHERE recorded_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 24 HOUR)
					ORDER BY recorded_at DESC
					LIMIT 1;";
                await using var checkCmd = new MySqlCommand(recentCheckSql, conn);
                var lastUpdateTime = await checkCmd.ExecuteScalarAsync() as DateTime?;
                if (lastUpdateTime.HasValue)
                {
                    var nextUpdateTime = lastUpdateTime.Value.AddHours(24);
                    var timeLeft = nextUpdateTime - DateTime.UtcNow;
                    // await _log.Db($"Recent market cap data already exists. Next update in {timeLeft.Hours} hours and {timeLeft.Minutes} minutes.",
                    //         null, "MCS", outputToConsole: true);
                    return;
                }
                // Fetch API key
                var apiKey = _config.GetValue<string>("CoinMarketCap:ApiKey");
                if (string.IsNullOrWhiteSpace(apiKey))
                {
                    await _log.Db("CoinMarketCap API key missing", null, "MCS", outputToConsole: true);
                    return;
                }
                // Fetch top 30 coins
                const string url = "https://pro-api.coinmarketcap.com/v1/cryptocurrency/listings/latest?start=1&limit=30&convert=USD";
                var request = new HttpRequestMessage
                {
                    Method = HttpMethod.Get,
                    RequestUri = new Uri(url),
                };
                request.Headers.Add("X-CMC_PRO_API_KEY", apiKey);
                request.Headers.Add("Accepts", "application/json");
                var response = await _httpClient.SendAsync(request);
                response.EnsureSuccessStatusCode();
                var responseContent = await response.Content.ReadAsStringAsync();
                var root = Newtonsoft.Json.Linq.JObject.Parse(responseContent);
                var coins = root["data"]?.ToObject<List<Dictionary<string, object>>>();
                if (coins == null || coins.Count == 0)
                {
                    await _log.Db("No market cap data found in CoinMarketCap response", null, "MCS", outputToConsole: true);
                    return;
                }
                const string historicalDataSql = @"
					SELECT coin_id, market_cap_usd
					FROM coin_market_caps
					WHERE recorded_at BETWEEN UTC_TIMESTAMP() - INTERVAL 48 HOUR 
										AND UTC_TIMESTAMP() - INTERVAL 24 HOUR
					ORDER BY recorded_at DESC";
                var historicalData = new Dictionary<string, decimal>();
                await using (var historicalCmd = new MySqlCommand(historicalDataSql, conn))
                {
                    await using var reader = await historicalCmd.ExecuteReaderAsync();
                    while (await reader.ReadAsync())
                    {
                        // FIX 2: Only take the first/latest record per coin
                        var coinId = reader.GetString("coin_id");
                        if (!historicalData.ContainsKey(coinId))
                        {
                            historicalData[coinId] = reader.GetDecimal("market_cap_usd");
                        }
                    }
                }
                // Fetch CAD/USD exchange rate
                decimal cadUsdRate = 0.705m;
                const string rateSql = @"
					SELECT rate
					FROM exchange_rates
					WHERE base_currency = 'CAD' AND target_currency = 'USD'
					ORDER BY timestamp DESC
					LIMIT 1";
                await using (var rateCmd = new MySqlCommand(rateSql, conn))
                {
                    var rateResult = await rateCmd.ExecuteScalarAsync();
                    if (rateResult != null && rateResult != DBNull.Value)
                    {
                        cadUsdRate = Convert.ToDecimal(rateResult);
                    }
                    else
                    {
                        await _log.Db("No recent CAD/USD exchange rate found, using fallback rate 0.705", null, "MCS", outputToConsole: true);
                    }
                }
                foreach (var coin in coins)
                {
                    if (coin == null) continue;
                    string coinId = coin["id"]?.ToString() ?? "";
                    string rawSymbol = coin["symbol"]?.ToString()?.ToUpper() ?? "";
                    string coinNameSafe = coin["name"]?.ToString() ?? "";
                    var quote = (Newtonsoft.Json.Linq.JObject)coin["quote"];
                    var usdData = (Newtonsoft.Json.Linq.JObject?)quote["USD"];
                    if (usdData != null)
                    {
                        decimal marketCapSafe = Convert.ToDecimal(usdData["market_cap"] ?? 0);
                        decimal priceSafe = Convert.ToDecimal(usdData["price"] ?? 0);
                        decimal priceChangePercentage = Convert.ToDecimal(usdData["percent_change_24h"] ?? 0);
                        string normalizedName = CoinNameMap.TryGetValue(coinNameSafe, out var mappedName) ? mappedName : coinNameSafe;
                        string symbol = CoinSymbols.TryGetValue(normalizedName, out var knownSymbol) ? knownSymbol : rawSymbol;
                        decimal yesterdayMarketCap = marketCapSafe;
                        if (historicalData.TryGetValue(coinId, out var histCap))
                        {
                            yesterdayMarketCap = histCap;
                        }
                        else
                        {
                            //    await _log.Db($"No historical data found for {coinNameSafe} ({coinId}), using current cap", null, "MCS", outputToConsole: true);
                        }
                        // Calculate 24h inflow change (now non-zero!)
                        decimal inflowChange = marketCapSafe - yesterdayMarketCap;
                        // Calculate CAD values
                        decimal marketCapCad = cadUsdRate != 0 ? marketCapSafe / cadUsdRate : marketCapSafe;
                        decimal priceCad = cadUsdRate != 0 ? priceSafe / cadUsdRate : priceSafe;
                        const string insertSql = @"
							INSERT INTO coin_market_caps (
								coin_id, symbol, name, market_cap_usd, market_cap_cad, price_usd, price_cad,
								price_change_percentage_24h, inflow_change_24h, recorded_at
							) VALUES (
								@CoinId, @Symbol, @Name, @MarketCapUsd, @MarketCapCad, @PriceUsd, @PriceCad,
								@PriceChangePercentage24h, @InflowChange24h, UTC_TIMESTAMP()
							)";
                        await using (var insertCmd = new MySqlCommand(insertSql, conn))
                        {
                            insertCmd.Parameters.AddWithValue("@CoinId", coinId);
                            insertCmd.Parameters.AddWithValue("@Symbol", symbol);
                            insertCmd.Parameters.AddWithValue("@Name", normalizedName);
                            insertCmd.Parameters.AddWithValue("@MarketCapUsd", marketCapSafe);
                            insertCmd.Parameters.AddWithValue("@MarketCapCad", marketCapCad);
                            insertCmd.Parameters.AddWithValue("@PriceUsd", priceSafe);
                            insertCmd.Parameters.AddWithValue("@PriceCad", priceCad);
                            insertCmd.Parameters.AddWithValue("@PriceChangePercentage24h", priceChangePercentage);
                            insertCmd.Parameters.AddWithValue("@InflowChange24h", inflowChange);
                            await insertCmd.ExecuteNonQueryAsync();
                        }
                    }
                }
                //  await _log.Db($"Successfully stored {coins.Count} top market cap records", null, "MCS", outputToConsole: true);
            }
            catch (Exception ex)
            {
                await _log.Db($"Error fetching/storing market caps: {ex.Message}", null, "MCS", outputToConsole: true);
            }
        }
        private async Task<int> GetBotTypeId(string botTypeName, MySqlConnection conn, MySqlTransaction transaction)
        {
            string query = "SELECT type FROM meta_encounter_bot_type WHERE bot_name = @BotName LIMIT 1;";
            using var command = new MySqlCommand(query, conn, transaction);
            command.Parameters.AddWithValue("@BotName", botTypeName);
            var result = await command.ExecuteScalarAsync();
            if (result != null && int.TryParse(result.ToString(), out var typeId))
            {
                return typeId;
            }
            // _ = _log.Db($"Bot type '{botTypeName}' not found in meta_encounter_bot_type.", null);
            return 0; // Fallback or throw an exception based on your requirements
        }
        private async Task<ExchangeRateData?> FetchExchangeRates()
        {
            string apiUrl = $"https://api.exchangerate-api.com/v4/latest/CAD";
            try
            {
                var response = await _httpClient.GetAsync(apiUrl);
                if (response.IsSuccessStatusCode)
                {
                    var responseContent = await response.Content.ReadAsStringAsync();
                    var exchangeData = JsonConvert.DeserializeObject<ExchangeRateData>(responseContent);
                    if (exchangeData != null)
                    {
                        await SaveExchangeRatesToDatabase(exchangeData);
                    }
                    return exchangeData;
                }
                else
                {
                    _ = _log.Db($"Failed to fetch exchange rates for CAD: {response.StatusCode}", null);
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db($"Error fetching exchange rates for CAD. " + ex.Message, null);
            }
            return null;
        }
        private async Task SaveExchangeRatesToDatabase(ExchangeRateData exchangeData)
        {
            try
            {
                await using var connection = new MySqlConnection(_connectionString);
                await connection.OpenAsync();
                const string checkSql = @"
            SELECT 1 
            FROM latest_exchange_rate 
            WHERE timestamp >= UTC_TIMESTAMP() - INTERVAL 6 HOUR
            LIMIT 1;";
                await using (var checkCmd = new MySqlCommand(checkSql, connection))
                {
                    var exists = await checkCmd.ExecuteScalarAsync();
                    if (exists != null)
                    {
                        //    _ = _log.Db("Exchange rates not added (latest table already updated within 6 hours).", null);
                        return;
                    }
                }
                // Delete very old rows (keeps your cleanup semantics)
                const string deleteSql = @"
            DELETE FROM exchange_rates 
            WHERE timestamp < UTC_TIMESTAMP() - INTERVAL 10 YEAR";
                await using (var deleteCmd = new MySqlCommand(deleteSql, connection))
                {
                    await deleteCmd.ExecuteNonQueryAsync();
                }
                if (exchangeData?.Rates == null || exchangeData.Rates.Count == 0)
                {
                    //  _ = _log.Db("No exchange rates found in the response.", null);
                    return;
                }
                // Do the inserts + latest upserts atomically
                await using var tx = await connection.BeginTransactionAsync();
                // 1) Insert into exchange_rates (prepared)
                const string insertRateSql = @"
            INSERT INTO exchange_rates (base_currency, target_currency, rate, timestamp) 
            VALUES (@base, @target, @rate, UTC_TIMESTAMP());";
                await using var insertRateCmd = new MySqlCommand(insertRateSql, connection, (MySqlTransaction)tx);
                var pBase = insertRateCmd.Parameters.Add("@base", MySqlDbType.VarChar, 10);
                var pTarget = insertRateCmd.Parameters.Add("@target", MySqlDbType.VarChar, 10);
                var pRate = insertRateCmd.Parameters.Add("@rate", MySqlDbType.Decimal);
                insertRateCmd.Prepare();
                // 2) Upsert into latest_exchange_rate (prepared)
                //    NOTE: target_currency is PK there, so ON DUPLICATE KEY UPDATE is deterministic.
                const string upsertLatestSql = @"
            INSERT INTO latest_exchange_rate (target_currency, id, base_currency, rate, timestamp)
            VALUES (@l_target, @l_id, @l_base, @l_rate, UTC_TIMESTAMP(3))
            ON DUPLICATE KEY UPDATE
                id            = VALUES (id),
                base_currency = VALUES (base_currency),
                rate          = VALUES (rate),
                timestamp     = VALUES (timestamp);";
                await using var upsertLatestCmd = new MySqlCommand(upsertLatestSql, connection, (MySqlTransaction)tx);
                var lTarget = upsertLatestCmd.Parameters.Add("@l_target", MySqlDbType.VarChar, 10);
                var lId = upsertLatestCmd.Parameters.Add("@l_id", MySqlDbType.Int32);
                var lBase = upsertLatestCmd.Parameters.Add("@l_base", MySqlDbType.VarChar, 10);
                var lRate = upsertLatestCmd.Parameters.Add("@l_rate", MySqlDbType.Decimal);
                upsertLatestCmd.Prepare();
                // Loop all rates; each iteration:
                //  - insert into exchange_rates
                //  - capture inserted id
                //  - upsert latest_exchange_rate
                foreach (var kv in exchangeData.Rates)
                {
                    var target = kv.Key;
                    var rateVal = kv.Value;
                    // Skip obviously bad data
                    if (string.IsNullOrWhiteSpace(target)) continue;
                    // Insert the historical row
                    pBase.Value = exchangeData.Base;
                    pTarget.Value = target;
                    pRate.Value = rateVal;
                    await insertRateCmd.ExecuteNonQueryAsync();
                    // Grab the auto-increment id from the previous insert
                    var insertedId = (int)insertRateCmd.LastInsertedId;
                    // Upsert the "latest" per target_currency
                    lTarget.Value = target;
                    lId.Value = insertedId;
                    lBase.Value = exchangeData.Base;
                    lRate.Value = rateVal;
                    await upsertLatestCmd.ExecuteNonQueryAsync();
                }
                await tx.CommitAsync();
                //   _ = _log.Db("Exchange rates stored successfully (historical + latest).");
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error occurred while storing exchange rates (historical + latest). " + ex.Message, null);
            }
        }
        private async Task DeleteOldGuests()
        {
            try
            {
                using (var conn = new MySqlConnection(_connectionString))
                {
                    await conn.OpenAsync();
                    // SQL statement to delete from nexus_reports_deleted and nexus_battles in one go
                    var deleteSql = @"
                        DELETE FROM maxhanna.users 
                        WHERE username LIKE 'Guest%'
                        AND (last_seen < (UTC_TIMESTAMP() - INTERVAL 10 DAY));";
                    using (var deleteCmd = new MySqlCommand(deleteSql, conn))
                    {
                        int affectedRows = await deleteCmd.ExecuteNonQueryAsync();
                        //   _ = _log.Db($"Deleted {affectedRows} guest accounts older than 10 days.");
                    }
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error occurred while deleting old guest accounts. " + ex.Message, null);
            }
        }
        private async Task DeleteOldSearchQueries()
        {
            Console.WriteLine("Deleting Old Search Queries");
            try
            {
                using (var conn = new MySqlConnection(_connectionString))
                {
                    await conn.OpenAsync();
                    var deleteSql = @"
						DELETE FROM search_queries
						WHERE created_at < UTC_TIMESTAMP() - INTERVAL 7 DAY;";
                    using (var deleteCmd = new MySqlCommand(deleteSql, conn))
                    {
                        int affectedRows = await deleteCmd.ExecuteNonQueryAsync();
                        //       _ = _log.Db($"Deleted {affectedRows} search queries older than 7 days.", null);
                    }
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error occurred while deleting old search queries. " + ex.Message, null);
            }
        }
        // Keep: Top 20 scores per user (score DESC, created_at ASC tie-break) regardless of age.
        // Delete: Any rows older than 3 days AND NOT in that top-20-per-user set.
        private async Task DeleteOldEnderScores()
        {
            Console.WriteLine("Deleting Old Ender scores.");
            try
            {
                await using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                string deleteSql = @"
					DELETE FROM maxhanna.ender_top_scores
					WHERE created_at < UTC_TIMESTAMP() - INTERVAL 3 DAY
					  AND id IN (
					    SELECT rid FROM (
					      SELECT id AS rid,
					             ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY score DESC, created_at ASC) AS rn
					      FROM maxhanna.ender_top_scores
					    ) ranked
					    WHERE rn > 20
					  );";
                int affected;
                await using (var cmd = new MySqlCommand(deleteSql, conn))
                {
                    affected = await cmd.ExecuteNonQueryAsync();
                }
                //    _ = _log.Db($"Deleted {affected} old Ender scores (older than 3 days, excluding each user's top 20).", null, "ENDER_CLEANUP", true);
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error deleting old Ender scores: " + ex.Message, null, "ENDER_CLEANUP", true);
            }
        }
        private async Task DeleteOldSentimentAnalysis()
        {
            Console.WriteLine("Deleting Old Sentiment Analyses");
            try
            {
                using (var conn = new MySqlConnection(_connectionString))
                {
                    await conn.OpenAsync();
                    var deleteSql = @"
						DELETE FROM market_sentiment_analysis 
						WHERE created < UTC_TIMESTAMP() - INTERVAL 10 YEARS;";
                    using (var deleteCmd = new MySqlCommand(deleteSql, conn))
                    {
                        int affectedRows = await deleteCmd.ExecuteNonQueryAsync();
                        //        _ = _log.Db($"Deleted {affectedRows} market sentiment analysis records older than 10 years.", null);
                    }
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error occurred while deleting market sentiment analysis records older than 10 years. " + ex.Message, null);
            }
        }
        public async Task DeleteOldGlobalMetrics()
        {
            Console.WriteLine("Deleting Old Global Metrics");
            const string componentName = "METRICS_CLEANUP";
            // Validate configuration
            if (_config == null || string.IsNullOrEmpty(_config.GetValue<string>("ConnectionStrings:maxhanna")))
            {
                _ = _log.Db("Configuration or connection string is missing.", null, componentName, true);
                return;
            }
            // SQL query to delete global metrics records older than 10 years
            const string sql = @"
				DELETE FROM crypto_global_metrics 
				WHERE timestamp_utc < UTC_TIMESTAMP() - INTERVAL 10 YEAR";
            try
            {
                await using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
                await conn.OpenAsync();
                await using var cmd = new MySqlCommand(sql, conn);
                int rowsAffected = await cmd.ExecuteNonQueryAsync();
                // if (rowsAffected > 0)
                // {
                //   _ = _log.Db($"Deleted {rowsAffected} crypto global metrics records older than 10 years.", null, componentName, true);
                // }
                // else
                // {
                //   _ = _log.Db("No crypto global metrics records found older than 10 years.", null, componentName, true);
                // }
            }
            catch (MySqlException ex)
            {
                _ = _log.Db($"Database error deleting old crypto global metrics records: {ex.Message}", null, componentName, true);
            }
            catch (Exception ex)
            {
                _ = _log.Db($"Unexpected error deleting old crypto global metrics records: {ex.Message}", null, componentName, true);
            }
        }
        private async Task AssignTrophies()
        {
            Console.WriteLine("Assigning Trophies");
            int trophiesAssigned = 0;
            // Every new trophy is also pushed to the winner after the database
            // work, so collect the awards while the connection is still open.
            var awarded = new List<(int UserId, string TrophyName)>();
            try
            {
                using (var conn = new MySqlConnection(_connectionString))
                {
                    await conn.OpenAsync();
                    // D2 Survivors keeps one JSON save per account, so its
                    // trophies read that save. Each rule below returns the
                    // account: the award step pays a trophy only once, however
                    // many times its rule matches later.
                    string d2SaveNumber(string path, int atLeast) => $@"
                        SELECT user_id FROM maxhanna.d2survivors_progress
                        WHERE JSON_VALID(payload)
                          AND CAST(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(payload, '$.{path}')), 0) AS UNSIGNED) >= {atLeast}";
                    string d2SaveFlag(string path) => $@"
                        SELECT user_id FROM maxhanna.d2survivors_progress
                        WHERE JSON_VALID(payload)
                          AND JSON_UNQUOTE(JSON_EXTRACT(payload, '$.{path}')) = 'true'";
                    string d2SaveCleared(string difficulty) => $@"
                        SELECT user_id FROM maxhanna.d2survivors_progress
                        WHERE JSON_VALID(payload)
                          AND JSON_CONTAINS(JSON_EXTRACT(payload, '$.completedDifficulties'), '""{difficulty}""')";
                    var trophyCriteria = new Dictionary<string, string>
          {
            { "Novice Trader", "SELECT user_id FROM trade_history GROUP BY user_id HAVING COUNT(*) >= 5" },
            { "Active Trader", "SELECT user_id FROM trade_history GROUP BY user_id HAVING COUNT(*) >= 25" },
            { "Frequent Trader", "SELECT user_id FROM trade_history GROUP BY user_id HAVING COUNT(*) >= 100" },
            { "Trade Addict", "SELECT user_id FROM trade_history GROUP BY user_id HAVING COUNT(*) >= 500" },
            { "Trade Master", "SELECT user_id FROM trade_history GROUP BY user_id HAVING COUNT(*) >= 1000" },
            { "$100 Portfolio", "SELECT user_id FROM trade_history GROUP BY user_id HAVING MAX(portfolio_value) >= 100" },
            { "$1K Portfolio", "SELECT user_id FROM trade_history GROUP BY user_id HAVING MAX(portfolio_value) >= 1000" },
            { "$10K Portfolio", "SELECT user_id FROM trade_history GROUP BY user_id HAVING MAX(portfolio_value) >= 10000" },
            { "$100K Portfolio", "SELECT user_id FROM trade_history GROUP BY user_id HAVING MAX(portfolio_value) >= 100000" },
            { "DCA Strategist", "SELECT user_id FROM trade_history WHERE strategy = 'DCA' GROUP BY user_id HAVING COUNT(*) >= 10" },
            { "BTC Veteran", "SELECT user_id FROM trade_history WHERE from_currency = 'BTC' OR to_currency = 'BTC' GROUP BY user_id HAVING COUNT(*) >= 10" },
            { "ETH Veteran", "SELECT user_id FROM trade_history WHERE from_currency = 'ETH' OR to_currency = 'ETH' GROUP BY user_id HAVING COUNT(*) >= 10" },
            { "Altcoin Explorer", "SELECT user_id FROM trade_history WHERE from_currency NOT IN ('BTC','ETH','USDC') OR to_currency NOT IN ('BTC','ETH','USDC') GROUP BY user_id HAVING COUNT(*) >= 10" },
            { "First Profit", "SELECT user_id FROM trade_history GROUP BY user_id HAVING SUM(trade_value_usdc) > 0" },
            { "Consistent Profits", "SELECT user_id FROM (SELECT user_id, DATE(timestamp) AS day, SUM(trade_value_usdc) AS daily_pnl FROM trade_history GROUP BY user_id, day) AS daily WHERE daily_pnl > 0 GROUP BY user_id HAVING COUNT(*) >= 5" },
            { "7-Day Streak", "SELECT user_id FROM (SELECT user_id, DATE(timestamp) AS day FROM trade_history GROUP BY user_id, day) AS days GROUP BY user_id HAVING COUNT(DISTINCT day) >= 7" },
            { "30-Day Streak", "SELECT user_id FROM (SELECT user_id, DATE(timestamp) AS day FROM trade_history GROUP BY user_id, day) AS days GROUP BY user_id HAVING COUNT(DISTINCT day) >= 30" },
            { "Year-Round Trader", "SELECT user_id FROM trade_history GROUP BY user_id HAVING COUNT(DISTINCT MONTH(timestamp)) >= 12" },
            { "Chat Master 50", "SELECT sender AS user_id FROM messages GROUP BY sender HAVING COUNT(*) >= 50" },
            { "Chat Master 100", "SELECT sender AS user_id FROM messages GROUP BY sender HAVING COUNT(*) >= 100" },
            { "Chat Master 150", "SELECT sender AS user_id FROM messages GROUP BY sender HAVING COUNT(*) >= 150" },
            { "Uploader 50", "SELECT user_id FROM file_uploads GROUP BY user_id HAVING COUNT(*) >= 50" },
            { "Uploader 100", "SELECT user_id FROM file_uploads GROUP BY user_id HAVING COUNT(*) >= 100" },
            { "Uploader 150", "SELECT user_id FROM file_uploads GROUP BY user_id HAVING COUNT(*) >= 150" },
            { "Topic Creator 1", "SELECT created_by_user_id AS user_id FROM topics GROUP BY created_by_user_id HAVING COUNT(*) >= 1" },
            { "Topic Creator 3", "SELECT created_by_user_id AS user_id FROM topics GROUP BY created_by_user_id HAVING COUNT(*) >= 3" },
            { "Topic Creator 10", "SELECT created_by_user_id AS user_id FROM topics GROUP BY created_by_user_id HAVING COUNT(*) >= 10" },
            { "Social Poster 10", "SELECT user_id FROM stories GROUP BY user_id HAVING COUNT(*) >= 10" },
            { "Social Poster 50", "SELECT user_id FROM stories GROUP BY user_id HAVING COUNT(*) >= 50" },
            { "Social Poster 100", "SELECT user_id FROM stories GROUP BY user_id HAVING COUNT(*) >= 100" },
            { "Bug Wars Ensign", "SELECT user_id FROM maxhanna.nexus_bases GROUP BY user_id HAVING COUNT(*) >= 1" },
            { "Bug Wars Chief", "SELECT user_id FROM maxhanna.nexus_bases GROUP BY user_id HAVING COUNT(*) >= 5" },
            { "Bug Wars Commander", "SELECT user_id FROM maxhanna.nexus_bases GROUP BY user_id HAVING COUNT(*) >= 15" },
            { "Bug Wars Colonel", "SELECT user_id FROM maxhanna.nexus_bases GROUP BY user_id HAVING COUNT(*) >= 150" },
            { "Bug Wars General", "SELECT user_id FROM maxhanna.nexus_bases GROUP BY user_id HAVING COUNT(*) >= 1500" },
            { "Bug Wars Emperor", "SELECT user_id FROM maxhanna.nexus_bases GROUP BY user_id HAVING COUNT(*) >= 2500" },
            { "2024 User", "SELECT id AS user_id FROM users WHERE YEAR(last_seen) = 2024" },
            { "2025 User", "SELECT id AS user_id FROM users WHERE YEAR(last_seen) = 2025" },
            { "2026 User", "SELECT id AS user_id FROM users WHERE YEAR(last_seen) = 2026" },
            { "2027 User", "SELECT id AS user_id FROM users WHERE YEAR(last_seen) = 2027" },
            { "2028 User", "SELECT id AS user_id FROM users WHERE YEAR(last_seen) = 2028" },
            { "2029 User", "SELECT id AS user_id FROM users WHERE YEAR(last_seen) = 2029" },
            { "Wordler Beginner", "SELECT user_id FROM wordler_scores GROUP BY user_id HAVING COUNT(*) >= 3" },
            { "Wordler Expert", "SELECT user_id FROM wordler_scores GROUP BY user_id HAVING COUNT(*) >= 30" },
            { "Master Wordler", "SELECT user_id FROM wordler_scores GROUP BY user_id HAVING COUNT(*) >= 100" },
            { "Wordler Legend", "SELECT user_id FROM wordler_scores GROUP BY user_id HAVING COUNT(*) >= 1000" },
            { "Wordler God", "SELECT user_id FROM wordler_scores GROUP BY user_id HAVING COUNT(*) >= 10000" },
            { "Array Scout", "SELECT user_id FROM array_characters WHERE ABS(position) > 10" },
            { "Array Navigator", "SELECT user_id FROM array_characters WHERE ABS(position) > 100" },
            { "Array Pathfinder", "SELECT user_id FROM array_characters WHERE ABS(position) > 1000" },
            { "Array Voyager", "SELECT user_id FROM array_characters WHERE ABS(position) > 10000" },
            { "Array Conqueror", "SELECT user_id FROM array_characters WHERE ABS(position) > 100000" },
            { "Meta-Fighter", "SELECT DISTINCT u.id AS user_id FROM users u JOIN meta_hero mh ON u.id=mh.user_id JOIN meta_bot mb ON mh.id=mb.hero_id WHERE mb.level>5" },
            { "Novice Meta-Fighter", "SELECT DISTINCT u.id AS user_id FROM users u JOIN meta_hero mh ON u.id=mh.user_id JOIN meta_bot mb ON mh.id=mb.hero_id WHERE mb.level>10" },
            { "Elite Meta-Fighter", "SELECT DISTINCT u.id AS user_id FROM users u JOIN meta_hero mh ON u.id=mh.user_id JOIN meta_bot mb ON mh.id=mb.hero_id WHERE mb.level>20" },
            { "Legendary Meta-Fighter", "SELECT DISTINCT u.id AS user_id FROM users u JOIN meta_hero mh ON u.id=mh.user_id JOIN meta_bot mb ON mh.id=mb.hero_id WHERE mb.level>30" },
            { "Mastermind Fastest Win", @"
							SELECT user_id FROM mastermind_scores 
							WHERE time = (SELECT MIN(time) FROM mastermind_scores WHERE score > 0 AND DATE(submitted) = DATE(UTC_DATE())) 
							  AND score > 0 AND DATE(submitted) = DATE(UTC_DATE()) 
							  AND NOT EXISTS (
								  SELECT 1 FROM user_trophy ut 
								  JOIN user_trophy_type tt ON ut.trophy_id = tt.id 
								  WHERE ut.user_id = mastermind_scores.user_id AND tt.name = 'Mastermind Fastest Win'
							  )
							LIMIT 1
						" },
            { "Mastermind Most Wins", @"
							SELECT user_id FROM (
								SELECT user_id, COUNT(*) AS win_count FROM mastermind_scores 
								WHERE score > 0 AND DATE(submitted) = DATE(UTC_DATE()) 
								GROUP BY user_id ORDER BY win_count DESC LIMIT 1
							) mw 
							WHERE NOT EXISTS (
								SELECT 1 FROM user_trophy ut 
								JOIN user_trophy_type tt ON ut.trophy_id = tt.id 
								WHERE ut.user_id = mw.user_id AND tt.name = 'Mastermind Most Wins'
							)
						" },
            { "Mastermind 10 Wins", @"
							SELECT user_id FROM (
								SELECT user_id, COUNT(*) AS win_count FROM mastermind_scores 
								WHERE score > 0 
								GROUP BY user_id HAVING win_count >= 10
							) mw 
							WHERE NOT EXISTS (
								SELECT 1 FROM user_trophy ut 
								JOIN user_trophy_type tt ON ut.trophy_id = tt.id 
								WHERE ut.user_id = mw.user_id AND tt.name = 'Mastermind 10 Wins'
							)
						" },
            { "Mastermind 100 Wins", @"
							SELECT user_id FROM (
								SELECT user_id, COUNT(*) AS win_count FROM mastermind_scores 
								WHERE score > 0 
								GROUP BY user_id HAVING win_count >= 100
							) mw 
							WHERE NOT EXISTS (
								SELECT 1 FROM user_trophy ut 
								JOIN user_trophy_type tt ON ut.trophy_id = tt.id 
								WHERE ut.user_id = mw.user_id AND tt.name = 'Mastermind 100 Wins'
							)
						" },
            { "Mastermind 1000 Wins", @"
							SELECT user_id FROM (
								SELECT user_id, COUNT(*) AS win_count FROM mastermind_scores 
								WHERE score > 0 
								GROUP BY user_id HAVING win_count >= 1000
							) mw 
							WHERE NOT EXISTS (
								SELECT 1 FROM user_trophy ut 
								JOIN user_trophy_type tt ON ut.trophy_id = tt.id 
								WHERE ut.user_id = mw.user_id AND tt.name = 'Mastermind 1000 Wins'
							)
						" },
            { "Music Collector", "SELECT mp.user_id FROM music_playlist_entries mpe JOIN music_playlists mp ON mpe.playlist_id = mp.id GROUP BY mp.user_id HAVING COUNT(*) >= 100" },
            { "Music Addict", "SELECT mp.user_id FROM music_playlist_entries mpe JOIN music_playlists mp ON mpe.playlist_id = mp.id GROUP BY mp.user_id HAVING COUNT(*) >= 1000" },
            { "Ender Wall Master", "SELECT DISTINCT h.user_id FROM maxhanna.ender_bike_wall w JOIN maxhanna.ender_hero h ON w.hero_id = h.id" },
            { "DigCraft Explorer", "SELECT DISTINCT user_id FROM maxhanna.digcraft_players WHERE level > 10" },
            { "DigCraft Architect", "SELECT changed_by AS user_id FROM maxhanna.digcraft_block_changes WHERE changed_by > 0 GROUP BY changed_by HAVING COUNT(*) >= 50" },
            { "Bones Territory", "SELECT DISTINCT user_id FROM maxhanna.bones_hero WHERE level >= 50" },
            { "Bones Battle Hero", "SELECT user_id FROM maxhanna.bones_hero WHERE level >= 500" },
            { "D2 Survivor: First Steps", d2SaveNumber("run.playerLevel", 10) },
            { "D2 Survivor: Seasoned", d2SaveNumber("run.playerLevel", 25) },
            { "D2 Survivor: Legend", d2SaveNumber("run.playerLevel", 50) },
            { "D2 Survivor: Act III", d2SaveNumber("run.currentAct", 3) },
            { "D2 Survivor: Act V", d2SaveNumber("run.currentAct", 5) },
            { "D2 Survivor: Thousand Slain", d2SaveNumber("run.runKillCount", 1000) },
            { "D2 Survivor: Den of Evil", d2SaveFlag("run.denOfEvilReward") },
            { "D2 Survivor: Normal Cleared", d2SaveCleared("normal") },
            { "D2 Survivor: Nightmare Cleared", d2SaveCleared("nightmare") },
            { "D2 Survivor: Hell Cleared", d2SaveCleared("hell") },
          };
                    foreach (var trophy in trophyCriteria)
                    {
                        try
                        {
                            // A rule that broke the connection must not take the rest
                            // of the pass down with it: open it again for this rule.
                            if (conn.State != System.Data.ConnectionState.Open) await conn.OpenAsync();
                            // Collect the winners BEFORE the insert. The old batched SQL
                            // checked user_trophy after the first statement had already
                            // filled it, so the notification half never matched a row.
                            var newUserIds = new List<int>();
                            // A rule's own table can hold a row with no owner (a base
                            // with a null user_id) or an owner whose account is gone (a
                            // block change by a deleted player). The join keeps such
                            // rows out of the award, so neither a null key nor a missing
                            // account can fail the insert.
                            using (var pickCmd = new MySqlCommand($@"
							SELECT DISTINCT u.user_id
							FROM ({trophy.Value}) u
							JOIN users au ON au.id = u.user_id
							JOIN user_trophy_type tt ON tt.name = @TrophyName
							LEFT JOIN user_trophy ut ON ut.user_id = u.user_id AND ut.trophy_id = tt.id
							WHERE ut.user_id IS NULL", conn))
                            {
                                pickCmd.Parameters.AddWithValue("@TrophyName", trophy.Key);
                                // The reader has its own block: a row that fails to read
                                // closes it and its command before the catch runs, so no
                                // half-read result is left on the connection.
                                using (var rdr = await pickCmd.ExecuteReaderAsync())
                                {
                                    while (await rdr.ReadAsync())
                                    {
                                        if (!rdr.IsDBNull(0)) newUserIds.Add(rdr.GetInt32(0));
                                    }
                                }
                            }
                            if (newUserIds.Count == 0) continue;

                            // Award the trophy first.
                            using (var awardCmd = new MySqlCommand($@"
							INSERT INTO user_trophy (user_id, trophy_id, date)
							SELECT u.user_id, tt.id, UTC_TIMESTAMP()
							FROM ({trophy.Value}) u
							JOIN users au ON au.id = u.user_id
							JOIN user_trophy_type tt ON tt.name = @TrophyName
							LEFT JOIN user_trophy ut ON ut.user_id = u.user_id AND ut.trophy_id = tt.id
							WHERE ut.user_id IS NULL", conn))
                            {
                                awardCmd.Parameters.AddWithValue("@TrophyName", trophy.Key);
                                await awardCmd.ExecuteNonQueryAsync();
                            }

                            // Then put one notification in each winner's list. The date
                            // column marks the award moment the weekly digest reads.
                            foreach (var newUserId in newUserIds)
                            {
                                using var notifCmd = new MySqlCommand(@"
								INSERT INTO notifications (user_id, user_profile_id, text)
								VALUES (@UserId, @UserId, @Text)", conn);
                                notifCmd.Parameters.AddWithValue("@UserId", newUserId);
                                notifCmd.Parameters.AddWithValue("@Text", $"You have been awarded the trophy: {trophy.Key}");
                                await notifCmd.ExecuteNonQueryAsync();
                                awarded.Add((newUserId, trophy.Key));
                            }
                            trophiesAssigned += newUserIds.Count;
                        }
                        catch (Exception trophyError)
                        {
                            // One broken rule must not stop the rest of the pass.
                            _ = _log.Db($"Trophy rule '{trophy.Key}' failed: {trophyError.Message}", null, "SYSTEM", true);
                        }
                    }
                }
                // Pushes go out after the connection closes, so slow network
                // calls never hold a database lock.
                if (awarded.Count > 0)
                {
                    var firebaseService = new FirebaseNotificationService(_log, _config);
                    foreach (var award in awarded)
                    {
                        // The trophy list lives on the winner's own profile page.
                        await firebaseService.SendFirebaseNotification(
                            award.UserId,
                            $"You have been awarded the trophy: {award.TrophyName}",
                            FirebaseNotificationService.NotificationLink(userProfileId: award.UserId));
                    }
                    _ = _log.Db($"Awarded {trophiesAssigned} trophies.", null, "SYSTEM", outputToConsole: true);
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error occurred while assigning trophies. " + ex.Message, null);
            }
        }
        public async Task SaveVolumeDataAsync(int userId, string pair, UserKrakenApiKey keys)
        {
            // Connect to the MySQL database
            using (var connection = new MySqlConnection(_connectionString))
            {
                await connection.OpenAsync();
                // Check if there's already a record for XBTUSDC in the last 30 seconds
                var query = @"
					SELECT COUNT(*) 
					FROM trade_market_volumes
					WHERE pair = @pair AND timestamp > @timestampThreshold;";
                var command = new MySqlCommand(query, connection);
                command.Parameters.AddWithValue("@pair", pair);
                command.Parameters.AddWithValue("@timestampThreshold", DateTime.UtcNow.AddSeconds(-30));
                var existingRecordCount = Convert.ToInt32(await command.ExecuteScalarAsync());
                if (existingRecordCount > 0)
                {
                    return;
                }
                var volumes = await _krakenService.GetLatest15MinVolumeAsync(userId, pair, keys);
                query = @"
					INSERT INTO trade_market_volumes (pair, volume_coin, volume_usdc, timestamp)
					VALUES (@pair, @volume_coin, @volume_usdc, UTC_TIMESTAMP());";
                command = new MySqlCommand(query, connection);
                command.Parameters.AddWithValue("@pair", pair);
                command.Parameters.AddWithValue("@volume_coin", volumes?.Volume);
                command.Parameters.AddWithValue("@volume_usdc", volumes?.VolumeUSDC);
                await command.ExecuteNonQueryAsync();
            }
        }
        private async Task DeleteOldFavourites()
        {
            Console.WriteLine("Deleting Old Favourites");
            try
            {
                await using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                string sql = @"DELETE FROM maxhanna.favourites WHERE creation_date < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 YEAR) AND COALESCE(access_count,0) < 3;";
                await using var cmd = new MySqlCommand(sql, conn);
                int deleted = Convert.ToInt32(await cmd.ExecuteNonQueryAsync());
            }
            catch (Exception ex)
            {
                _ = _log.Db("CleanupOldFavourites failure: " + ex.Message, null, "SYSTEM", true);
            }
        }
        /// <summary>
        /// Daily cleanup: deduplicate benchmark submissions that are identical —
        /// same user, benchmark name, duration and model — and landed within a
        /// 24-hour grace window (retries / double-submits). Keeps only the newest
        /// row; legitimate re-runs spaced further apart are preserved. Runs after
        /// DeleteInvalidBenchmarks so broken rows are gone before grouping.
        /// </summary>
        private async Task DeduplicateBenchmarks()
        {
            Console.WriteLine("Deduplicating Benchmarks");
            try
            {
                await using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                // Delete every row that has a newer identical row (by user, name,
                // duration and model) submitted within 24 hours of it. Chains of
                // duplicates collapse onto the newest row; COALESCE keeps NULL
                // values from silently skipping the match.
                const string sql = @"DELETE b1 FROM maxhanna.weaver_benchmark_data b1
          INNER JOIN maxhanna.weaver_benchmark_data b2
             ON b2.user_id = b1.user_id
            AND COALESCE(b2.benchmark_name, '') = COALESCE(b1.benchmark_name, '')
            AND COALESCE(b2.duration, '') = COALESCE(b1.duration, '')
            AND COALESCE(b2.model, '') = COALESCE(b1.model, '')
            AND b2.id > b1.id
            AND b2.date <= DATE_ADD(b1.date, INTERVAL 24 HOUR);";
                await using var cmd = new MySqlCommand(sql, conn);
                int deleted = Convert.ToInt32(await cmd.ExecuteNonQueryAsync());
                if (deleted > 0)
                {
                    _ = _log.Db($"DeduplicateBenchmarks removed {deleted} duplicate benchmark rows", null, "SYSTEM", outputToConsole: true);
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("DeduplicateBenchmarks failure: " + ex.Message, null, "SYSTEM", true);
            }
        }
        /// <summary>
        /// Daily cleanup: delete benchmark rows that carry no usable data — missing
        /// benchmark name/title, duration, or model (the core identifying fields).
        /// Broken or partial submissions would otherwise clutter the leaderboards.
        /// </summary>
        private async Task DeleteInvalidBenchmarks()
        {
            Console.WriteLine("Deleting Invalid Benchmarks");
            try
            {
                await using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                const string sql = @"DELETE FROM maxhanna.weaver_benchmark_data
          WHERE benchmark_name IS NULL OR TRIM(benchmark_name) = ''
             OR duration IS NULL OR TRIM(duration) = ''
             OR model IS NULL OR TRIM(model) = '';";
                await using var cmd = new MySqlCommand(sql, conn);
                int deleted = Convert.ToInt32(await cmd.ExecuteNonQueryAsync());
                if (deleted > 0)
                {
                    _ = _log.Db($"DeleteInvalidBenchmarks removed {deleted} invalid benchmark rows", null, "SYSTEM", outputToConsole: true);
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("DeleteInvalidBenchmarks failure: " + ex.Message, null, "SYSTEM", true);
            }
        }
        private async Task DeleteExpiredPasswordResetTokens()
        {
            Console.WriteLine("Deleting Expired Password Tokens");
            try
            {
                await using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                const string sql = @"DELETE FROM maxhanna.password_reset_tokens
          WHERE expires_utc < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 DAY)
             OR (used_utc IS NOT NULL AND used_utc < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 DAY));";
                await using var cmd = new MySqlCommand(sql, conn);
                int deleted = Convert.ToInt32(await cmd.ExecuteNonQueryAsync());
                // if (deleted > 0)
                // {
                //   _ = _log.Db($"DeleteExpiredPasswordResetTokens removed {deleted} rows", null, "SYSTEM", outputToConsole: true);
                // }
            }
            catch (Exception ex)
            {
                _ = _log.Db("DeleteExpiredPasswordResetTokens failure: " + ex.Message, null, "SYSTEM", true);
            }
        }
        private async Task CleanupOrphanedPhotos()
        {
            Console.WriteLine("Deleting Orphaned Photos");
            try
            {
                using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
                await conn.OpenAsync();
                // Find plant_photos whose plant_id no longer exists in user_plants
                var selectSql = @"
					SELECT pp.id, pp.file_id, fu.file_name, fu.folder_path
					FROM maxhanna.plant_photos pp
					LEFT JOIN maxhanna.user_plants up ON pp.plant_id = up.id
					LEFT JOIN maxhanna.file_uploads fu ON pp.file_id = fu.id
					WHERE up.id IS NULL";
                var orphanedPhotos = new List<(int photoId, int fileId, string? fileName, string? directory)>();
                using (var selectCmd = new MySqlCommand(selectSql, conn))
                using (var reader = await selectCmd.ExecuteReaderAsync())
                {
                    while (await reader.ReadAsync())
                    {
                        orphanedPhotos.Add((
                          reader.GetInt32("id"),
                          reader.GetInt32("file_id"),
                          reader.IsDBNull(reader.GetOrdinal("file_name")) ? null : reader.GetString("file_name"),
                          reader.IsDBNull(reader.GetOrdinal("folder_path")) ? null : reader.GetString("folder_path")
                        ));
                    }
                }
                if (orphanedPhotos.Count == 0) return;
                foreach (var (photoId, fileId, fileName, directory) in orphanedPhotos)
                {
                    try
                    {
                        using var tx = await conn.BeginTransactionAsync();
                        try
                        {
                            using var delPhoto = new MySqlCommand("DELETE FROM maxhanna.plant_photos WHERE id = @PhotoId", conn, tx);
                            delPhoto.Parameters.AddWithValue("@PhotoId", photoId);
                            await delPhoto.ExecuteNonQueryAsync();
                            using var delFile = new MySqlCommand("DELETE FROM maxhanna.file_uploads WHERE id = @FileId", conn, tx);
                            delFile.Parameters.AddWithValue("@FileId", fileId);
                            await delFile.ExecuteNonQueryAsync();
                            await tx.CommitAsync();
                            if (fileName != null && directory != null)
                            {
                                try { System.IO.File.Delete(Path.Combine(directory, fileName)); } catch { }
                            }
                        }
                        catch
                        {
                            await tx.RollbackAsync();
                            throw;
                        }
                    }
                    catch (Exception ex)
                    {
                        _ = _log.Db($"PlantPhotoCleanupBackgroundService: failed to delete orphaned photo {photoId}: {ex.Message}", null, "PLANTER", true);
                    }
                }
                //     _ = _log.Db($"PlantPhotoCleanupBackgroundService: deleted {orphanedPhotos.Count} orphaned photo(s)", null, "PLANTER", false);
            }
            catch (Exception ex)
            {
                _ = _log.Db($"PlantPhotoCleanupBackgroundService cleanup failed: {ex.Message}", null, "PLANTER", true);
            }
        }
        private async Task DeleteOldUserEvents()
        {
            Console.WriteLine("Deleting Old User Events");
            try
            {
                await using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                const string sql = @"DELETE FROM maxhanna.user_events
          WHERE created_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 DAY);";
                await using var cmd = new MySqlCommand(sql, conn);
                int deleted = Convert.ToInt32(await cmd.ExecuteNonQueryAsync());
                // if (deleted > 0)
                // {
                //   _ = _log.Db($"DeleteOldUserEvents removed {deleted} old event rows", null, "SYSTEM", outputToConsole: true);
                // }
            }
            catch (Exception ex)
            {
                _ = _log.Db("DeleteOldUserEvents failure: " + ex.Message, null, "SYSTEM", true);
            }
        }
        /// <summary>
        /// NPCs forget talks older than six months. Delete in small batches so
        /// the daily job does not lock the chat table while a player is talking.
        /// </summary>
        private async Task DeleteOldNpcChatMessages()
        {
            try
            {
                await using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();

                const string existsSql = @"SELECT COUNT(*) FROM information_schema.tables
                    WHERE table_schema = 'maxhanna' AND table_name = 'd2_npc_chat_messages';";
                await using (var existsCmd = new MySqlCommand(existsSql, conn))
                {
                    var exists = Convert.ToInt32(await existsCmd.ExecuteScalarAsync());
                    if (exists == 0) return;
                }

                const int batchSize = 5000;
                const string deleteSql = @"DELETE FROM maxhanna.d2_npc_chat_messages
                    WHERE created_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 6 MONTH)
                    LIMIT @BatchSize;";
                var total = 0;
                while (true)
                {
                    await using var cmd = new MySqlCommand(deleteSql, conn) { CommandTimeout = 120 };
                    cmd.Parameters.AddWithValue("@BatchSize", batchSize);
                    var deleted = await cmd.ExecuteNonQueryAsync();
                    if (deleted <= 0) break;
                    total += deleted;
                    if (deleted < batchSize) break;
                }
                if (total > 0)
                {
                    _ = _log.Db($"Deleted {total} NPC chat rows older than 6 months.", null, "SYSTEM", outputToConsole: true);
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error deleting old NPC chat messages: " + ex.Message, null, "SYSTEM", true);
            }
        }
        private async Task DeleteOldCalendarNotifications()
        {
            Console.WriteLine("Deleting Old Calendar Notifications");
            try
            {
                await using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                const string deleteSql = "DELETE FROM calendar_notifications_sent WHERE notification_sent < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 DAY);";
                await using (var cmd = new MySqlCommand(deleteSql, conn))
                {
                    await cmd.ExecuteNonQueryAsync();
                }
            }
            catch (Exception ex)
            {
                await _log.Db($"Error deleting old calendar notifications: {ex.Message}", null, "SYSTEM", outputToConsole: true);
            }
        }
        private async Task FetchAndStoreCoinValues()
        {
            await StoreCoinValues();
        }
        // In SystemBackgroundService
        private async Task StoreCoinValues()
        {
            try
            {
                await using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                // 1) Fetch coin data (USD)
                CoinResponse[] coinData = await FetchCoinData();
                if (coinData == null || coinData.Length == 0)
                {
                    _ = _log.Db("No coin data returned from API.", null, "COINSVC", outputToConsole: true);
                    return;
                }
                // 2) CAD→USD (prefer latest, fallback to legacy)
                decimal cadUsdRate = 0.705m; // safety fallback
                const string latestRateSql = @"
            SELECT rate
            FROM latest_exchange_rate
            WHERE base_currency = 'CAD' AND target_currency = 'USD'
            LIMIT 1;";
                await using (var latestRateCmd = new MySqlCommand(latestRateSql, conn) { CommandTimeout = 8 })
                {
                    var r = await latestRateCmd.ExecuteScalarAsync();
                    if (r != null && r != DBNull.Value)
                    {
                        cadUsdRate = Convert.ToDecimal(r);
                    }
                    else
                    {
                        const string historicalRateSql = @"
                    SELECT rate
                    FROM exchange_rates
                    WHERE base_currency = 'CAD' AND target_currency = 'USD'
                    ORDER BY `timestamp` DESC, id DESC
                    LIMIT 1;";
                        await using var histCmd = new MySqlCommand(historicalRateSql, conn) { CommandTimeout = 10 };
                        var hr = await histCmd.ExecuteScalarAsync();
                        if (hr != null && hr != DBNull.Value)
                        {
                            cadUsdRate = Convert.ToDecimal(hr);
                        }
                        else
                        {
                            _ = _log.Db("No recent CAD/USD exchange rate found; using fallback 0.705", null, "COINSVC", outputToConsole: true);
                        }
                    }
                }
                // 3) Start transaction so latest points to a real historical row
                await using var tx = await conn.BeginTransactionAsync();
                // 3a) Freshness check (prefer latest table for speed)
                const string checkLatestSql = @"
            SELECT 1
            FROM latest_coin_value
            WHERE name = @Name
              AND `timestamp` >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 MINUTE)
            LIMIT 1;";
                await using var checkCmd = new MySqlCommand(checkLatestSql, conn, (MySqlTransaction)tx);
                var pCheckName = checkCmd.Parameters.Add("@Name", MySqlDbType.VarChar, 100);
                checkCmd.Prepare();
                // 3b) Insert historical (coin_value)
                const string insertHistoricalSql = @"
            INSERT INTO coin_value (symbol, name, value_cad, value_usd, `timestamp`)
            VALUES (@Symbol, @Name, @ValueCAD, @ValueUSD, UTC_TIMESTAMP());";
                await using var insertCmd = new MySqlCommand(insertHistoricalSql, conn, (MySqlTransaction)tx);
                var pSymbol = insertCmd.Parameters.Add("@Symbol", MySqlDbType.VarChar, 16);
                var pName = insertCmd.Parameters.Add("@Name", MySqlDbType.VarChar, 100);
                var pValueCad = insertCmd.Parameters.Add("@ValueCAD", MySqlDbType.NewDecimal); pValueCad.Precision = 18; pValueCad.Scale = 6;
                var pValueUsd = insertCmd.Parameters.Add("@ValueUSD", MySqlDbType.NewDecimal); pValueUsd.Precision = 18; pValueUsd.Scale = 6;
                insertCmd.Prepare();
                // 3c) Upsert latest (latest_coin_value)
                const string upsertLatestSql = @"
            INSERT INTO latest_coin_value (name, id, symbol, value_cad, value_usd, `timestamp`)
            VALUES (@l_name, @l_id, @l_symbol, @l_cad, @l_usd, UTC_TIMESTAMP(3))
            ON DUPLICATE KEY UPDATE
                id         = VALUES (id),
                symbol     = VALUES (symbol),
                value_cad  = VALUES (value_cad),
                value_usd  = VALUES (value_usd),
                `timestamp`= VALUES (`timestamp`);";
                await using var upsertLatestCmd = new MySqlCommand(upsertLatestSql, conn, (MySqlTransaction)tx);
                var lName = upsertLatestCmd.Parameters.Add("@l_name", MySqlDbType.VarChar, 100);
                var lId = upsertLatestCmd.Parameters.Add("@l_id", MySqlDbType.Int32);
                var lSymbol = upsertLatestCmd.Parameters.Add("@l_symbol", MySqlDbType.VarChar, 16);
                var lCad = upsertLatestCmd.Parameters.Add("@l_cad", MySqlDbType.NewDecimal); lCad.Precision = 18; lCad.Scale = 6;
                var lUsd = upsertLatestCmd.Parameters.Add("@l_usd", MySqlDbType.NewDecimal); lUsd.Precision = 18; lUsd.Scale = 6;
                upsertLatestCmd.Prepare();
                // 4) Process each coin
                int inserted = 0, upserts = 0, skippedFresh = 0;
                foreach (var coin in coinData)
                {
                    if (coin == null) continue;
                    string rawSymbol = coin.symbol?.ToUpperInvariant() ?? string.Empty;
                    string coinName = coin.name ?? string.Empty;
                    // price from API in USD
                    if (!decimal.TryParse(Convert.ToString(coin.rate), out var priceUsd) || priceUsd <= 0m)
                        continue;
                    // Normalize display name / symbol
                    string normalizedName = CoinNameMap.TryGetValue(coinName, out var mappedName) ? mappedName : coinName;
                    string displaySymbol = CoinSymbols.TryGetValue(normalizedName, out var knownSymbol) ? knownSymbol : rawSymbol;
                    // Freshness check in latest table (cheap)
                    pCheckName.Value = normalizedName;
                    var recentMarker = await checkCmd.ExecuteScalarAsync();
                    if (recentMarker != null) { skippedFresh++; continue; }
                    // Compute CAD using CAD→USD (USD / (CAD→USD) = CAD)
                    decimal valueCad = cadUsdRate != 0m ? Math.Round(priceUsd / cadUsdRate, 6) : Math.Round(priceUsd, 6);
                    decimal valueUsd = Math.Round(priceUsd, 6);
                    // Insert historical
                    pSymbol.Value = displaySymbol;
                    pName.Value = normalizedName;
                    pValueCad.Value = valueCad;
                    pValueUsd.Value = valueUsd;
                    await insertCmd.ExecuteNonQueryAsync();
                    int insertedId = (int)insertCmd.LastInsertedId;
                    inserted++;
                    // Upsert latest
                    lName.Value = normalizedName;
                    lId.Value = insertedId;
                    lSymbol.Value = displaySymbol;
                    lCad.Value = valueCad;
                    lUsd.Value = valueUsd;
                    upserts += await upsertLatestCmd.ExecuteNonQueryAsync();
                }
                await tx.CommitAsync();
                //  _ = _log.Db($"Coin values stored. Inserted(historical): {inserted}, Latest upserts: {upserts}, Skipped (fresh): {skippedFresh}.", null, "COINSVC", outputToConsole: true);
            }
            catch (Exception ex)
            {
                _ = _log.Db($"Error occurred while storing coin values: {ex.Message}", null, "COINSVC", outputToConsole: true);
            }
        }
        private async Task ScrapeNews()
        {
            if (await _newsAndScrapeLock.WaitAsync(0))
            {
                try
                {
                    List<maxhanna.Server.Controllers.DataContracts.News.Article>? topHeadlines = await _newsService.GetAndSaveTopQuarterHourlyHeadlines(!lastWasCrypto ? "Cryptocurrency" : null);
                    if (!_indicatorService.IsUpdating)
                    {
                        try
                        {
                            await _indicatorService.UpdateIndicators();
                        }
                        catch (Exception e)
                        {
                            _ = _log.Db($"Indicator Service failed {e.Message}", null, "SYSTEM", outputToConsole: true);
                        }
                    }
                    else
                    {
                        _ = _log.Db("Skipping indicator update - already in progress", null, "TISVC", outputToConsole: true);
                    }
                    if (topHeadlines != null)
                    {
                        foreach (var article in topHeadlines)
                        {
                            if (article.Url == null) { continue; }
                            try
                            {
                                await _webCrawler.StartScrapingAsync(article.Url);
                            }
                            catch (Exception ex)
                            {
                                await _log.Db($"Scraping failed for {article.Url}: {ex.Message}", null, "CRAWLER", true);
                            }
                        }
                    }
                }
                finally
                {
                    _newsAndScrapeLock.Release();
                }
            }
            else
            {
                _ = _log.Db("Skipping news/scrape cycle - previous invocation still in progress", null, "SYSTEM", true);
            }
        }
        private async Task<CoinResponse[]> FetchCoinData()
        {
            CoinResponse[] coinData = [];
            var body = new
            {
                currency = "USD",
                sort = "rank",
                order = "ascending",
                offset = 0,
                maximum = 100,
                meta = true
            };
            var jsonBody = JsonConvert.SerializeObject(body);
            var content = new StringContent(jsonBody, Encoding.UTF8, "application/json");
            content.Headers.Add("x-api-key", _apiKey);
            try
            {
                var response = await _httpClient.PostAsync(_coinwatchUrl, content);
                if (response.IsSuccessStatusCode)
                {
                    var responseContent = await response.Content.ReadAsStringAsync();
                    coinData = JsonConvert.DeserializeObject<CoinResponse[]>(responseContent) ?? [];
                }
                else
                {
                    _ = _log.Db($"Failed to fetch coin values: {response.StatusCode}", null);
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error occurred while fetching coin values. " + ex.Message, null);
            }
            return coinData;
        }
        /// <summary>
        /// Aggregates raw coin_value rows into the coin_value_1h / coin_value_1d
        /// rollup tables so long-range graph queries stay fast on a huge table.
        /// Backfills newest-first (recent zoom ranges become fast first) and is
        /// capped by wall-clock time per run; the next hourly run resumes where
        /// it left off. The current (partial) day is always refreshed.
        /// </summary>
        private async Task BuildCoinValueRollups()
        {
            using (var conn = new MySqlConnection(_connectionString))
            {
                await conn.OpenAsync();

                DateTime nowUtc = DateTime.UtcNow;
                DateTime target = new DateTime(nowUtc.Year, nowUtc.Month, nowUtc.Day, nowUtc.Hour, 0, 0, DateTimeKind.Utc); // last completed hour

                DateTime? rawMin = null;
                await using (var rawMinCmd = new MySqlCommand(
                    "SELECT MIN(FROM_UNIXTIME(FLOOR(UNIX_TIMESTAMP(`timestamp`) / 3600) * 3600)) FROM maxhanna.coin_value;", conn))
                {
                    object? r = await rawMinCmd.ExecuteScalarAsync();
                    if (r != null && r is not DBNull) rawMin = Convert.ToDateTime(r);
                }
                if (rawMin == null) return; // no data yet

                DateTime? rollupMin = null;
                await using (var rollupMinCmd = new MySqlCommand("SELECT MIN(ts_hour) FROM maxhanna.coin_value_1h;", conn))
                {
                    object? r = await rollupMinCmd.ExecuteScalarAsync();
                    if (r != null && r is not DBNull) rollupMin = Convert.ToDateTime(r);
                }

                // Build days between the oldest not-yet-built day and today,
                // newest first so recent graph ranges become fast immediately.
                // When a rollup already exists, go one day OLDER than its
                // oldest built day so each run actually progresses the backfill.
                DateTime startDate = rollupMin == null ? rawMin.Value.Date : rollupMin.Value.Date.AddDays(-1);
                if (startDate > target.Date) startDate = target.Date;

                DateTime startedAt = DateTime.UtcNow;
                int daysBuilt = 0;
                for (DateTime d = target.Date; d >= startDate && (DateTime.UtcNow - startedAt).TotalSeconds < 180; d = d.AddDays(-1))
                {
                    await CoinValueRollup.AggregateDayAsync(conn, d);
                    daysBuilt++;
                }

                if (daysBuilt > 0)
                {
                    _ = _log.Db($"Coin value rollup: aggregated {daysBuilt} day(s), now covered from {startDate:yyyy-MM-dd} UTC.", null, "SYSTEM", outputToConsole: true);
                }
            }
        }

        /// <summary>
        /// Aggregates raw exchange_rates rows into the exchange_rates_1h / _1d
        /// rollups so long-range fiat graph queries stay fast. Same newest-first
        /// backfill strategy as BuildCoinValueRollups, with its own time budget.
        /// </summary>
        private async Task BuildExchangeRateRollups()
        {
            using (var conn = new MySqlConnection(_connectionString))
            {
                await conn.OpenAsync();

                DateTime nowUtc = DateTime.UtcNow;
                DateTime target = new DateTime(nowUtc.Year, nowUtc.Month, nowUtc.Day, nowUtc.Hour, 0, 0, DateTimeKind.Utc); // last completed hour

                DateTime? rawMin = null;
                await using (var rawMinCmd = new MySqlCommand(
                    "SELECT MIN(FROM_UNIXTIME(FLOOR(UNIX_TIMESTAMP(`timestamp`) / 3600) * 3600)) FROM maxhanna.exchange_rates;", conn))
                {
                    object? r = await rawMinCmd.ExecuteScalarAsync();
                    if (r != null && r is not DBNull) rawMin = Convert.ToDateTime(r);
                }
                if (rawMin == null) return; // no data yet

                DateTime? rollupMin = null;
                await using (var rollupMinCmd = new MySqlCommand("SELECT MIN(ts_hour) FROM maxhanna.exchange_rates_1h;", conn))
                {
                    object? r = await rollupMinCmd.ExecuteScalarAsync();
                    if (r != null && r is not DBNull) rollupMin = Convert.ToDateTime(r);
                }

                // Newest-first so recent fiat graph ranges become fast first;
                // go one day OLDER than the oldest built day to keep progressing.
                DateTime startDate = rollupMin == null ? rawMin.Value.Date : rollupMin.Value.Date.AddDays(-1);
                if (startDate > target.Date) startDate = target.Date;

                DateTime startedAt = DateTime.UtcNow;
                int daysBuilt = 0;
                for (DateTime d = target.Date; d >= startDate && (DateTime.UtcNow - startedAt).TotalSeconds < 180; d = d.AddDays(-1))
                {
                    await CoinValueRollup.AggregateExchangeRateDayAsync(conn, d);
                    daysBuilt++;
                }

                if (daysBuilt > 0)
                {
                    _ = _log.Db($"Exchange rate rollup: aggregated {daysBuilt} day(s), now covered from {startDate:yyyy-MM-dd} UTC.", null, "SYSTEM", outputToConsole: true);
                }
            }
        }

        /// <summary>
        /// Culls fine-grained coin_value rows once they're no longer needed:
        /// anything older than a month is served from the pre-aggregated rollup
        /// tables, so the raw table can shrink back to just the recent window.
        /// Safety: only rows the rollup ALREADY preserves are deleted (timestamp
        /// >= the rollup's oldest hour), so no history is ever lost before the
        /// backfill has covered it. Batched so a big backlog doesn't hold one
        /// giant lock, capped per run and resumed on the next daily pass.
        /// </summary>
        private async Task DeleteOldCoinValueEntries()
        {
            using (var conn = new MySqlConnection(_connectionString))
            {
                await conn.OpenAsync();
                // The guard below depends on the rollup tables existing.

                const int batchSize = 5000;
                const int maxBatches = 400; // up to ~2M rows per daily run
                int totalDeleted = 0;
                for (int batch = 0; batch < maxBatches; batch++)
                {
                    var deleteSql = @"
						DELETE FROM coin_value
						WHERE `timestamp` < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 MONTH)
						  AND `timestamp` >= (
						      SELECT COALESCE(MIN(ts_hour), UTC_TIMESTAMP())
						      FROM maxhanna.coin_value_1h
						  )
						LIMIT 5000;";
                    using var deleteCmd = new MySqlCommand(deleteSql, conn);
                    deleteCmd.CommandTimeout = 300; // seconds
                    try
                    {
                        int n = await deleteCmd.ExecuteNonQueryAsync();
                        totalDeleted += n;
                        if (n < batchSize) break;
                    }
                    catch (Exception ex)
                    {
                        _ = _log.Db($"Failed to delete old coin value entries: {ex.Message}", null, "SYSTEM", true);
                        break;
                    }
                }
                if (totalDeleted > 0)
                {
                    _ = _log.Db($"Deleted {totalDeleted} old coin_value row(s) (fine-grained data older than 1 month, already preserved in the rollups).", null, "SYSTEM", outputToConsole: true);
                }
            }
        }
        private async Task DeleteOldNewsPins()
        {
            try
            {
                await using MySqlConnection conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                var deleteSql = @"DELETE FROM maxhanna.news_pins WHERE created_at < UTC_TIMESTAMP() - INTERVAL 10 DAY;";
                await using var deleteCmd = new MySqlCommand(deleteSql, conn);
                int affectedRows = await deleteCmd.ExecuteNonQueryAsync();
                if (affectedRows > 0)
                {
                    _ = _log.Db($"Deleted {affectedRows} old news pins (older than 10 days).", null, "SYSTEM", true);
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error occurred while deleting old news pins: " + ex.Message, null, "SYSTEM", true);
            }
        }
        private async Task DeleteOldCoinMarketCaps()
        {
            using (var conn = new MySqlConnection(_connectionString))
            {
                await conn.OpenAsync();
                var deleteSql = @"DELETE FROM maxhanna.coin_market_caps where recorded_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 5 YEAR);";
                using (var deleteCmd = new MySqlCommand(deleteSql, conn))
                {
                    deleteCmd.CommandTimeout = 300;
                    try
                    {
                        int rowsAffected = await deleteCmd.ExecuteNonQueryAsync();
                        _ = _log.Db($"Deleted {rowsAffected} old coin market capitals older than 5 years.");
                    }
                    catch (Exception ex)
                    {
                        _ = _log.Db($"Failed to delete old coin market caps: {ex.Message}", null, "SYSTEM", true);
                    }
                }
            }
        }
        private async Task DeleteExecutedWeaverCommands()
        {
            try
            {
                await using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();
                // Keep recently executed commands (last 24h) so the weaver UI can show
                // a command history; only purge older ones to keep the table bounded.
                const string deleteSql = @"DELETE FROM weaver_remote_command WHERE status IN ('executed','cancelled') AND created_at < UTC_TIMESTAMP() - INTERVAL 1 DAY;";
                await using var cmd = new MySqlCommand(deleteSql, conn);
                int rowsAffected = await cmd.ExecuteNonQueryAsync();
                if (rowsAffected > 0)
                {
                    _ = _log.Db($"Deleted {rowsAffected} executed weaver remote commands.");
                }

                // Purge pending commands the agent never picked up (e.g. offline for a
                // long stretch) so they can't accumulate forever.
                const string staleSql = @"DELETE FROM weaver_remote_command WHERE status = 'pending' AND created_at < UTC_TIMESTAMP() - INTERVAL 7 DAY;";
                await using var staleCmd = new MySqlCommand(staleSql, conn);
                int staleRows = await staleCmd.ExecuteNonQueryAsync();
                if (staleRows > 0)
                {
                    _ = _log.Db($"Deleted {staleRows} stale pending weaver remote commands.");
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db($"Failed to delete executed weaver remote commands: {ex.Message}", null, "SYSTEM", true);
            }
        }
        /// <summary>
        /// Daily maintenance:
        ///  - Phase A: delete rows older than 6 months in small batches.
        ///  - Phase B: thin ONE month only (the month that is now two months ago),
        ///             keeping 1 row per (pair, hour) in that slice; delete the rest.
        /// </summary>
        private async Task DeleteOldTradeVolumesSixMonths(CancellationToken ct = default)
        {
            try
            {
                ct.ThrowIfCancellationRequested();
                // Compute the month slice that is guaranteed to be > 1 month old:
                // [ startOfMonth(now - 2 months), startOfMonth(now - 1 month) )
                var nowUtc = DateTime.UtcNow;
                var twoMonthsAgo = nowUtc.AddMonths(-2);
                var sliceStart = new DateTime(twoMonthsAgo.Year, twoMonthsAgo.Month, 1, 0, 0, 0, DateTimeKind.Utc);
                var sliceEnd = sliceStart.AddMonths(1); // exclusive
                const int batchSize = 5000; // tune: 1000–5000 (lower if you still see timeouts)
                await using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync(ct);
                // -------------------- Phase A: outright delete > 6 months (no window fn) --------------------
                while (true)
                {
                    if (ct.IsCancellationRequested) break;
                    var deleteOlderThanSix = @"
                    DELETE FROM trade_market_volumes
                    WHERE id IN (
                        SELECT id FROM (
                            SELECT t.id
                            FROM trade_market_volumes t
                            WHERE t.timestamp < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 6 MONTH)
                            ORDER BY t.timestamp, t.id
                            LIMIT @lim
                        ) s
                    );";
                    await using var cmdA = new MySqlCommand(deleteOlderThanSix, conn) { CommandTimeout = 120 };
                    cmdA.Parameters.AddWithValue("@lim", batchSize);
                    var affectedA = 0;
                    try
                    {
                        affectedA = await cmdA.ExecuteNonQueryAsync(ct);
                    }
                    catch (OperationCanceledException) { throw; }
                    catch (Exception ex)
                    {
                        // Log and break to avoid tight failing loop
                        await _log.Db($"Phase A query failed: {ex.Message}", null, "SYSTEM", true);
                        break;
                    }
                    if (affectedA > 0)
                    {
                        await _log.Db($"Phase A: deleted {affectedA} rows > 6 months.", null, "SYSTEM", true);
                        continue;
                    }
                    break;
                }
                var dupCheckSql = @"
                    SELECT EXISTS (
                        SELECT 1
                        FROM trade_market_volumes
                        WHERE timestamp >= @sliceStart AND timestamp < @sliceEnd
                          AND timestamp <  DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 MONTH)
                          AND timestamp >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 6 MONTH)
                        GROUP BY pair, FLOOR(UNIX_TIMESTAMP(timestamp) / 3600)
                        HAVING COUNT(*) > 1
                        LIMIT 1
                    ) AS has_duplicates;";
                await using var dupCmd = new MySqlCommand(dupCheckSql, conn) { CommandTimeout = 60 };
                dupCmd.Parameters.AddWithValue("@sliceStart", sliceStart);
                dupCmd.Parameters.AddWithValue("@sliceEnd", sliceEnd);
                var hasDups = false;
                try
                {
                    var result = await dupCmd.ExecuteScalarAsync(ct);
                    hasDups = result is not DBNull and not null && Convert.ToInt32(result) == 1;
                }
                catch (OperationCanceledException) { throw; }
                catch (Exception ex)
                {
                    await _log.Db($"Phase B pre-check failed ({sliceStart:yyyy-MM}): {ex.Message}", null, "SYSTEM", true);
                }
                if (!hasDups)
                {
                    await _log.Db($"Phase B ({sliceStart:yyyy-MM}): already thinned, skipping.", null, "SYSTEM", true);
                }
                else
                {
                    while (true)
                    {
                        if (ct.IsCancellationRequested) break;
                        var thinOneMonth = @"
                    DELETE FROM trade_market_volumes
                    WHERE id IN (
                        SELECT id
                        FROM (
                            SELECT t.id
                            FROM trade_market_volumes AS t
                            LEFT JOIN (
                                SELECT id
                                FROM (
                                    SELECT
                                        id,
                                        ROW_NUMBER() OVER (
                                            PARTITION BY pair, FLOOR(UNIX_TIMESTAMP(timestamp) / 3600)
                                            ORDER BY timestamp ASC, id ASC
                                        ) AS rn
                                    FROM trade_market_volumes
                                    WHERE timestamp >= @sliceStart
                                        AND timestamp <  @sliceEnd
                                        -- Only consider candidates that are in the 1–6 month band
                                        AND timestamp <  DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 MONTH)
                                        AND timestamp >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 6 MONTH)
                                ) ranked
                                WHERE ranked.rn = 1
                            ) keep ON keep.id = t.id
                            WHERE
                                t.timestamp >= @sliceStart AND t.timestamp < @sliceEnd
                                AND t.timestamp <  DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 MONTH)
                                AND t.timestamp >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 6 MONTH)
                                AND keep.id IS NULL            -- delete only non-keepers
                            ORDER BY t.timestamp, t.id
                            LIMIT @lim
                        ) ids
                    );";
                        await using var cmdB = new MySqlCommand(thinOneMonth, conn) { CommandTimeout = 180 };
                        cmdB.Parameters.AddWithValue("@sliceStart", sliceStart);
                        cmdB.Parameters.AddWithValue("@sliceEnd", sliceEnd);
                        cmdB.Parameters.AddWithValue("@lim", batchSize);
                        var affectedB = 0;
                        try
                        {
                            affectedB = await cmdB.ExecuteNonQueryAsync(ct);
                        }
                        catch (OperationCanceledException) { throw; }
                        catch (Exception ex)
                        {
                            await _log.Db($"Phase B query failed ({sliceStart:yyyy-MM}): {ex.Message}", null, "SYSTEM", true);
                            break;
                        }
                        if (affectedB > 0)
                        {
                            await _log.Db($"Phase B ({sliceStart:yyyy-MM}): thinned {affectedB} rows (kept 1 per hour per pair).",
                                null, "SYSTEM", true);
                            continue; // repeat for the same month until 0 rows deleted
                        }
                        break;
                    }
                } // end else (Phase B)
            }
            catch (OperationCanceledException)
            {
                _ = _log.Db("DeleteOldTradeVolumesSixMonths cancelled.", null, "SYSTEM", true);
            }
            catch (Exception ex)
            {
                _ = _log.Db("DeleteOldTradeVolumesSixMonths failure: " + ex.Message, null, "SYSTEM", true);
            }
        }
        private async Task<Dictionary<string, List<CalendarEntry>>> SendCalendarNotifications()
        {
            Console.WriteLine("Sending Calendar Notifications...");
            var usersWithEvents = new Dictionary<string, List<CalendarEntry>>();
            var now = DateTime.UtcNow;
            await using var conn = new MySqlConnection(_connectionString);
            await conn.OpenAsync();

            var sql = @"
        SELECT u.user_id, ce.type, ce.date, ce.note, ce.reminder, u.timezone
        FROM user_settings u
        INNER JOIN calendar ce ON u.user_id = ce.ownership
        WHERE u.calendar_notifications_enabled = 1
        UNION
        SELECT u.user_id, 'Birthday', ua.birthday, ua.description, NULL, u.timezone
        FROM user_settings u
        INNER JOIN user_about ua ON ua.user_id = u.user_id
        WHERE u.calendar_notifications_enabled = 1 AND ua.birthday IS NOT NULL";
            var eventsByUser = new Dictionary<int, List<(string Type, DateTime Date, string Note, int? Reminder)>>();
            var userTimezones = new Dictionary<int, string>();
            await using (var cmd = new MySqlCommand(sql, conn))
            await using (var reader = await cmd.ExecuteReaderAsync())
            {
                while (await reader.ReadAsync())
                {
                    var userId = reader.GetInt32("user_id");
                    var type = reader.IsDBNull(reader.GetOrdinal("type")) ? "Event" : reader.GetString("type");
                    var date = reader.GetDateTime("date");
                    var note = reader.IsDBNull(reader.GetOrdinal("note")) ? "" : reader.GetString("note");
                    var reminder = reader.IsDBNull(reader.GetOrdinal("reminder")) ? (int?)null : reader.GetInt32("reminder");
                    if (!reader.IsDBNull(reader.GetOrdinal("timezone")))
                    {
                        userTimezones[userId] = reader.GetString("timezone");
                    }
                    if (!eventsByUser.TryGetValue(userId, out var list))
                    {
                        eventsByUser[userId] = list = new List<(string, DateTime, string, int?)>();
                    }
                    list.Add((type, date, note, reminder));
                }
            }
            var firebaseService = new FirebaseNotificationService(_log, _config);
            foreach (var kvp in eventsByUser)
            {
                var userId = kvp.Key;
                var tz = ResolveTimeZone(userTimezones.TryGetValue(userId, out var tzId) ? tzId : null);
                var nowLocal = TimeZoneInfo.ConvertTimeFromUtc(now, tz);
                var pending = new List<CalendarEntry>();
                foreach (var (type, date, note, reminder) in kvp.Value)
                {
                    // The stored date is a UTC wall-clock instant. Anchor it to
                    // the user's local wall clock so recurring events keep the
                    // same local time (DST-safe) and the lead window is computed
                    // in the user's timezone rather than the server's.
                    var localTemplate = TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(date, DateTimeKind.Utc), tz);
                    var occLocal = NextOccurrenceAfter(nowLocal, type, localTemplate);
                    if (occLocal == null || occLocal <= nowLocal) continue;
                    var occUtc = TimeZoneInfo.ConvertTimeToUtc(occLocal.Value, tz);
                    // Per-event lead time: notify `reminder` minutes before the
                    // event (default 60 minutes when unset, preserving the old
                    // fixed 1-hour window). `reminder = 0` means "never notify
                    // for this event" (per-event opt-out), so it is skipped
                    // entirely here rather than firing at the event time.
                    // Fire only once the lead window opens.
                    if (reminder == 0) continue;
                    var lead = reminder ?? 60;
                    if (now < occUtc.AddMinutes(-lead)) continue;
                    pending.Add(new CalendarEntry(1, type, note, occUtc, userId.ToString(), lead));
                }
                // Per-occurrence dedupe: skip occurrences already notified (keyed
                // on user_id + calendar_date), so one event's notification never
                // suppresses a different event with its own lead window.
                var notifiedOccurrences = new HashSet<string>();
                await using (var dedupeCmd = new MySqlCommand(
                    "SELECT calendar_date FROM calendar_notifications_sent WHERE user_id = @uid AND notification_sent > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 DAY)", conn))
                {
                    dedupeCmd.Parameters.AddWithValue("@uid", userId);
                    await using var dedupeRdr = await dedupeCmd.ExecuteReaderAsync();
                    while (await dedupeRdr.ReadAsync())
                    {
                        if (dedupeRdr.IsDBNull(0)) continue;
                        notifiedOccurrences.Add(dedupeRdr.GetDateTime(0).ToString("yyyy-MM-dd HH:mm:ss"));
                    }
                }
                var upcoming = pending
                    .Where(e => e.Date.HasValue && !notifiedOccurrences.Contains(e.Date.Value.ToString("yyyy-MM-dd HH:mm:ss")))
                    .ToList();
                if (upcoming.Count == 0) continue;
                var eventList = string.Join(", ", upcoming.Select(e => $"{e.Type} {e.Note} at {FormatLocal(e.Date!.Value, tz)}"));
                var message = $"Upcoming events: {eventList}";
                // A reminder push belongs to the calendar page.
                await firebaseService.SendFirebaseNotification(userId, message, $"{FirebaseNotificationService.SiteUrl}/Calendar");
                await using var conn2 = new MySqlConnection(_connectionString);
                await conn2.OpenAsync();
                const string insertNotificationSql = @"INSERT INTO maxhanna.calendar_notifications_sent (user_id, calendar_text, calendar_date, notification_sent) VALUES (@userId, @calendarText, @calendarDate, UTC_TIMESTAMP())";
                foreach (var e in upcoming)
                {
                    await using var insertCmd = new MySqlCommand(insertNotificationSql, conn2);
                    insertCmd.Parameters.AddWithValue("@userId", userId);
                    insertCmd.Parameters.AddWithValue("@calendarText", message);
                    insertCmd.Parameters.AddWithValue("@calendarDate", e.Date);
                    await insertCmd.ExecuteNonQueryAsync();
                }
                usersWithEvents[userId.ToString()] = upcoming;
            }
            return usersWithEvents;
        }
        /// Resolves a stored IANA timezone id to a TimeZoneInfo, falling back
        /// to UTC when unset or invalid (legacy behaviour: stored dates were
        /// treated as UTC wall-clock).
        private static TimeZoneInfo ResolveTimeZone(string? id)
        {
            if (string.IsNullOrWhiteSpace(id)) return TimeZoneInfo.Utc;
            try { return TimeZoneInfo.FindSystemTimeZoneById(id); }
            catch { return TimeZoneInfo.Utc; }
        }
        /// Formats a UTC instant in the user's timezone for notification text,
        /// e.g. "2026-08-06 14:30 (UTC+2)".
        private static string FormatLocal(DateTime utc, TimeZoneInfo tz)
        {
            var local = TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), tz);
            var offset = tz.GetUtcOffset(local);
            var sign = offset >= TimeSpan.Zero ? "+" : "-";
            return $"{local:yyyy-MM-dd HH:mm} (UTC{sign}{Math.Abs(offset.Hours):00}:{Math.Abs(offset.Minutes):00})";
        }
        /// <summary>
        /// Projects the next real occurrence of a calendar event on/after
        /// <paramref name="now"/>, applying the same recurrence rules the
        /// calendar UI uses (calendar.component: same-date, weekly weekday,
        /// biweekly weekday + even weeks, monthly/bimonthly day-of-month with
        /// last-day fallback, annual family month+day, daily). One-off events
        /// only match when their stored date is still in the future.
        /// </summary>
        private static DateTime? NextOccurrenceAfter(DateTime now, string type, DateTime template)
        {
            var t = type.ToLowerInvariant();
            var time = template.TimeOfDay;
            // A template dated in the future is itself the next occurrence; this
            // also keeps the biweekly week-diff below free of negative
            // remainders (C# % can be negative).
            if (template > now) return template;
            if (t == "daily")
            {
                var todayAtTime = now.Date.Add(time);
                return todayAtTime > now ? todayAtTime : todayAtTime.AddDays(1);
            }
            if (t == "weekly" || t == "biweekly")
            {
                var daysUntil = ((int)template.DayOfWeek - (int)now.DayOfWeek + 7) % 7;
                var candidate = now.Date.AddDays(daysUntil).Add(time);
                while (candidate <= now) candidate = candidate.AddDays(7);
                if (t == "biweekly")
                {
                    // Even number of weeks between the template and the candidate.
                    var diffWeeks = (int)Math.Floor((candidate.Date - template.Date).TotalDays / 7.0);
                    if (diffWeeks % 2 != 0) candidate = candidate.AddDays(7);
                }
                return candidate;
            }
            if (t == "monthly" || t == "bimonthly")
            {
                // Reuse the digest helpers: same day-of-month (with last-day
                // fallback) plus even-month parity for bimonthly, matching the
                // CalendarController's MOD(TIMESTAMPDIFF(MONTH,...),2)=0 rule.
                var step = t == "monthly" ? 1 : 2;
                var baseDate = NextSameDayOfMonth(template, now.Date, step);
                var candidate = baseDate.Add(time);
                if (candidate > now) return candidate;
                return NextSameDayOfMonth(template, baseDate.AddMonths(step), step).Add(time);
            }
            if (t == "annually" || t == "birthday" || t == "milestone" ||
                t == "newyears" || t == "anniversary" || t == "christmas")
            {
                var baseDate = NextSameMonthDay(template, now.Date);
                var candidate = baseDate.Add(time);
                return candidate > now ? candidate : candidate.AddYears(1);
            }
            // One-off event: only fire when its stored date is still ahead.
            return template >= now ? template : (DateTime?)null;
        }
        /// <summary>
        /// Fetches ONE candidate filename from SQL, cleans it with FileNameCleaner,
        /// and updates given_file_name (no AI). Uses a light heuristic to select
        /// “sluggy” names with separators and/or long numeric tails.
        /// </summary>
        private async Task CleanOneSluggyFileNameAsync(CancellationToken ct = default)
        {
            if (!await _fileCleanLock.WaitAsync(0, ct))
                return; // skip if already running
            try
            {
                await using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync(ct);
                const string selectSql = @" 
          SELECT id, file_name, folder_path, file_type
          FROM file_uploads 
          WHERE id >= FLOOR(RAND() * (SELECT MAX(id) FROM file_uploads))
            AND folder_path = @MemeDirectory
            AND given_file_name IS NULL
            -- looks sluggy (has dashes or underscores)
            AND (file_name LIKE '%-%' OR file_name LIKE '%_%')
            -- EXCLUDE files whose stem is ONLY digits (e.g., 1000020274.webp)
            AND file_name NOT REGEXP '^[0-9]+\.[A-Za-z0-9]+$' 
            -- EXCLUDE prefixes: RDT_ and FB_IMG_
            AND file_name NOT REGEXP '^(IMG_|PXL_|VID_|DSC_)'
            AND file_name NOT LIKE 'RDT\_%' ESCAPE '\\'
            AND file_name NOT LIKE 'FB\_IMG\_%' ESCAPE '\\'
            AND (
              file_name REGEXP '[0-9]{5,}\.[A-Za-z0-9]+$'     -- long numeric before extension
              OR file_name REGEXP '.*[0-9]{5,}$'              -- long numeric tail without extension
              OR file_name REGEXP '.*(-|_).*(-|_).*(-|_).*'   -- several separators imply slug
              OR file_name REGEXP '(-|_)[0-9]{5,}(\.[A-Za-z0-9]+)?$' -- hyphen/underscore followed by long number (with optional extension)
              OR file_name REGEXP '(-.*){5,}' -- filenames containing 5 or more hyphens (treat as slug-heavy)
            )
          ORDER BY id
          LIMIT 1;";
                int? id = null;
                string? fileName = null;
                string? folderPath = null;
                string? fileType = null;
                MySqlCommand? cmd = new MySqlCommand(selectSql, conn);
                cmd.Parameters.AddWithValue("@MemeDirectory", _memeDirectory);
                await using (var reader = await cmd.ExecuteReaderAsync(ct))
                {
                    if (await reader.ReadAsync(ct))
                    {
                        id = reader.GetInt32("id");
                        fileName = reader.GetString("file_name");
                        folderPath = reader.GetString("folder_path");
                        fileType = reader.GetString("file_type");
                    }
                }
                if (id is null || string.IsNullOrWhiteSpace(fileName))
                {
                    await _log.Db("FileNameCleanup: no candidate found.", null, "SYSTEM", outputToConsole: true);
                    return;
                }
                // Clean to human-readable (stem only)
                var human = FileNameCleaner.CleanHumanFileName(fileName);
                // Enforce filesystem-safe characters/length (same logic you used in AiController)
                human = SanitizeFileNameSafe(human, fileType ?? "");
                if (string.IsNullOrWhiteSpace(human))
                {
                    await _log.Db($"FileNameCleanup: empty result after cleaning id={id}, name='{fileName}'. Skipping.", id, "SYSTEM", outputToConsole: true);
                    return;
                }
                // If the cleaned stem equals the original stem, skip writing
                var originalStem = Path.GetFileNameWithoutExtension(fileName) ?? "";
                if (human.Equals(originalStem, StringComparison.Ordinal))
                {
                    await _log.Db($"FileNameCleanup: cleaned stem equals original for id={id}. Skipping.", id, "SYSTEM", true);
                    return;
                }
                const string updateSql = @"
            UPDATE file_uploads
            SET given_file_name = @newName,
                last_updated = UTC_TIMESTAMP(),
                last_updated_by_user_id = @uid
            WHERE id = @id;";
                await using (var up = new MySqlCommand(updateSql, conn))
                {
                    up.Parameters.AddWithValue("@newName", human);
                    up.Parameters.AddWithValue("@uid", 314); // audit user id
                    up.Parameters.AddWithValue("@id", id.Value);
                    var rows = await up.ExecuteNonQueryAsync(ct);
                    if (rows > 0)
                    {
                        await _log.Db($"FileNameCleanup: id={id} '{fileName}' → '{human}'", id, "SYSTEM", outputToConsole: true);
                        await _aiController.UpdateSitemapEntry(fileId: id.Value, fileName: human, description: human);
                    }
                    else
                    {
                        await _log.Db($"FileNameCleanup: update affected 0 rows for id={id}.", id, "SYSTEM", true);
                    }
                }
            }
            catch (Exception ex)
            {
                await _log.Db($"FileNameCleanup error: {ex.Message}", null, "SYSTEM", true);
            }
            finally
            {
                try { _fileCleanLock.Release(); } catch { }
            }
        }
        private static string SanitizeFileNameSafe(string name, string extension)
        {
            if (string.IsNullOrWhiteSpace(name))
                name = "media-file";
            var invalidChars = Path.GetInvalidFileNameChars();
            var sanitized = new string(name.Where(c => !invalidChars.Contains(c)).ToArray());
            int maxLength = 240 - (extension?.Length ?? 0);
            if (sanitized.Length > maxLength)
                sanitized = sanitized.Substring(0, maxLength);
            sanitized = sanitized.TrimEnd('.', '-', ' ');
            return sanitized;
        }
    }
}