using System.Globalization;
using System.Text.Json;
using System.Web;
using maxhanna.Server.Controllers.DataContracts.News;

namespace maxhanna.Server.Helpers
{
  public class NewsHttpClient
  {
    private readonly HttpClient _http;
    private readonly IConfiguration _config;
    private readonly Log _log;
    // Alternator to remember last provider used across requests. Default null means no previous provider.
    private static string? _lastProviderUsed = null;
    private static readonly object _providerLock = new object();

    public NewsHttpClient(HttpClient http, IConfiguration config, Log log)
    {
      _http = http;
      _config = config;
      _log = log;
    }

    private string ApiKey => _config.GetValue<string>("NewsApi:ApiKey") ?? string.Empty;

    // Existing NewsAPI implementation moved here
    public async Task<ArticlesResult?> GetTopHeadlinesNewsApiAsync(string? q = null, string? language = "en")
    {
      try
      {
        // Rate-limit/quota check (mirror MediaStack logic): calculate a per-day allowance from monthly quota
        try
        {
          var connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna");
          if (!string.IsNullOrWhiteSpace(connectionString))
          {
            await using var conn = new MySqlConnector.MySqlConnection(connectionString);
            await conn.OpenAsync();

            var nowUtc = DateTime.UtcNow;
            int daysInMonth = DateTime.DaysInMonth(nowUtc.Year, nowUtc.Month);
            int monthlyQuota = _config.GetValue<int?>("NewsApi:MonthlyQuota") ?? 100; // default to 100/month if not configured
            int allowedPerDay = Math.Max(1, (int)Math.Floor(monthlyQuota / (double)daysInMonth));

            const string sqlTodayBuckets = "SELECT COUNT(DISTINCT DATE_FORMAT(saved_at, '%Y-%m-%d %H:%i')) FROM news_headlines WHERE DATE(saved_at) = DATE(UTC_TIMESTAMP());";
            await using (var cmd = new MySqlConnector.MySqlCommand(sqlTodayBuckets, conn))
            {
              var cntObj = await cmd.ExecuteScalarAsync();
              var cntToday = cntObj == null || cntObj == DBNull.Value ? 0 : Convert.ToInt32(cntObj);

              if (cntToday >= allowedPerDay)
              {
                await _log.Db($"Skipping NewsApi call: today's batch count ({cntToday}) >= allowed per day ({allowedPerDay}).", null, "NEWSSERVICE", true);
                return null;
              }
            }
          }
        }
        catch (Exception dbEx)
        {
          // If DB check fails, log and continue to attempt the API call (fail-open)
          await _log.Db($"NewsApi rate-check DB query failed: {dbEx.Message}", null, "NEWSSERVICE", true);
        }

        var builder = new UriBuilder("https://newsapi.org/v2/top-headlines");
        var query = HttpUtility.ParseQueryString(string.Empty);
        if (!string.IsNullOrWhiteSpace(q)) query["q"] = q;
        if (!string.IsNullOrWhiteSpace(language)) query["language"] = language;
        builder.Query = query.ToString();

        var req = new HttpRequestMessage(HttpMethod.Get, builder.ToString());
        req.Headers.Add("X-Api-Key", ApiKey);

        var userAgent = "maxhanna-server/1.0 (+https://github.com/maxhanna/BugHosted)";
        try
        {
          req.Headers.UserAgent.ParseAdd(userAgent);
        }
        catch
        {
          req.Headers.Add("User-Agent", userAgent);
        }

       // try { await _log.Db($"NewsHttpClient: NewsApi ApiKey length={(ApiKey ?? string.Empty).Length}", null, "NEWSSERVICE", false); } catch { }

        var resp = await _http.SendAsync(req);
        var respText = await resp.Content.ReadAsStringAsync();
        if (!resp.IsSuccessStatusCode)
        {
          await _log.Db($"NewsHttpClient.NewsApi.NON-SUCCESS {(int)resp.StatusCode} {resp.ReasonPhrase}\n{respText}", null, "NEWSSERVICE", true);
          return null;
        }

        ArticlesResult? body = null;
        try
        {
          body = JsonSerializer.Deserialize<ArticlesResult>(respText);
          // Filter unwanted articles (spam/gambling/affiliate sites)
          if (body?.Articles != null)
          {
            body.Articles = body.Articles
              .Where(a => !IsBlockedArticle(a.Title, a.Description, a.Url))
              .ToList();
            body.TotalResults = body.Articles.Count;
          }
          await _log.Db($"NewsHttpClient.NewsApi: fetched {(body?.Articles?.Count ?? 0)} articles (after filtering)", null, "NEWSSERVICE", true);
        }
        catch (Exception ex)
        {
          await _log.Db("NewsHttpClient.NewsApi - failed to deserialize response: " + ex.Message + "\nRawResponse:\n" + respText, null, "NEWSSERVICE", true);
        }
        return body;
      }
      catch (Exception ex)
      {
        await _log.Db("NewsHttpClient.NewsApi - failed: " + ex.Message, null, "NEWSSERVICE", true);
        return null;
      }
    }

