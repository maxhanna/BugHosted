using System.Xml.Linq;
using MySqlConnector;

namespace maxhanna.Server.Services;

/// <summary>
/// Keeps the catalog sitemaps in step with rows that have public pages:
/// books, memes, music playlists, movie playlists, plants, Top100 entries,
/// recipes and public chats.
/// </summary>
public sealed class CatalogSitemapService
{
  private static readonly string[] BookExtensions =
  {
    "pdf", "epub", "txt", "doc", "docx", "docm", "dot", "dotx", "dotm", "rtf", "odt"
  };

  private static readonly string BookExtensionSql =
    string.Join(",", BookExtensions.Select(extension => $"'{extension}'"));

  private readonly IConfiguration _config;
  private readonly Log _log;
  private readonly SitemapService _sitemap;

  public CatalogSitemapService(IConfiguration config, Log log, SitemapService sitemap)
  {
    _config = config;
    _log = log;
    _sitemap = sitemap;
  }

  public async Task BackfillAsync()
  {
    try { await BackfillBooksAsync(); }
    catch (Exception ex) { await _log.Db("Books sitemap backfill failed: " + ex.Message, null, "SITEMAP", true); }

    try { await BackfillMemesAsync(); }
    catch (Exception ex) { await _log.Db("Memes sitemap backfill failed: " + ex.Message, null, "SITEMAP", true); }

    try { await BackfillMusicAsync(); }
    catch (Exception ex) { await _log.Db("Music sitemap backfill failed: " + ex.Message, null, "SITEMAP", true); }

    try { await BackfillMoviesAsync(); }
    catch (Exception ex) { await _log.Db("Movie sitemap backfill failed: " + ex.Message, null, "SITEMAP", true); }

    try { await BackfillPlantsAsync(); }
    catch (Exception ex) { await _log.Db("Planter sitemap backfill failed: " + ex.Message, null, "SITEMAP", true); }

    try { await BackfillTopAsync(); }
    catch (Exception ex) { await _log.Db("Top100 sitemap backfill failed: " + ex.Message, null, "SITEMAP", true); }

    try { await BackfillRecipesAsync(); }
    catch (Exception ex) { await _log.Db("Recipes sitemap backfill failed: " + ex.Message, null, "SITEMAP", true); }

    try { await BackfillChatsAsync(); }
    catch (Exception ex) { await _log.Db("Chats sitemap backfill failed: " + ex.Message, null, "SITEMAP", true); }
  }

  public async Task SyncBookAsync(int fileId)
  {
    try
    {
      var lastUpdated = await QueryDateAsync(
        $@"
        SELECT COALESCE(f.last_updated, f.upload_date, UTC_TIMESTAMP()) AS last_updated
        FROM maxhanna.file_uploads f
        WHERE f.id = @id
          AND f.is_public = 1
          AND (f.is_folder IS NULL OR f.is_folder = 0)
          AND LOWER(SUBSTRING_INDEX(f.file_name, '.', -1)) IN ({BookExtensionSql})
          AND (REPLACE(f.folder_path, CHAR(92), '/') LIKE '%/Books/%'
               OR REPLACE(f.folder_path, CHAR(92), '/') LIKE '%/Books'
               OR EXISTS (SELECT 1 FROM maxhanna.book_library b WHERE b.file_id = f.id))
        LIMIT 1",
        fileId);

      var url = $"{SitemapService.BaseUrl}/Books/{fileId}";
      if (lastUpdated is null)
      {
        await _sitemap.RemoveAsync(SitemapCategory.Books, url);
        return;
      }

      await _sitemap.UpsertAsync(SitemapCategory.Books, BuildUrl($"/Books/{fileId}", lastUpdated.Value));
    }
    catch (Exception ex)
    {
      await _log.Db($"Book sitemap sync failed for {fileId}: {ex.Message}", null, "SITEMAP", true);
    }
  }

