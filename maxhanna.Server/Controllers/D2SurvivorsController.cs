using System.Text.Json;
using maxhanna.Server.Services;
using Microsoft.AspNetCore.Mvc;
using MySqlConnector;

namespace maxhanna.Server.Controllers
{
  public class D2SProgressRequest
  {
    public int UserId { get; set; }
    public string? Payload { get; set; }
  }

  [ApiController]
  public class D2SurvivorsController : ControllerBase
  {
    private const int MaxProgressBytes = 4_000_000;
    private const int MaxOptionsBytes = 16_000;
    private const int MaxLobbyMessageLength = 500;

    private readonly Log _log;
    private readonly string _connectionString;
    private readonly D2SurvivorsLobbyService _lobbyService;

    public D2SurvivorsController(Log log, IConfiguration config, D2SurvivorsLobbyService lobbyService)
    {
      _log = log;
      _connectionString = config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
      _lobbyService = lobbyService;
    }


    public sealed class D2SLeaderboardEntry
    {
      public long Id { get; set; }
      public int UserId { get; set; }
      public string CharacterName { get; set; } = "";
      public string ClassId { get; set; } = "";
      /// <summary>
      /// The title the hero earned by beating a difficulty ("Slayer", "Champion",
      /// "Matriarch"/"Patriarch"), read from their roster entry. Empty until they
      /// finish one.
      /// </summary>
      public string Title { get; set; } = "";
      public string Username { get; set; } = "Anonymous";
      public int Score { get; set; }
      public int TimeSeconds { get; set; }
      public int Kills { get; set; }
      public int Level { get; set; }
      public bool Victory { get; set; }
      public bool Died { get; set; }
      /// <summary>
      /// The loadout this hero wears in the player's progress payload, so the
      /// Immortal Archive can dress them in their own gear. "{}" when the payload
      /// has no profile for the character yet.
      /// </summary>
      public string Equipped { get; set; } = "{}";
      public DateTime CreatedAt { get; set; }
    }

    public sealed class D2SLobbyMessage
    {
      public long Id { get; set; }
      public int UserId { get; set; }
      public string Username { get; set; } = "Anonymous";
      public string Message { get; set; } = "";
      public DateTime CreatedAt { get; set; }
    }

    public sealed class D2SLobbyMessageRequest
    {
      public int UserId { get; set; }
      public string Message { get; set; } = "";
    }

    private static bool IsValidJson(string text)
    {
      try
      {
        using var doc = JsonDocument.Parse(text);
        return true;
      }
      catch (JsonException)
      {
        return false;
      }
    }

    public sealed class D2STouchRequest
    {
      public int UserId { get; set; }
    }

    public sealed class D2SOptionsRequest
    {
      public int UserId { get; set; }
      public string? Payload { get; set; }
    }

