namespace maxhanna.Server.Helpers
{
  /// <summary>
  /// Answers a malformed request, or a request whose client has gone, with a
  /// plain 400. Without this the hosting layer records a disconnect the browser
  /// caused - closing a tab mid-upload, for example - as an unhandled error.
  /// </summary>
  public sealed class ClientDisconnectMiddleware
  {
    private readonly RequestDelegate _next;

    public ClientDisconnectMiddleware(RequestDelegate next)
    {
      _next = next;
    }

    public async Task InvokeAsync(HttpContext context)
    {
      try
      {
        await _next(context);
      }
      catch (BadHttpRequestException)
      {
        MarkBadRequest(context);
      }
      catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested)
      {
        MarkBadRequest(context);
      }
    }

    private static void MarkBadRequest(HttpContext context)
    {
      if (context.Response.HasStarted)
      {
        return;
      }
      context.Response.Clear();
      context.Response.StatusCode = StatusCodes.Status400BadRequest;
    }
  }
}