  public async Task SyncMusicPlaylistAsync(int playlistId, string? previousShareToken = null)
  {
    try
    {
      var row = await QueryMusicPlaylistAsync(playlistId);
      var oldUrl = string.IsNullOrWhiteSpace(previousShareToken)
        ? null
        : MusicPlaylistUrl(previousShareToken);

      if (oldUrl is not null && (row is null || !row.IsPublic || row.ShareToken != previousShareToken))
      {
        await _sitemap.RemoveAsync(SitemapCategory.Music, oldUrl);
      }

      if (row is null || !row.IsPublic || string.IsNullOrWhiteSpace(row.ShareToken))
      {
        return;
      }

      await _sitemap.UpsertAsync(
        SitemapCategory.Music,
        BuildUrl($"/Music/{Uri.EscapeDataString(row.ShareToken)}", row.LastUpdated));
    }
    catch (Exception ex)
    {
      await _log.Db($"Music playlist sitemap sync failed for {playlistId}: {ex.Message}", null, "SITEMAP", true);
    }
  }

  public async Task RemoveMusicPlaylistAsync(string? shareToken)
  {
    if (string.IsNullOrWhiteSpace(shareToken)) return;
    try
    {
      await _sitemap.RemoveAsync(SitemapCategory.Music, MusicPlaylistUrl(shareToken));
    }
    catch (Exception ex)
    {
      await _log.Db("Music playlist sitemap remove failed: " + ex.Message, null, "SITEMAP", true);
    }
  }

  public async Task SyncMoviePlaylistAsync(int playlistId)
  {
    try
    {
      var lastUpdated = await QueryDateAsync(
        "SELECT COALESCE(date, UTC_TIMESTAMP()) AS last_updated FROM maxhanna.movie_playlists WHERE id = @id LIMIT 1",
        playlistId);

      var url = $"{SitemapService.BaseUrl}/Movie/{playlistId}";
      if (lastUpdated is null)
      {
        await _sitemap.RemoveAsync(SitemapCategory.Movies, url);
        return;
      }

      await _sitemap.UpsertAsync(SitemapCategory.Movies, BuildUrl($"/Movie/{playlistId}", lastUpdated.Value));
    }
    catch (Exception ex)
    {
      await _log.Db($"Movie playlist sitemap sync failed for {playlistId}: {ex.Message}", null, "SITEMAP", true);
    }
  }

  public async Task RemoveMoviePlaylistAsync(int playlistId)
  {
    try
    {
      await _sitemap.RemoveAsync(SitemapCategory.Movies, $"{SitemapService.BaseUrl}/Movie/{playlistId}");
    }
    catch (Exception ex)
    {
      await _log.Db("Movie playlist sitemap remove failed: " + ex.Message, null, "SITEMAP", true);
    }
  }

  public async Task SyncPlantAsync(int plantId)
  {
    try
    {
      var lastUpdated = await QueryDateAsync(
        "SELECT COALESCE(updated_at, created_at, UTC_TIMESTAMP()) AS last_updated FROM maxhanna.user_plants WHERE id = @id LIMIT 1",
        plantId);

      var url = $"{SitemapService.BaseUrl}/Planter/{plantId}";
      if (lastUpdated is null)
      {
        await _sitemap.RemoveAsync(SitemapCategory.Planter, url);
        return;
      }

      await _sitemap.UpsertAsync(SitemapCategory.Planter, BuildUrl($"/Planter/{plantId}", lastUpdated.Value));
    }
    catch (Exception ex)
    {
      await _log.Db($"Planter sitemap sync failed for {plantId}: {ex.Message}", null, "SITEMAP", true);
    }
  }

  public async Task RemovePlantAsync(int plantId)
  {
    try
    {
      await _sitemap.RemoveAsync(SitemapCategory.Planter, $"{SitemapService.BaseUrl}/Planter/{plantId}");
    }
    catch (Exception ex)
    {
      await _log.Db("Planter sitemap remove failed: " + ex.Message, null, "SITEMAP", true);
    }
  }