    /// <summary>
    /// Game options (debug flags, sound level, brightness) live in their own row per
    /// account, apart from the character save, so the game can read them before any
    /// hero exists. Created on first use so a fresh database needs no migration step.
    /// </summary>
    private static async Task EnsureOptionsTableAsync(MySqlConnection conn)
    {
      const string sql = @"CREATE TABLE IF NOT EXISTS maxhanna.d2survivors_options (
          user_id INT NOT NULL,
          payload LONGTEXT NOT NULL,
          updated_at DATETIME NOT NULL,
          PRIMARY KEY (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;";
      await using var cmd = new MySqlCommand(sql, conn);
      await cmd.ExecuteNonQueryAsync();
    }

    /// <summary>
    /// Activity heartbeat. Everything a player owns lives in d2survivors_progress,
    /// and /User/ActiveGamers reports a player only while that row's updated_at is
    /// under 5 minutes old. This stamps the timestamp and nothing else, so a live
    /// run shows up in Currently Playing without writing a save.
    /// </summary>
    [HttpPost("/D2Survivors/Touch", Name = "D2Survivors_Touch")]
    public async Task<IActionResult> Touch([FromBody] D2STouchRequest req, [FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
    {
      if (req == null || req.UserId <= 0) return BadRequest("userId required.");
      try
      {
        if (!await _log.ValidateUserLoggedIn(req.UserId, encryptedUserIdHeader ?? "")) return Unauthorized();

        await using var conn = new MySqlConnection(_connectionString);
        await conn.OpenAsync();
        // Only the timestamp moves: the payload the device saved is untouched.
        const string sql = @"UPDATE maxhanna.d2survivors_progress
            SET updated_at = UTC_TIMESTAMP() WHERE user_id = @UserId;";
        await using var cmd = new MySqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@UserId", req.UserId);
        await cmd.ExecuteNonQueryAsync();
        return Ok(new { ok = true });
      }
      catch (Exception ex)
      {
        _ = _log.Db("D2Survivors Touch failed: " + ex.Message, req.UserId, "D2SURVIVORS", true);
        return StatusCode(500, "Internal server error.");
      }
    }

    [HttpPost("/D2Survivors/Leaderboard", Name = "D2Survivors_Leaderboard")]
    public async Task<IActionResult> Leaderboard([FromBody] int limit)
    {
      limit = Math.Clamp(limit, 1, 100);
      try { return Ok(await _lobbyService.GetLeaderboardAsync(limit)); }
      catch (Exception ex)
      {
        _ = _log.Db("D2Survivors Leaderboard failed: " + ex.Message, null, "D2SURVIVORS", true);
        return StatusCode(500, "Internal server error.");
      }
    }

    [HttpPost("/D2Survivors/LobbyHistory", Name = "D2Survivors_LobbyHistory")]
    public async Task<IActionResult> LobbyHistory([FromBody] int limit)
    {
      limit = Math.Clamp(limit, 1, 100);
      try { return Ok(await _lobbyService.GetChatHistoryAsync(limit)); }
      catch (Exception ex)
      {
        _ = _log.Db("D2Survivors LobbyHistory failed: " + ex.Message, null, "D2SURVIVORS", true);
        return StatusCode(500, "Internal server error.");
      }
    }

    [HttpPost("/D2Survivors/LobbyMessage", Name = "D2Survivors_LobbyMessage")]
    public async Task<IActionResult> LobbyMessage([FromBody] D2SLobbyMessageRequest req, [FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
    {
      string message = req?.Message?.Trim() ?? "";
      if (req == null || req.UserId <= 0) return BadRequest("userId required.");
      if (message.Length is < 1 or > MaxLobbyMessageLength || message.Any(char.IsControl)) return BadRequest("Invalid chat message.");
      try
      {
        if (!await _log.ValidateUserLoggedIn(req.UserId, encryptedUserIdHeader ?? "")) return Unauthorized();
        req.Message = message;
        return Ok(await _lobbyService.SendChatMessageAsync(req));
      }
      catch (Exception ex)
      {
        _ = _log.Db("D2Survivors LobbyMessage failed: " + ex.Message, req.UserId, "D2SURVIVORS", true);
        return StatusCode(500, "Internal server error.");
      }
    }
 
    /// <summary>
    /// The account's character save: one payload row per user, written by the
    /// game while a run is live and read back on sign-in.
    /// </summary>
    [HttpPost("/D2Survivors/GetProgress", Name = "D2Survivors_GetProgress")]
    public async Task<IActionResult> GetProgress([FromBody] D2SProgressRequest req, [FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
    {
      if (req == null || req.UserId <= 0) return BadRequest("userId required.");
      try
      {
        if (!await _log.ValidateUserLoggedIn(req.UserId, encryptedUserIdHeader ?? "")) return Unauthorized();
        await using var conn = new MySqlConnection(_connectionString);
        await conn.OpenAsync();

        const string sql = "SELECT payload FROM maxhanna.d2survivors_progress WHERE user_id = @UserId LIMIT 1;";
        await using var cmd = new MySqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@UserId", req.UserId);
        await using var rdr = await cmd.ExecuteReaderAsync();
        if (!await rdr.ReadAsync()) return Ok(new { exists = false, payload = (string?)null });
        return Ok(new { exists = true, payload = rdr.GetString("payload") });
      }
      catch (Exception ex)
      {
        _ = _log.Db("D2Survivors GetProgress failed: " + ex.Message, req.UserId, "D2SURVIVORS", true);
        return StatusCode(500, "Internal server error.");
      }
    }

    [HttpPost("/D2Survivors/GetOptions", Name = "D2Survivors_GetOptions")]
    public async Task<IActionResult> GetOptions([FromBody] D2SOptionsRequest req, [FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
    {
      if (req == null || req.UserId <= 0) return BadRequest("userId required.");
      try
      {
        if (!await _log.ValidateUserLoggedIn(req.UserId, encryptedUserIdHeader ?? "")) return Unauthorized();
        await using var conn = new MySqlConnection(_connectionString);
        await conn.OpenAsync();
        await EnsureOptionsTableAsync(conn);

        const string sql = "SELECT payload FROM maxhanna.d2survivors_options WHERE user_id = @UserId LIMIT 1;";
        await using var cmd = new MySqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@UserId", req.UserId);
        await using var rdr = await cmd.ExecuteReaderAsync();
        if (!await rdr.ReadAsync()) return Ok(new { exists = false, payload = (string?)null });
        return Ok(new { exists = true, payload = rdr.GetString("payload") });
      }
      catch (Exception ex)
      {
        _ = _log.Db("D2Survivors GetOptions failed: " + ex.Message, req.UserId, "D2SURVIVORS", true);
        return StatusCode(500, "Internal server error.");
      }
    }

    [HttpPost("/D2Survivors/SaveOptions", Name = "D2Survivors_SaveOptions")]
    public async Task<IActionResult> SaveOptions([FromBody] D2SOptionsRequest req, [FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
    {
      if (req == null || req.UserId <= 0) return BadRequest("userId required.");
      string payload = req.Payload ?? "";
      if (payload.Length == 0) return BadRequest("payload required.");
      if (payload.Length > MaxOptionsBytes) return BadRequest("Options too large.");
      if (!IsValidJson(payload)) return BadRequest("Invalid options data.");
      try
      {
        if (!await _log.ValidateUserLoggedIn(req.UserId, encryptedUserIdHeader ?? "")) return Unauthorized();
        await using var conn = new MySqlConnection(_connectionString);
        await conn.OpenAsync();
        await EnsureOptionsTableAsync(conn);
        const string sql = @"INSERT INTO maxhanna.d2survivors_options (user_id, payload, updated_at)
            VALUES (@UserId, @Payload, UTC_TIMESTAMP())
            ON DUPLICATE KEY UPDATE payload = VALUES(payload), updated_at = VALUES(updated_at);";
        await using var cmd = new MySqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@UserId", req.UserId);
        cmd.Parameters.AddWithValue("@Payload", payload);
        await cmd.ExecuteNonQueryAsync();
        return Ok(new { ok = true });
      }
      catch (Exception ex)
      {
        _ = _log.Db("D2Survivors SaveOptions failed: " + ex.Message, req.UserId, "D2SURVIVORS", true);
        return StatusCode(500, "Internal server error.");
      }
    }

    [HttpPost("/D2Survivors/SaveProgress", Name = "D2Survivors_SaveProgress")]
    public async Task<IActionResult> SaveProgress([FromBody] D2SProgressRequest req, [FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
    {
      if (req == null || req.UserId <= 0) return BadRequest("userId required.");
      string payload = req.Payload ?? "";
      if (payload.Length == 0) return BadRequest("payload required.");
      if (payload.Length > MaxProgressBytes) return BadRequest("Save data too large.");
      if (!IsValidJson(payload)) return BadRequest("Invalid save data.");

      try
      {
        if (!await _log.ValidateUserLoggedIn(req.UserId, encryptedUserIdHeader ?? "")) return Unauthorized();

        await using var conn = new MySqlConnection(_connectionString);
        await conn.OpenAsync();
        const string sql = @"INSERT INTO maxhanna.d2survivors_progress (user_id, payload, updated_at)
            VALUES (@UserId, @Payload, UTC_TIMESTAMP())
            ON DUPLICATE KEY UPDATE payload = VALUES(payload), updated_at = VALUES(updated_at);";
        await using var cmd = new MySqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@UserId", req.UserId);
        cmd.Parameters.AddWithValue("@Payload", payload);
        await cmd.ExecuteNonQueryAsync();
        await _lobbyService.NotifyLeaderboardUpdatedAsync();
        return Ok(new { ok = true });
      }
      catch (Exception ex)
      {
        _ = _log.Db("D2Survivors SaveProgress failed: " + ex.Message, req.UserId, "D2SURVIVORS", true);
        return StatusCode(500, "Internal server error.");
      }
    }

  }
}
