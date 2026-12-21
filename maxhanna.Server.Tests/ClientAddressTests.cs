using System.Net;
using maxhanna.Server.Services;
using Microsoft.AspNetCore.Http;
using Xunit;

namespace maxhanna.Server.Tests;

public sealed class ClientAddressTests
{
  [Fact]
  public void IgnoresSpoofedForwardedForFromADirectClient()
  {
    var context = new DefaultHttpContext();
    context.Connection.RemoteIpAddress = IPAddress.Parse("198.51.100.10");
    context.Request.Headers["X-Forwarded-For"] = "203.0.113.99";

    Assert.Equal("198.51.100.10", IpBanService.GetClientAddress(context));
  }

  [Fact]
  public void UsesTheAddressResolvedByTheForwardedHeadersMiddleware()
  {
    var context = new DefaultHttpContext();
    context.Connection.RemoteIpAddress = IPAddress.Parse("::ffff:198.51.100.11");
    context.Request.Headers["X-Forwarded-For"] = "203.0.113.99";

    Assert.Equal("198.51.100.11", IpBanService.GetClientAddress(context));
  }

  [Fact]
  public void DoesNotReadTheRawHeaderFromALoopbackWithoutTrustedProxyProcessing()
  {
    var context = new DefaultHttpContext();
    context.Connection.RemoteIpAddress = IPAddress.Loopback;
    context.Request.Headers["X-Forwarded-For"] = "203.0.113.99";

    Assert.Equal("127.0.0.1", IpBanService.GetClientAddress(context));
  }
}
