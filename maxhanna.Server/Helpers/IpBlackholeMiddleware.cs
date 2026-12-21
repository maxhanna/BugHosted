using maxhanna.Server.Services;

namespace maxhanna.Server.Helpers
{
  /// <summary>
  /// Drops every request from a blackholed IP before any endpoint runs.
  /// The connection is aborted with no HTTP response, so the site looks dead
  /// to that address.
  /// </summary>
  public sealed class IpBlackholeMiddleware
  {
    private readonly RequestDelegate _next;

    public IpBlackholeMiddleware(RequestDelegate next)
    {
      _next = next;
    }

    public async Task InvokeAsync(HttpContext context, IConfiguration config)
    {
      string connectionString = config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
      string clientIp = IpBanService.GetClientAddress(context);
      if (await IpBanService.IsIpBlackholedAsync(connectionString, clientIp))
      {
        context.Abort();
        return;
      }
      await _next(context);
    }
  }
}
