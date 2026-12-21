using System.Net;
using Microsoft.AspNetCore.HttpOverrides;

namespace maxhanna.Server.Helpers
{
  /// <summary>
  /// Forwarded headers are accepted only from the local reverse proxy
  /// (Express on loopback). A direct client cannot spoof X-Forwarded-For to
  /// change the address used by rate limits or bans.
  /// </summary>
  public static class ForwardedHeadersPolicy
  {
    public static ForwardedHeadersOptions Create()
    {
      var options = new ForwardedHeadersOptions
      {
        ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto,
        ForwardLimit = 1,
      };

      options.KnownProxies.Clear();
      options.KnownNetworks.Clear();
      options.KnownProxies.Add(IPAddress.Loopback);
      options.KnownProxies.Add(IPAddress.IPv6Loopback);
      options.KnownNetworks.Add(new Microsoft.AspNetCore.HttpOverrides.IPNetwork(IPAddress.Parse("127.0.0.0"), 8));
      return options;
    }
  }
}
