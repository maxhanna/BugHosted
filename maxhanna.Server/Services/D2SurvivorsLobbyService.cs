using System.Text.Json;
using maxhanna.Server.Controllers;
using Microsoft.AspNetCore.SignalR;
using MySqlConnector;
using maxhanna.Server.Hubs;

namespace maxhanna.Server.Services
{
  public sealed class D2SurvivorsLobbyService
  {
    private readonly string _connectionString;
    private readonly IHubContext<D2SurvivorsLobbyHub> _hub;

    public D2SurvivorsLobbyService(IConfiguration config, IHubContext<D2SurvivorsLobbyHub> hub)
    {
      _connectionString = config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
      _hub = hub;
    }

    /// <summary>The largest page the leaderboard route accepts.</summary>
    private const int LeaderboardCacheSize = 100;
    /// <summary>How long the ranked archive is reused before it is rebuilt.</summary>
    private const long LeaderboardCacheLifetimeMs = 5_000;
    private readonly System.Threading.SemaphoreSlim _leaderboardCacheLock = new(1, 1);
    private List<D2SurvivorsController.D2SLeaderboardEntry>? _leaderboardCache;
    private long _leaderboardCacheAt;
    private long _lastLeaderboardNotice;
    /// <summary>
    /// Tells every lobby client the rankings changed. The rankings are read from
    /// d2survivors_progress, so a progress save is the only thing that writes them.
    /// Every device saves every few seconds and a rankings rebuild reads every
    /// player's payload, so at most one notice goes out per ten seconds.
    /// </summary>
    public Task NotifyLeaderboardUpdatedAsync()
    {
      var now = Environment.TickCount64;
      var last = System.Threading.Interlocked.Read(ref _lastLeaderboardNotice);
      if (now - last < 10_000) return Task.CompletedTask;
      if (System.Threading.Interlocked.CompareExchange(ref _lastLeaderboardNotice, now, last) != last) return Task.CompletedTask;
      // The notice says the archive changed, so the next rankings request rebuilds
      // instead of answering from the cache that predates the save.
      _leaderboardCache = null;
      return _hub.Clients.Group(D2SurvivorsLobbyHub.GroupName).SendAsync("OnLeaderboardUpdated");
    }

    /// <summary>
    /// The Immortal Archive, read straight from d2survivors_progress. The payload
    /// each player's device saves already holds the roster, every character's run
    /// snapshot and the archive of their last finished run, so no separate history
    /// table is needed. Every roster character that has played becomes one row,
    /// scored with the game's own formula. Rebuilding it parses every player's
    /// payload while every device asks at least every ten seconds, so the ranked
    /// top of the archive is reused for a few seconds and a burst of requests
    /// shares one scan of d2survivors_progress.
    /// </summary>
    public async Task<List<D2SurvivorsController.D2SLeaderboardEntry>> GetLeaderboardAsync(int limit)
    {
      var ranked = await CachedLeaderboardAsync();
      return ranked.Take(Math.Clamp(limit, 1, LeaderboardCacheSize)).ToList();
    }

    private bool IsLeaderboardCacheFresh()
    {
      if (_leaderboardCache is null) return false;
      var builtAt = System.Threading.Interlocked.Read(ref _leaderboardCacheAt);
      return Environment.TickCount64 - builtAt < LeaderboardCacheLifetimeMs;
    }

    private async Task<List<D2SurvivorsController.D2SLeaderboardEntry>> CachedLeaderboardAsync()
    {
      if (IsLeaderboardCacheFresh()) return _leaderboardCache!;
      await _leaderboardCacheLock.WaitAsync();
      try
      {
        // Another request may have rebuilt the rankings while this one waited.
        if (IsLeaderboardCacheFresh()) return _leaderboardCache!;
        var ranked = await BuildLeaderboardAsync(LeaderboardCacheSize);
        _leaderboardCache = ranked;
        System.Threading.Interlocked.Exchange(ref _leaderboardCacheAt, Environment.TickCount64);
        return ranked;
      }
      finally
      {
        _leaderboardCacheLock.Release();
      }
    }

    /// <summary>Rebuilds the ranked archive, capped at the largest page anyone can ask for.</summary>
    private async Task<List<D2SurvivorsController.D2SLeaderboardEntry>> BuildLeaderboardAsync(int limit)
    {
      await using var conn = new MySqlConnection(_connectionString);
      await conn.OpenAsync();
      const string sql = @"SELECT p.user_id, COALESCE(u.username, 'Anonymous') AS username,
              p.payload, p.updated_at
          FROM maxhanna.d2survivors_progress p
          LEFT JOIN maxhanna.users u ON u.id = p.user_id;";
      await using var cmd = new MySqlCommand(sql, conn);
      var entries = new List<D2SurvivorsController.D2SLeaderboardEntry>();
      await using (var rdr = await cmd.ExecuteReaderAsync())
      {
        while (await rdr.ReadAsync())
        {
          AppendRosterEntries(entries, rdr.GetString("payload"), rdr.GetInt32("user_id"),
            rdr.GetString("username"), rdr.GetDateTime("updated_at"));
        }
      }
      var ranked = entries
        .OrderByDescending(entry => entry.Score)
        .ThenBy(entry => entry.CreatedAt)
        .ThenBy(entry => entry.CharacterName, StringComparer.Ordinal)
        .Take(limit)
        .ToList();
      // ids are only DOM keys on the client, so the ranked position is enough.
      for (var index = 0; index < ranked.Count; index += 1) ranked[index].Id = index + 1;
      return ranked;
    }