  public async Task SyncTopEntryAsync(int entryId)
  {
    try
    {
      var lastUpdated = await QueryDateAsync(
        "SELECT COALESCE(updated_at, created_at, UTC_TIMESTAMP()) AS last_updated FROM maxhanna.top_entries WHERE id = @id LIMIT 1",
        entryId);

      var url = $"{SitemapService.BaseUrl}/Top/{entryId}";
      if (lastUpdated is null)
      {
        await _sitemap.RemoveAsync(SitemapCategory.Top100, url);
        return;
      }

      await _sitemap.UpsertAsync(SitemapCategory.Top100, BuildUrl($"/Top/{entryId}", lastUpdated.Value));
    }
    catch (Exception ex)
    {
      await _log.Db($"Top100 sitemap sync failed for {entryId}: {ex.Message}", null, "SITEMAP", true);
    }
  }

  public async Task RemoveTopEntryAsync(int entryId)
  {
    try
    {
      await _sitemap.RemoveAsync(SitemapCategory.Top100, $"{SitemapService.BaseUrl}/Top/{entryId}");
    }
    catch (Exception ex)
    {
      await _log.Db("Top100 sitemap remove failed: " + ex.Message, null, "SITEMAP", true);
    }
  }

  private async Task BackfillBooksAsync()
  {
    var entries = new List<XElement>();
    await using var conn = await OpenConnectionAsync();
    if (conn is null) return;

    var sql = $@"
      SELECT f.id, COALESCE(f.last_updated, f.upload_date, UTC_TIMESTAMP()) AS last_updated
      FROM maxhanna.file_uploads f
      WHERE f.is_public = 1
        AND (f.is_folder IS NULL OR f.is_folder = 0)
        AND LOWER(SUBSTRING_INDEX(f.file_name, '.', -1)) IN ({BookExtensionSql})
        AND (REPLACE(f.folder_path, CHAR(92), '/') LIKE '%/Books/%'
             OR REPLACE(f.folder_path, CHAR(92), '/') LIKE '%/Books'
             OR EXISTS (SELECT 1 FROM maxhanna.book_library b WHERE b.file_id = f.id))
      ORDER BY last_updated DESC
      LIMIT 45000";
    await using var cmd = new MySqlCommand(sql, conn);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
      var id = reader.GetInt32("id");
      var lastUpdated = reader.IsDBNull(reader.GetOrdinal("last_updated"))
        ? DateTime.UtcNow
        : reader.GetDateTime("last_updated");
      entries.Add(BuildUrl($"/Books/{id}", lastUpdated));
    }

