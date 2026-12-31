using System.Text;
using MySqlConnector;

namespace maxhanna.Server.Services
{
  /// <summary>
  /// Enriches ROM files with IGDB metadata. Designed to be registered as a singleton
  /// and called from one or more background timers. A SemaphoreSlim(1,1) guarantees
  /// only one enrichment run is active at a time — overlapping callers return immediately.
  /// </summary>
  public class RomEnrichmentService
  {
    private readonly string _connectionString;
    private readonly string _romFolder = "E:/Dev/maxhanna/maxhanna.client/src/assets/Uploads/Roms/";
    private readonly HttpClient _httpClient;
    private readonly string _gameArtworkFolder;
    // Relative on purpose: the artwork is served from the same host as the site,
    // and the site runs on bughosted.com. An absolute https://bughosted.com/
    // URL makes every client request cross-origin, which the browser blocks (the
    // static file carries no Access-Control-Allow-Origin header).
    private const string GameArtworkUrlRoot = "/assets/Uploads/GameArtwork/";
    private readonly IConfiguration _config;
    private readonly Log _log;
    private static readonly SemaphoreSlim _runLock = new SemaphoreSlim(1, 1);

    // IGDB: 4 req/sec and 8 open requests max. Keep it sequential with a small delay.
    private const int BatchSize = 25;
    private const int PerRequestDelayMs = 300;

    // --- Phase 1: files in file_uploads that have NO enrichment row yet (highest priority) ---
    private const string PickNewRomsSql = @"
  SELECT fu.id, fu.user_id, fu.file_name, fu.given_file_name
  FROM maxhanna.file_uploads fu
LEFT JOIN maxhanna.rom_igdb_enrichment r ON r.file_id = fu.id
WHERE fu.is_folder = 0
AND fu.file_name IS NOT NULL
AND (
      fu.folder_path = @FolderPath
   OR fu.folder_path = REPLACE(@FolderPath, '\\', '/')
   OR fu.folder_path LIKE CONCAT(REPLACE(@FolderPath, '\\', '/'), '/%')
)
AND r.file_id IS NULL
ORDER BY fu.id
LIMIT @lim;";

    // --- Phase 2: rows that already have enrichment but need a redo ---
    //   a) reset_votes > 0  (user requested re-enrichment)
    //   b) status = 'ERROR' (previous attempt failed, so nothing was cached)
    // Cached metadata is never refreshed just because it is old: IGDB is only
    // contacted for a new ROM or an explicit reset.
    // Delete the old enrichment row so the upsert creates a fresh one.
    private const string PickRedoRomsSql = @"
  SELECT r.file_id, fu.user_id, fu.file_name, fu.given_file_name
FROM maxhanna.rom_igdb_enrichment r
JOIN maxhanna.file_uploads fu ON fu.id = r.file_id
WHERE (
  r.reset_votes > 0
  OR r.status = 'ERROR'
)
ORDER BY
r.reset_votes DESC,
CASE WHEN r.status = 'ERROR' THEN 0 ELSE 1 END,
r.fetched_at ASC
LIMIT @lim;";

    private const string ArtworkFileInsertSql = @"
INSERT IGNORE INTO maxhanna.file_uploads
(user_id, file_name, upload_date, folder_path, is_public, is_folder, file_size, last_updated, last_updated_by_user_id)
VALUES
(@user_id, @file_name, UTC_TIMESTAMP(), @folder_path, 1, 0, @file_size, UTC_TIMESTAMP(), @user_id);";

    private const string UpsertEnrichmentSql = @"
INSERT INTO maxhanna.rom_igdb_enrichment (
file_id, rom_file_name, rom_title_guess,
igdb_game_id, igdb_name, match_score,
status, error,
summary, first_release_date, total_rating, total_rating_count,
platforms_json, genres_json,
cover_url, screenshots_json, artworks_json, videos_json,
reset_votes, raw_json, updated_at, fetched_at
)
VALUES (
@file_id, @rom_file_name, @rom_title_guess,
@igdb_game_id, @igdb_name, @match_score,
@status, @error,
@summary, @first_release_date, @total_rating, @total_rating_count,
@platforms_json, @genres_json,
@cover_url, @screenshots_json, @artworks_json, @videos_json,
@reset_votes, @raw_json, UTC_TIMESTAMP(), UTC_TIMESTAMP()
)
ON DUPLICATE KEY UPDATE
rom_file_name      = VALUES(rom_file_name),
rom_title_guess    = VALUES(rom_title_guess),
igdb_game_id       = VALUES(igdb_game_id),
igdb_name          = VALUES(igdb_name),
match_score        = VALUES(match_score),
status             = VALUES(status),
error              = VALUES(error),
summary            = VALUES(summary),
first_release_date = VALUES(first_release_date),
total_rating       = VALUES(total_rating),
total_rating_count = VALUES(total_rating_count),
platforms_json     = VALUES(platforms_json),
genres_json        = VALUES(genres_json),
cover_url          = VALUES(cover_url),
screenshots_json   = VALUES(screenshots_json),
artworks_json      = VALUES(artworks_json),
videos_json        = VALUES(videos_json),
reset_votes        = VALUES(reset_votes),
raw_json           = VALUES(raw_json),
fetched_at         = VALUES(fetched_at),
updated_at         = UTC_TIMESTAMP();";

    public RomEnrichmentService(IConfiguration config, Log log)
    {
      _config = config;
      _connectionString = config.GetValue<string>("ConnectionStrings:maxhanna")!;
      _httpClient = new HttpClient();
      _httpClient.DefaultRequestHeaders.UserAgent.ParseAdd("BugHosted/1.0 artwork cache");
      _log = log;
      // Keep the existing ROM storage convention, but derive the artwork folder
      // beside it so the files are served by the same static assets mapping.
      _gameArtworkFolder = Path.GetFullPath(Path.Combine(_romFolder, "..", "GameArtwork"));
    }

    /// <summary>
    /// Run one enrichment pass. If a previous run is still in progress the call
    /// returns immediately (no queuing, no overlap).
    /// </summary>
    public async Task RunAsync(CancellationToken ct = default)
    {
      if (!await _runLock.WaitAsync(0, ct))
      {
        await _log.Db("IGDB enrichment already running — skipping overlapping call.", null, "IGDB", outputToConsole: true);
        return;
      }

      try
      {
        await EnrichRomsFromIgdb(ct);
      }
      catch(Exception ex)
      {
        await _log.Db($"IGDB enrichment failed: {ex.Message}", null, "IGDB", outputToConsole: true);
      }
      finally
      {
        _runLock.Release();
      }
    }

    

    // =====================================================================
    //  One enrichment pass: pick a batch of ROMs, match each against IGDB and
    //  upsert the metadata. The parsing, scoring and IGDB helpers it calls live
    //  below this method.
    // =====================================================================
    private async Task EnrichRomsFromIgdb(CancellationToken ct = default)
    {
      _ = _log.Db("Starting IGDB enrichment pass...", null, "IGDB", outputToConsole: true);

      // Normalize root folder to forward slashes to avoid backslash LIKE headaches.
      var romRoot = (_romFolder ?? "").Replace('\\', '/');
 
      int flaggedFiles;
      int enrichedFiles;
      int romFiles;
      await using (var gateConn = new MySqlConnection(_connectionString))
      {
        await gateConn.OpenAsync(ct);

        await using (var cmd = new MySqlCommand(
          "SELECT COUNT(*) FROM maxhanna.rom_igdb_enrichment WHERE COALESCE(reset_votes, 0) > 0;", gateConn))
          flaggedFiles = Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)); 

        await using (var cmd = new MySqlCommand(
          "SELECT COUNT(*) FROM maxhanna.rom_igdb_enrichment;", gateConn))
          enrichedFiles = Convert.ToInt32(await cmd.ExecuteScalarAsync(ct));