    // MediaStack API implementation
    public async Task<ArticlesResult?> GetTopHeadlinesMediaStackApiAsync(string? q = null, string? language = "en")
    {
      try
      {
        var connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna");
        if (!string.IsNullOrWhiteSpace(connectionString))
        {
          try
          {
            await using var conn = new MySqlConnector.MySqlConnection(connectionString);
            await conn.OpenAsync();

            // Calculate per-day allowance from monthly quota (100 calls/month).
            var nowUtc = DateTime.UtcNow;
            int daysInMonth = DateTime.DaysInMonth(nowUtc.Year, nowUtc.Month);
            int allowedPerDay = Math.Max(1, (int)Math.Floor(100.0 / daysInMonth));

            // Count distinct minute buckets for today (UTC) — batches within the same minute count as one call.
            const string sqlTodayBuckets = "SELECT COUNT(DISTINCT DATE_FORMAT(saved_at, '%Y-%m-%d %H:%i')) FROM news_headlines WHERE DATE(saved_at) = DATE(UTC_TIMESTAMP());";
            await using (var cmd = new MySqlConnector.MySqlCommand(sqlTodayBuckets, conn))
            {
              var cntObj = await cmd.ExecuteScalarAsync();
              var cntToday = cntObj == null || cntObj == DBNull.Value ? 0 : Convert.ToInt32(cntObj);

              if (cntToday >= allowedPerDay)
              {
                await _log.Db($"Skipping MediaStack call: today's batch count ({cntToday}) >= allowed per day ({allowedPerDay}).", null, "NEWSSERVICE", true);
                return null;
              }
            }
          }
          catch (Exception dbEx)
          {
            // If DB check fails, log and continue to attempt the API call (fail-open).
            await _log.Db($"MediaStack rate-check DB query failed: {dbEx.Message}", null, "NEWSSERVICE", true);
          }
        }
      }
      catch (Exception exCheck)
      {
        await _log.Db($"Unexpected error during MediaStack rate-check: {exCheck.Message}", null, "NEWSSERVICE", true);
      }

      try
      {
        var apiKey = _config.GetValue<string>("MediaStack:ApiKey") ?? string.Empty;
        var builder = new UriBuilder("http://api.mediastack.com/v1/news");
        var query = HttpUtility.ParseQueryString(string.Empty);
        if (!string.IsNullOrWhiteSpace(q)) query["keywords"] = q;
        query["languages"] = language ?? "en";
        query["access_key"] = apiKey;
        builder.Query = query.ToString();

        var req = new HttpRequestMessage(HttpMethod.Get, builder.ToString());
        var userAgent = "maxhanna-server/1.0 (+https://github.com/maxhanna/BugHosted)";
        try { req.Headers.UserAgent.ParseAdd(userAgent); } catch { req.Headers.Add("User-Agent", userAgent); }

        var resp = await _http.SendAsync(req);
        var respText = await resp.Content.ReadAsStringAsync();
        if (!resp.IsSuccessStatusCode)
        {
          await _log.Db($"NewsHttpClient.MediaStack.NON-SUCCESS {(int)resp.StatusCode} {resp.ReasonPhrase}\n{respText}", null, "NEWSSERVICE", true);
          return null;
        }

        // MediaStack response shape is different; parse into a dynamic object then map to ArticlesResult
        try
        {
          using var doc = JsonDocument.Parse(respText);
          var root = doc.RootElement;
          var data = root.GetProperty("data");
          var result = new ArticlesResult { Status = NewsStatuses.Ok, TotalResults = data.GetArrayLength(), Articles = new List<maxhanna.Server.Controllers.DataContracts.News.Article>() };
          foreach (var item in data.EnumerateArray())
          {
            var art = new maxhanna.Server.Controllers.DataContracts.News.Article();
            // Map common fields where possible
            if (item.TryGetProperty("author", out var author)) art.Author = author.GetString();
            if (item.TryGetProperty("title", out var title)) art.Title = title.GetString();
            if (item.TryGetProperty("description", out var desc)) art.Description = desc.GetString();
            if (item.TryGetProperty("url", out var url)) art.Url = url.GetString();
            if (item.TryGetProperty("image", out var image)) art.UrlToImage = image.GetString();
            if (item.TryGetProperty("published_at", out var pub))
            {
              if (DateTime.TryParse(pub.GetString(), out var dt)) art.PublishedAt = dt;
            }
            // MediaStack doesn't include content full body in many plans; leave Content as null or description
            art.Content = art.Content ?? art.Description;
            // Source mapping
            var source = new maxhanna.Server.Controllers.DataContracts.News.ApiSource { Id = null, Name = null };
            if (item.TryGetProperty("source", out var sourceObj))
            {
              if (sourceObj.ValueKind == JsonValueKind.Object)
              {
                if (sourceObj.TryGetProperty("name", out var sname)) source.Name = sname.GetString();
              }
              else if (sourceObj.ValueKind == JsonValueKind.String)
              {
                source.Name = sourceObj.GetString();
              }
            }
            else if (item.TryGetProperty("source_id", out var sid))
            {
              source.Id = sid.GetString();
            }
            art.Source = source;
            // Skip blocked articles (spam/gambling/affiliate URLs)
            if (IsBlockedArticle(art.Title, art.Description, art.Url))
            {
              continue;
            }
            result.Articles.Add(art);
          }
          await _log.Db($"NewsHttpClient.MediaStack: fetched {(result?.Articles?.Count ?? 0)} articles", null, "NEWSSERVICE", true);
          return result;
        }
        catch (Exception ex)
        {
          await _log.Db("NewsHttpClient.MediaStack - failed to parse/map response: " + ex.Message + "\nRawResponse:\n" + respText, null, "NEWSSERVICE", true);
          return null;
        }
      }
      catch (Exception ex)
      {
        await _log.Db("NewsHttpClient.MediaStack - failed: " + ex.Message, null, "NEWSSERVICE", true);
        return null;
      }
    }

