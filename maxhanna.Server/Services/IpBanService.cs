using System.Net;
using MySqlConnector;

namespace maxhanna.Server.Services
{
  public sealed class IpBanInfo
  {
    public long Id { get; set; }
    public string? IpAddress { get; set; }
    public int? UserId { get; set; }
    public int? BannedBy { get; set; }
    public string Reason { get; set; } = "";
    public DateTime? CreatedAt { get; set; }
  }

  /// <summary>
  /// Site-wide IP/user bans from the ip_banned table. A ban is active while
  /// lifted_at is NULL. A row can ban an IP (ip_address), a user (user_id), or
  /// both. Only rows without a user_id block every account at the IP address;
  /// rows with a user_id block just that account, so other people on a shared
  /// IP stay unbanned. Table-missing errors fail open so the site keeps working
  /// before the schema is applied.
  /// </summary>
  public static class IpBanService
  {
    public static string GetClientAddress(HttpContext context)
    {
      // Use only the address resolved by the ForwardedHeaders middleware. That
      // middleware trusts X-Forwarded-For only when the socket peer is a known
      // proxy (loopback for the local Express front end). Reading the raw header
      // here would let a direct client spoof its address.
      var remote = context.Connection.RemoteIpAddress;
      if (remote is not null && remote.IsIPv4MappedToIPv6) remote = remote.MapToIPv4();
      return remote?.ToString() ?? "unknown";
    }

    public static string NormalizeAddress(string? address)
    {
      string text = (address ?? "").Trim();
      if (text.Length == 0) return "";
      if (IPAddress.TryParse(text, out var parsed))
      {
        if (parsed.IsIPv4MappedToIPv6) parsed = parsed.MapToIPv4();
        return parsed.ToString();
      }
      return text;
    }

    public static bool IsValidIpAddress(string? address)
    {
      string text = (address ?? "").Trim();
      return text.Length > 0 && IPAddress.TryParse(text, out _);
    }