        await using (var cmd = new MySqlCommand(
          "SELECT COUNT(*) FROM maxhanna.file_uploads WHERE folder_path = @FolderPath;", gateConn))
        {
          cmd.Parameters.AddWithValue("@FolderPath", romRoot);
          romFiles = Convert.ToInt32(await cmd.ExecuteScalarAsync(ct));
        }

        if (enrichedFiles == romFiles && flaggedFiles == 0)
        {
         
          await _log.Db(
            $"IGDB enrichment skipped: {enrichedFiles} enrichment row(s) already match the {romFiles} file(s) in the ROM folder and no metadata reset votes occured.",
            null, "IGDB", outputToConsole: true); 
          return;
        }
      }

      // ---- start of method logic ----
      var clientId = _config.GetValue<string>("IGDB:ClientId");
      var clientSecret = _config.GetValue<string>("IGDB:ClientSecret");
      if (string.IsNullOrWhiteSpace(clientId) || string.IsNullOrWhiteSpace(clientSecret))
      {
        await _log.Db("IGDB credentials missing in config (IGDB:ClientId / IGDB:ClientSecret).", null, "IGDB", true);
        return;
      }

      var token = await GetTwitchAppAccessTokenAsync(clientId!, clientSecret!, ct);

      int totalProcessed = 0;

      var roms = new List<(int id, int userId, string fileName, string? givenFileName)>();

      // Open a fresh connection to get one batch.
      await using (var conn = new MySqlConnection(_connectionString))
      {
        await conn.OpenAsync(ct);

        // Phase 1 — unenriched files (up to BatchSize)
        await using (var cmd = new MySqlCommand(PickNewRomsSql, conn))
        {
          cmd.Parameters.AddWithValue("@FolderPath", romRoot);
          cmd.Parameters.AddWithValue("@lim", BatchSize);
          await using var r = await cmd.ExecuteReaderAsync(ct);
          while (await r.ReadAsync(ct))
          {
            var id = r.GetInt32("id");
            var fn = r.IsDBNull(r.GetOrdinal("file_name")) ? string.Empty : r.GetString("file_name");
            var given = r.IsDBNull(r.GetOrdinal("given_file_name")) ? null : r.GetString("given_file_name");
            var userId = r.IsDBNull(r.GetOrdinal("user_id")) ? 0 : r.GetInt32("user_id");
            roms.Add((id, userId, fn, given));
          }
        }

        if (roms.Count == 0)
        {
          // Phase 2 — redo errored / reset-voted / stale (up to BatchSize)
          await using (var cmd2 = new MySqlCommand(PickRedoRomsSql, conn))
          {
            cmd2.Parameters.AddWithValue("@lim", BatchSize);
            await using var rr = await cmd2.ExecuteReaderAsync(ct);
            while (await rr.ReadAsync(ct))
            {
              var id = rr.GetInt32("file_id");
              var fn = rr.IsDBNull(rr.GetOrdinal("file_name")) ? string.Empty : rr.GetString("file_name");
              var given = rr.IsDBNull(rr.GetOrdinal("given_file_name")) ? null : rr.GetString("given_file_name");
              var userId = rr.IsDBNull(rr.GetOrdinal("user_id")) ? 0 : rr.GetInt32("user_id");
              roms.Add((id, userId, fn, given));
            }
          }

          if (roms.Count > 0)
          {
            // Delete old enrichment rows so they get a fresh upsert
            var idsCsv = string.Join(',', roms.Select(x => x.id));
            await using (var del = new MySqlCommand(
              $"DELETE FROM maxhanna.rom_igdb_enrichment WHERE file_id IN ({idsCsv});", conn))
              await del.ExecuteNonQueryAsync(ct);
          }
        }
      } // connection returned to pool

