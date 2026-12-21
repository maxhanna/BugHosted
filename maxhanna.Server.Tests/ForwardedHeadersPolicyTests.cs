using System.Net;
using maxhanna.Server.Helpers;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace maxhanna.Server.Tests;

public sealed class ForwardedHeadersPolicyTests
{
  [Fact]
  public async Task IgnoresForwardedForFromADirectClient()
  {
    var context = await InvokeAsync("203.0.113.10", "198.51.100.99");

    Assert.Equal(IPAddress.Parse("203.0.113.10"), context.Connection.RemoteIpAddress);
  }

  [Theory]
  [InlineData("127.0.0.1")]
  [InlineData("::1")]
  public async Task AcceptsForwardedForFromLoopbackProxy(string proxyAddress)
  {
    var context = await InvokeAsync(proxyAddress, "198.51.100.20");

    Assert.Equal(IPAddress.Parse("198.51.100.20"), context.Connection.RemoteIpAddress);
  }

  [Fact]
  public async Task AcceptsOnlyOneForwardedHopFromLoopbackProxy()
  {
    var context = await InvokeAsync("127.0.0.1", "203.0.113.99, 198.51.100.20");

    Assert.Equal(IPAddress.Parse("198.51.100.20"), context.Connection.RemoteIpAddress);
  }

  private static async Task<DefaultHttpContext> InvokeAsync(string remoteAddress, string forwardedFor)
  {
    var context = new DefaultHttpContext();
    context.Connection.RemoteIpAddress = IPAddress.Parse(remoteAddress);
    context.Request.Headers["X-Forwarded-For"] = forwardedFor;
    var middleware = new ForwardedHeadersMiddleware(
      _ => Task.CompletedTask,
      NullLoggerFactory.Instance,
      Options.Create(ForwardedHeadersPolicy.Create()));

    await middleware.Invoke(context);
    return context;
  }
}