    await _sitemap.UpsertManyAsync(SitemapCategory.Books, entries);
  }

  private async Task BackfillMemesAsync()
  {
    var entries = new List<XElement>();
    await using var conn = await OpenConnectionAsync();
    if (conn is null) return;

    const string sql = @"
      SELECT f.id, COALESCE(f.last_updated, f.upload_date, UTC_TIMESTAMP()) AS last_updated
      FROM maxhanna.file_uploads f
      WHERE f.is_public = 1
        AND (f.is_folder IS NULL OR f.is_folder = 0)
        AND (REPLACE(f.folder_path, CHAR(92), '/') LIKE '%/Meme/%'
             OR REPLACE(f.folder_path, CHAR(92), '/') LIKE '%/Meme')
      ORDER BY last_updated DESC
      LIMIT 45000";
    await using var cmd = new MySqlCommand(sql, conn);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
      var id = reader.GetInt32("id");
      var lastUpdated = reader.IsDBNull(reader.GetOrdinal("last_updated"))
        ? DateTime.UtcNow
        : reader.GetDateTime("last_updated");
      entries.Add(BuildUrl($"/Memes/{id}", lastUpdated));
    }

    await _sitemap.UpsertManyAsync(SitemapCategory.Memes, entries);
  }

  private async Task BackfillMusicAsync()
  {
    var entries = new List<XElement>();
    await using var conn = await OpenConnectionAsync();
    if (conn is null) return;

    const string sql = @"
      SELECT id, share_token, COALESCE(date, UTC_TIMESTAMP()) AS last_updated
      FROM maxhanna.music_playlists
      WHERE is_public = 1 AND share_token IS NOT NULL AND share_token <> ''
      ORDER BY last_updated DESC";
    await using var cmd = new MySqlCommand(sql, conn);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
      var token = reader.IsDBNull(reader.GetOrdinal("share_token"))
        ? null
        : reader.GetString("share_token");
      if (string.IsNullOrWhiteSpace(token)) continue;
      var lastUpdated = reader.IsDBNull(reader.GetOrdinal("last_updated"))
        ? DateTime.UtcNow
        : reader.GetDateTime("last_updated");
      entries.Add(BuildUrl($"/Music/{Uri.EscapeDataString(token)}", lastUpdated));
    }

    await _sitemap.UpsertManyAsync(SitemapCategory.Music, entries);
  }

  private async Task BackfillMoviesAsync()
  {
    var entries = new List<XElement>();
    await using var conn = await OpenConnectionAsync();
    if (conn is null) return;

    const string sql = @"
      SELECT id, COALESCE(date, UTC_TIMESTAMP()) AS last_updated
      FROM maxhanna.movie_playlists
      ORDER BY last_updated DESC";
    await using var cmd = new MySqlCommand(sql, conn);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
      var id = reader.GetInt32("id");
      var lastUpdated = reader.IsDBNull(reader.GetOrdinal("last_updated"))
        ? DateTime.UtcNow
        : reader.GetDateTime("last_updated");
      entries.Add(BuildUrl($"/Movie/{id}", lastUpdated));
    }

    await _sitemap.UpsertManyAsync(SitemapCategory.Movies, entries);
  }

  private async Task BackfillPlantsAsync()
  {
    var entries = new List<XElement>();
    await using var conn = await OpenConnectionAsync();
    if (conn is null) return;

    const string sql = @"
      SELECT id, COALESCE(updated_at, created_at, UTC_TIMESTAMP()) AS last_updated
      FROM maxhanna.user_plants
      ORDER BY last_updated DESC";
    await using var cmd = new MySqlCommand(sql, conn);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
      var id = reader.GetInt32("id");
      var lastUpdated = reader.IsDBNull(reader.GetOrdinal("last_updated"))
        ? DateTime.UtcNow
        : reader.GetDateTime("last_updated");
      entries.Add(BuildUrl($"/Planter/{id}", lastUpdated));
    }

    await _sitemap.UpsertManyAsync(SitemapCategory.Planter, entries);
  }

  private async Task BackfillTopAsync()
  {
    var entries = new List<XElement>();
    await using var conn = await OpenConnectionAsync();
    if (conn is null) return;

    const string sql = @"
      SELECT id, COALESCE(updated_at, created_at, UTC_TIMESTAMP()) AS last_updated
      FROM maxhanna.top_entries
      ORDER BY last_updated DESC";
    await using var cmd = new MySqlCommand(sql, conn);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
      var id = reader.GetInt32("id");
      var lastUpdated = reader.IsDBNull(reader.GetOrdinal("last_updated"))
        ? DateTime.UtcNow
        : reader.GetDateTime("last_updated");
      entries.Add(BuildUrl($"/Top/{id}", lastUpdated));
    }

    await _sitemap.UpsertManyAsync(SitemapCategory.Top100, entries);
  }

  private async Task BackfillRecipesAsync()
  {
    var entries = new List<XElement>();
    await using var conn = await OpenConnectionAsync();
    if (conn is null) return;

    const string sql = @"
      SELECT id, COALESCE(created_at, UTC_TIMESTAMP()) AS last_updated
      FROM maxhanna.recipes
      ORDER BY last_updated DESC
      LIMIT 45000";
    await using var cmd = new MySqlCommand(sql, conn);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
      var id = reader.GetInt32("id");
      var lastUpdated = reader.IsDBNull(reader.GetOrdinal("last_updated"))
        ? DateTime.UtcNow
        : reader.GetDateTime("last_updated");
      entries.Add(BuildUrl($"/recipe/{id}", lastUpdated));
    }

    await _sitemap.UpsertManyAsync(SitemapCategory.Recipes, entries);
  }

  private async Task BackfillChatsAsync()
  {
    var entries = new List<XElement>();
    await using var conn = await OpenConnectionAsync();
    if (conn is null) return;

    const string sql = @"
      SELECT chat_id, COALESCE(created_at, UTC_TIMESTAMP()) AS last_updated
      FROM maxhanna.chat_rooms
      WHERE is_public = 1 AND chat_id IS NOT NULL
      ORDER BY last_updated DESC
      LIMIT 45000";
    await using var cmd = new MySqlCommand(sql, conn);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
      var id = reader.GetInt32("chat_id");
      var lastUpdated = reader.IsDBNull(reader.GetOrdinal("last_updated"))
        ? DateTime.UtcNow
        : reader.GetDateTime("last_updated");
      entries.Add(BuildUrl($"/Chat/{id}", lastUpdated));
    }

    await _sitemap.UpsertManyAsync(SitemapCategory.Chats, entries);
  }

  private async Task<MySqlConnection?> OpenConnectionAsync()
  {
    var connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna");
    if (string.IsNullOrWhiteSpace(connectionString)) return null;
    var conn = new MySqlConnection(connectionString);
    await conn.OpenAsync();
    return conn;
  }

  private async Task<DateTime?> QueryDateAsync(string sql, int id)
  {
    await using var conn = await OpenConnectionAsync();
    if (conn is null) return null;
    await using var cmd = new MySqlCommand(sql, conn);
    cmd.Parameters.AddWithValue("@id", id);
    await using var reader = await cmd.ExecuteReaderAsync();
    if (!await reader.ReadAsync()) return null;
    return reader.IsDBNull(0) ? null : reader.GetDateTime(0);
  }

  private async Task<MusicPlaylistRow?> QueryMusicPlaylistAsync(int playlistId)
  {
    await using var conn = await OpenConnectionAsync();
    if (conn is null) return null;
    await using var cmd = new MySqlCommand(
      @"SELECT share_token, is_public, COALESCE(date, UTC_TIMESTAMP()) AS last_updated
        FROM maxhanna.music_playlists WHERE id = @id LIMIT 1",
      conn);
    cmd.Parameters.AddWithValue("@id", playlistId);
    await using var reader = await cmd.ExecuteReaderAsync();
    if (!await reader.ReadAsync()) return null;
    return new MusicPlaylistRow(
      reader.IsDBNull(reader.GetOrdinal("share_token")) ? null : reader.GetString("share_token"),
      !reader.IsDBNull(reader.GetOrdinal("is_public")) && reader.GetBoolean("is_public"),
      reader.IsDBNull(reader.GetOrdinal("last_updated")) ? DateTime.UtcNow : reader.GetDateTime("last_updated"));
  }

  private static string MusicPlaylistUrl(string shareToken)
    => $"{SitemapService.BaseUrl}/Music/{Uri.EscapeDataString(shareToken)}";

  private static XElement BuildUrl(string path, DateTime lastUpdated)
    => new(SitemapService.Ns + "url",
      new XElement(SitemapService.Ns + "loc", $"{SitemapService.BaseUrl}{path}"),
      new XElement(SitemapService.Ns + "lastmod", lastUpdated.ToUniversalTime().ToString("yyyy-MM-dd")),
      new XElement(SitemapService.Ns + "changefreq", "weekly"),
      new XElement(SitemapService.Ns + "priority", "0.6"));

  private sealed record MusicPlaylistRow(string? ShareToken, bool IsPublic, DateTime LastUpdated);
}