      foreach (var (fileId, userId, romFileName, romGivenFileName) in roms)
      {
        ct.ThrowIfCancellationRequested();
        // Prefer tags extracted from given file name if present, otherwise from stored file name
        var tags = ExtractTags(romGivenFileName ?? romFileName);

        var titleGuess = CleanTitle(romFileName);
        string? givenTitleGuess = string.IsNullOrWhiteSpace(romGivenFileName) ? null : CleanTitle(romGivenFileName!);
        _ = _log.Db($"Cleaning title from filename: {romFileName} to {titleGuess}{(givenTitleGuess != null ? ('/' + givenTitleGuess) : "")}", null, "IGDB", outputToConsole: true);

        // Prioritize given file name for IGDB search; fall back to stored file name.
        var primaryTitle = givenTitleGuess ?? titleGuess;
        var secondaryTitle = givenTitleGuess != null
          && !string.Equals(givenTitleGuess, titleGuess, StringComparison.OrdinalIgnoreCase)
          ? titleGuess : null;

        // Open a short-lived connection for each file's upsert so we don't hold a
        // connection across the IGDB HTTP round-trips.
        try
        {
          var (arr, respJson, excludedVersions, usedSearch) = await QueryIgdbWithFallbackAsync(token, clientId, primaryTitle, ct);

          if (!string.IsNullOrWhiteSpace(secondaryTitle))
          {
            try
            {
              var (arr2, respJson2, excluded2, usedSearch2) = await QueryIgdbWithFallbackAsync(token, clientId, secondaryTitle, ct);
              // merge arr2 into arr, avoiding duplicate game ids
              var ids = new HashSet<int>(arr.OfType<Newtonsoft.Json.Linq.JObject>().Select(o => o.Value<int>("id")));
              foreach (var tok in arr2.OfType<Newtonsoft.Json.Linq.JObject>())
              {
                var id = tok.Value<int>("id");
                if (!ids.Contains(id))
                {
                  arr.Add(tok);
                  ids.Add(id);
                }
              }
              // concatenate raw JSON for debugging/storage
              respJson = respJson == "[]" ? respJson2 : (respJson + "\n" + respJson2);
              excludedVersions = excludedVersions && excluded2;
            }
            catch (Exception ex)
            {
              _ = _log.Db($"IGDB query for secondary title failed: {ex.Message}", null, "IGDB", outputToConsole: true);
            }
          }

          if (arr.Count == 0)
          {
            await using (var upsertConn = new MySqlConnection(_connectionString))
            {
              await upsertConn.OpenAsync(ct);
              await UpsertEnrichmentAsync(
                upsertConn, fileId, romFileName, primaryTitle,
                null, null, 0, "NOT_FOUND", $"No results for '{primaryTitle}'{(secondaryTitle != null ? $" or '{secondaryTitle}'" : "")} (tried variants).",
                null, null, null, null,
                null, null,
                null, null, null, null,
                0, respJson, ct
              );
            }
            continue;
          }

          var fileExt = Path.GetExtension(romFileName)?.TrimStart('.')?.ToLowerInvariant() ?? string.Empty;
          var platformIds = InferPlatformIds(fileExt, tags);
          var platformWhere = (platformIds != null && platformIds.Length > 0)
            ? $" & platforms = ({string.Join(",", platformIds)})"
            : "";

          // If the initial results are empty we'd do more focused queries, but we already have some candidates.
          var platformKws = InferPlatformKeywords(fileExt, tags);

          var candidates = arr.OfType<Newtonsoft.Json.Linq.JObject>().ToList();

          // Prefer platform matches if we can infer platform AND any candidate matches.
          List<Newtonsoft.Json.Linq.JObject> preferred = candidates;
          bool anyPlatformMatch = false;

          if (platformKws != null && platformKws.Length > 0)
          {
            var matching = candidates.Where(c => CandidateMatchesPlatform(c, platformKws)).ToList();
            if (matching.Count > 0)
            {
              preferred = matching;
              anyPlatformMatch = true;
            }
          }

          var best = preferred
            .OrderByDescending(g => ScoreCandidateForTitles(g, primaryTitle, secondaryTitle, platformKws))
            .First();

          var bestScore = ScoreCandidateForTitles(best, primaryTitle, secondaryTitle, platformKws);

          // Determine status
          string status;
          string? statusError = null;

          if (platformKws != null && platformKws.Length > 0)
          {
            bool bestMatches = CandidateMatchesPlatform(best, platformKws);

            if (bestMatches)
            {
              status = excludedVersions ? "OK" : "OK_INCLUDED_VERSIONS";
              if (!excludedVersions)
                statusError = $"Matched only when including versions/editions. SearchUsed='{usedSearch}'.";
            }
            else if (!anyPlatformMatch)
            {
              status = "PLATFORM_MISMATCH_FALLBACK";
              statusError = $"No candidates matched inferred platform (ext='{fileExt}', tags='{string.Join(",", tags)}'). SearchUsed='{usedSearch}'. Stored best overall match.";
            }
            else
            {
              status = excludedVersions ? "OK" : "OK_INCLUDED_VERSIONS";
            }
          }
          else
          {
            status = excludedVersions ? "OK_NO_PLATFORM_HINT" : "OK_INCLUDED_VERSIONS_NO_PLATFORM_HINT";
            if (!excludedVersions)
              statusError = $"Matched only when including versions/editions. SearchUsed='{usedSearch}'.";
          }

          int igdbId = best.Value<int>("id");
          string igdbName = best.Value<string>("name") ?? primaryTitle;

          string? summary = best.Value<string>("summary");
          long? firstRelease = best.Value<long?>("first_release_date");
          decimal? rating = best.Value<decimal?>("total_rating");
          int? ratingCount = best.Value<int?>("total_rating_count");

          Newtonsoft.Json.Linq.JArray? platforms = null;
          var pNames = best.SelectTokens("platforms[*].name").Select(x => x.ToString()).Distinct().ToList();
          if (pNames.Count > 0) platforms = new Newtonsoft.Json.Linq.JArray(pNames);

          Newtonsoft.Json.Linq.JArray? genres = null;
          var gNames = best.SelectTokens("genres[*].name").Select(x => x.ToString()).Distinct().ToList();
          if (gNames.Count > 0) genres = new Newtonsoft.Json.Linq.JArray(gNames);

          string? coverUrl = null;
          var coverId = best.SelectToken("cover.image_id")?.ToString();
          if (!string.IsNullOrWhiteSpace(coverId))
            coverUrl = await CacheArtworkAsync(IgdbImageUrl(coverId!, "t_cover_big"), fileId, "cover", coverId!, userId, ct);

          Newtonsoft.Json.Linq.JArray? screenshots = null;
          var ss = best.SelectTokens("screenshots[*].image_id")
            .Select(x => x.ToString())
            .Where(s => !string.IsNullOrWhiteSpace(s))
            .Take(10)
            .ToList();
          if (ss.Count > 0)
          {
            screenshots = new Newtonsoft.Json.Linq.JArray();
            foreach (var imageId in ss)
              screenshots.Add(await CacheArtworkAsync(IgdbImageUrl(imageId, "t_1080p"), fileId, "screenshot", imageId, userId, ct));
          }

          Newtonsoft.Json.Linq.JArray? artworks = null;
          var aw = best.SelectTokens("artworks[*].image_id")
            .Select(x => x.ToString())
            .Where(s => !string.IsNullOrWhiteSpace(s))
            .Take(6)
            .ToList();
          if (aw.Count > 0)
          {
            artworks = new Newtonsoft.Json.Linq.JArray();
            foreach (var imageId in aw)
              artworks.Add(await CacheArtworkAsync(IgdbImageUrl(imageId, "t_1080p"), fileId, "artwork", imageId, userId, ct));
          }

          Newtonsoft.Json.Linq.JArray? videos = null;
          var vids = best.SelectTokens("videos[*].video_id")
            .Select(x => x.ToString())
            .Where(s => !string.IsNullOrWhiteSpace(s))
            .Take(3)
            .ToList();
          if (vids.Count > 0) videos = new Newtonsoft.Json.Linq.JArray(vids.Select(v => $"https://www.youtube.com/watch?v={v}"));

          string rawToStore =
            status.StartsWith("OK", StringComparison.OrdinalIgnoreCase) && !status.Contains("INCLUDED_VERSIONS", StringComparison.OrdinalIgnoreCase)
              ? best.ToString(Newtonsoft.Json.Formatting.None)
              : arr.ToString(Newtonsoft.Json.Formatting.None);

          await using (var upsertConn = new MySqlConnection(_connectionString))
          {
            await upsertConn.OpenAsync(ct);
            await UpsertEnrichmentAsync(
              upsertConn, fileId, romFileName, primaryTitle,
              igdbId, igdbName, bestScore, status, statusError,
              summary, firstRelease, rating, ratingCount,
              platforms, genres,
              coverUrl, screenshots, artworks, videos,
              0, rawToStore, ct
            );
          }

          totalProcessed++;
        }
        catch (Exception ex)
        {
          try
          {
            await using (var errConn = new MySqlConnection(_connectionString))
            {
              await errConn.OpenAsync(ct);
              await UpsertEnrichmentAsync(
                errConn, fileId, romFileName, primaryTitle,
                null, null, 0, "ERROR", ex.Message,
                null, null, null, null,
                null, null,
                null, null, null, null,
                0, null, ct
              );
            }
          }
          catch { /* swallow — don't let a logging failure kill the batch */ }

          await Task.Delay(500, ct);
        }
      }