    private readonly record struct RunTally(int Score, int TimeSeconds, int Kills, int Level, bool Victory, bool Died);

    private static void AppendRosterEntries(List<D2SurvivorsController.D2SLeaderboardEntry> entries,
        string payload, int userId, string username, DateTime updatedAt)
    {
      JsonDocument document;
      try { document = JsonDocument.Parse(payload); }
      catch (JsonException) { return; }
      using (document)
      {
        var root = document.RootElement;
        if (root.ValueKind != JsonValueKind.Object
          || !root.TryGetProperty("characters", out var characters)
          || characters.ValueKind != JsonValueKind.Array) return;
        var profiles = root.TryGetProperty("characterProfiles", out var profileElement)
          && profileElement.ValueKind == JsonValueKind.Object ? profileElement : default;
        foreach (var character in characters.EnumerateArray())
        {
          if (character.ValueKind != JsonValueKind.Object) continue;
          var name = ReadText(character, "name").Trim();
          var classId = ReadText(character, "classId").Trim().ToLowerInvariant();
          if (name.Length == 0 || classId.Length == 0) continue;
          var level = ReadWhole(character, "level") ?? 1;
          var liveRun = ReadRun(character, "run", level);
          var finishedRun = ReadRun(character, "archive", level);
          // The hero is ranked on whichever of the run in flight and the last
          // finished run scores higher.
          var best = liveRun is null ? finishedRun
            : finishedRun is null ? liveRun
            : finishedRun.Value.Score > liveRun.Value.Score ? finishedRun : liveRun;
          if (best is not RunTally tally) continue;
          var createdAt = ReadWhole(character, "updatedAt") is int stamp
            ? DateTimeOffset.FromUnixTimeMilliseconds(stamp).UtcDateTime
            : updatedAt;
          entries.Add(new D2SurvivorsController.D2SLeaderboardEntry
          {
            UserId = userId,
            CharacterName = name,
            ClassId = classId,
            Title = ReadText(character, "title"),
            Username = username,
            Score = tally.Score,
            TimeSeconds = tally.TimeSeconds,
            Kills = tally.Kills,
            Level = tally.Level,
            Victory = tally.Victory,
            Died = tally.Died,
            Equipped = ReadEquippedGear(profiles, ReadText(character, "id"), classId),
            Inventory = ReadInventory(profiles, ReadText(character, "id"), classId),
            CreatedAt = createdAt,
          });
        }
      }
    }

    /// <summary>One saved run (or the archived last run) as the archive scores it.</summary>
    private static RunTally? ReadRun(JsonElement character, string property, int fallbackLevel)
    {
      if (!character.TryGetProperty(property, out var run) || run.ValueKind != JsonValueKind.Object) return null;
      var time = Math.Clamp(ReadWhole(run, "runTime") ?? ReadWhole(run, "timeSeconds") ?? 0, 0, 31_536_000);
      var kills = Math.Clamp(ReadWhole(run, "runKillCount") ?? ReadWhole(run, "kills") ?? 0, 0, 10_000_000);
      var level = Math.Clamp(ReadWhole(run, "playerLevel") ?? ReadWhole(run, "level") ?? fallbackLevel, 1, 200);
      var victory = run.TryGetProperty("victory", out var won) && won.ValueKind == JsonValueKind.True;
      var died = (run.TryGetProperty("died", out var dead) && dead.ValueKind == JsonValueKind.True)
        || (run.TryGetProperty("deathRecovery", out var recovery) && recovery.ValueKind == JsonValueKind.True)
        || ReadWhole(run, "playerHp") is int hp && hp <= 0;
      var score = time + kills * 5 + level * 20 + (victory ? 500 : 0);
      return new RunTally(score, time, kills, level, victory, died);
    }