    public static async Task<IpBanInfo?> FindActiveBanForIpAsync(string connectionString, string? ipAddress)
    {
      string ip = NormalizeAddress(ipAddress);
      if (ip.Length == 0 || string.IsNullOrWhiteSpace(connectionString)) return null;
      try
      {
        await using var conn = new MySqlConnection(connectionString);
        await conn.OpenAsync();
        await using var cmd = new MySqlCommand(@"
          SELECT id, ip_address, user_id, banned_by, reason, created_at
          FROM maxhanna.ip_banned
          WHERE lifted_at IS NULL AND ip_address = @Ip AND user_id IS NULL
          ORDER BY id DESC LIMIT 1;", conn);
        cmd.Parameters.AddWithValue("@Ip", ip);
        await using var reader = await cmd.ExecuteReaderAsync();
        if (!await reader.ReadAsync()) return null;
        return ReadBan(reader);
      }
      catch (Exception ex)
      {
        Console.WriteLine("FindActiveBanForIpAsync Exception: " + ex.Message);
        return null;
      }
    }

    public static async Task<IpBanInfo?> FindActiveBanForUserAsync(string connectionString, int userId)
    {
      if (userId <= 1 || string.IsNullOrWhiteSpace(connectionString)) return null;
      try
      {
        await using var conn = new MySqlConnection(connectionString);
        await conn.OpenAsync();
        await using var cmd = new MySqlCommand(@"
          SELECT id, ip_address, user_id, banned_by, reason, created_at
          FROM maxhanna.ip_banned
          WHERE lifted_at IS NULL AND user_id = @UserId
          ORDER BY id DESC LIMIT 1;", conn);
        cmd.Parameters.AddWithValue("@UserId", userId);
        await using var reader = await cmd.ExecuteReaderAsync();
        if (!await reader.ReadAsync()) return null;
        return ReadBan(reader);
      }
      catch (Exception ex)
      {
        Console.WriteLine("FindActiveBanForUserAsync Exception: " + ex.Message);
        return null;
      }
    }

    public static async Task<bool> IsUserBannedAsync(string connectionString, int userId)
    {
      return await FindActiveBanForUserAsync(connectionString, userId) != null;
    }

    // ─── Blackholed IPs ────────────────────────────────────────────────────────
    // A blackholed IP is dropped at the first middleware: no HTTP response is
    // sent and no endpoint runs. Every account at that address is cut off.

    private static readonly object BlackholeCacheLock = new();
    private static readonly SemaphoreSlim BlackholeRefreshGate = new(1, 1);
    private static HashSet<string> BlackholeCache = new(StringComparer.OrdinalIgnoreCase);
    private static DateTime BlackholeCacheLoadedAt = DateTime.MinValue; 

    /// <summary>Blackholes an IP without a site ban row (for automatic attack blocking).</summary>
    public static async Task<bool> BlackholeIpAsync(string connectionString, string? ipAddress, string? reason)
    {
      string ip = NormalizeAddress(ipAddress);
      if (!IsValidIpAddress(ip)
        || ip.Equals("unknown", StringComparison.OrdinalIgnoreCase)
        || string.IsNullOrWhiteSpace(connectionString)) return false;
      string storedReason = (reason ?? "").Trim();
      if (storedReason.Length > 250) storedReason = storedReason[..250];
      try
      {
        await using var conn = new MySqlConnection(connectionString);
        await conn.OpenAsync();
        await using var cmd = new MySqlCommand(@"INSERT INTO maxhanna.ip_blackhole (ip_address, user_id, created_by, created_at, reason)
          VALUES (@Ip, NULL, NULL, UTC_TIMESTAMP(), @Reason)
          ON DUPLICATE KEY UPDATE reason = COALESCE(reason, @Reason);", conn);
        cmd.Parameters.AddWithValue("@Ip", ip);
        cmd.Parameters.AddWithValue("@Reason", storedReason);
        await cmd.ExecuteNonQueryAsync();
        await RefreshBlackholeCacheAsync(connectionString);
        return true;
      }
      catch (Exception ex)
      {
        Console.WriteLine("BlackholeIpAsync Exception: " + ex.Message);
        return false;
      }
    }

    public static Task RefreshBlackholeCacheAsync(string connectionString)
    {
      return RefreshBlackholeCacheCoreAsync(connectionString, true);
    }

    private static async Task RefreshBlackholeCacheCoreAsync(string connectionString, bool force)
    {
      if (string.IsNullOrWhiteSpace(connectionString)) return;
      await BlackholeRefreshGate.WaitAsync();
      try
      {
        if (!force)
        {
          bool fresh;
          lock (BlackholeCacheLock)
          {
            fresh = (DateTime.UtcNow - BlackholeCacheLoadedAt) <= TimeSpan.FromSeconds(5);
          }
          if (fresh) return;
        }
        try
        {
          await using var conn = new MySqlConnection(connectionString);
          await conn.OpenAsync();
          var ips = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
          await using var cmd = new MySqlCommand("SELECT ip_address FROM maxhanna.ip_blackhole;", conn);
          await using var reader = await cmd.ExecuteReaderAsync();
          while (await reader.ReadAsync())
          {
            if (reader.IsDBNull(0)) continue;
            string normalized = NormalizeAddress(reader.GetString(0));
            if (normalized.Length > 0) ips.Add(normalized);
          }
          lock (BlackholeCacheLock)
          {
            BlackholeCache = ips;
            BlackholeCacheLoadedAt = DateTime.UtcNow;
          }
        }
        catch (Exception ex)
        {
          lock (BlackholeCacheLock)
          {
            BlackholeCacheLoadedAt = DateTime.UtcNow;
          }
          Console.WriteLine("RefreshBlackholeCacheAsync Exception: " + ex.Message);
        }
      }
      finally
      {
        BlackholeRefreshGate.Release();
      }
    }

    public static async Task<bool> IsIpBlackholedAsync(string connectionString, string? ipAddress)
    {
      string ip = NormalizeAddress(ipAddress);
      if (ip.Length == 0) return false;
      bool cached;
      lock (BlackholeCacheLock)
      {
        cached = (DateTime.UtcNow - BlackholeCacheLoadedAt) <= TimeSpan.FromSeconds(5);
      }
      if (!cached) await RefreshBlackholeCacheCoreAsync(connectionString, false);
      lock (BlackholeCacheLock)
      {
        return BlackholeCache.Contains(ip);
      }
    }

    /// <summary>Collects every known address for a user from the IP log, sessions
    /// and unknown-IP attempt log. Returns normalized, distinct, non-empty addresses.</summary>
    public static async Task<List<string>> CollectUserIpAddressesAsync(string connectionString, int userId)
    {
      var result = new List<string>();
      try
      {
        await using var conn = new MySqlConnection(connectionString);
        await conn.OpenAsync();
        await using var cmd = new MySqlCommand(@"
          SELECT ip_address FROM maxhanna.user_ip_log WHERE user_id = @UserId AND ip_address IS NOT NULL AND ip_address <> ''
          UNION
          SELECT ip_address FROM maxhanna.user_sessions WHERE user_id = @UserId AND ip_address IS NOT NULL AND ip_address <> ''
          UNION
          SELECT ip_address FROM maxhanna.user_unknown_ip_attempt WHERE user_id = @UserId AND ip_address IS NOT NULL AND ip_address <> '';", conn);
        cmd.Parameters.AddWithValue("@UserId", userId);
        await using var reader = await cmd.ExecuteReaderAsync();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        while (await reader.ReadAsync())
        {
          string normalized = NormalizeAddress(reader.GetString("ip_address"));
          if (normalized.Length == 0 || normalized.Equals("unknown", StringComparison.OrdinalIgnoreCase)) continue;
          if (seen.Add(normalized)) result.Add(normalized);
        }
      }
      catch (Exception ex)
      {
        Console.WriteLine("CollectUserIpAddressesAsync Exception: " + ex.Message);
      }
      return result;
    }

    private static IpBanInfo ReadBan(MySqlDataReader reader)
    {
      return new IpBanInfo
      {
        Id = reader.GetInt64("id"),
        IpAddress = reader.IsDBNull(reader.GetOrdinal("ip_address")) ? null : reader.GetString("ip_address"),
        UserId = reader.IsDBNull(reader.GetOrdinal("user_id")) ? null : reader.GetInt32("user_id"),
        BannedBy = reader.IsDBNull(reader.GetOrdinal("banned_by")) ? null : reader.GetInt32("banned_by"),
        Reason = reader.IsDBNull(reader.GetOrdinal("reason")) ? "" : reader.GetString("reason"),
        CreatedAt = reader.IsDBNull(reader.GetOrdinal("created_at")) ? null : reader.GetDateTime("created_at")
      };
    }
  }
}
