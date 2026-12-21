namespace maxhanna.Server.Helpers
{
  /// <summary>
  /// Adds low-risk security headers to every response. Cross-origin resource
  /// policy is left alone so public files can still be embedded off-site.
  /// </summary>
  public sealed class SecurityHeadersMiddleware
  {
    private readonly RequestDelegate _next;

    public SecurityHeadersMiddleware(RequestDelegate next)
    {
      _next = next;
    }

    public Task InvokeAsync(HttpContext context)
    {
      context.Response.OnStarting(() =>
      {
        var headers = context.Response.Headers;
        headers["X-Content-Type-Options"] = "nosniff";
        headers["X-Frame-Options"] = "SAMEORIGIN";
        headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
        headers["Permissions-Policy"] = "camera=(self), microphone=(self), geolocation=(self)";
        return Task.CompletedTask;
      });
      return _next(context);
    }
  }
}
