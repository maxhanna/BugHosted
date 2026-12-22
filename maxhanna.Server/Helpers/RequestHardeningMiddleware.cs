using Microsoft.AspNetCore.Http.Features;
using Microsoft.Extensions.Caching.Memory;
using maxhanna.Server.Services;

namespace maxhanna.Server.Helpers
{
  /// <summary>
  /// Rejects malformed and scanner-style URLs before static files or the SPA
  /// fallback touch the filesystem. It also applies a per-IP request cap and
  /// briefly blocks an IP that keeps sending hostile paths.
  /// </summary>
  public sealed class RequestHardeningMiddleware
  {
    public const int DefaultRequestsPerMinute = 1800;
    public const int DefaultProbeThreshold = 5;
    public const int DefaultProbeWindowMinutes = 15;
    public const int DefaultAutoBlockMinutes = 60;
    private const int MaxPathLength = 2048;
    private const int MaxRawTargetLength = 8192;

    private static readonly string[] SuspiciousPathMarkers =
    {
      "asp.net",
      "webadminfiles",
      "microsoft.net",
      "winsxs",
      "httpcontext",
      "nemesiis",
      "end sub",
      "shared sub",
      "cmd.exe",
      "powershell",
      "/bin/sh",
      "/etc/passwd",
      "win.ini",
      "eval(",
      "base64_decode",
      "(x(",
      ".aspx",
      ".ashx",
      ".asmx",
      ".axd",
      ".php",
      ".jsp",
      ".cgi",
      "/wp-admin",
      "/wp-login",
      "/wp-content",
      "/xmlrpc.php",
      "/phpmyadmin",
      "/.env",
      "/.git",
      "/.svn",
      "/.hg",
      "/.aws",
      "/.ssh",
      "/cgi-bin",
      "/actuator",
      "/server-status",
      "/vendor/phpunit",
      "/composer.lock"
    };

    private readonly RequestDelegate _next;

    public RequestHardeningMiddleware(RequestDelegate next)
    {
      _next = next;
    }

    public async Task InvokeAsync(HttpContext context, IConfiguration config, IMemoryCache cache)
    {
      string method = context.Request.Method;
      if (!IsAllowedMethod(method))
      {
        context.Response.Headers.Allow = "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS";
        await RejectAsync(context, StatusCodes.Status405MethodNotAllowed);
        return;
      }

      string clientIp = IpBanService.GetClientAddress(context);
      string blockKey = "hardening:block:" + clientIp;
      if (cache.TryGetValue(blockKey, out _))
      {
        await RejectAsync(context, StatusCodes.Status404NotFound);
        return;
      }

      string rawTarget = context.Features.Get<IHttpRequestFeature>()?.RawTarget
        ?? context.Request.Path.Value
        ?? string.Empty;
      if (rawTarget.Length > MaxRawTargetLength)
      {
        await RejectAsync(context, StatusCodes.Status414UriTooLong);
        return;
      }

      string rawPath = GetRawPath(rawTarget);
      string decodedPath = context.Request.Path.Value ?? string.Empty;
      if (rawPath.Length > MaxPathLength || decodedPath.Length > MaxPathLength)
      {
        await RejectAsync(context, StatusCodes.Status414UriTooLong);
        return;
      }

      if (LooksHostile(decodedPath, rawPath))
      {
        string connectionString = config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
        string target = rawTarget.Length > 180 ? rawTarget[..180] : rawTarget;
        await IpBanService.BlackholeIpAsync(
          connectionString, clientIp, $"Automatic: cyber attack command ({method} {target})");
        Console.WriteLine($"Blackholed {clientIp} for a cyber attack command: {method} {target}");
        RecordProbe(cache, clientIp, config);
        context.Abort();
        return;
      }

      if (IsRateLimited(context.Request.Method, cache, clientIp, config, out int retryAfterSeconds))
      {
        await RejectAsync(context, StatusCodes.Status429TooManyRequests);
        context.Response.Headers.RetryAfter = retryAfterSeconds.ToString();
        return;
      }

      await _next(context);
    }

    private static bool IsAllowedMethod(string method)
    {
      return HttpMethods.IsGet(method)
        || HttpMethods.IsHead(method)
        || HttpMethods.IsPost(method)
        || HttpMethods.IsPut(method)
        || HttpMethods.IsPatch(method)
        || HttpMethods.IsDelete(method)
        || HttpMethods.IsOptions(method);
    }

    private static string GetRawPath(string rawTarget)
    {
      int queryIndex = rawTarget.IndexOf('?');
      return queryIndex >= 0 ? rawTarget[..queryIndex] : rawTarget;
    }

