using maxhanna.Server.Helpers;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace maxhanna.Server.Tests;

public sealed class SecurityHeadersMiddlewareTests
{
  [Fact]
  public async Task AddsSecurityHeadersToANormalResponse()
  {
    int nextCalls = 0;
    var context = CreateContext("/health");
    var responseFeature = (TestResponseFeature)context.Features.Get<IHttpResponseFeature>()!;
    var config = new ConfigurationBuilder().Build();
    var cache = new MemoryCache(new MemoryCacheOptions());
    var hardening = new RequestHardeningMiddleware(ctx =>
    {
      nextCalls++;
      ctx.Response.StatusCode = StatusCodes.Status204NoContent;
      return Task.CompletedTask;
    });
    var middleware = new SecurityHeadersMiddleware(ctx => hardening.InvokeAsync(ctx, config, cache));

    await middleware.InvokeAsync(context);
    await responseFeature.FireOnStartingAsync();

    Assert.Equal(1, nextCalls);
    Assert.Equal(StatusCodes.Status204NoContent, context.Response.StatusCode);
    AssertSecurityHeaders(context);
  }

  [Fact]
  public async Task AddsSecurityHeadersToARejectedRequest()
  {
    int nextCalls = 0;
    var context = CreateContext("/wp-login.php");
    var responseFeature = (TestResponseFeature)context.Features.Get<IHttpResponseFeature>()!;
    var config = new ConfigurationBuilder().Build();
    var cache = new MemoryCache(new MemoryCacheOptions());
    var hardening = new RequestHardeningMiddleware(_ =>
    {
      nextCalls++;
      return Task.CompletedTask;
    });
    var middleware = new SecurityHeadersMiddleware(ctx => hardening.InvokeAsync(ctx, config, cache));

    await middleware.InvokeAsync(context);
    await responseFeature.FireOnStartingAsync();

    Assert.Equal(0, nextCalls);
    Assert.Equal(StatusCodes.Status404NotFound, context.Response.StatusCode);
    AssertSecurityHeaders(context);
  }

  private static void AssertSecurityHeaders(HttpContext context)
  {
    Assert.Equal("nosniff", context.Response.Headers["X-Content-Type-Options"].ToString());
    Assert.Equal("SAMEORIGIN", context.Response.Headers["X-Frame-Options"].ToString());
    Assert.Equal("strict-origin-when-cross-origin", context.Response.Headers["Referrer-Policy"].ToString());
    Assert.Equal("camera=(self), microphone=(self), geolocation=(self)", context.Response.Headers["Permissions-Policy"].ToString());
  }

  private static DefaultHttpContext CreateContext(string path)
  {
    var context = new DefaultHttpContext();
    context.Features.Set<IHttpResponseFeature>(new TestResponseFeature());
    context.Request.Method = HttpMethods.Get;
    context.Request.Path = path;
    return context;
  }

  private sealed class TestResponseFeature : IHttpResponseFeature
  {
    private readonly List<(Func<object, Task> Callback, object State)> _onStarting = new();

    public int StatusCode { get; set; } = StatusCodes.Status200OK;
    public string? ReasonPhrase { get; set; }
    public IHeaderDictionary Headers { get; set; } = new HeaderDictionary();
    public Stream Body { get; set; } = new MemoryStream();
    public bool HasStarted { get; private set; }

    public void OnStarting(Func<object, Task> callback, object state)
    {
      _onStarting.Add((callback, state));
    }

    public void OnCompleted(Func<object, Task> callback, object state)
    {
    }

    public async Task FireOnStartingAsync()
    {
      if (HasStarted) return;
      HasStarted = true;
      foreach (var (callback, state) in _onStarting)
      {
        await callback(state);
      }
    }
  }
}
