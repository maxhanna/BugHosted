using System.Net;
using maxhanna.Server.Helpers;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace maxhanna.Server.Tests;

public sealed class RequestHardeningMiddlewareTests
{
  private const string ClientIp = "203.0.113.10";
  private const string OtherClientIp = "203.0.113.20";

  [Theory]
  [InlineData("/../etc/passwd")]
  [InlineData("/%2e%2e/%2e%2e/windows/win.ini")]
  [InlineData("/%252e%252e/%252e%252e/windows/win.ini")]
  [InlineData("/wp-login.php")]
  [InlineData("/cgi-bin/../../bin/sh")]
  [InlineData("/%2e%2e%5cwindows%5cwin.ini")]
  [InlineData("/index.html%00.png")]
  public async Task RejectsHostilePathsWithoutCallingNext(string rawTarget)
  {
    var nextCalls = 0;
    var middleware = new RequestHardeningMiddleware(_ =>
    {
      nextCalls++;
      return Task.CompletedTask;
    });
    var context = CreateContext(rawTarget);
    var cache = new MemoryCache(new MemoryCacheOptions());

    await middleware.InvokeAsync(context, CreateConfig(), cache);

    Assert.Equal(StatusCodes.Status404NotFound, context.Response.StatusCode);
    Assert.Equal(0, nextCalls);
    Assert.Equal(0, context.Response.ContentLength);
    Assert.Equal("no-store", context.Response.Headers.CacheControl.ToString());
  }

  [Fact]
  public async Task AllowsNormalPaths()
  {
    var nextCalls = 0;
    var middleware = new RequestHardeningMiddleware(_ =>
    {
      nextCalls++;
      return Task.CompletedTask;
    });
    var context = CreateContext("/assets/hero%20icon.png");
    var cache = new MemoryCache(new MemoryCacheOptions());

    await middleware.InvokeAsync(context, CreateConfig(), cache);

    Assert.Equal(1, nextCalls);
    Assert.NotEqual(StatusCodes.Status404NotFound, context.Response.StatusCode);
  }

  [Fact]
  public async Task CannotSpoofForwardedForToAvoidTheRateLimit()
  {
    var nextCalls = 0;
    var middleware = new RequestHardeningMiddleware(_ =>
    {
      nextCalls++;
      return Task.CompletedTask;
    });
    var config = CreateConfig(new Dictionary<string, string?>
    {
      ["Hardening:RequestsPerMinute"] = "2",
      ["Hardening:ProbeThreshold"] = "0",
    });
    var cache = new MemoryCache(new MemoryCacheOptions());

    for (int attempt = 0; attempt < 2; attempt++)
    {
      var allowed = CreateContext("/api/status", forwardedFor: $"198.51.100.{attempt + 1}");
      await middleware.InvokeAsync(allowed, config, cache);
      Assert.NotEqual(StatusCodes.Status429TooManyRequests, allowed.Response.StatusCode);
    }

    var spoofed = CreateContext("/api/status", forwardedFor: "198.51.100.99");
    await middleware.InvokeAsync(spoofed, config, cache);

    Assert.Equal(StatusCodes.Status429TooManyRequests, spoofed.Response.StatusCode);
    Assert.Equal(2, nextCalls);
  }

  [Fact]
  public async Task RateLimitsRequestsAboveTheConfiguredMinuteLimit()
  {
    var nextCalls = 0;
    var middleware = new RequestHardeningMiddleware(_ =>
    {
      nextCalls++;
      return Task.CompletedTask;
    });
    var config = CreateConfig(new Dictionary<string, string?>
    {
      ["Hardening:RequestsPerMinute"] = "3",
      ["Hardening:ProbeThreshold"] = "0",
    });
    var cache = new MemoryCache(new MemoryCacheOptions());

    for (int attempt = 0; attempt < 3; attempt++)
    {
      var allowed = CreateContext("/api/status");
      await middleware.InvokeAsync(allowed, config, cache);
      Assert.NotEqual(StatusCodes.Status429TooManyRequests, allowed.Response.StatusCode);
    }

    var limited = CreateContext("/api/status");
    await middleware.InvokeAsync(limited, config, cache);

    Assert.Equal(StatusCodes.Status429TooManyRequests, limited.Response.StatusCode);
    Assert.Equal(3, nextCalls);
    Assert.Equal("no-store", limited.Response.Headers.CacheControl.ToString());
    int retryAfter = int.Parse(limited.Response.Headers.RetryAfter.ToString());
    Assert.InRange(retryAfter, 1, 60);
  }

  [Fact]
  public async Task AutoBlocksAClientAfterRepeatedHostilePaths()
  {
    var nextCalls = 0;
    var middleware = new RequestHardeningMiddleware(_ =>
    {
      nextCalls++;
      return Task.CompletedTask;
    });
    var config = CreateConfig(new Dictionary<string, string?>
    {
      ["Hardening:ProbeThreshold"] = "3",
      ["Hardening:ProbeWindowMinutes"] = "15",
      ["Hardening:AutoBlockMinutes"] = "60",
    });
    var cache = new MemoryCache(new MemoryCacheOptions());

    for (int attempt = 0; attempt < 2; attempt++)
    {
      var probe = CreateContext("/wp-admin/setup.php", forwardedFor: $"198.51.100.{attempt + 1}");
      await middleware.InvokeAsync(probe, config, cache);
      Assert.Equal(StatusCodes.Status404NotFound, probe.Response.StatusCode);
    }

    var stillAllowed = CreateContext("/api/status", forwardedFor: "198.51.100.50");
    await middleware.InvokeAsync(stillAllowed, config, cache);
    Assert.Equal(1, nextCalls);

    var thirdProbe = CreateContext("/wp-admin/setup.php", forwardedFor: "198.51.100.51");
    await middleware.InvokeAsync(thirdProbe, config, cache);
    Assert.Equal(StatusCodes.Status404NotFound, thirdProbe.Response.StatusCode);

    var blocked = CreateContext("/api/status", forwardedFor: "198.51.100.52");
    await middleware.InvokeAsync(blocked, config, cache);
    Assert.Equal(StatusCodes.Status404NotFound, blocked.Response.StatusCode);
    Assert.Equal(1, nextCalls);

    var otherClient = CreateContext("/api/status", ip: OtherClientIp);
    await middleware.InvokeAsync(otherClient, config, cache);
    Assert.Equal(2, nextCalls);
  }

  private static DefaultHttpContext CreateContext(
    string rawTarget,
    string ip = ClientIp,
    string? forwardedFor = null)
  {
    var context = new DefaultHttpContext();
    context.Request.Method = HttpMethods.Get;
    context.Connection.RemoteIpAddress = IPAddress.Parse(ip);
    if (forwardedFor is not null)
    {
      context.Request.Headers["X-Forwarded-For"] = forwardedFor;
    }
    var requestFeature = context.Features.Get<IHttpRequestFeature>();
    if (requestFeature is not null)
    {
      requestFeature.RawTarget = rawTarget;
    }

    string rawPath = rawTarget.Split('?', 2)[0];
    try
    {
      context.Request.Path = Uri.UnescapeDataString(rawPath);
    }
    catch (UriFormatException)
    {
      context.Request.Path = rawPath;
    }
    return context;
  }

  private static IConfiguration CreateConfig(Dictionary<string, string?>? values = null)
  {
    return new ConfigurationBuilder()
      .AddInMemoryCollection(values ?? new Dictionary<string, string?>())
      .Build();
  }
}