    // NewsData.io API implementation (free plan: 200 credits/day, up to 10 articles per credit).
    public async Task<ArticlesResult?> GetTopHeadlinesNewsDataApiAsync(string? q = null, string? language = "en")
    {
      var apiKey = _config.GetValue<string>("NewsDataIO:ApiKey") ?? string.Empty;
      if (string.IsNullOrWhiteSpace(apiKey))
      {
        await _log.Db("NewsHttpClient.NewsData: ApiKey is not configured.", null, "NEWSSERVICE", true);
        return null;
      }

      // One request asks for 10 articles, which costs 1 credit. Spread the daily credit
      // budget evenly over the day: allow dailyCredits/24 calls per UTC hour.
      const int requestSize = 10;
      const int articlesPerCredit = 10;
      int dailyCredits = Math.Max(1, _config.GetValue<int?>("NewsDataIO:DailyCredits") ?? 200);
      int creditsPerCall = Math.Max(1, (int)Math.Ceiling(requestSize / (double)articlesPerCredit));
      int allowedPerDay = Math.Max(1, dailyCredits / creditsPerCall);
      int allowedPerHour = Math.Max(1, allowedPerDay / 24);

      try
      {
        var connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna");
        if (!string.IsNullOrWhiteSpace(connectionString))
        {
          try
          {
            await using var conn = new MySqlConnector.MySqlConnection(connectionString);
            await conn.OpenAsync();

            // Count distinct minute buckets (batches) saved today and in this UTC hour.
            const string sqlTodayBuckets = "SELECT COUNT(DISTINCT DATE_FORMAT(saved_at, '%Y-%m-%d %H:%i')) FROM news_headlines WHERE DATE(saved_at) = DATE(UTC_TIMESTAMP());";
            const string sqlHourBuckets = "SELECT COUNT(DISTINCT DATE_FORMAT(saved_at, '%Y-%m-%d %H:%i')) FROM news_headlines WHERE saved_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL MINUTE(UTC_TIMESTAMP()) MINUTE) AND DATE(saved_at) = DATE(UTC_TIMESTAMP());";
            await using (var cmd = new MySqlConnector.MySqlCommand(sqlTodayBuckets, conn))
            {
              var cntObj = await cmd.ExecuteScalarAsync();
              var cntToday = cntObj == null || cntObj == DBNull.Value ? 0 : Convert.ToInt32(cntObj);
              if (cntToday >= allowedPerDay)
              {
                await _log.Db($"Skipping NewsData call: today's batch count ({cntToday}) >= allowed per day ({allowedPerDay}).", null, "NEWSSERVICE", true);
                return null;
              }
            }
            await using (var cmd = new MySqlConnector.MySqlCommand(sqlHourBuckets, conn))
            {
              var cntObj = await cmd.ExecuteScalarAsync();
              var cntHour = cntObj == null || cntObj == DBNull.Value ? 0 : Convert.ToInt32(cntObj);
              if (cntHour >= allowedPerHour)
              {
                await _log.Db($"Skipping NewsData call: this hour's batch count ({cntHour}) >= allowed per hour ({allowedPerHour}).", null, "NEWSSERVICE", true);
                return null;
              }
            }
          }
          catch (Exception dbEx)
          {
            // If DB check fails, log and continue to attempt the API call (fail-open).
            await _log.Db($"NewsData rate-check DB query failed: {dbEx.Message}", null, "NEWSSERVICE", true);
          }
        }
      }
      catch (Exception exCheck)
      {
        await _log.Db($"Unexpected error during NewsData rate-check: {exCheck.Message}", null, "NEWSSERVICE", true);
      }

      try
      {
        var builder = new UriBuilder("https://newsdata.io/api/2/news");
        var query = HttpUtility.ParseQueryString(string.Empty);
        query["apikey"] = apiKey;
        query["language"] = string.IsNullOrWhiteSpace(language) ? "en" : language;
        if (!string.IsNullOrWhiteSpace(q)) query["q"] = q;
        query["size"] = requestSize.ToString(CultureInfo.InvariantCulture);
        builder.Query = query.ToString();

        var req = new HttpRequestMessage(HttpMethod.Get, builder.ToString());
        var userAgent = "maxhanna-server/1.0 (+https://github.com/maxhanna/BugHosted)";
        try { req.Headers.UserAgent.ParseAdd(userAgent); } catch { req.Headers.Add("User-Agent", userAgent); }

        var resp = await _http.SendAsync(req);
        var respText = await resp.Content.ReadAsStringAsync();
        if (!resp.IsSuccessStatusCode)
        {
          await _log.Db($"NewsHttpClient.NewsData.NON-SUCCESS {(int)resp.StatusCode} {resp.ReasonPhrase}\n{respText}", null, "NEWSSERVICE", true);
          return null;
        }

        try
        {
          var result = ParseNewsDataResponse(respText);
          if (result == null)
          {
            await _log.Db("NewsHttpClient.NewsData: API returned an error or no results.\n" + respText, null, "NEWSSERVICE", true);
            return null;
          }
          await _log.Db($"NewsHttpClient.NewsData: fetched {(result.Articles?.Count ?? 0)} articles", null, "NEWSSERVICE", true);
          return result;
        }
        catch (Exception ex)
        {
          await _log.Db("NewsHttpClient.NewsData - failed to parse/map response: " + ex.Message + "\nRawResponse:\n" + respText, null, "NEWSSERVICE", true);
          return null;
        }
      }
      catch (Exception ex)
      {
        await _log.Db("NewsHttpClient.NewsData - failed: " + ex.Message, null, "NEWSSERVICE", true);
        return null;
      }
    }

