using Microsoft.AspNetCore.StaticFiles;

namespace maxhanna.Server.Helpers
{
  /// <summary>
  /// Cache policy for the client this server stands up. The game's art, models
  /// and sounds are large and named by hand, while Angular's bundles carry a
  /// content hash in their name. Without headers a returning visitor revalidates
  /// the whole client; with them only the shell is checked and every other file
  /// is simply reused.
  /// </summary>
  public static class StaticAssetCache
  {
    /// <summary>An hour of silence, then the old copy is served while it refreshes.</summary>
    public const string HandNamedAssets = "public, max-age=3600, stale-while-revalidate=604800";

    /// <summary>Angular rewrites the file name whenever the bytes change, so pin it.</summary>
    public const string HashedBundle = "public, max-age=31536000, immutable";

    /// <summary>The shell names the current bundles; caching it would strand visitors on old ones.</summary>
    public const string Shell = "no-cache, must-revalidate";

    public const string EverythingElse = "public, max-age=86400";

    public static void Apply(StaticFileResponseContext context)
    {
      var path = context.Context.Request.Path.Value ?? string.Empty;
      var headers = context.Context.Response.Headers;
      if (IsShell(path))
      {
        headers.CacheControl = Shell;
        return;
      }
      if (path.StartsWith("/assets/", StringComparison.OrdinalIgnoreCase))
      {
        // Art, models, sounds and worlds: hand-named, so they cannot be immortal.
        headers.CacheControl = HandNamedAssets;
        return;
      }
      if (IsHashedBundle(path))
      {
        headers.CacheControl = HashedBundle;
        return;
      }
      headers.CacheControl = EverythingElse;
    }

    private static bool IsShell(string path) =>
      path.EndsWith("index.html", StringComparison.OrdinalIgnoreCase)
      || path.EndsWith("firebase-messaging-sw.js", StringComparison.OrdinalIgnoreCase);

    /// <summary>A bundle Angular emitted, e.g. <c>/main-3B2WTYEO.js</c>.</summary>
    private static bool IsHashedBundle(string path)
    {
      if (!path.EndsWith(".js", StringComparison.OrdinalIgnoreCase)
        && !path.EndsWith(".css", StringComparison.OrdinalIgnoreCase))
      {
        return false;
      }
      var name = Path.GetFileNameWithoutExtension(path);
      var dash = name.LastIndexOf('-');
      return dash > 0 && name.Length - dash - 1 >= 8;
    }
  }
}