      await _log.Db($"IGDB enrich: processed {totalProcessed} ROM(s) this run.", null, "IGDB", outputToConsole: true);
    }

    // =====================================================================
    //  IGDB helpers, moved out of the enrichment pass
    // =====================================================================
    private static string StripDiacritics(string text)
    {
      var normalized = text.Normalize(NormalizationForm.FormD);
      var sb = new StringBuilder(normalized.Length);
      foreach (var c in normalized)
      {
        if (System.Globalization.CharUnicodeInfo.GetUnicodeCategory(c)
            != System.Globalization.UnicodeCategory.NonSpacingMark)
          sb.Append(c);
      }
      return sb.ToString().Normalize(NormalizationForm.FormC);
    }

    private static int LevenshteinDistance(string s, string t)
    {
      int n = s.Length, m = t.Length;
      var d = new int[n + 1, m + 1];
      for (int i = 0; i <= n; i++) d[i, 0] = i;
      for (int j = 0; j <= m; j++) d[0, j] = j;
      for (int i = 1; i <= n; i++)
        for (int j = 1; j <= m; j++)
          d[i, j] = Math.Min(
            Math.Min(d[i - 1, j] + 1, d[i, j - 1] + 1),
            d[i - 1, j - 1] + (s[i - 1] == t[j - 1] ? 0 : 1));
      return d[n, m];
    }

    private static readonly HashSet<string> PlatformCodes = new(StringComparer.OrdinalIgnoreCase)
    {
      "GB","GBC","GBA","NES","FDS","SNES","SFC","N64","NDS","3DS","PS2","PS3","PSV","PSX","PS1","PSP",
      "GEN","MD","MAME","SAT","SS","GG","SMS","PCE","NGP","WS","WSC","VB","A26","A78","COL","32X",
      "SCD","SEGACD","PC","CD","SWITCH","WII","WIIU","GC","XBOX"
    };

    // Filenames can have more than one extension, for example
    // "Game (USA).sfc.zip". Strip all known archive and ROM extensions.
    private static readonly System.Text.RegularExpressions.Regex TrailingRomExtensionRegex = new(
      @"(?:\.(?:zip|7z|rar|gz|iso|bin|cue|chd|cso|zso|img|pbp|elf|gb|gbc|gba|nes|fds|sfc|smc|swc|fig|n64|z64|v64|nds|3ds|cia|cci|md|gen|smd|sms|gg|pce|sgx|lnx|a26|a78|col|ngp|ngc|ws|wsc|vb|m3u|mdx|tap|tzx|dsk|adf|ipf|st|stx|msa|rom|trd|scl|cas|32x))+$",
      System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.Compiled);

    private static readonly System.Text.RegularExpressions.Regex TrailingArticleRegex = new(
      @"^(?<title>.+?),\s*(?<article>The|A|An)(?<rest>\s*(?:[-:–—].*)?)$",
      System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.Compiled);

    private static readonly Dictionary<string, string> RomanNumerals = new(StringComparer.Ordinal)
    {
      ["ii"] = "2", ["iii"] = "3", ["iv"] = "4", ["vi"] = "6",
      ["vii"] = "7", ["viii"] = "8", ["ix"] = "9", ["xi"] = "11", ["xii"] = "12"
    };

    // Every country, region and language name and code known to .NET, plus
    // the tag words that are not culture names (PAL, NTSC, continents, etc.).
    private static readonly HashSet<string> RegionTagWords = BuildRegionTagWords();

    private static HashSet<string> BuildRegionTagWords()
    {
      var words = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
      {
        "PAL","PAL-E","PAL-M","NTSC","NTSC-U","NTSC-J","EU","UK","EUROPE","ASIA","AFRICA","AMERICA","NORTH AMERICA",
        "SOUTH AMERICA","AUSTRALIA","OCEANIA","MIDDLE EAST","SCANDINAVIA","NORDIC","AU","NZ", 
        "SPAIN","FRANCE","GERMANY","ITALY","PORTUGAL","NETHERLANDS","BELGIUM","SWEDEN","NORWAY","DENMARK",
        "WORLD","JAPAN","JAP","JP","JPN","USA","US","CANADA","KOREA","KOR","ENG","EN","FR","NL",
        "DE","DEU","GER","ES","ESP","IT","ITA","RE","2M","1M","512K","J","U","E"
      };
      try
      {
        foreach (var culture in System.Globalization.CultureInfo.GetCultures(
                   System.Globalization.CultureTypes.NeutralCultures
                   | System.Globalization.CultureTypes.SpecificCultures))
        {
          AddRegionWord(words, culture.EnglishName);
          AddRegionWord(words, culture.ThreeLetterISOLanguageName);
          AddRegionWord(words, culture.TwoLetterISOLanguageName);
          if (culture.Name.Length == 0) continue;
          try
          {
            var region = new System.Globalization.RegionInfo(culture.Name);
            AddRegionWord(words, region.EnglishName);
            AddRegionWord(words, region.TwoLetterISORegionName);
            AddRegionWord(words, region.ThreeLetterISORegionName);
          }
          catch { /* some cultures have no region */ }
        }
      }
      catch { /* a culture lookup must never break title cleaning */ }
      return words;
    }

    private static void AddRegionWord(HashSet<string> words, string? word)
    {
      if (string.IsNullOrWhiteSpace(word)) return;
      var trimmed = word.Trim();
      words.Add(trimmed);
      words.Add(StripDiacritics(trimmed));
      // Titles have apostrophes removed before tag matching, so region names
      // such as "Côte d'Ivoire" must have apostrophe-free keys too.
      words.Add(NormalizeApostrophes(trimmed));
      words.Add(NormalizeApostrophes(StripDiacritics(trimmed)));
    }

    private static bool IsLikelyTag(string token)
    {
      if (string.IsNullOrWhiteSpace(token)) return true;
      var text = token.Trim();
      if (string.IsNullOrWhiteSpace(text)) return true;
      // Check the whole token first: some region names end with a
      // parenthesis, e.g. Congo (DRC), which punctuation trimming would cut.
      if (IsKnownRegionWord(text)) return true;
      // A tag can list several regions or languages: (USA, CANADA),
      // (JAPAN, ASIA), (En,Fr,De,Es,It). Every part must be a tag.
      // Do not split on '&': country names such as Bosnia & Herzegovina use it.
      foreach (var part in System.Text.RegularExpressions.Regex.Split(text, @"[,/;|+]"))
      {
        if (!IsLikelyTagPart(part)) return false;
      }
      return true;
    }

    private static bool IsKnownRegionWord(string token)
    {
      var up = token.Trim().TrimEnd('.').ToUpperInvariant();
      var plain = NormalizeApostrophes(up);
      return RegionTagWords.Contains(up)
        || RegionTagWords.Contains(StripDiacritics(up))
        || RegionTagWords.Contains(plain)
        || RegionTagWords.Contains(StripDiacritics(plain));
    }

    private static bool IsLikelyTagPart(string token)
    {
      if (string.IsNullOrWhiteSpace(token)) return true;
      var t = token.Trim();
      if (IsKnownRegionWord(t)) return true;

      // Strip surrounding punctuation
      t = System.Text.RegularExpressions.Regex.Replace(t, @"^[\W_]+|[\W_]+$", "");
      if (string.IsNullOrWhiteSpace(t)) return true;

      // Obvious noise: explicit marker tokens
      if (t.Contains("!")) return true;

      // GoodTools combined region codes such as (UE), (JU), (JUE).
      if (System.Text.RegularExpressions.Regex.IsMatch(t, @"^[UEJ]{1,3}$", System.Text.RegularExpressions.RegexOptions.IgnoreCase)) return true;

      // Date-like: 26-02-26, 2024.01.15
      if (System.Text.RegularExpressions.Regex.IsMatch(t, @"^\d{1,4}[\-\.]\d{1,2}[\-\.]\d{1,4}$")) return true;

      // Version-like numbers: (1.0), (2.01)
      if (System.Text.RegularExpressions.Regex.IsMatch(t, @"^\d+(?:\.\d+)+$")) return true;

      // GoodTools translation and trainer flags: [T-Eng], [T+Spa], [t1]
      if (System.Text.RegularExpressions.Regex.IsMatch(t, @"^[TBFAHOP][+\-].+", System.Text.RegularExpressions.RegexOptions.IgnoreCase)) return true;

      // Size tokens like 2M, 512K, 1.44MB
      if (System.Text.RegularExpressions.Regex.IsMatch(t, @"^\d+(?:\.\d+)?\s*(?:kb|mb|k|m)$", System.Text.RegularExpressions.RegexOptions.IgnoreCase)) return true;

      // Disk/part/CD tags: disk 4, CD1, part2, Track 1, Side A, Disc 1 of 2.
      // Keep title phrases such as "Side Story".
      if (System.Text.RegularExpressions.Regex.IsMatch(
        t,
        @"^(?:disk|disc|cd|cdrom|side|track|part|volume|vol|diskette)[\s_-]*(?:[a-z](?=$|\b)|\d+)(?:\s+of\s+\d+)?$",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase)) return true;

      // Revision/version tokens
      if (System.Text.RegularExpressions.Regex.IsMatch(t, @"^(?:rev(?:ision)?|ver(?:sion)?|v)\b", System.Text.RegularExpressions.RegexOptions.IgnoreCase)) return true;

      // Hack/demo/translation/etc.
      if (System.Text.RegularExpressions.Regex.IsMatch(t, @"^(?:hack(?:ed)?|trainer|translated|translation|unl(?:icensed)?|unofficial|proto(?:type)?|beta|demo|fixed|fix|patch|modified|cracked|repack|homebrew|aftermarket)\b", System.Text.RegularExpressions.RegexOptions.IgnoreCase)) return true;

      // Release, store, and emulator descriptor tags.
      if (System.Text.RegularExpressions.Regex.IsMatch(t, @"^(?:alt(?:ernate)?|kiosk|promo(?:tional)?|preview|trial|rental|nfr|not\s+for\s+resale|virtual\s+console|vc|3d\s+classics|switch\s+online|classics|mini|arcade|enhanced|compatible|sgb|super\s+game\s+boy|sgb\s+enhanced|gbc\s+enhanced|color\s+enhanced)\b", System.Text.RegularExpressions.RegexOptions.IgnoreCase)) return true;

      // Short platform/region codes and full country, region or language names
      if (PlatformCodes.Contains(t.TrimEnd('.')) || IsKnownRegionWord(t)) return true;

      // Pure numeric or numeric+M/K tokens
      if (System.Text.RegularExpressions.Regex.IsMatch(t, @"^\d+(?:[mMkK])?$")) return true;

      // Very short tokens likely codes
      if (t.Length <= 2 && System.Text.RegularExpressions.Regex.IsMatch(t, "^[A-Za-z0-9]{1,2}$")) return true;

      return false;
    }

    private static string StripKnownFileExtensions(string fileName)
    {
      var name = Path.GetFileName((fileName ?? "").Trim()) ?? (fileName ?? "").Trim();
      return TrailingRomExtensionRegex.Replace(name, "");
    }

    private static string NormalizeApostrophes(string text) =>
      System.Text.RegularExpressions.Regex.Replace(text ?? "", @"['’‘`´]", "");

    // No-Intro and GoodTools names put a leading article at the end:
    // "Bugs Life, A" -> "A Bugs Life"; "Legend of Zelda, The - ..." -> "The Legend of Zelda - ...".
    private static string MoveTrailingArticleToFront(string title)
    {
      if (string.IsNullOrWhiteSpace(title)) return title ?? string.Empty;
      var match = TrailingArticleRegex.Match(title);
      if (!match.Success) return title;
      var article = match.Groups["article"].Value;
      article = char.ToUpperInvariant(article[0]) + article.Substring(1).ToLowerInvariant();
      var main = match.Groups["title"].Value.Trim();
      var rest = match.Groups["rest"].Value.TrimEnd();
      return $"{article} {main}{rest}";
    }

    internal static string CleanTitle(string fileName)
    {
      if (string.IsNullOrWhiteSpace(fileName)) return string.Empty;
      var stem = StripKnownFileExtensions(fileName);

      // Strip diacritics early: é→e, ü→u, ñ→n, etc.
      stem = StripDiacritics(stem);
      stem = NormalizeApostrophes(stem);

      // Strip version tokens in parens/brackets: (v1.2.3), [v26-02-26], (r11)
      stem = System.Text.RegularExpressions.Regex.Replace(stem, @"\(\s*[vVrR]\.?\d+(?:[\.\-]\d+)*[a-zA-Z]*\s*\)", " ");
      stem = System.Text.RegularExpressions.Regex.Replace(stem, @"\[\s*[vVrR]\.?\d+(?:[\.\-]\d+)*[a-zA-Z]*\s*\]", " ");
      // Standalone version tokens: v26-02-26, v1.2.3, r.11, v2beta
      stem = System.Text.RegularExpressions.Regex.Replace(stem, @"(?<=^|[\s_\-\.])[vVrR]\.?\d+(?:[\.\-]\d+)*[a-zA-Z]*(?=$|[\s_\-\.])", " ");

      // Strip trailing bare date-like suffixes: "title 26-02-26", "title 2024-01-15"
      stem = System.Text.RegularExpressions.Regex.Replace(stem, @"\s+\d{1,4}[\-\.]\d{1,2}[\-\.]\d{1,4}\s*$", " ");

      // Remove trailing hash-system tags like " # GBC", " # GB", etc.
      stem = System.Text.RegularExpressions.Regex.Replace(
        stem,
        @"\s*#\s*(GB|GBC|GBA|NES|SNES|SFC|N64|NDS|PS2|PSX|PS1|PSP|GEN|MD|MAME|SAT|SS|GG|SMS|PCE)\s*$",
        " ",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase
      );

      // Strip common ROM tags: (USA), [!], (Rev A), [PAL], (USA, JP), etc.
      // Remove only tag-like bracketed content so real title text such as
      // "Game (Sample)" is kept.
      stem = System.Text.RegularExpressions.Regex.Replace(
        stem,
        @"\(([^)]*)\)|\[(.*?)\]",
        m =>
        {
          var inner = m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value;
          return IsLikelyTag(inner) ? " " : m.Value;
        }
      );

      // Normalize letter-dot acronyms: "S.W.A.R.M." -> "SWARM"
      stem = System.Text.RegularExpressions.Regex.Replace(
        stem,
        @"\b(?:[A-Za-z]\.){2,}[A-Za-z]?\b",
        m => m.Value.Replace(".", "")
      );

      stem = stem.Replace("_", " ").Replace(".", " ");
      stem = System.Text.RegularExpressions.Regex.Replace(stem, @"\s+", " ");
      stem = System.Text.RegularExpressions.Regex.Replace(stem, @"[\s,;:\-–—]+$", " ").Trim();
      stem = MoveTrailingArticleToFront(stem);
      stem = System.Text.RegularExpressions.Regex.Replace(stem, @"\s+", " ").Trim();
      return stem;
    }

    internal static IReadOnlyList<string> ExtractTags(string fileName)
    {
      var tags = new List<string>();
      var stem = StripKnownFileExtensions(fileName);

      foreach (System.Text.RegularExpressions.Match m in
               System.Text.RegularExpressions.Regex.Matches(stem, @"\(([^)]*)\)|\[([^\]]*)\]"))
      {
        var val = (m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value) ?? "";
        val = val.Trim();
        if (!string.IsNullOrWhiteSpace(val))
          tags.Add(val);
      }

      var hashMatch = System.Text.RegularExpressions.Regex.Match(
        stem,
        @"#\s*(GB|GBC|GBA|NES|SNES|SFC|N64|NDS|PS2|PSX|PS1|PSP|GEN|MD|MAME)\b",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase
      );

      if (hashMatch.Success)
        tags.Add(hashMatch.Groups[1].Value.Trim());

      return tags;
    }

    private static int[]? InferPlatformIds(string fileExt, IReadOnlyList<string> tags)
    {
      var tag = tags
        .SelectMany(t => System.Text.RegularExpressions.Regex.Split(t, @"[^A-Za-z0-9]+"))
        .FirstOrDefault(x => !string.IsNullOrWhiteSpace(x)) ?? "";

      var tagMap = new Dictionary<string, int[]>(StringComparer.OrdinalIgnoreCase)
      {
        ["GBC"] = new[] { 22 }, // Game Boy Color
        ["GB"]  = new[] { 33 }, // Game Boy
        ["N64"] = new[] { 4  }, // Nintendo 64
        ["PS1"] = new[] { 7  }, // PlayStation
        ["PSX"] = new[] { 7  },
        ["PS2"] = new[] { 8  }, // PlayStation 2
      };

      if (!string.IsNullOrWhiteSpace(tag) && tagMap.TryGetValue(tag, out var tagIds))
        return tagIds;

      var extMap = new Dictionary<string, int[]>(StringComparer.OrdinalIgnoreCase)
      {
        ["gbc"] = new[] { 22 },
        ["gb"]  = new[] { 33 },
      };

      return extMap.TryGetValue(fileExt, out var extIds) ? extIds : null;
    }

    private static bool IsArchiveExt(string ext) => ext is "zip" or "7z" or "rar";

    private static string[]? InferPlatformKeywords(string fileExt, IReadOnlyList<string> tags)
    {
      var tagMap = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase)
      {
        { "GB",   new[] { "game boy" } },
        { "GBC",  new[] { "game boy color", "game boy" } },
        { "GBA",  new[] { "game boy advance", "gba" } },
        { "NES",  new[] { "nintendo entertainment system", "nes", "famicom" } },
        { "SNES", new[] { "super nintendo", "super nintendo entertainment system", "snes", "super famicom" } },
        { "SFC",  new[] { "super nintendo", "super nintendo entertainment system", "snes", "super famicom" } },
        { "N64",  new[] { "nintendo 64", "n64" } },
        { "NDS",  new[] { "nintendo ds", "nds" } },
        { "PS2",  new[] { "playstation 2", "ps2" } },
        { "PSX",  new[] { "playstation", "ps1", "playstation 1" } },
        { "PS1",  new[] { "playstation", "ps1", "playstation 1" } },
        { "PSP",  new[] { "playstation portable", "psp" } },
        { "GEN",  new[] { "genesis", "mega drive" } },
        { "MD",   new[] { "mega drive", "genesis", "sega mega drive/genesis" } },
        { "MAME", new[] { "arcade", "mame" } },
        { "SAT", new[] { "sega saturn", "saturn" } },
        { "SATURN", new[] { "sega saturn", "saturn" } },
        { "SS", new[] { "sega saturn", "saturn" } },
        { "GG", new[] { "sega game gear", "game gear", "gamegear" } },
        { "GAMEGEAR", new[] { "sega game gear", "game gear", "gamegear" } }
      };

      foreach (var t in tags)
      {
        var parts = System.Text.RegularExpressions.Regex
          .Split(t, @"[^A-Za-z0-9]+")
          .Where(p => !string.IsNullOrWhiteSpace(p));

        foreach (var p in parts)
        {
          var key = p.Trim();
          if (tagMap.TryGetValue(key, out var kws))
            return kws;
        }
      }

      if (IsArchiveExt(fileExt))
        return null;

      var extMap = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase)
      {
        { "gba",  new[] { "game boy advance", "gba" } },
        { "gb",   new[] { "game boy" } },
        { "gbc",  new[] { "game boy color", "game boy" } },
        { "nes",  new[] { "nintendo entertainment system", "nes", "famicom" } },
        { "snes", new[] { "super nintendo", "snes", "super famicom" } },
        { "sfc",  new[] { "super nintendo", "snes", "super famicom" } },
        { "n64",  new[] { "nintendo 64", "n64" } },
        { "nds",  new[] { "nintendo ds", "nds" } },
        { "psp",  new[] { "playstation portable", "psp" } },
        { "pbp",  new[] { "playstation portable", "psp" } },
        { "md",   new[] { "mega drive", "genesis" } },
        { "gen",  new[] { "mega drive", "genesis" } },
        { "bin",  new[] { "playstation 2", "ps2", "playstation", "ps1", "playstation 1", "playstation portable", "psp" } },
        { "cue",  new[] { "playstation 2", "ps2", "playstation", "ps1", "playstation 1", "playstation portable", "psp" } },
        { "iso",  new[] { "playstation 2", "ps2", "playstation", "ps1", "playstation 1", "playstation portable", "psp" } },
        { "chd",  new[] { "playstation 2", "ps2", "playstation", "ps1", "playstation 1", "playstation portable", "psp" } },
        { "cso",  new[] { "playstation 2", "ps2", "playstation portable", "psp" } },
        { "img",  new[] { "playstation 2", "ps2", "playstation", "ps1", "playstation 1" } },
        { "zso",  new[] { "playstation 2", "ps2" } },
        { "gz",   new[] { "playstation 2", "ps2" } },
        { "elf",  new[] { "playstation 2", "ps2" } },
        { "gg",   new[] { "sega game gear", "game gear" } },
      };

      return extMap.TryGetValue(fileExt, out var extKws) ? extKws : null;
    }

    private static bool CandidateMatchesPlatform(Newtonsoft.Json.Linq.JObject c, string[] kws)
    {
      var pnames = c.SelectTokens("platforms[*].name")
        .Select(x => x.ToString())
        .Where(s => !string.IsNullOrWhiteSpace(s))
        .Select(s => s.ToLowerInvariant())
        .ToList();

      if (pnames.Count == 0) return false;

      foreach (var pname in pnames)
        foreach (var kw in kws)
          if (pname.Contains(kw, StringComparison.OrdinalIgnoreCase))
            return true;

      return false;
    }

    internal static string Norm(string x)
    {
      x = NormalizeApostrophes(StripDiacritics(x ?? "")).ToLowerInvariant();
      x = System.Text.RegularExpressions.Regex.Replace(x, @"\s*&\s*", " and ");
      x = System.Text.RegularExpressions.Regex.Replace(x, @"[^a-z0-9]+", " ").Trim();
      return x;
    }

    internal static string CleanComparison(string s)
    {
      if (string.IsNullOrWhiteSpace(s)) return "";
      s = NormalizeApostrophes(StripDiacritics(s));
      s = System.Text.RegularExpressions.Regex.Replace(s, @"\s*&\s*", " and ");
      s = System.Text.RegularExpressions.Regex.Replace(
        s,
        @"\(([^)]*)\)|\[(.*?)\]",
        m =>
        {
          var inner = m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value;
          return IsLikelyTag(inner) ? " " : m.Value;
        }
      );
      s = System.Text.RegularExpressions.Regex.Replace(s, @"\(\s*[vVrR]\.?\d+(?:[\.\-]\d+)*[a-zA-Z]*\s*\)", " ");
      s = System.Text.RegularExpressions.Regex.Replace(s, @"\[\s*[vVrR]\.?\d+(?:[\.\-]\d+)*[a-zA-Z]*\s*\]", " ");
      s = System.Text.RegularExpressions.Regex.Replace(s, @"(?<=^|[\s_\-\.\\/])[vVrR]\.?\d+(?:[\.\-]\d+)*[a-zA-Z]*(?=$|[\s_\-\.\\/])", " ");
      s = System.Text.RegularExpressions.Regex.Replace(s, @"\s+\d{1,4}[\-\.]\d{1,2}[\-\.]\d{1,4}\s*$", " ");
      s = System.Text.RegularExpressions.Regex.Replace(s, @"\b(?:[A-Za-z]\.){2,}[A-Za-z]?\b", m => m.Value.Replace(".", ""));
      s = s.Replace("_", " ").Replace("-", " ").Replace("/", " ").Replace("\\", " ").Replace(".", " ");
      s = System.Text.RegularExpressions.Regex.Replace(s, @"^\W+|\W+$", "");
      s = System.Text.RegularExpressions.Regex.Replace(s, @"\s+", " ").Trim();
      return s;
    }

    private static string[] TitleWords(string normalized)
    {
      var words = normalized.Split(' ', StringSplitOptions.RemoveEmptyEntries)
        .Where(w => w is not "a" and not "an" and not "the")
        .Select(w => RomanNumerals.TryGetValue(w, out var number) ? number : w)
        .ToArray();
      return words;
    }

    private static string TitleKey(string normalized) => string.Join(' ', TitleWords(normalized));

    internal static int ScoreName(string candidateName, string cleanedTitle)
    {
      var a = Norm(CleanComparison(cleanedTitle));
      var b = Norm(CleanComparison(candidateName));

      if (string.IsNullOrWhiteSpace(a) || string.IsNullOrWhiteSpace(b))
        return 0;

      int score = 0;
      var keyA = TitleKey(a);
      var keyB = TitleKey(b);
      bool exact = b == a;

      // Exact normalized match, ignoring apostrophes, punctuation, and &/and.
      if (exact) score += 1000;

      // Same title ignoring articles anywhere and Roman numerals. This covers
      // "Bugs Life, A" vs "A Bug's Life" and "Final Fantasy VII" vs "Final Fantasy 7".
      if (!exact && keyA.Length > 0 && keyA == keyB) score += 950;

      // Substring containment on the full title or on the article-free title.
      if (b.Contains(a) || a.Contains(b) ||
          (keyA.Length > 0 && keyB.Length > 0 && (keyB.Contains(keyA) || keyA.Contains(keyB))))
        score += 250;

      // Word-level Jaccard overlap, using the article-free words when possible.
      var rawWordsA = a.Split(' ', StringSplitOptions.RemoveEmptyEntries);
      var rawWordsB = b.Split(' ', StringSplitOptions.RemoveEmptyEntries);
      var wordsA = new HashSet<string>(keyA.Length > 0 ? TitleWords(a) : rawWordsA);
      var wordsB = new HashSet<string>(keyB.Length > 0 ? TitleWords(b) : rawWordsB);
      if (wordsA.Count > 0 && wordsB.Count > 0)
      {
        int intersection = wordsA.Intersect(wordsB).Count();
        int union = wordsA.Union(wordsB).Count();
        double jaccard = (double)intersection / union;
        score += (int)(jaccard * 500);

        // Bonus if one title's words are a complete subset of the other
        int minCount = Math.Min(wordsA.Count, wordsB.Count);
        if (minCount > 0 && intersection == minCount)
          score += 200;
      }

      // Levenshtein similarity bonus for reasonably short strings.
      var compareA = keyA.Length > 0 ? keyA : a;
      var compareB = keyB.Length > 0 ? keyB : b;
      if (compareA.Length <= 50 && compareB.Length <= 50)
      {
        int maxLen = Math.Max(compareA.Length, compareB.Length);
        int dist = LevenshteinDistance(compareA, compareB);
        double similarity = 1.0 - ((double)dist / maxLen);
        if (similarity >= 0.75)
          score += (int)(similarity * 200);
      }

      return score;
    }

    internal static int ScoreCandidateImproved(Newtonsoft.Json.Linq.JObject g, string cleanedTitle, string[]? platformKws)
    {
      var bestNameScore = ScoreName(g.Value<string>("name") ?? "", cleanedTitle);

      var altNames = g.SelectTokens("alternative_names[*].name")
        .Select(x => x.ToString())
        .Where(s => !string.IsNullOrWhiteSpace(s))
        .Take(20)
        .ToList();

      foreach (var alt in altNames)
        bestNameScore = Math.Max(bestNameScore, ScoreName(alt, cleanedTitle));

      // Cap popularity so a popular wrong game cannot outrank an exact title match.
      var ratingCount = Math.Max(0, g.Value<int?>("total_rating_count") ?? 0);
      bestNameScore += Math.Min(300, ratingCount / 10);

      if (platformKws != null && platformKws.Length > 0)
      {
        bool hasPlatforms = g.SelectTokens("platforms[*].name").Any();
        if (hasPlatforms)
        {
          bool match = CandidateMatchesPlatform(g, platformKws);
          bestNameScore += match ? 600 : -600;
        }
      }

      if (g.SelectTokens("platforms[*].name").Any()) bestNameScore += 25;
      if (!string.IsNullOrWhiteSpace(g.Value<string>("summary"))) bestNameScore += 10;

      return bestNameScore;
    }

    internal static int ScoreCandidateForTitles(Newtonsoft.Json.Linq.JObject g, string primaryTitle, string? secondaryTitle, string[]? platformKws)
    {
      var score = ScoreCandidateImproved(g, primaryTitle, platformKws);
      if (!string.IsNullOrWhiteSpace(secondaryTitle))
        score = Math.Max(score, ScoreCandidateImproved(g, secondaryTitle!, platformKws));
      return score;
    }

    private static string Esc(string s) => (s ?? "").Replace("\"", "\\\"");
    private static string IgdbImageUrl(string imageId, string size) => $"https://images.igdb.com/igdb/image/upload/{size}/{imageId}.jpg";

    // Artwork is named after OUR file_uploads row, never the IGDB game id, so a
    // ROM's pictures can be found straight from its own id: rom-{fileId}-{kind}-{imageId}.jpg.
    // That keeps everything except the initial fetch independent of IGDB.
    private async Task<string> CacheArtworkAsync(string externalUrl, int romFileId, string kind, string imageId, int userId, CancellationToken ct)
    {
      var safeImageId = System.Text.RegularExpressions.Regex.Replace(imageId, "[^A-Za-z0-9_-]", "_");
      var fileName = $"rom-{romFileId}-{kind}-{safeImageId}.jpg";
      var physicalPath = Path.Combine(_gameArtworkFolder, fileName);
      var publicUrl = GameArtworkUrlRoot + Uri.EscapeDataString(fileName);
      // The upload lookup compares folder paths with forward slashes. On Windows
      // Path.Combine gives backslashes, so normalize before storing the row.
      var dbFolderPath = _gameArtworkFolder.Replace('\\', '/').TrimEnd('/') + "/";
      Directory.CreateDirectory(_gameArtworkFolder);

      if (!File.Exists(physicalPath))
      {
        var bytes = await _httpClient.GetByteArrayAsync(externalUrl, ct);
        var temporaryPath = physicalPath + ".download";
        await File.WriteAllBytesAsync(temporaryPath, bytes, ct);
        File.Move(temporaryPath, physicalPath, true);
      }

      // Artwork is represented as a normal public file entry as well as a
      // physical asset, so it can be discovered and managed by BugHosted.
      await using var conn = new MySqlConnection(_connectionString);
      await conn.OpenAsync(ct);
      await using var cmd = new MySqlCommand(ArtworkFileInsertSql, conn);
      cmd.Parameters.AddWithValue("@user_id", userId);
      cmd.Parameters.AddWithValue("@file_name", fileName);
      cmd.Parameters.AddWithValue("@folder_path", dbFolderPath);
      cmd.Parameters.AddWithValue("@file_size", new FileInfo(physicalPath).Length);
      await cmd.ExecuteNonQueryAsync(ct);
      return publicUrl;
    }

    internal static IEnumerable<string> BuildSearchTerms(string titleGuess)
    {
      var terms = new List<string>();
      var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

      void Add(string? value)
      {
        if (string.IsNullOrWhiteSpace(value)) return;
        var clean = System.Text.RegularExpressions.Regex.Replace(value, @"\s+", " ").Trim();
        if (clean.Length > 0 && seen.Add(clean)) terms.Add(clean);
      }

      void AddBase(string baseTitle)
      {
        if (string.IsNullOrWhiteSpace(baseTitle)) return;
        Add(baseTitle);

        // "A Bugs Life" -> "Bugs Life"; IGDB often stores the article.
        var noLeadingArticle = System.Text.RegularExpressions.Regex.Replace(
          baseTitle, @"^(?:the|a|an)\s+", "", System.Text.RegularExpressions.RegexOptions.IgnoreCase).Trim();
        Add(noLeadingArticle);

        // Keep the old fallback that drops articles and "amazing" anywhere.
        var noArticles = System.Text.RegularExpressions.Regex.Replace(
          baseTitle, @"\b(the|a|an)\b\s+", "", System.Text.RegularExpressions.RegexOptions.IgnoreCase).Trim();
        noArticles = System.Text.RegularExpressions.Regex.Replace(
          noArticles, @"\bamazing\b\s+", "", System.Text.RegularExpressions.RegexOptions.IgnoreCase).Trim();
        Add(noArticles);

        // Remove separators and punctuation that IGDB search can mishandle.
        var punctuationFree = System.Text.RegularExpressions.Regex.Replace(baseTitle, @"[,;:!?]+", " ");
        Add(punctuationFree);
        Add(System.Text.RegularExpressions.Regex.Replace(
          punctuationFree, @"^(?:the|a|an)\s+", "", System.Text.RegularExpressions.RegexOptions.IgnoreCase).Trim());

        var tokens = Norm(noArticles.Length > 0 ? noArticles : baseTitle)
          .Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (tokens.Length > 8) Add(string.Join(' ', tokens.Take(8)));

        var key = tokens.Where(w => w.Length >= 4).Take(6).ToArray();
        if (key.Length >= 3) Add(string.Join(' ', key));
      }

      if (string.IsNullOrWhiteSpace(titleGuess)) return terms;

      var primary = NormalizeApostrophes(titleGuess);
      // IGDB titles often use a colon where No-Intro names use a dash, and some
      // titles have no separator at all. Try each form so "F-Zero - GP Legend"
      // also searches for "F-Zero: GP Legend" and "F-Zero GP Legend".
      var colonVariant = System.Text.RegularExpressions.Regex.Replace(
        primary, @"\s*:\s*|\s+[-–—]\s+", ": ");
      var dashVariant = System.Text.RegularExpressions.Regex.Replace(
        primary, @"\s*:\s+|\s+[-–—]\s+", " - ");
      var spacedVariant = System.Text.RegularExpressions.Regex.Replace(
        primary, @"\s*:\s+|\s+[-–—]\s+", " ");
      var ampToAnd = System.Text.RegularExpressions.Regex.Replace(primary, @"\s*&\s*", " and ");
      var andToAmp = System.Text.RegularExpressions.Regex.Replace(primary, @"\band\b", "&", System.Text.RegularExpressions.RegexOptions.IgnoreCase);

      AddBase(primary);
      AddBase(colonVariant);
      AddBase(dashVariant);
      AddBase(spacedVariant);
      AddBase(ampToAnd);
      AddBase(andToAmp);
      return terms;
    }

    private async Task<string> GetTwitchAppAccessTokenAsync(string clientId, string clientSecret, CancellationToken ct)
    {
      var url =
        $"https://id.twitch.tv/oauth2/token" +
        $"?client_id={Uri.EscapeDataString(clientId)}" +
        $"&client_secret={Uri.EscapeDataString(clientSecret)}" +
        $"&grant_type=client_credentials";

      using var resp = await _httpClient.PostAsync(url, content: null, ct);
      resp.EnsureSuccessStatusCode();
      var json = await resp.Content.ReadAsStringAsync(ct);
      var o = Newtonsoft.Json.Linq.JObject.Parse(json);
      return o["access_token"]?.ToString() ?? throw new Exception("No access_token in token response");
    }

    private async Task<string> IgdbPostAsync(string token, string clientId, string endpoint, string body, CancellationToken ct)
    {
      using var req = new HttpRequestMessage(HttpMethod.Post, $"https://api.igdb.com/v4/{endpoint}");
      req.Headers.Add("Client-ID", clientId);
      req.Headers.Add("Authorization", $"Bearer {token}");
      req.Headers.Add("Accept", "application/json");
      req.Content = new StringContent(body, Encoding.UTF8, "text/plain");

      using var resp = await _httpClient.SendAsync(req, ct);
      if ((int)resp.StatusCode == 429)
        throw new Exception("IGDB rate limit hit (429) — slow down.");

      resp.EnsureSuccessStatusCode();
      return await resp.Content.ReadAsStringAsync(ct);
    }

    private async Task UpsertEnrichmentAsync(
      MySqlConnection conn,
      int fileId,
      string romFileName,
      string romTitleGuess,
      int? igdbGameId,
      string? igdbName,
      int matchScore,
      string status,
      string? error,
      string? summary,
      long? firstReleaseDate,
      decimal? totalRating,
      int? totalRatingCount,
      Newtonsoft.Json.Linq.JArray? platforms,
      Newtonsoft.Json.Linq.JArray? genres,
      string? coverUrl,
      Newtonsoft.Json.Linq.JArray? screenshots,
      Newtonsoft.Json.Linq.JArray? artworks,
      Newtonsoft.Json.Linq.JArray? videos,
      int resetVotes,
      string? rawJson, CancellationToken ct)
    {

      await using var cmd = new MySqlCommand(UpsertEnrichmentSql, conn);
      cmd.Parameters.AddWithValue("@file_id", fileId);
      cmd.Parameters.AddWithValue("@rom_file_name", romFileName);
      cmd.Parameters.AddWithValue("@rom_title_guess", romTitleGuess);

      cmd.Parameters.AddWithValue("@igdb_game_id", (object?)igdbGameId ?? DBNull.Value);
      cmd.Parameters.AddWithValue("@igdb_name", (object?)igdbName ?? DBNull.Value);
      cmd.Parameters.AddWithValue("@match_score", matchScore);

      cmd.Parameters.AddWithValue("@status", status);
      cmd.Parameters.AddWithValue("@error", (object?)error ?? DBNull.Value);

      cmd.Parameters.AddWithValue("@summary", (object?)summary ?? DBNull.Value);
      cmd.Parameters.AddWithValue("@first_release_date", (object?)firstReleaseDate ?? DBNull.Value);
      cmd.Parameters.AddWithValue("@total_rating", (object?)totalRating ?? DBNull.Value);
      cmd.Parameters.AddWithValue("@total_rating_count", (object?)totalRatingCount ?? DBNull.Value);

      cmd.Parameters.AddWithValue("@platforms_json", (object?)platforms?.ToString(Newtonsoft.Json.Formatting.None) ?? DBNull.Value);
      cmd.Parameters.AddWithValue("@genres_json", (object?)genres?.ToString(Newtonsoft.Json.Formatting.None) ?? DBNull.Value);

      cmd.Parameters.AddWithValue("@cover_url", (object?)coverUrl ?? DBNull.Value);
      cmd.Parameters.AddWithValue("@screenshots_json", (object?)screenshots?.ToString(Newtonsoft.Json.Formatting.None) ?? DBNull.Value);
      cmd.Parameters.AddWithValue("@artworks_json", (object?)artworks?.ToString(Newtonsoft.Json.Formatting.None) ?? DBNull.Value);
      cmd.Parameters.AddWithValue("@videos_json", (object?)videos?.ToString(Newtonsoft.Json.Formatting.None) ?? DBNull.Value);

      cmd.Parameters.AddWithValue("@reset_votes", resetVotes);
      cmd.Parameters.AddWithValue("@raw_json", (object?)rawJson ?? DBNull.Value);

      await cmd.ExecuteNonQueryAsync(ct);
    }

    private async Task<(Newtonsoft.Json.Linq.JArray arr, string rawJson, bool excludedVersions, string usedSearch)> QueryIgdbWithFallbackAsync(
      string token,
      string clientId,
      string titleGuess,
      CancellationToken ct)
    {
      foreach (var term in BuildSearchTerms(titleGuess).Distinct(StringComparer.OrdinalIgnoreCase))
      {
        // Attempt A: exclude versions
        {
          var q = $@"
search ""{Esc(term)}"";
fields
id,
name,
alternative_names.name,
version_parent,
summary,
first_release_date,
total_rating,
total_rating_count,
platforms.name,
genres.name,
cover.image_id,
screenshots.image_id,
artworks.image_id,
videos.video_id;
where version_parent = null;
limit 50;
";
          var json = await IgdbPostAsync(token, clientId, "games", q, ct);
          await Task.Delay(PerRequestDelayMs, ct);

          var a = Newtonsoft.Json.Linq.JArray.Parse(json);
          if (a.Count > 0)
            return (a, json, excludedVersions: true, usedSearch: term);
        }

        // Attempt B: include versions
        {
          var q = $@"
search ""{Esc(term)}"";
fields
id,
name,
alternative_names.name,
version_parent,
summary,
first_release_date,
total_rating,
total_rating_count,
platforms.name,
genres.name,
cover.image_id,
screenshots.image_id,
artworks.image_id,
videos.video_id;
limit 50;
";
          var json = await IgdbPostAsync(token, clientId, "games", q, ct);
          await Task.Delay(PerRequestDelayMs, ct);

          var a = Newtonsoft.Json.Linq.JArray.Parse(json);
          if (a.Count > 0)
            return (a, json, excludedVersions: false, usedSearch: term);
        }
      }

      return (new Newtonsoft.Json.Linq.JArray(), "[]", excludedVersions: false, usedSearch: titleGuess);
    }
  }
}