    public static ArticlesResult? ParseNewsDataResponse(string respText)
    {
      using var doc = JsonDocument.Parse(respText);
      var root = doc.RootElement;
      if (root.ValueKind != JsonValueKind.Object) return null;
      var status = root.TryGetProperty("status", out var statusEl) && statusEl.ValueKind == JsonValueKind.String
        ? statusEl.GetString() : null;
      if (!string.Equals(status, "success", StringComparison.OrdinalIgnoreCase)) return null;
      if (!root.TryGetProperty("results", out var results) || results.ValueKind != JsonValueKind.Array) return null;

      var mapped = new ArticlesResult
      {
        Status = NewsStatuses.Ok,
        Articles = new List<maxhanna.Server.Controllers.DataContracts.News.Article>(),
      };
      foreach (var item in results.EnumerateArray())
      {
        if (item.ValueKind != JsonValueKind.Object) continue;
        var art = new maxhanna.Server.Controllers.DataContracts.News.Article();
        if (TryGetString(item, "title", out var title)) art.Title = title;
        // API v2 uses url/meta_description/media/published_at/source; keep v1 fallbacks too.
        if (TryGetString(item, "url", out var url) || TryGetString(item, "link", out url)) art.Url = url;
        if (TryGetString(item, "meta_description", out var metaDescription) || TryGetString(item, "description", out metaDescription))
          art.Description = metaDescription;

        string? content = null;
        if (TryGetString(item, "content", out var rawContent) && !IsPlanNotice(rawContent)) content = rawContent;
        if (content == null && item.TryGetProperty("ai", out var ai) && ai.ValueKind == JsonValueKind.Object
          && TryGetString(ai, "summary", out var aiSummary) && !IsPlanNotice(aiSummary))
        {
          content = aiSummary;
        }
        art.Content = content ?? art.Description;

        if (item.TryGetProperty("media", out var media) && media.ValueKind == JsonValueKind.Object
          && TryGetString(media, "image_url", out var mediaImage))
        {
          art.UrlToImage = mediaImage;
        }
        else if (TryGetString(item, "image_url", out var image))
        {
          art.UrlToImage = image;
        }

        string? publishedText = null;
        if (!TryGetString(item, "published_at", out publishedText)) TryGetString(item, "pubDate", out publishedText);
        if (!string.IsNullOrWhiteSpace(publishedText)
          && DateTime.TryParse(publishedText, CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var published))
        {
          art.PublishedAt = published;
        }
        if (item.TryGetProperty("creator", out var creator))
        {
          if (creator.ValueKind == JsonValueKind.Array)
          {
            var names = creator.EnumerateArray()
              .Where(entry => entry.ValueKind == JsonValueKind.String)
              .Select(entry => entry.GetString())
              .Where(name => !string.IsNullOrWhiteSpace(name))
              .ToList();
            if (names.Count > 0) art.Author = string.Join(", ", names);
          }
          else if (creator.ValueKind == JsonValueKind.String)
          {
            art.Author = creator.GetString();
          }
        }
        var source = new maxhanna.Server.Controllers.DataContracts.News.ApiSource();
        if (item.TryGetProperty("source", out var sourceObj) && sourceObj.ValueKind == JsonValueKind.Object)
        {
          if (TryGetString(sourceObj, "url", out var sourceUrl)) source.Id = sourceUrl;
          if (TryGetString(sourceObj, "name", out var sourceName)) source.Name = sourceName;
        }
        else
        {
          if (TryGetString(item, "source_id", out var sourceId)) source.Id = sourceId;
          if (TryGetString(item, "source_name", out var legacySourceName)) source.Name = legacySourceName;
        }
        art.Source = source;
        if (art.Content == null && !IsPlanNotice(art.Description)) art.Content = art.Description;
        if (art.Description != null && IsPlanNotice(art.Description)) art.Description = null;
        if (IsBlockedArticle(art.Title, art.Description, art.Url)) continue;
        mapped.Articles!.Add(art);
      }
      mapped.TotalResults = mapped.Articles!.Count;
      return mapped;
    }