    /// <summary>The equipment object saved for this hero, or "{}" when unknown.</summary>
    private static string ReadEquippedGear(JsonElement profiles, string characterId, string classId)
    {
      if (profiles.ValueKind != JsonValueKind.Object) return "{}";
      // Profiles are keyed by character id on a roster save; older saves keyed them
      // by class id, so both are tried.
      foreach (var key in new[] { characterId, classId })
      {
        if (string.IsNullOrEmpty(key)) continue;
        string? profileName = null;
        foreach (var property in profiles.EnumerateObject())
        {
          if (!string.Equals(property.Name, key, StringComparison.OrdinalIgnoreCase)) continue;
          profileName = property.Name;
          break;
        }
        if (profileName is null) continue;
        if (profiles.TryGetProperty(profileName, out var profile)
          && profile.ValueKind == JsonValueKind.Object
          && profile.TryGetProperty("equipment", out var equipment)
          && equipment.ValueKind == JsonValueKind.Object)
        {
          return equipment.GetRawText();
        }
      }
      return "{}";
    }

    /// <summary>The inventory array saved for this hero, or "[]" when unknown.</summary>
    private static string ReadInventory(JsonElement profiles, string characterId, string classId)
    {
      if (profiles.ValueKind != JsonValueKind.Object) return "[]";
      foreach (var key in new[] { characterId, classId })
      {
        if (string.IsNullOrEmpty(key)) continue;
        string? profileName = null;
        foreach (var property in profiles.EnumerateObject())
        {
          if (!string.Equals(property.Name, key, StringComparison.OrdinalIgnoreCase)) continue;
          profileName = property.Name;
          break;
        }
        if (profileName is null) continue;
        if (profiles.TryGetProperty(profileName, out var profile)
          && profile.ValueKind == JsonValueKind.Object
          && profile.TryGetProperty("inventory", out var inventory)
          && inventory.ValueKind == JsonValueKind.Array)
        {
          return inventory.GetRawText();
        }
      }
      return "[]";
    }

    private static string ReadText(JsonElement element, string property)
    {
      if (!element.TryGetProperty(property, out var value) || value.ValueKind != JsonValueKind.String) return "";
      return value.GetString() ?? "";
    }

    private static int? ReadWhole(JsonElement element, string property)
    {
      if (!element.TryGetProperty(property, out var value) || value.ValueKind != JsonValueKind.Number) return null;
      if (value.TryGetInt32(out var whole)) return whole;
      return (int)Math.Round(value.GetDouble());
    }

    public async Task<List<D2SurvivorsController.D2SLobbyMessage>> GetChatHistoryAsync(int limit)
    {
      await using var conn = new MySqlConnection(_connectionString);
      await conn.OpenAsync();
      const string sql = @"SELECT m.id, m.user_id, COALESCE(u.username, 'Anonymous') AS username, m.message, m.created_at
          FROM maxhanna.d2survivors_lobby_chat m
          LEFT JOIN maxhanna.users u ON u.id = m.user_id
          ORDER BY m.id DESC LIMIT @Limit;";
      await using var cmd = new MySqlCommand(sql, conn);
      cmd.Parameters.AddWithValue("@Limit", limit);
      await using var rdr = await cmd.ExecuteReaderAsync();
      var messages = new List<D2SurvivorsController.D2SLobbyMessage>();
      while (await rdr.ReadAsync())
      {
        messages.Add(new D2SurvivorsController.D2SLobbyMessage
        {
          Id = rdr.GetInt64("id"), UserId = rdr.GetInt32("user_id"),
          Username = rdr.GetString("username"), Message = rdr.GetString("message"),
          CreatedAt = rdr.GetDateTime("created_at")
        });
      }
      messages.Reverse();
      return messages;
    }

    public async Task<D2SurvivorsController.D2SLobbyMessage> SendChatMessageAsync(D2SurvivorsController.D2SLobbyMessageRequest request)
    {
      await using var conn = new MySqlConnection(_connectionString);
      await conn.OpenAsync();
      const string insertSql = @"INSERT INTO maxhanna.d2survivors_lobby_chat (user_id, message, created_at)
          VALUES (@UserId, @Message, UTC_TIMESTAMP()); SELECT LAST_INSERT_ID();";
      await using var cmd = new MySqlCommand(insertSql, conn);
      cmd.Parameters.AddWithValue("@UserId", request.UserId);
      cmd.Parameters.AddWithValue("@Message", request.Message);
      var id = Convert.ToInt64(await cmd.ExecuteScalarAsync());
      string username = "Anonymous";
      await using (var userCmd = new MySqlCommand("SELECT username FROM maxhanna.users WHERE id = @UserId LIMIT 1;", conn))
      {
        userCmd.Parameters.AddWithValue("@UserId", request.UserId);
        var result = await userCmd.ExecuteScalarAsync();
        if (result is string name && !string.IsNullOrWhiteSpace(name)) username = name;
      }
      var message = new D2SurvivorsController.D2SLobbyMessage
      {
        Id = id, UserId = request.UserId, Username = username,
        Message = request.Message, CreatedAt = DateTime.UtcNow
      };
      await _hub.Clients.Group(D2SurvivorsLobbyHub.GroupName).SendAsync("OnLobbyMessage", message);
      return message;
    }
  }
}