    private static bool LooksHostile(string decodedPath, string rawPath)
    {
      if (HasForbiddenCharacter(decodedPath) || HasForbiddenCharacter(rawPath))
      {
        return true;
      }
      if (HasTraversalOrMarker(decodedPath))
      {
        return true;
      }

      // Check once more for double-encoded probes. A normal encoded slash or
      // file name survives this pass without hitting a forbidden pattern.
      string inspected = rawPath;
      for (int pass = 0; pass < 2 && inspected.IndexOf('%') >= 0; pass++)
      {
        string next;
        try
        {
          next = Uri.UnescapeDataString(inspected);
        }
        catch (UriFormatException)
        {
          return true;
        }
        if (HasForbiddenCharacter(next) || HasTraversalOrMarker(next))
        {
          return true;
        }
        if (next == inspected)
        {
          break;
        }
        inspected = next;
      }
      return false;
    }

    private static bool HasForbiddenCharacter(string value)
    {
      foreach (char c in value)
      {
        if (char.IsControl(c))
        {
          return true;
        }
        if (c == '"' || c == '<' || c == '>' || c == '|' || c == ':'
          || c == '*' || c == '?' || c == '\\')
        {
          return true;
        }
        if (c == '\u2028' || c == '\u2029')
        {
          return true;
        }
        if ((c >= '\u202A' && c <= '\u202E') || (c >= '\u2066' && c <= '\u2069'))
        {
          return true;
        }
      }
      return false;
    }

    private static bool HasTraversalOrMarker(string value)
    {
      string lower = value.ToLowerInvariant();
      if (lower.EndsWith(".asp", StringComparison.Ordinal))
      {
        return true;
      }
      foreach (string marker in SuspiciousPathMarkers)
      {
        if (lower.Contains(marker, StringComparison.Ordinal))
        {
          return true;
        }
      }
      foreach (string segment in value.Split('/', '\\'))
      {
        if (segment == "..")
        {
          return true;
        }
      }
      return false;
    }

    private static bool IsRateLimited(
      string method,
      IMemoryCache cache,
      string clientIp,
      IConfiguration config,
      out int retryAfterSeconds)
    {
      retryAfterSeconds = 0;
      if (HttpMethods.IsOptions(method))
      {
        return false;
      }
      int limit = config.GetValue<int?>("Hardening:RequestsPerMinute") ?? DefaultRequestsPerMinute;
      if (limit <= 0)
      {
        return false;
      }

      string key = "hardening:rate:" + clientIp;
      DateTime now = DateTime.UtcNow;
      string windowKey = now.ToString("yyyyMMddHHmm");
      RateBucket? bucket = cache.Get<RateBucket>(key);
      if (bucket is null || bucket.WindowKey != windowKey)
      {
        bucket = new RateBucket { WindowKey = windowKey, Count = 0 };
        cache.Set(key, bucket, TimeSpan.FromMinutes(2));
      }

      int count;
      lock (bucket)
      {
        bucket.Count++;
        count = bucket.Count;
      }
      if (count <= limit)
      {
        return false;
      }

      int secondsLeft = 60 - now.Second;
      retryAfterSeconds = Math.Max(1, secondsLeft);
      return true;
    }

    private static void RecordProbe(IMemoryCache cache, string clientIp, IConfiguration config)
    {
      int threshold = config.GetValue<int?>("Hardening:ProbeThreshold") ?? DefaultProbeThreshold;
      if (threshold <= 0)
      {
        return;
      }
      int windowMinutes = config.GetValue<int?>("Hardening:ProbeWindowMinutes") ?? DefaultProbeWindowMinutes;
      int blockMinutes = config.GetValue<int?>("Hardening:AutoBlockMinutes") ?? DefaultAutoBlockMinutes;

      string key = "hardening:probe:" + clientIp;
      DateTime now = DateTime.UtcNow;
      ProbeWindow? window = cache.Get<ProbeWindow>(key);
      if (window is null || now - window.StartedAt >= TimeSpan.FromMinutes(Math.Max(1, windowMinutes)))
      {
        window = new ProbeWindow { StartedAt = now, Count = 0 };
        cache.Set(key, window, TimeSpan.FromMinutes(Math.Max(1, windowMinutes)));
      }

      int count;
      lock (window)
      {
        window.Count++;
        count = window.Count;
      }
      if (count >= threshold && blockMinutes > 0)
      {
        cache.Set("hardening:block:" + clientIp, true, TimeSpan.FromMinutes(blockMinutes));
        cache.Remove(key);
      }
    }

    private static Task RejectAsync(HttpContext context, int statusCode)
    {
      if (context.Response.HasStarted)
      {
        context.Abort();
        return Task.CompletedTask;
      }
      context.Response.Clear();
      context.Response.StatusCode = statusCode;
      context.Response.ContentLength = 0;
      context.Response.Headers.CacheControl = "no-store";
      return Task.CompletedTask;
    }

    private sealed class RateBucket
    {
      public string WindowKey { get; set; } = string.Empty;
      public int Count { get; set; }
    }

    private sealed class ProbeWindow
    {
      public DateTime StartedAt { get; set; }
      public int Count { get; set; }
    }
  }
}