    private static bool TryGetString(JsonElement obj, string name, out string? value)
    {
      value = null;
      if (!obj.TryGetProperty(name, out var el) || el.ValueKind != JsonValueKind.String) return false;
      value = el.GetString();
      return value != null;
    }

    // Free plans put a notice string in paid-only fields (content, ai.summary). Treat it as no value.
    public static bool IsPlanNotice(string? text)
    {
      if (string.IsNullOrWhiteSpace(text)) return false;
      var trimmed = text.Trim();
      if (trimmed.Length > 120) return false;
      return trimmed.IndexOf("ONLY AVAILABLE IN PAID PLANS", StringComparison.OrdinalIgnoreCase) >= 0
        || trimmed.IndexOf("ONLY AVAILABLE IN CORPORATE PLANS", StringComparison.OrdinalIgnoreCase) >= 0;
    }

    // Block known spammy/gambling/affiliate content
    private static bool IsBlockedArticle(string? title, string? description, string? url)
    {
      if (!string.IsNullOrWhiteSpace(title))
      {
        if (title.IndexOf("free spins", StringComparison.OrdinalIgnoreCase) >= 0) return true;
        if (title.IndexOf("casino", StringComparison.OrdinalIgnoreCase) >= 0) return true;
      }
      if (!string.IsNullOrWhiteSpace(description))
      {
        if (description.IndexOf("free spins", StringComparison.OrdinalIgnoreCase) >= 0) return true;
        if (description.IndexOf("casino", StringComparison.OrdinalIgnoreCase) >= 0) return true;
      }
      if (!string.IsNullOrWhiteSpace(url) && url.IndexOf("apunkachoice", StringComparison.OrdinalIgnoreCase) >= 0) return true;
      return false;
    }

    // Combined facade: call a single provider (preferred via config) and fallback to the other. Do not call both concurrently.
    public async Task<ArticlesResult?> GetTopHeadlinesAsync(string? q = null, string? language = "en")
    {
      try
      {
        // Round-robin across providers to spread calls over their quotas.
        string[] order;
        lock (_providerLock)
        {
          if (string.Equals(_lastProviderUsed, "MediaStack", StringComparison.OrdinalIgnoreCase))
            order = new[] { "NewsApi", "NewsData", "MediaStack" };
          else if (string.Equals(_lastProviderUsed, "NewsApi", StringComparison.OrdinalIgnoreCase))
            order = new[] { "NewsData", "MediaStack", "NewsApi" };
          else
            order = new[] { "MediaStack", "NewsApi", "NewsData" };
        }

        foreach (var provider in order)
        {
          ArticlesResult? result = provider switch
          {
            "NewsApi" => await GetTopHeadlinesNewsApiAsync(q, language),
            "MediaStack" => await GetTopHeadlinesMediaStackApiAsync(q, language),
            "NewsData" => await GetTopHeadlinesNewsDataApiAsync(q, language),
            _ => null,
          };
          if (result != null)
          {
            lock (_providerLock) { _lastProviderUsed = provider; }
            return result;
          }
        }

        return null;
      }
      catch (Exception ex)
      {
        await _log.Db("NewsHttpClient.GetTopHeadlinesAsync failed: " + ex.Message, null, "NEWSSERVICE", true);
        // As a last resort, try all providers sequentially.
        try
        {
          return await GetTopHeadlinesNewsApiAsync(q, language)
            ?? await GetTopHeadlinesMediaStackApiAsync(q, language)
            ?? await GetTopHeadlinesNewsDataApiAsync(q, language);
        }
        catch { return null; }
      }
    }
  }
}
