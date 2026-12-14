using System.Data;
using System.Text;
using System.Web;
using System.Xml.Linq;
using FirebaseAdmin.Messaging;
using maxhanna.Server.Controllers.DataContracts;
using maxhanna.Server.Controllers.DataContracts.Files;
using maxhanna.Server.Controllers.DataContracts.Metadata;
using maxhanna.Server.Controllers.DataContracts.Social;
using maxhanna.Server.Controllers.DataContracts.Topics;
using maxhanna.Server.Controllers.DataContracts.Users;
using maxhanna.Server.Services;
using Microsoft.AspNetCore.Mvc;
using MySqlConnector;

namespace maxhanna.Server.Controllers
{
  [ApiController]
  [Route("[controller]")]
  public class SocialController : ControllerBase
  {
    private readonly Log _log;
    private readonly IConfiguration _config;
    private readonly string _baseTarget;
    private readonly WebCrawler _crawler;
    private readonly FirebaseNotificationService _firebaseNotificationService;
    private readonly SocialStoryService _storyService;
    // The restore-sql copies are not applied on server start, so the viewer
    // table is made on first use like the other private tables.
    private static bool _viewersTableReady;
    private static readonly SemaphoreSlim _viewersTableLock = new(1, 1);
    /// <summary>How long a viewer's row counts as fresh without a heartbeat.</summary>
    private const int SocialViewerFreshMinutes = 5;


    public SocialController(Log log, IConfiguration config, WebCrawler webCrawler, FirebaseNotificationService firebaseNotificationService, SocialStoryService storyService)
    {
      _log = log;
      _config = config;
      _baseTarget = _config.GetValue<string>("ConnectionStrings:baseUploadPath") ?? "";
      _crawler = webCrawler;
      _firebaseNotificationService = firebaseNotificationService;
      _storyService = storyService;
    }

    [HttpGet("/Social/TotalPosts", Name = "Social_TotalPosts")]
    public async Task<IActionResult> TotalPosts(CancellationToken ct = default)
    {
      try
      {
        var count = await GetStoriesTotalAsync(ct);
        return Ok(new { count });
      }
      catch (Exception ex)
      {
        _ = _log.Db("Social TotalPosts error: " + ex.Message, null, "SOCIAL", true);
        return StatusCode(500, "Internal server error");
      }
    } 

    [HttpGet("/Social/Sidebar", Name = "Social_Sidebar")]
    public async Task<IActionResult> GetSidebar(
      [FromQuery] int userId = 0,
      [FromQuery] int profileUserId = 0,
      [FromQuery] int topicId = 0,
      [FromQuery] int? chatId = null,
      [FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
    {
      try
      {
        // The personal half of the payload and the viewer-specific hidden-post
        // filter must only use a verified caller id. The public popular/mods
        // data still works when the caller is anonymous or the session expired.
        if (userId > 0 && !await _log.ValidateUserLoggedIn(userId, encryptedUserIdHeader ?? string.Empty))
        {
          userId = 0;
        }

        // `userId` remains the authenticated viewer used for hidden-post filtering.
        // `profileUserId` asks for another user's public activity totals; those
        // counts are already public on their profile and do not need the viewer's
        // session to match the target. When absent, keep the old self-stats path.
        var statsUserId = profileUserId > 0 ? profileUserId : userId;

        var response = new SocialSidebarResponse();
        var connStr = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
        using var conn = new MySqlConnection(connStr);
        await conn.OpenAsync();

        if (statsUserId > 0)
        {
          // HasScore tells us the user has no baked row yet (a brand-new
          // account, or someone who has not acted or been read since the
          // backfill); that one user is baked inline and read again.
          var (stats, hasScore) = await ReadUserStatsAsync(conn, statsUserId);
          if (stats != null && !hasScore)
          {
            await UserScoreService.RecomputeUserAsync(conn, statsUserId, _log);
            (stats, _) = await ReadUserStatsAsync(conn, statsUserId);
          }
          if (stats != null)
          {
            response.UserStats = stats;
          }
        }

        var where = new StringBuilder(@"
          WHERE s.visibility = 'public'
            AND NOT EXISTS (
              SELECT 1 FROM maxhanna.hidden_stories hs
              WHERE hs.story_id = s.id AND hs.user_id = @viewerId
            )
            AND NOT EXISTS (
              SELECT 1 FROM maxhanna.story_topics st
              JOIN maxhanna.topics t ON t.id = st.topic_id
              WHERE st.story_id = s.id AND t.topic = 'NSFW'
            )");
        if (chatId.HasValue && chatId.Value > 0)
        {
          where.Append(" AND s.chat_id = @chatId ");
        }
        else
        {
          // General Social popularity should never expose a group-board thread.
          where.Append(" AND s.chat_id IS NULL ");
        }
        if (topicId > 0)
        {
          where.Append(@" AND EXISTS (
            SELECT 1 FROM maxhanna.story_topics st
            WHERE st.story_id = s.id AND st.topic_id = @topicId
          ) ");
        }

        string popularSql = $@"
          SELECT s.id, s.user_id, s.story_text, s.date, u.username,
            COALESCE(rc.reaction_count, 0) AS reaction_count,
            COALESCE(cc.comment_count, 0) AS comment_count,
            (COALESCE(rc.reaction_count, 0) * 2 + COALESCE(cc.comment_count, 0)) AS engagement
          FROM maxhanna.stories s
          JOIN maxhanna.users u ON u.id = s.user_id
          LEFT JOIN (
            SELECT story_id, COUNT(*) AS reaction_count
            FROM maxhanna.reactions
            WHERE story_id IS NOT NULL
            GROUP BY story_id
          ) rc ON rc.story_id = s.id
          LEFT JOIN (
            SELECT story_id, COUNT(*) AS comment_count
            FROM maxhanna.comments
            WHERE story_id IS NOT NULL
            GROUP BY story_id
          ) cc ON cc.story_id = s.id
          {where}
          ORDER BY engagement DESC, s.date DESC
          LIMIT 5;";

        using var popularCmd = new MySqlCommand(popularSql, conn);
        popularCmd.Parameters.AddWithValue("@viewerId", userId);
        if (chatId.HasValue && chatId.Value > 0)
        {
          popularCmd.Parameters.AddWithValue("@chatId", chatId.Value);
        }
        if (topicId > 0)
        {
          popularCmd.Parameters.AddWithValue("@topicId", topicId);
        }
        using var popularReader = await popularCmd.ExecuteReaderAsync();
        while (await popularReader.ReadAsync())
        {
          int authorId = popularReader.GetInt32("user_id");
          string excerpt = popularReader.IsDBNull(popularReader.GetOrdinal("story_text"))
            ? string.Empty
            : popularReader.GetString("story_text");
          excerpt = string.Join(" ", excerpt.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries)).Trim();
          if (excerpt.Length > 150) excerpt = excerpt[..150] + "…";
          if (string.IsNullOrWhiteSpace(excerpt)) excerpt = $"Post #{popularReader.GetInt32("id")}";

          response.PopularThreads.Add(new SocialSidebarThread
          {
            Id = popularReader.GetInt32("id"),
            AuthorId = authorId,
            Username = popularReader.IsDBNull(popularReader.GetOrdinal("username"))
              ? null
              : popularReader.GetString("username"),
            Excerpt = _log.EncryptContent(excerpt, authorId.ToString()),
            Date = popularReader.GetDateTime("date"),
            CommentCount = popularReader.GetInt32("comment_count"),
            ReactionCount = popularReader.GetInt32("reaction_count"),
            Engagement = popularReader.GetInt32("engagement")
          });
        }

        return Ok(response);
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while fetching the social sidebar: " + ex.Message, userId, "SOCIAL", true);
        return StatusCode(500, "An error occurred while fetching the social sidebar.");
      }
    }

    /// <summary>
    /// Records that the caller is reading one topic, so the sidebar can name the
    /// people who are there. One row per user: the newest answer wins, and the
    /// background service deletes rows that stop sending heartbeats.
    /// </summary>
    [HttpPost("/Social/Viewing", Name = "Social_Viewing")]
    public async Task<IActionResult> PostViewing(
      [FromBody] SocialViewingRequest? request,
      [FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
    {
      try
      {
        var userId = request?.UserId ?? 0;
        // Only a verified caller is named, but the topic's readers still show.
        if (userId > 0 && !await _log.ValidateUserLoggedIn(userId, encryptedUserIdHeader ?? string.Empty))
        {
          userId = 0;
        }
        var topicId = Math.Max(0, request?.TopicId ?? 0);
        var chatId = Math.Max(0, request?.ChatId ?? 0);

        var connStr = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
        using var conn = new MySqlConnection(connStr);
        await conn.OpenAsync();
        await EnsureViewersTableAsync(conn);

        if (userId > 0)
        {
          const string sql = @"
            INSERT INTO maxhanna.social_topic_viewers (user_id, topic_id, chat_id, updated_at)
            VALUES (@UserId, @TopicId, @ChatId, UTC_TIMESTAMP())
            ON DUPLICATE KEY UPDATE topic_id = VALUES(topic_id), chat_id = VALUES(chat_id),
              updated_at = UTC_TIMESTAMP();";
          using var cmd = new MySqlCommand(sql, conn);
          cmd.Parameters.AddWithValue("@UserId", userId);
          cmd.Parameters.AddWithValue("@TopicId", topicId);
          cmd.Parameters.AddWithValue("@ChatId", chatId);
          await cmd.ExecuteNonQueryAsync();
        }

        return Ok(await ReadViewersAsync(conn, topicId, chatId));
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while recording a social viewer: " + ex.Message, request?.UserId, "SOCIAL", true);
        return StatusCode(500, "An error occurred while recording the viewer.");
      }
    }

    /// <summary>The people reading one topic right now, and how many there are.</summary>
    [HttpGet("/Social/Viewing", Name = "Social_ViewingList")]
    public async Task<IActionResult> GetViewing([FromQuery] int topicId = 0, [FromQuery] int chatId = 0)
    {
      try
      {
        var connStr = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
        using var conn = new MySqlConnection(connStr);
        await conn.OpenAsync();
        await EnsureViewersTableAsync(conn);
        return Ok(await ReadViewersAsync(conn, Math.Max(0, topicId), Math.Max(0, chatId)));
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while reading social viewers: " + ex.Message, null, "SOCIAL", true);
        return StatusCode(500, "An error occurred while reading the viewers.");
      }
    }

    /// <summary>The fresh rows of one topic, counted and named.</summary>
    private static async Task<SocialViewingResponse> ReadViewersAsync(MySqlConnection conn, int topicId, int chatId)
    {
      var response = new SocialViewingResponse();
      var fresh = $"updated_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL {SocialViewerFreshMinutes} MINUTE)";
      var freshJoined = $"v.updated_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL {SocialViewerFreshMinutes} MINUTE)";

      using (var countCmd = new MySqlCommand(
        $"SELECT COUNT(*) FROM maxhanna.social_topic_viewers WHERE topic_id = @TopicId AND chat_id = @ChatId AND {fresh};",
        conn))
      {
        countCmd.Parameters.AddWithValue("@TopicId", topicId);
        countCmd.Parameters.AddWithValue("@ChatId", chatId);
        response.Count = Convert.ToInt32(await countCmd.ExecuteScalarAsync());
      }

      using (var usersCmd = new MySqlCommand($@"
        SELECT v.user_id, u.username, v.updated_at
        FROM maxhanna.social_topic_viewers v
        JOIN maxhanna.users u ON u.id = v.user_id
        WHERE v.topic_id = @TopicId AND v.chat_id = @ChatId AND {freshJoined}
        ORDER BY v.updated_at DESC
        LIMIT 50;", conn))
      {
        usersCmd.Parameters.AddWithValue("@TopicId", topicId);
        usersCmd.Parameters.AddWithValue("@ChatId", chatId);
        using var reader = await usersCmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
          response.Users.Add(new SocialViewer
          {
            UserId = reader.GetInt32("user_id"),
            Username = reader.IsDBNull(reader.GetOrdinal("username"))
              ? null
              : reader.GetString("username"),
            UpdatedAt = reader.GetDateTime("updated_at")
          });
        }
      }

      return response;
    }

    /// <summary>Makes the viewer table once; a fresh database then works too.</summary>
    private static async Task EnsureViewersTableAsync(MySqlConnection conn)
    {
      if (_viewersTableReady) return;
      await _viewersTableLock.WaitAsync();
      try
      {
        if (_viewersTableReady) return;
        const string sql = @"CREATE TABLE IF NOT EXISTS maxhanna.social_topic_viewers (
          user_id INT NOT NULL,
          topic_id INT NOT NULL DEFAULT 0,
          chat_id INT NOT NULL DEFAULT 0,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (user_id),
          KEY ix_social_topic_viewers_topic (topic_id, chat_id, updated_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;";
        using var cmd = new MySqlCommand(sql, conn);
        await cmd.ExecuteNonQueryAsync();
        _viewersTableReady = true;
      }
      finally
      {
        _viewersTableLock.Release();
      }
    }

    /// <summary>
    /// One user's activity totals straight out of the pre-computed score table.
    /// Karma is the stored activity score minus the stored report penalty, so a
    /// reported post costs points and never a level (levels follow post count).
    /// </summary>
    private static async Task<(SocialSidebarUserStats? Stats, bool HasScore)> ReadUserStatsAsync(MySqlConnection conn, int userId)
    {
      const string sql = @"
        SELECT u.id, u.username, u.created,
          COALESCE(sc.posts, 0) AS post_count,
          COALESCE(sc.comments, 0) AS comment_count,
          COALESCE(sc.reactions_received, 0) AS reactions_received,
          COALESCE(sc.karma, 0) AS karma,
          COALESCE(sc.karma_penalty, 0) AS karma_penalty,
          CASE WHEN sc.user_id IS NULL THEN 0 ELSE 1 END AS has_score
        FROM maxhanna.users u
        LEFT JOIN maxhanna.user_scores sc ON sc.user_id = u.id
        WHERE u.id = @userId
        LIMIT 1;";

      using var cmd = new MySqlCommand(sql, conn);
      cmd.Parameters.AddWithValue("@userId", userId);
      using var reader = await cmd.ExecuteReaderAsync();
      if (!await reader.ReadAsync()) return (null, true);
      var created = reader.IsDBNull(reader.GetOrdinal("created"))
        ? (DateTime?)null
        : reader.GetDateTime("created");
      int penalty = reader.GetInt32("karma_penalty");
      var stats = new SocialSidebarUserStats
      {
        UserId = reader.GetInt32("id"),
        Username = reader.IsDBNull(reader.GetOrdinal("username"))
          ? null
          : reader.GetString("username"),
        Created = created,
        AccountAgeDays = created.HasValue
          ? Math.Max(0, (DateTime.UtcNow.Date - created.Value.Date).Days)
          : 0,
        PostCount = reader.GetInt32("post_count"),
        CommentCount = reader.GetInt32("comment_count"),
        ReactionsReceived = reader.GetInt32("reactions_received"),
        KarmaPenalty = penalty,
        Karma = reader.GetInt32("karma") - penalty
      };
      UserScoreService.ApplyLevel(stats);
      return (stats, reader.GetInt32("has_score") == 1);
    }

    /// <summary>
    /// A reader flags a post. The report is filed against the post's first
    /// topic, which is the moderator scope it is routed to in the Moderator
    /// panel, and lands on the author's score as a report penalty: karma goes
    /// down, the level (driven by post count) never moves.
    /// </summary>
    [HttpPost("/Social/Report-Story", Name = "ReportStory")]
    public async Task<IActionResult> ReportStory(
      [FromBody] ReportPostRequest request,
      [FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
    {
      if (request == null || request.StoryId <= 0 || request.ReporterId <= 0)
      {
        return BadRequest("A report needs a post and a signed-in reporter.");
      }
      if (!await _log.ValidateUserLoggedIn(request.ReporterId, encryptedUserIdHeader ?? string.Empty))
      {
        return StatusCode(500, "Access Denied.");
      }

      try
      {
        var connStr = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? string.Empty;
        using var conn = new MySqlConnection(connStr);
        await conn.OpenAsync();

        int authorId = 0;
        int? topicId = null;
        using (var lookup = new MySqlCommand(@"
          SELECT s.user_id,
            (SELECT st.topic_id FROM maxhanna.story_topics st
             WHERE st.story_id = s.id ORDER BY st.topic_id LIMIT 1) AS topic_id
          FROM maxhanna.stories s
          WHERE s.id = @storyId
          LIMIT 1;", conn))
        {
          lookup.Parameters.AddWithValue("@storyId", request.StoryId);
          using var reader = await lookup.ExecuteReaderAsync();
          if (await reader.ReadAsync())
          {
            authorId = reader.GetInt32("user_id");
            topicId = reader.IsDBNull(reader.GetOrdinal("topic_id")) ? null : reader.GetInt32("topic_id");
          }
        }
        if (authorId == 0) return NotFound("Post not found.");
        if (authorId == request.ReporterId) return BadRequest("You cannot report your own post.");
        if (!await CanViewStoryAsync(conn, request.StoryId, request.ReporterId))
        {
          return StatusCode(403, "This post is not visible to you.");
        }

        string reason = string.IsNullOrWhiteSpace(request.Reason) ? "other" : request.Reason.Trim();
        if (reason.Length > 64) reason = reason[..64];
        string? details = string.IsNullOrWhiteSpace(request.Details) ? null : request.Details.Trim();
        if (details != null && details.Length > 1000) details = details[..1000];

        // One open report per person per post: reporting again rewrites the
        // reason instead of stacking a second penalty on the author.
        using (var insert = new MySqlCommand(@"
          INSERT INTO maxhanna.post_reports
            (story_id, reporter_id, author_id, topic_id, reason, details, status, created_at)
          VALUES (@storyId, @reporterId, @authorId, @topicId, @reason, @details, 'open', UTC_TIMESTAMP())
          ON DUPLICATE KEY UPDATE
            reason = VALUES(reason),
            details = VALUES(details),
            topic_id = VALUES(topic_id),
            author_id = VALUES(author_id),
            status = 'open',
            resolved_at = NULL,
            resolved_by = NULL;", conn))
        {
          insert.Parameters.AddWithValue("@storyId", request.StoryId);
          insert.Parameters.AddWithValue("@reporterId", request.ReporterId);
          insert.Parameters.AddWithValue("@authorId", authorId);
          insert.Parameters.AddWithValue("@topicId", topicId ?? (object)DBNull.Value);
          insert.Parameters.AddWithValue("@reason", reason);
          insert.Parameters.AddWithValue("@details", (object?)details ?? DBNull.Value);
          await insert.ExecuteNonQueryAsync();
        }

        await UserScoreService.RecomputeUserAsync(conn, authorId, _log);
        _ = _log.Db($"Post #{request.StoryId} reported by user #{request.ReporterId} ({reason}) — topic {topicId?.ToString() ?? "general"}", request.ReporterId, "MODERATOR", true);
        return Ok(new { message = "Report sent to this topic's moderators." });
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while reporting a post: " + ex.Message, request.ReporterId, "SOCIAL", true);
        return StatusCode(500, "An error occurred while reporting this post.");
      }
    }

    [HttpPost(Name = "GetStories")]
    public async Task<IActionResult> GetStories(
      [FromBody] GetStoryRequest request,
      [FromQuery] string? search,
      [FromQuery] string? topics,
      [FromQuery] int page = 1,
      [FromQuery] int pageSize = 10,
      [FromQuery] bool showHiddenStories = false,
      [FromQuery] ShowPostsFrom? showPostsFromFilter = ShowPostsFrom.All,
      [FromQuery] bool details = true)
    {
      try
      {
        var stories = await GetStoriesAsync(request, search, topics, page, pageSize, showHiddenStories, showPostsFromFilter, includeDetails: details);
        return Ok(stories);
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while fetching stories." + ex.Message, request.UserId, "SOCIAL", true);
        return StatusCode(500, "An error occurred while fetching stories.");
      }
    }

    /// <summary>
    /// Whether a user may access a specific story — honors the story's
    /// visibility (public / following / self) with the REAL viewer id, plus the
    /// chat-board membership rule for stories on a private-chat board. This is
    /// the same visibility logic the feed applies, shared so comment threads and
    /// reactions follow the same rules as the post itself: the author can load
    /// their own non-public posts' threads from their profile page, followers
    /// can load 'following' threads, and anonymous viewers only ever see public
    /// content. Enforced against the story's OWN chat_id so lookups by StoryId
    /// (GetStoryById, edit, delete, comments) can't bypass the board check.
    /// </summary>
    public static async Task<bool> CanViewStoryAsync(MySqlConnection conn, int storyId, int userId)
    {
      string storySql = "SELECT user_id, visibility, chat_id FROM maxhanna.stories WHERE id = @StoryId LIMIT 1;";
      int? authorId = null;
      string? visibility = null;
      int? storyChatId = null;
      using (var storyCmd = new MySqlCommand(storySql, conn))
      {
        storyCmd.Parameters.AddWithValue("@StoryId", storyId);
        using (var rdr = await storyCmd.ExecuteReaderAsync())
        {
          if (!await rdr.ReadAsync()) return false; // story doesn't exist
          authorId = rdr.IsDBNull(0) ? (int?)null : rdr.GetInt32(0);
          visibility = rdr.IsDBNull(1) ? null : rdr.GetString(1);
          storyChatId = rdr.IsDBNull(2) ? (int?)null : rdr.GetInt32(2);
        }
      }
      // Private-chat boards are member-only regardless of the visibility column.
      if (storyChatId != null && storyChatId > 0)
      {
        if (!await CanViewChatBoardAsync(conn, storyChatId.Value, userId)) return false;
      }
      // Visibility rules, mirroring the feed: public to everyone, 'following' to
      // the author + accepted friends, 'self' to the author only. Anonymous
      // (userId 0) viewers only ever see public posts.
      if (string.IsNullOrEmpty(visibility) || visibility == "public") return true;
      if (userId <= 0) return false;
      if (authorId != null && authorId.Value == userId) return true;
      if (visibility == "self") return false;
      if (visibility == "following")
      {
        string friendSql = @"SELECT COUNT(*) FROM maxhanna.friend_requests fr
          WHERE fr.status = 'accepted'
          AND ((fr.sender_id = @AuthorId AND fr.receiver_id = @UserId)
            OR (fr.receiver_id = @AuthorId AND fr.sender_id = @UserId));";
        using (var friendCmd = new MySqlCommand(friendSql, conn))
        {
          friendCmd.Parameters.AddWithValue("@AuthorId", authorId ?? 0);
          friendCmd.Parameters.AddWithValue("@UserId", userId);
          return Convert.ToInt32(await friendCmd.ExecuteScalarAsync()) > 0;
        }
      }
      return false;
    }

    /// <summary>
    /// Whether a user may access a chat-linked social board. Public chats are open
    /// to everyone; private chats are restricted to their members (users who appear
    /// in the chat's message receivers, plus the room creator).
    /// </summary>
    public static async Task<bool> CanViewChatBoardAsync(MySqlConnection conn, int chatId, int userId)
    {
      string publicSql = "SELECT COUNT(*) FROM maxhanna.chat_rooms WHERE chat_id = @ChatId AND is_public = 1;";
      using (var publicCmd = new MySqlCommand(publicSql, conn))
      {
        publicCmd.Parameters.AddWithValue("@ChatId", chatId);
        var isPublic = Convert.ToInt32(await publicCmd.ExecuteScalarAsync());
        if (isPublic > 0) return true;
      }
      if (userId <= 0) return false;
      string memberSql = @"SELECT COUNT(*) FROM maxhanna.messages m
        WHERE m.chat_id = @ChatId
        AND (m.sender = @UserId OR FIND_IN_SET(@UserId, m.receiver) > 0);";
      using (var memberCmd = new MySqlCommand(memberSql, conn))
      {
        memberCmd.Parameters.AddWithValue("@ChatId", chatId);
        memberCmd.Parameters.AddWithValue("@UserId", userId);
        if (Convert.ToInt32(await memberCmd.ExecuteScalarAsync()) > 0) return true;
      }
      string creatorSql = "SELECT COUNT(*) FROM maxhanna.chat_rooms WHERE chat_id = @ChatId AND created_by = @UserId;";
      using (var creatorCmd = new MySqlCommand(creatorSql, conn))
      {
        creatorCmd.Parameters.AddWithValue("@ChatId", chatId);
        creatorCmd.Parameters.AddWithValue("@UserId", userId);
        return Convert.ToInt32(await creatorCmd.ExecuteScalarAsync()) > 0;
      }
    }

    private async Task<StoryResponse> GetStoriesAsync(GetStoryRequest request, string? search, string? topics, int page = 1, int pageSize = 10, bool showHiddenStories = false, ShowPostsFrom? showPostsFromFilter = ShowPostsFrom.All, bool includeDetails = true, bool applyUserFilters = true)
    {
      // Private-chat boards are member-only: anonymous or non-member users get no
      // stories. Enforced against the board for chat-scoped reads AND against the
      // story's own chat_id for story-id lookups (e.g. GetStoryById), so neither
      // path can bypass the membership check. Only opens a connection when a
      // chat/story scope is actually requested — the plain feed pays no extra cost.
      if ((request.ChatId != null && request.ChatId > 0) || request.StoryId != null)
      {
        using (var authConn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await authConn.OpenAsync();
          if (request.ChatId != null && request.ChatId > 0)
          {
            if (!await CanViewChatBoardAsync(authConn, request.ChatId.Value, request.UserId))
            {
              return new StoryResponse();
            }
          }
          else if (request.StoryId != null)
          {
            if (!await CanViewStoryAsync(authConn, request.StoryId.Value, request.UserId))
            {
              return new StoryResponse();
            }
          }
        }
      }
      var whereClause = new StringBuilder(@" WHERE 1=1 ");
      var orderByClause = " ORDER BY s.id DESC ";
      var parameters = new Dictionary<string, object>();
      // User-based filters (blocks, ignored topics) can be turned off for
      // single-story lookups (GetStoryById), which still honor visibility so
      // the author/followers can load non-public posts — but a story that a
      // user was blocked from or a topic they ignored stays reachable by
      // direct link, matching the old anonymous by-id behavior.
      if (request.UserId != 0 && applyUserFilters)
      {
        whereClause.Append(@"
					AND NOT EXISTS (
						SELECT 1 FROM user_blocks ub 
						WHERE (ub.user_id = @userId AND ub.blocked_user_id = s.user_id)
						OR (ub.user_id = s.user_id AND ub.blocked_user_id = @userId)
					) ");
        whereClause.Append(@"
					AND NOT EXISTS (
						SELECT 1 FROM topic_ignored ti 
						WHERE ti.user_id = @userId 
						AND ti.topic_id IN (SELECT topic_id FROM story_topics st WHERE st.story_id = s.id)
					) ");
      }

      // Apply visibility filtering: public (visible to all), following (visible to followers), self (only author)
      // If request.UserId == 0 (anonymous), only show public posts
      whereClause.Append(@" AND (
					(s.visibility = 'public')
					OR (s.visibility = 'following' AND @userId != 0 AND EXISTS (
						SELECT 1 FROM friend_requests fr 
						WHERE (
							(
								(fr.sender_id = s.user_id 
								AND fr.receiver_id = @userId) 
							OR (
								fr.receiver_id = s.user_id 
								AND fr.sender_id = @userId)
							) 
							AND fr.status = 'accepted'
						)
						OR  @userId = s.user_id
					))
					OR (s.visibility = 'self' AND s.user_id = @userId)
				)");
      // Fetch the NSFW setting for the user
      int? nsfwEnabled = null;
      if (request.UserId != 0)
      {
        string nsfwSql = @"SELECT nsfw_enabled FROM user_settings WHERE user_id = @userId";
        using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await conn.OpenAsync();
          using (var cmd = new MySqlCommand(nsfwSql, conn))
          {
            cmd.Parameters.AddWithValue("@userId", request.UserId);
            nsfwEnabled = (int?)await cmd.ExecuteScalarAsync();
          }
        }
      }

      if (nsfwEnabled == null || nsfwEnabled == 0)
      {
        whereClause.Append(@"
					AND NOT EXISTS (
						SELECT 1 FROM story_topics st 
						JOIN topics t ON st.topic_id = t.id 
						WHERE st.story_id = s.id AND t.topic = 'NSFW'
					)
				");
      }


      if (!string.IsNullOrEmpty(search))
      {
        whereClause.Append(
        $@" AND (
						MATCH(s.story_text) AGAINST(@searchTerm IN NATURAL LANGUAGE MODE)  
										OR s.story_text LIKE CONCAT('%', @searchTerm, '%')
						OR s.city LIKE CONCAT('%', @searchTerm, '%')
						OR s.country LIKE CONCAT('%', @searchTerm, '%')
						OR (SELECT username FROM users WHERE id = s.user_id LIMIT 1) LIKE CONCAT('%', @searchTerm, '%')
					) "
        );
        parameters.Add("@searchTerm", search);
      }
      if (request.StoryId != null)
      {
        whereClause.Append(" AND s.id = @storyId ");
        parameters.Add("@storyId", request.StoryId.Value);
      }
      if (!string.IsNullOrEmpty(topics))
      {
        var topicIds = topics.Split(',').Select((t, index) => new { Index = index, Id = t }).ToList();
        for (int i = 0; i < topicIds.Count; i++)
        {
          whereClause.Append($@" AND EXISTS (
						SELECT 1 FROM story_topics st2 
						LEFT JOIN topics t2 ON st2.topic_id = t2.id 
						WHERE st2.story_id = s.id AND t2.id = @topic_id_{i}
					) ");
          parameters.Add($"@topic_id_{i}", topicIds[i].Id);
        }
      }
      if (request.ProfileUserId != null && request.ProfileUserId > 0)
      {
        whereClause.Append("AND s.profile_user_id = @profile ");
        parameters.Add("@profile", request.ProfileUserId.Value);
      }
      if (request.ChatId != null && request.ChatId > 0)
      {
        whereClause.Append("AND s.chat_id = @chatId ");
        parameters.Add("@chatId", request.ChatId.Value);
      }
      // if (request.ProfileUserId == null || request.ProfileUserId == 0)
      // {
      //   whereClause.Append("AND s.profile_user_id IS NULL ");
      // }
      if (!showHiddenStories)
      {
        whereClause.Append(@" AND hs.story_id IS NULL ");
      }
      if (showPostsFromFilter != ShowPostsFrom.All)
      {
        if (showPostsFromFilter == ShowPostsFrom.Subscribed)
        {
          whereClause.Append(@" 
					AND (
						s.user_id IN (
							SELECT receiver_id FROM friend_requests 
							WHERE sender_id = @userId AND status = 'accepted'
							UNION
							SELECT sender_id FROM friend_requests 
							WHERE receiver_id = @userId AND status = 'accepted'
							UNION
							SELECT receiver_id FROM friend_requests 
							WHERE sender_id = @userId AND (status = 'pending' OR status = 'deleted')
						)
						OR EXISTS (
							SELECT 1
							FROM story_topics st
							JOIN topic_favourite tf ON st.topic_id = tf.topic_id
							WHERE st.story_id = s.id AND tf.user_id = @userId
						)
						OR s.user_id = @userId
						OR s.profile_user_id = @userId
					)
					");
        }
        else if (showPostsFromFilter == ShowPostsFrom.Local)
        {
          whereClause.Append(@" AND (
						s.country = (SELECT country FROM users WHERE id = @userId)
						OR s.city = (SELECT city FROM users WHERE id = @userId) 
					) ");
        }
        else if (showPostsFromFilter == ShowPostsFrom.Popular)
        {
          // Order by popularity instead of filtering
          // Remove the existing ORDER BY s.id DESC from your main query
          orderByClause = @" ORDER BY 
						(SELECT COUNT(*) FROM reactions WHERE story_id = s.id) DESC,
						(SELECT COUNT(*) FROM comments WHERE story_id = s.id) DESC,
						s.date DESC";
        }
        else if (showPostsFromFilter == ShowPostsFrom.Oldest)
        {
          orderByClause = @" ORDER BY s.date ASC";
        }
      }
      parameters.Add("@userId", request.UserId);


      int offset = (page - 1) * pageSize;
      string countSql = @$"SELECT COUNT(*) AS total_count 
												FROM stories AS s 
												LEFT JOIN hidden_stories hs ON hs.story_id = s.id AND hs.user_id = @userId  
												{whereClause};";
      string sql = @$"
				SELECT 
					s.id AS story_id, 
					s.user_id,
					s.story_text, s.date, s.city, s.country, s.profile_user_id, s.chat_id, s.visibility,
							CASE 
									WHEN hs.story_id IS NOT NULL THEN TRUE 
									ELSE FALSE 
							END AS hidden,
					COALESCE(c.comments_count, 0) AS comments_count,
					sm.title, sm.description, sm.image_url, sm.metadata_url,
					1 AS display_profile_location
				FROM stories AS s 
				LEFT JOIN (SELECT story_id, COUNT(id) AS comments_count FROM comments GROUP BY story_id) AS c 
					ON s.id = c.story_id
				LEFT JOIN story_metadata AS sm ON s.id = sm.story_id
        LEFT JOIN hidden_stories hs ON hs.story_id = s.id AND hs.user_id = @userId  
				{whereClause}  
    			{orderByClause} 
				LIMIT @pageSize OFFSET @offset;";
      //Console.WriteLine("sql: " + sql);
      var storyResponse = new StoryResponse();
      var storyDictionary = new Dictionary<int, Story>();

      using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
      {
        await conn.OpenAsync();
        using (var countCmd = new MySqlCommand(countSql, conn))
        {
          foreach (var param in parameters)
          {
            countCmd.Parameters.AddWithValue(param.Key, param.Value);
          }
          storyResponse.TotalCount = Convert.ToInt32(await countCmd.ExecuteScalarAsync());
        }
        using (var cmd = new MySqlCommand(sql, conn))
        {
          cmd.Parameters.AddWithValue("@pageSize", pageSize);
          cmd.Parameters.AddWithValue("@offset", offset);
          foreach (var param in parameters)
          {
            cmd.Parameters.AddWithValue(param.Key, param.Value);
          }
          using (var rdr = await cmd.ExecuteReaderAsync())
          {
            while (await rdr.ReadAsync())
            {
              int storyId = rdr.GetInt32("story_id");
              if (!storyDictionary.TryGetValue(storyId, out var story))
              {
                Metadata? metadata = attachStoryMetadataDbData(rdr);
                story = new Story
                {
                  Id = storyId,
                  User = new User(rdr.GetInt32("user_id")),
                  StoryText = rdr.GetString("story_text"),
                  Date = rdr.GetDateTime("date"),
                  City = rdr.GetBoolean("display_profile_location") ? (rdr.IsDBNull(rdr.GetOrdinal("city")) ? null : rdr.GetString("city")) : "Unknown",
                  Country = rdr.GetBoolean("display_profile_location") ? (rdr.IsDBNull(rdr.GetOrdinal("country")) ? null : rdr.GetString("country")) : "Unknown",
                  CommentsCount = rdr.GetInt32("comments_count"),
                  Metadata = metadata != null ? new List<Metadata>() { metadata } : new List<Metadata>(),
                  StoryFiles = new List<FileEntry>(),
                  StoryComments = new List<FileComment>(),
                  StoryTopics = new List<Topic>(),
                  Reactions = new List<Reaction>(),
                  Hidden = rdr.IsDBNull(rdr.GetOrdinal("hidden")) ? false : rdr.GetBoolean("hidden"),
                  Visibility = rdr.IsDBNull(rdr.GetOrdinal("visibility")) ? null : rdr.GetString("visibility"),
                  ProfileUserId = rdr.IsDBNull(rdr.GetOrdinal("profile_user_id")) ? null : rdr.GetInt32("profile_user_id"),
                  ChatId = rdr.IsDBNull(rdr.GetOrdinal("chat_id")) ? null : rdr.GetInt32("chat_id"),
                };
                storyDictionary[storyId] = story;
              }
            }
          }
        }
      }

      storyResponse.Stories = storyDictionary.Values.ToList();
      if (includeDetails)
      {
        await AttachFilesToStoriesAsync(request.UserId, storyResponse.Stories);
        await FetchAndAttachTopicsAsync(storyResponse.Stories);
        await FetchAndAttachReactionsAsync(storyResponse.Stories);
        await FetchAndAttachPollVotesAsync(storyResponse);
        storyResponse.Stories.ForEach(s =>
        {
          // Keep the database/search representation plain, but encrypt every
          // full story response over the wire using the author's user id.
          s.StoryText = _log.EncryptContent(s.StoryText ?? "", s.User?.Id + "");
        });
      }
      else
      {
        // Lightweight list: drop heavy payload fields, keep the id (+ lightweight fields)
        // so the client can render the post stub and fetch details per-post.
        storyResponse.Stories.ForEach(s =>
        {
          s.StoryText = null;
          s.StoryFiles = null;
          s.StoryComments = null;
          s.StoryTopics = null;
          s.Reactions = null;
          s.Metadata = null;
          s.Polls = null;
        });
      }
      storyResponse.CurrentPage = page;
      storyResponse.PageCount = (int)Math.Ceiling((double)storyResponse.TotalCount / pageSize);
      return storyResponse;
    }

    private async Task FetchAndAttachPollVotesAsync(StoryResponse storyResponse)
    {
      //Console.WriteLine("Fetch poll votes.");
      if (storyResponse.Stories == null || storyResponse.Stories.Count == 0)
      {
        //Console.WriteLine("No stories found to fetch poll votes for.");
        return;
      }

      string pollSql = @"
				SELECT 
					pv.id, pv.user_id, pv.component_id, pv.value, pv.timestamp
				FROM poll_votes pv
				WHERE pv.component_id IN ({0})
				ORDER BY pv.timestamp DESC;";

      // Helper to recursively flatten all nested comments
      static IEnumerable<FileComment> FlattenComments(IEnumerable<FileComment> roots)
      {
        foreach (var c in roots)
        {
          yield return c;
          if (c.Comments != null && c.Comments.Count > 0)
          {
            foreach (var sub in FlattenComments(c.Comments))
            {
              yield return sub;
            }
          }
        }
      }

      // Build a list of component IDs to query: storyText{storyId} and commentText{commentId} (including nested)
      var componentIds = new List<string>();
      foreach (var s in storyResponse.Stories)
      {
        componentIds.Add($"storyText{s.Id}");
        if (s.StoryComments != null && s.StoryComments.Count > 0)
        {
          foreach (var c in FlattenComments(s.StoryComments))
          {
            componentIds.Add($"commentText{c.Id}");
          }
        }
      }

      componentIds = componentIds.Distinct().ToList();
      if (componentIds.Count == 0)
      {
        return;
      }

      // Create parameter placeholders (e.g., @compId0, @compId1, ...)
      var parameterPlaceholders = string.Join(",", componentIds.Select((_, i) => $"@compId{i}"));
      pollSql = string.Format(pollSql, parameterPlaceholders);

      try
      {
        using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await conn.OpenAsync();
          //Console.WriteLine("Database connection opened.");
          using (var pollCmd = new MySqlCommand(pollSql, conn))
          {
            // Add each component ID as a separate parameter
            for (int i = 0; i < componentIds.Count; i++)
            {
              pollCmd.Parameters.AddWithValue($"@compId{i}", componentIds[i]);
            }

            //Console.WriteLine("Executing poll query.");
            using (var pollRdr = await pollCmd.ExecuteReaderAsync())
            {
              //Console.WriteLine("Processing poll votes for stories.");
              var pollData = new Dictionary<string, List<PollVote>>();

              while (await pollRdr.ReadAsync())
              {
                //Console.WriteLine("Poll vote reading.");
                var componentId = pollRdr.GetString("component_id");
                if (!pollData.ContainsKey(componentId))
                {
                  pollData[componentId] = new List<PollVote>();
                }
                //Console.WriteLine($"Processing poll vote for component ID: {componentId}, Value: {pollRdr.GetString("value")}");

                pollData[componentId].Add(new PollVote
                {
                  Id = pollRdr.GetInt32("id"),
                  UserId = pollRdr.GetInt32("user_id"),
                  ComponentId = componentId,
                  Value = pollRdr.GetString("value"),
                  Timestamp = pollRdr.GetDateTime("timestamp")
                });
              }
              // Normalize poll data keys (merge keys like "commentTextcommentText1065" -> "commentText1065")
              Dictionary<string, List<PollVote>> normalizedPollData = new();
              string NormalizeComponentId(string compId)
              {
                if (string.IsNullOrEmpty(compId)) return compId;
                var prefixes = new[] { "commentText", "storyText", "messageText" };
                foreach (var p in prefixes)
                {
                  var idx = compId.LastIndexOf(p, StringComparison.OrdinalIgnoreCase);
                  if (idx >= 0)
                  {
                    return compId.Substring(idx);
                  }
                }
                return compId;
              }

              foreach (var kv in pollData)
              {
                var canonical = NormalizeComponentId(kv.Key);
                if (!normalizedPollData.ContainsKey(canonical)) normalizedPollData[canonical] = new List<PollVote>();
                normalizedPollData[canonical].AddRange(kv.Value);
              }

              // Attach poll data directly to stories/comments (no aggregate list)
              foreach (var story in storyResponse.Stories)
              {
                try
                {
                  // Story-level poll
                  string storyText = _log.DecryptContent(story.StoryText ?? string.Empty, ((story.User?.Id ?? 0) + ""));
                  string question = ExtractPollQuestion(storyText);
                  List<PollOption> options = ExtractPollOptions(storyText);
                  string componentId = $"storyText{story.Id}";

                  if (!string.IsNullOrEmpty(question) && options.Any())
                  {
                    // Prefer direct lookup in pollData, fall back to normalized map
                    var votes = pollData.TryGetValue(componentId, out var vlist) ? vlist : null;
                    if ((votes == null || votes.Count == 0) && normalizedPollData.TryGetValue(componentId, out var nv)) votes = nv;

                    var poll = new Poll
                    {
                      ComponentId = componentId,
                      Question = question,
                      Options = options,
                      UserVotes = votes ?? new List<PollVote>(),
                      TotalVotes = votes?.Count ?? 0,
                      CreatedAt = story.Date
                    };

                    var voteCounts = poll.UserVotes
                      .GroupBy(v => v.Value)
                      .ToDictionary(g => g.Key, g => g.Count());

                    foreach (var option in poll.Options)
                    {
                      int voteCount = voteCounts.FirstOrDefault(kvp => kvp.Key.Equals(option.Text, StringComparison.OrdinalIgnoreCase)).Value;
                      option.VoteCount = voteCount;
                      option.Percentage = poll.TotalVotes > 0
                        ? (int)Math.Round((double)voteCount / poll.TotalVotes * 100)
                        : 0;
                    }

                    // Assign to story-level polls collection
                    if (story.Polls == null) story.Polls = new List<Poll>();
                    story.Polls.Add(poll);
                  }

                  // Comment-level polls (for all comments attached to this story, recursively)
                  if (story.StoryComments != null && story.StoryComments.Count > 0)
                  {
                    foreach (var comment in FlattenComments(story.StoryComments))
                    {
                      try
                      {
                        string commentText = _log.DecryptContent(comment.CommentText ?? string.Empty, ((comment.User?.Id ?? 0) + ""));
                        string cQuestion = ExtractPollQuestion(commentText);
                        List<PollOption> cOptions = ExtractPollOptions(commentText);
                        string cComponentId = $"commentText{comment.Id}";

                        // If comment contains explicit poll markup, build from options; otherwise, if there are recorded votes, synthesize options from votes.
                        if (!string.IsNullOrEmpty(cQuestion) && cOptions.Any())
                        {
                          var cvotesLocal = pollData.TryGetValue(cComponentId, out var cvotesFound) ? cvotesFound : null;
                          if ((cvotesLocal == null || cvotesLocal.Count == 0) && normalizedPollData.TryGetValue(cComponentId, out var ncv)) cvotesLocal = ncv;
                          cvotesLocal ??= new List<PollVote>();
                          var cpoll = new Poll
                          {
                            ComponentId = cComponentId,
                            Question = cQuestion,
                            Options = cOptions,
                            UserVotes = cvotesLocal,
                            TotalVotes = cvotesLocal?.Count ?? 0,
                            CreatedAt = comment.Date
                          };

                          var cvoteCounts = cpoll.UserVotes
                            .GroupBy(v => v.Value)
                            .ToDictionary(g => g.Key, g => g.Count());

                          foreach (var option in cpoll.Options)
                          {
                            int voteCount = cvoteCounts.FirstOrDefault(kvp => kvp.Key.Equals(option.Text, StringComparison.OrdinalIgnoreCase)).Value;
                            option.VoteCount = voteCount;
                            option.Percentage = cpoll.TotalVotes > 0
                              ? (int)Math.Round((double)voteCount / cpoll.TotalVotes * 100)
                              : 0;
                          }

                          // Attach to comment object
                          if (comment.Polls == null) comment.Polls = new List<Poll>();
                          comment.Polls.Add(cpoll);
                        }
                        else
                        {
                          // Fallback: if no markup but there are votes recorded for this component, synthesize a poll from distinct vote values
                          if (pollData.TryGetValue(cComponentId, out var recordedVotes) && recordedVotes != null && recordedVotes.Count > 0)
                          {
                            var optionGroups = recordedVotes.GroupBy(v => v.Value)
                              .Select(g => new PollOption { Id = g.Key, Text = g.Key, VoteCount = g.Count(), Percentage = 0 })
                              .ToList();

                            int total = recordedVotes.Count;
                            foreach (var opt in optionGroups)
                            {
                              opt.Percentage = total > 0 ? (int)Math.Round((double)opt.VoteCount / total * 100) : 0;
                            }

                            var synthesized = new Poll
                            {
                              ComponentId = cComponentId,
                              Question = "Poll",
                              Options = optionGroups,
                              UserVotes = recordedVotes,
                              TotalVotes = total,
                              CreatedAt = comment.Date
                            };

                            // Attach synthesized poll to comment
                            if (comment.Polls == null) comment.Polls = new List<Poll>();
                            comment.Polls.Add(synthesized);
                          }
                        }
                      }
                      catch (Exception ex)
                      {
                        _ = _log.Db($"Error processing comment {comment.Id} for story {story.Id}: {ex.Message}\nStack Trace: {ex.StackTrace}", null, "SOCIAL", true);
                        continue;
                      }
                    }
                  }
                }
                catch (Exception ex)
                {
                  _ = _log.Db($"Error processing story {story.Id}: {ex.Message}\nStack Trace: {ex.StackTrace}", null, "SOCIAL", true);
                  continue;
                }
              }
            }
          }
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error in FetchAndAttachPollVotesAsync: {ex.Message}\nStack Trace: {ex.StackTrace}", null, "SOCIAL", true);
        throw;
      }
    }
    private string ExtractPollQuestion(string storyText)
    {
      if (string.IsNullOrEmpty(storyText) || !storyText.Contains("[Poll]") || !storyText.Contains("[/Poll]"))
      {
        //Console.WriteLine("No valid poll found in story text.");
        return string.Empty;
      }

      try
      {
        // Extract the poll section
        int startIndex = storyText.IndexOf("[Poll]") + 6;
        int endIndex = storyText.IndexOf("[/Poll]");
        if (endIndex < startIndex)
        {
          _ = _log.Db("Malformed poll: [/Poll] tag missing or before [Poll].", null, "SOCIAL", true);
          return string.Empty;
        }

        string pollContent = storyText.Substring(startIndex, endIndex - startIndex).Trim();
        var lines = pollContent.Split(new[] { '\n' }, StringSplitOptions.RemoveEmptyEntries);

        foreach (var line in lines)
        {
          if (line.Trim().StartsWith("Question:", StringComparison.OrdinalIgnoreCase))
          {
            return line.Substring("Question:".Length).Trim();
          }
        }

        //Console.WriteLine("No question found in poll content.");
        return string.Empty;
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error extracting poll question: {ex.Message}", null, "SOCIAL", true);
        return string.Empty;
      }
    }

    private List<PollOption> ExtractPollOptions(string storyText)
    {
      var options = new List<PollOption>();
      if (string.IsNullOrEmpty(storyText) || !storyText.Contains("[Poll]") || !storyText.Contains("[/Poll]"))
      {
        //	Console.WriteLine("No valid poll found in story text.");
        return options;
      }

      try
      {
        // Extract the poll section
        int startIndex = storyText.IndexOf("[Poll]") + 6;
        int endIndex = storyText.IndexOf("[/Poll]");
        if (endIndex < startIndex)
        {
          _ = _log.Db("Malformed poll: [/Poll] tag missing or before [Poll].", null, "SOCIAL", true);
          return options;
        }

        string pollContent = storyText.Substring(startIndex, endIndex - startIndex).Trim();
        var lines = pollContent.Split(new[] { '\n' }, StringSplitOptions.RemoveEmptyEntries);

        foreach (var line in lines)
        {
          if (line.Trim().StartsWith("Option ", StringComparison.OrdinalIgnoreCase))
          {
            var parts = line.Split(':', 2);
            if (parts.Length == 2)
            {
              string optionId = parts[0].Replace("Option ", "", StringComparison.OrdinalIgnoreCase).Trim();
              string optionText = parts[1].Trim();
              if (!string.IsNullOrEmpty(optionText))
              {
                options.Add(new PollOption
                {
                  Id = optionId, // e.g., "1", "2"
                  Text = optionText, // e.g., "Social", "Crypto"
                  VoteCount = 0,
                  Percentage = 0
                });
              }
            }
          }
        }

        //Console.WriteLine($"Extracted {options.Count} poll options.");
        return options;
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error extracting poll options: {ex.Message}", null, "SOCIAL", true);
        return options;
      }
    }

    private static Metadata? attachStoryMetadataDbData(MySqlDataReader rdr)
    {
      Metadata? metadata = null;
      string? metadataUrl = rdr.IsDBNull(rdr.GetOrdinal("metadata_url")) ? null : rdr.GetString("metadata_url");
      string? metadataImageUrl = rdr.IsDBNull(rdr.GetOrdinal("image_url")) ? null : rdr.GetString("image_url");
      string? metadataDescription = rdr.IsDBNull(rdr.GetOrdinal("description")) ? null : rdr.GetString("description");
      string? metadataTitle = rdr.IsDBNull(rdr.GetOrdinal("title")) ? null : rdr.GetString("title");
      if (metadataUrl != null || metadataImageUrl != null || metadataDescription != null || metadataTitle != null)
      {
        metadata = new Metadata
        {
          Url = metadataUrl,
          ImageUrl = metadataImageUrl,
          Description = metadataDescription,
          Title = metadataTitle
        };
      }

      return metadata;
    }

    private async Task FetchAndAttachTopicsAsync(List<Story> stories)
    {
      if (stories.Count == 0)
      {
        return;
      }
      var topicSql = @"
        SELECT 
            s.id AS story_id,
            t.id AS topic_id,
            t.topic AS topic_text
        FROM 
            stories AS s
            LEFT JOIN story_topics AS st ON s.id = st.story_id
            LEFT JOIN topics AS t ON st.topic_id = t.id
        WHERE 
            s.id IN ({0})"; // Placeholder for story IDs

      var storyIds = string.Join(",", stories.Select(s => s.Id)); // Convert IDs to comma-separated string

      // Format the SQL query with dynamic placeholders for story IDs
      topicSql = string.Format(topicSql, storyIds);

      using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
      {
        await conn.OpenAsync();
        using (var cmd = new MySqlCommand(topicSql, conn))
        {
          // No need to use cmd.Parameters.AddWithValue for @storyIds because it's dynamically inserted

          //_ = _log.Db(cmd.CommandText);

          using (var rdr = await cmd.ExecuteReaderAsync())
          {
            while (await rdr.ReadAsync())
            {
              int storyId = rdr.IsDBNull("story_id") ? 0 : rdr.GetInt32("story_id");
              int topicId = rdr.IsDBNull("topic_id") ? 0 : rdr.GetInt32("topic_id");
              string topicText = rdr.IsDBNull("topic_text") ? string.Empty : rdr.GetString("topic_text");

              var topic = new Topic
              {
                Id = topicId,
                TopicText = topicText
              };

              var story = stories.FirstOrDefault(s => s.Id == storyId);
              if (story != null && topicId != 0)
              {
                if (story.StoryTopics == null)
                {
                  story.StoryTopics = new List<Topic>();
                }
                story.StoryTopics.Add(topic);
              }
            }
          }
        }
      }
    }
    private async Task FetchAndAttachReactionsAsync(List<Story> stories)
    {
      if (stories.Count == 0)
      {
        return;
      }
      var reactionSql = @"
        SELECT 
          r.id AS reaction_id,
          r.story_id AS story_id,
          r.user_id AS user_id,
          r.comment_id AS comment_id,
          r.type AS reaction_type,
          r.timestamp AS reaction_timestamp
        FROM 
          reactions AS r
        WHERE 
          r.story_id IN ({0})
          AND r.comment_id IS NULL 
          AND r.user_id IS NOT NULL";

      var storyIds = string.Join(",", stories.Select(s => s.Id)); // Convert IDs to comma-separated string

      // Format the SQL query with dynamic placeholders for story IDs
      reactionSql = string.Format(reactionSql, storyIds);

      using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
      {
        await conn.OpenAsync();
        using (var cmd = new MySqlCommand(reactionSql, conn))
        {
          // No need to use cmd.Parameters.AddWithValue for @storyIds because it's dynamically inserted

          //_ = _log.Db(cmd.CommandText);

          using (var rdr = await cmd.ExecuteReaderAsync())
          {
            while (await rdr.ReadAsync())
            {
              int storyId = rdr.IsDBNull("story_id") ? 0 : rdr.GetInt32("story_id");
              var reaction = new Reaction
              {
                Id = rdr.IsDBNull("reaction_id") ? 0 : rdr.GetInt32("reaction_id"),
                User = new User
                {
                  Id = rdr.IsDBNull("user_id") ? 0 : rdr.GetInt32("user_id"),
                  Username = string.Empty
                },
                CommentId = rdr.IsDBNull("comment_id") ? null : rdr.GetInt32("comment_id"),
                Type = rdr.IsDBNull("reaction_type") ? string.Empty : rdr.GetString("reaction_type"),
                Timestamp = rdr.IsDBNull("reaction_timestamp") ? DateTime.MinValue : rdr.GetDateTime("reaction_timestamp")
              };

              var story = stories.FirstOrDefault(s => s.Id == storyId);
              if (story != null && reaction.Id != 0)
              {
                if (story.Reactions == null)
                {
                  story.Reactions = new List<Reaction>();
                }
                story.Reactions.Add(reaction);
              }
            }
          }
        }
      }
    }


    private async Task AttachFilesToStoriesAsync(int userId, List<Story> stories)
    {
      // Extract all unique story IDs from the list of stories
      var storyIds = stories.Select(s => s.Id).Distinct().ToList();

      // If there are no stories, return early
      if (storyIds.Count == 0)
      {
        return;
      }

      // Construct SQL query with parameterized IN clause for story IDs
      StringBuilder sqlBuilder = new StringBuilder();
      sqlBuilder.AppendLine(@"
				SELECT 
					s.id AS story_id,
					f.id AS file_id, 
					f.file_name, 
					f.folder_path, 
					f.file_type, 
					f.is_public, 
					f.is_folder, 
					f.shared_with, 
					f.given_file_name,
					f.description as file_data_description,
					f.last_updated as file_data_updated,
					f.upload_date AS file_date, 
					f.user_id AS file_user_id, 
					f.last_access AS last_access,
					f.access_count AS access_count,
					(SELECT COUNT(*) FROM file_favourites ff WHERE ff.file_id = f.id) AS favourite_count,
					(EXISTS(SELECT 1 FROM file_favourites ff2 WHERE ff2.file_id = f.id AND ff2.user_id = @userId)) AS is_favourited
				FROM 
					stories AS s
				LEFT JOIN 
					story_files AS sf ON s.id = sf.story_id
				LEFT JOIN 
					file_uploads AS f ON sf.file_id = f.id 
				WHERE 
					s.id IN (");

      // Add placeholders for story IDs
      for (int i = 0; i < storyIds.Count; i++)
      {
        sqlBuilder.Append("@storyId" + i);
        if (i < storyIds.Count - 1)
        {
          sqlBuilder.Append(", ");
        }
      }

      sqlBuilder.AppendLine(@")
      GROUP BY 
        s.id, f.id, f.file_name, f.folder_path, f.file_type, f.is_public, f.is_folder, f.shared_with,
        f.given_file_name, file_data_description, file_data_updated,
        f.upload_date, f.user_id,
        f.last_access, f.access_count;");

      // Execute the SQL query
      using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
      {
        await conn.OpenAsync();

        using (var cmd = new MySqlCommand(sqlBuilder.ToString(), conn))
        {
          // Bind each story ID to its respective parameter
          for (int i = 0; i < storyIds.Count; i++)
          {
            cmd.Parameters.AddWithValue("@storyId" + i, storyIds[i]);
          }
          // Bind userId for per-user is_favourited check
          cmd.Parameters.AddWithValue("@userId", userId);

          using (var rdr = await cmd.ExecuteReaderAsync())
          {
            while (await rdr.ReadAsync())
            {
              int storyId = rdr.IsDBNull("story_id") ? 0 : rdr.GetInt32("story_id");
              Story? story = stories.FirstOrDefault(s => s.Id == storyId);

              if (story != null && !rdr.IsDBNull("file_id"))
              {
                var fileEntry = new FileEntry
                {
                  Id = rdr.GetInt32("file_id"),
                  FileName = rdr.IsDBNull(rdr.GetOrdinal("file_name")) ? null : rdr.GetString("file_name"),
                  Directory = rdr.IsDBNull(rdr.GetOrdinal("folder_path")) ? _baseTarget : rdr.GetString("folder_path"),
                  FileType = rdr.IsDBNull(rdr.GetOrdinal("file_type")) ? _baseTarget : rdr.GetString("file_type"),
                  Visibility = rdr.GetBoolean("is_public") ? "Public" : "Private",
                  SharedWith = rdr.IsDBNull(rdr.GetOrdinal("shared_with")) ? null : rdr.GetString("shared_with"),
                  User = new DataContracts.Users.User(rdr.IsDBNull(rdr.GetOrdinal("file_user_id")) ? 0 : rdr.GetInt32("file_user_id")),
                  IsFolder = rdr.GetBoolean("is_folder"),
                  Date = rdr.GetDateTime("file_date"),
                  FileComments = new List<FileComment>(),
                  GivenFileName = rdr.IsDBNull(rdr.GetOrdinal("given_file_name")) ? null : rdr.GetString("given_file_name"),
                  Description = rdr.IsDBNull(rdr.GetOrdinal("file_data_description")) ? null : rdr.GetString("file_data_description"),
                  LastUpdated = rdr.IsDBNull(rdr.GetOrdinal("file_data_updated")) ? null : rdr.GetDateTime("file_data_updated"),
                  LastAccess = rdr.IsDBNull(rdr.GetOrdinal("last_access")) ? (DateTime?)null : rdr.GetDateTime("last_access"),
                  AccessCount = rdr.IsDBNull(rdr.GetOrdinal("access_count")) ? 0 : rdr.GetInt32("access_count"),
                  FavouriteCount = rdr.IsDBNull(rdr.GetOrdinal("favourite_count")) ? 0 : rdr.GetInt32("favourite_count"),
                  IsFavourited = rdr.IsDBNull(rdr.GetOrdinal("is_favourited")) ? false : rdr.GetBoolean("is_favourited"),
                };

                story.StoryFiles!.Add(fileEntry);
              }
            }
          }
        }
      }
    }

    private async Task AttachCommentsToStoriesAsync(int userId, List<Story> stories)
    {
      // Extract all unique story IDs from the list of stories
      var storyIds = stories.Select(s => s.Id).Distinct().ToList();

      // If there are no stories, return early
      if (storyIds.Count == 0)
      {
        return;
      }
      string whereC = "";
      if (userId != 0)
      {
        whereC = @"
					AND NOT EXISTS (
						SELECT 1 FROM user_blocks ub 
						WHERE (ub.user_id = @userId AND ub.blocked_user_id = c.user_id)
						OR (ub.user_id = c.user_id AND ub.blocked_user_id = @userId)
					) ";
      }
      // Construct SQL query with parameterized IN clause for story IDs
      StringBuilder sqlBuilder = new StringBuilder();
      sqlBuilder.AppendLine(@"WITH RECURSIVE comment_tree (id) AS (");
      sqlBuilder.AppendLine(@"  SELECT id");
      sqlBuilder.AppendLine(@"  FROM comments");
      // Anchor only top-level comments (those without a parent comment_id).
      sqlBuilder.AppendLine(@"  WHERE story_id IN (");
      for (int i = 0; i < storyIds.Count; i++)
      {
        sqlBuilder.Append("@storyId" + i);
        if (i < storyIds.Count - 1)
        {
          sqlBuilder.Append(", ");
        }
      }
      sqlBuilder.AppendLine(@") AND comment_id IS NULL");
      sqlBuilder.AppendLine(@"  UNION ALL");
      sqlBuilder.AppendLine(@"  SELECT c.id");
      sqlBuilder.AppendLine(@"  FROM comments c");
      sqlBuilder.AppendLine(@"  JOIN comment_tree ct ON c.comment_id = ct.id");
      sqlBuilder.AppendLine(@")");
      sqlBuilder.AppendLine(@$"
				SELECT 
					c.id AS comment_id,
					c.story_id AS story_id,
					c.user_id AS comment_user_id,
					c.city AS comment_city,
					c.country AS comment_country,
					c.ip AS comment_ip,
					c.comment,
					c.date,
					cf.file_id AS comment_file_id,
					f.user_id AS comment_file_user_id,
					f.file_name AS comment_file_name,
					f.given_file_name AS comment_file_given_file_name,
					f.folder_path AS comment_file_folder_path,
					f.file_type AS comment_file_file_type,
					f.is_public AS comment_file_visibility,
					f.shared_with AS comment_file_shared_with,
					f.is_folder AS comment_file_is_folder,
					f.upload_date AS comment_file_date,
					r.id AS reaction_id,
					r.type AS reaction_type,
					r.user_id AS reaction_user_id,
					r.timestamp AS reaction_time,
					c.comment_id AS parent_comment_id
				FROM 
					comments AS c
				LEFT JOIN 
					comment_files AS cf ON cf.comment_id = c.id
				LEFT JOIN 
					file_uploads AS f ON cf.file_id = f.id 
				
				LEFT JOIN 
					reactions AS r ON c.id = r.comment_id
				WHERE c.id IN (SELECT id FROM comment_tree)
				{whereC} 
				GROUP BY c.id, r.id, r.type, r.timestamp, 
				cf.file_id, 
				f.file_name, f.folder_path, f.file_type, f.is_public, f.shared_with, f.is_folder,
				f.upload_date
				ORDER BY c.id ASC;");

      // Execute the SQL query
      using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
      {
        await conn.OpenAsync();

        using (var cmd = new MySqlCommand(sqlBuilder.ToString(), conn))
        {
          // Bind each story ID to its respective parameter
          cmd.Parameters.AddWithValue("@userId", userId);

          for (int i = 0; i < storyIds.Count; i++)
          {
            cmd.Parameters.AddWithValue("@storyId" + i, storyIds[i]);
          }
          using (var rdr = await cmd.ExecuteReaderAsync())
          {
            var allComments = new List<FileComment>();

            while (await rdr.ReadAsync())
            {
              //if (rdr.IsDBNull("comment_id") || rdr.IsDBNull("story_id")) { continue; }
              int? storyId = rdr.IsDBNull("story_id") ? (int?)null : rdr.GetInt32("story_id");
              var commentId = rdr.GetInt32("comment_id");
              var parentCommentId = rdr.IsDBNull("parent_comment_id") ? (int?)null : rdr.GetInt32("parent_comment_id");
              var cuserId = rdr.GetInt32("comment_user_id");
              var commentText = rdr.GetString("comment");
              var date = rdr.GetDateTime("date");

              var story = stories.FirstOrDefault(s => s.Id == storyId);

              // Check if the comment already exists for the story
              var comment = allComments.FirstOrDefault(c => c.Id == commentId);
              if (comment == null)
              {
                comment = new FileComment
                {
                  Id = commentId,
                  CommentId = parentCommentId,
                  CommentText = commentText,
                  StoryId = storyId,
                  User = new User(cuserId, "Anonymous"),
                  Date = date,
                  City = null,
                  Country = null,
                  Ip = null,
                  CommentFiles = new List<FileEntry>(),
                  Reactions = new List<Reaction>(), // Initialize reactions list
                  Comments = new List<FileComment>() // Initialize subcomments list
                };

                allComments.Add(comment);
              }

              // Handle comment reactions
              if (!rdr.IsDBNull("reaction_id"))
              {
                var reactionId = rdr.GetInt32("reaction_id");
                var reactionType = rdr.GetString("reaction_type");
                var reactionUserId = rdr.GetInt32("reaction_user_id");
                var reactionTime = rdr.GetDateTime("reaction_time");

                // Check if the reaction already exists for the comment
                var existingReaction = comment.Reactions?.FirstOrDefault(r => r.Id == reactionId);
                if (existingReaction == null)
                {
                  if (comment.Reactions == null)
                  {
                    comment.Reactions = new List<Reaction>();
                  }
                  comment.Reactions.Add(new Reaction
                  {
                    Id = reactionId,
                    Type = reactionType,
                    Timestamp = reactionTime,
                    User = new User(reactionUserId, "Anonymous")
                  });
                }
              }
              // Check if there is a file associated with the comment
              if (!rdr.IsDBNull("comment_file_id"))
              {
                var fileEntry = new FileEntry
                {
                  Id = rdr.GetInt32("comment_file_id"),
                  FileName = rdr.IsDBNull("comment_file_name") ? null : rdr.GetString("comment_file_name"),
                  Directory = rdr.IsDBNull("comment_file_folder_path") ? _baseTarget : rdr.GetString("comment_file_folder_path"),
                  FileType = rdr.IsDBNull("comment_file_file_type") ? _baseTarget : rdr.GetString("comment_file_file_type"),
                  Visibility = rdr.IsDBNull("comment_file_visibility") ? null : rdr.GetBoolean("comment_file_visibility") ? "Public" : "Private",
                  SharedWith = rdr.IsDBNull("comment_file_shared_with") ? null : rdr.GetString("comment_file_shared_with"),
                  User = new User(rdr.IsDBNull("comment_file_user_id") ? 0 : rdr.GetInt32("comment_file_user_id"), "Anonymous"),
                  IsFolder = rdr.GetBoolean("comment_file_is_folder"),
                  Date = rdr.GetDateTime("comment_file_date"),
                  GivenFileName = rdr.IsDBNull("comment_file_given_file_name") ? null : rdr.GetString("comment_file_given_file_name"),
                  LastUpdated = rdr.IsDBNull("comment_file_date") ? null : rdr.GetDateTime("comment_file_date"),
                };
                if (comment.CommentFiles == null) { comment.CommentFiles = new List<FileEntry> { }; }
                if (!comment.CommentFiles.Any(f => f.Id == fileEntry.Id))
                {
                  comment.CommentFiles.Add(fileEntry);
                }
              }

              if (parentCommentId.HasValue)
              {
                var parentComment = allComments.FirstOrDefault(c => c.Id == parentCommentId.Value);
                if (parentComment != null)
                {
                  if (parentComment.Comments == null)
                  {
                    parentComment.Comments = new List<FileComment>();
                  }
                  if (!parentComment.Comments.Any(c => c.Id == comment.Id))
                  {
                    parentComment.Comments.Add(comment);
                  }
                }
              }
            }

            foreach (var story in stories)
            {
              story.StoryComments = allComments
                .Where(c => c.StoryId == story.Id && c.CommentId == null)
                .ToList();
            }
          }
        }
      }
    } 

    [HttpPost("/Social/Post-Story/", Name = "PostStory")]
    public async Task<IActionResult> PostStory([FromBody] StoryRequest request, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      try
      {
        // Private-chat boards are member-only: only chat members may post to them.
        if (request.story.ChatId.HasValue && request.story.ChatId.Value > 0)
        {
          using (var authConn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
          {
            await authConn.OpenAsync();
            if (!await CanViewChatBoardAsync(authConn, request.story.ChatId.Value, request.userId ?? 0))
            {
              return StatusCode(403, "You must be a member of this chat to post to its board.");
            }
          }
        }
        // The browser encrypts the request only when the author opts in. The
        // server decrypts it here, then stores plain text for BugHosted search.
        bool encryptSocialPost = await SocialPostEncryptionEnabledAsync(request.userId);
        string decryptedText = encryptSocialPost
          ? _log.DecryptContent(request.story.StoryText ?? "", (request.userId ?? 0) + "")
          : (request.story.StoryText ?? "");
        request.story.StoryText = decryptedText;

        // Shared pipeline (insert + files + topics + link metadata + sitemap +
        // user event) — the same path the NewsService bots now use, so every
        // social post gets metadata attached.
        string eventText = request.story.ProfileUserId.HasValue && request.story.ProfileUserId.Value != 0
          ? "posted on a profile"
          : "posted";
        int? storyId = await _storyService.CreateStoryAsync(request.story, request.userId, eventText, encryptSocialPost);
        if (storyId == null)
        {
          return StatusCode(500, "Failed to post story.");
        }

        // Follower notifications (real user posts only — kept in the controller
        // so the shared pipeline stays usable by the background bots too).
        if (request.userId != null)
        {
          using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
          {
            await conn.OpenAsync();
            await NotifyFollowers(request.userId, request.story.ProfileUserId, storyId.Value, conn);
            // A new post is worth 5 karma: re-bake just this author's row.
            await UserScoreService.RecomputeUserAsync(conn, request.userId.Value, _log);
          }
        }

        return Ok(new { StoryId = storyId.Value, Message = "Story posted successfully." });
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while posting story: " + ex.Message, request.userId, "SOCIAL", true);
        return StatusCode(500, "An error occurred while posting story.");
      }
    }


    [HttpPost("/Social/Delete-Story", Name = "DeleteStory")]
    public async Task<IActionResult> DeleteStory([FromBody] StoryRequest request, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      // Validate the requesting user is logged in
      if (request.userId == null || !await _log.ValidateUserLoggedIn(request.userId.Value, encryptedUserIdHeader))
        return StatusCode(500, "Access Denied.");

      try
      {
        // Board membership guard: non-members can't delete stories from a private-chat board.
        using (var authConn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await authConn.OpenAsync();
          if (!await CanViewStoryAsync(authConn, request.story.Id, request.userId.Value))
          {
            return StatusCode(403, "You must be a member of this chat to delete its posts.");
          }
        }

        string sql = @"
            DELETE FROM stories 
            WHERE 
                (user_id = @userId OR profile_user_id = @userId OR @userId = 1 
                 OR EXISTS (
                     SELECT 1 FROM maxhanna.moderator_roles mr
                     JOIN maxhanna.story_topics st ON mr.target_type = 'topic' AND mr.target_id = st.topic_id
                     WHERE mr.user_id = @userId AND mr.role = 'topic_moderator' AND st.story_id = @storyId
                 )) 
                AND id = @storyId;";

        using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await conn.OpenAsync();

          // The author is read before the delete: a moderator may remove
          // somebody else's post, and their score has to drop, not the
          // moderator's.
          int storyAuthorId = 0;
          using (var authorCmd = new MySqlCommand("SELECT user_id FROM maxhanna.stories WHERE id = @storyId LIMIT 1;", conn))
          {
            authorCmd.Parameters.AddWithValue("@storyId", request.story.Id);
            var authorObj = await authorCmd.ExecuteScalarAsync();
            if (authorObj != null && authorObj != DBNull.Value) storyAuthorId = Convert.ToInt32(authorObj);
          }

          using (var cmd = new MySqlCommand(sql, conn))
          {
            cmd.Parameters.AddWithValue("@userId", request.userId);
            cmd.Parameters.AddWithValue("@storyId", request.story.Id);

            int rowsAffected = await cmd.ExecuteNonQueryAsync();

            if (rowsAffected == 1)
            {
              await DeletePollsByStoryId(request.story.Id);
              await _storyService.RemoveFromSitemapAsync(request.story.Id);
              if (storyAuthorId > 0) await UserScoreService.RecomputeUserAsync(conn, storyAuthorId, _log);
              return Ok("Story deleted successfully.");
            }
            else
            {
              return StatusCode(500, "Failed to delete story.");
            }
          }
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while deleting story." + ex.Message, request.userId, "SOCIAL", true);
        return StatusCode(500, "An error occurred while deleting story.");
      }
    }


    [HttpPost("/Social/Edit-Story", Name = "EditStory")]
    public async Task<IActionResult> EditStory([FromBody] StoryRequest request, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      if (request.userId != null)
      {
        if (!await _log.ValidateUserLoggedIn(request.userId.Value, encryptedUserIdHeader)) return StatusCode(500, "Access Denied.");
      }

      try
      {
        // Board membership guard: non-members can't edit stories from a private-chat
      // board. Runs unconditionally — a missing userId is treated as a non-member.
      using (var authConn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
      {
        await authConn.OpenAsync();
        if (!await CanViewStoryAsync(authConn, request.story.Id, request.userId ?? 0))
        {
          return StatusCode(403, "You must be a member of this chat to edit its posts.");
        }
      }

        string sql = @"UPDATE stories SET story_text = @Text, visibility = @visibility 
          WHERE id = @StoryId AND (
            user_id = @UserId OR profile_user_id = @UserId OR @UserId = 1
            OR EXISTS (
                SELECT 1 FROM maxhanna.moderator_roles mr
                JOIN maxhanna.story_topics st ON mr.target_type = 'topic' AND mr.target_id = st.topic_id
                WHERE mr.user_id = @UserId AND mr.role = 'topic_moderator' AND st.story_id = @StoryId
            )
          );";

        using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await conn.OpenAsync();

          using (var cmd = new MySqlCommand(sql, conn))
          {
            cmd.Parameters.AddWithValue("@UserId", request.userId);
            cmd.Parameters.AddWithValue("@StoryId", request.story.Id);
            // Use request.userId for decryption to match client-side encryption key selection
            bool encryptSocialPost = await SocialPostEncryptionEnabledAsync(request.userId);
            string editedStoryText = encryptSocialPost
              ? _log.DecryptContent(request.story.StoryText ?? "", (request.userId ?? 0) + "")
              : (request.story.StoryText ?? "");
            string storedEditedStoryText = editedStoryText;
            string editedVisibility = string.IsNullOrEmpty(request.story.Visibility) ? "public" : request.story.Visibility;
            cmd.Parameters.AddWithValue("@Text", storedEditedStoryText);
            cmd.Parameters.AddWithValue("@visibility", editedVisibility);

            int rowsAffected = await cmd.ExecuteNonQueryAsync();

            if (rowsAffected == 1)
            {
              await _storyService.AppendToSitemapAsync(request.story.Id, encryptSocialPost ? null : editedStoryText, editedVisibility);
              string[]? url = _crawler.ExtractUrls(editedStoryText);
              if (url != null)
              {
                Console.WriteLine($"Urls extracted for metadata: {string.Join(", ", url)}");
                // Fetch metadata
                var metadataRequest = new MetadataRequest { Url = url };
                var metadataResponse = SetMetadata(metadataRequest, request.story.Id);
              }

              return Ok("Story edited successfully.");
            }
            else
            {
              return StatusCode(500, "Failed to edited story.");
            }
          }
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while deleting story." + ex.Message, request.userId, "SOCIAL", true);
        return StatusCode(500, "An error occurred while deleting story.");
      }
    }

    private async Task<bool> SocialPostEncryptionEnabledAsync(int? userId)
    {
      if (!userId.HasValue || userId.Value <= 0) return true;
      await using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      await conn.OpenAsync();
      const string sql = "SELECT social_posts_encrypted FROM maxhanna.user_settings WHERE user_id = @UserId LIMIT 1;";
      await using var cmd = new MySqlCommand(sql, conn);
      cmd.Parameters.AddWithValue("@UserId", userId.Value);
      object? value = await cmd.ExecuteScalarAsync();
      return value != null && value != DBNull.Value && Convert.ToInt32(value) == 1;
    }

    // Endpoint to replace files attached to a story (transactional replacement)
    [HttpPost("/Social/Edit-Story-Files", Name = "EditStoryFiles")]
    public async Task<IActionResult> EditStoryFiles([FromBody] EditStoryFilesRequest request, [FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
    {
      if (request.UserId != 0 && !await _log.ValidateUserLoggedIn(request.UserId, encryptedUserIdHeader ?? ""))
      {
        return StatusCode(500, "Access Denied.");
      }

      try
      {
        // Board membership guard: non-members can't attach files to a private-chat board post.
        using (var authConn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await authConn.OpenAsync();
          if (!await CanViewStoryAsync(authConn, request.StoryId, request.UserId))
          {
            return StatusCode(403, "You must be a member of this chat to edit its posts.");
          }
        }

        using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await conn.OpenAsync();

          string delSql = "DELETE FROM maxhanna.story_files WHERE story_id = @StoryId";
          using (var delCmd = new MySqlCommand(delSql, conn))
          {
            delCmd.Parameters.AddWithValue("@StoryId", request.StoryId);
            await delCmd.ExecuteNonQueryAsync();
          }

          if (request.SelectedFiles != null && request.SelectedFiles.Count > 0)
          {
            foreach (var f in request.SelectedFiles)
            {
              string insSql = "INSERT INTO maxhanna.story_files (story_id, file_id) VALUES (@StoryId, @FileId)";
              using (var insCmd = new MySqlCommand(insSql, conn))
              {
                insCmd.Parameters.AddWithValue("@StoryId", request.StoryId);
                insCmd.Parameters.AddWithValue("@FileId", f.Id);
                await insCmd.ExecuteNonQueryAsync();
              }
            }
          }
        }

        return Ok("Story files updated");
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while processing EditStoryFiles request. " + ex.Message, request.UserId, "SOCIAL", true);
        return StatusCode(500, "An error occurred while processing the request.");
      }
    }

    [HttpPost("/Social/Edit-Topics", Name = "EditTopics")]
    public async Task<IActionResult> EditTopics([FromBody] DataContracts.Social.EditTopicRequest request)
    {
      try
      {
        string deleteSql = "DELETE FROM maxhanna.story_topics WHERE story_id = @StoryId;";
        string insertSql = "INSERT INTO maxhanna.story_topics (story_id, topic_id) VALUES (@StoryId, @TopicId);";

        using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await conn.OpenAsync();

          using (var transaction = await conn.BeginTransactionAsync())
          {
            try
            {
              // Delete existing topics for the story
              using (var deleteCmd = new MySqlCommand(deleteSql, conn, transaction))
              {
                deleteCmd.Parameters.AddWithValue("@StoryId", request.Story.Id);
                await deleteCmd.ExecuteNonQueryAsync();
              }

              // Insert new topics
              if (request.Topics != null && request.Topics.Any())
              {
                foreach (var topic in request.Topics)
                {
                  using (var insertCmd = new MySqlCommand(insertSql, conn, transaction))
                  {
                    insertCmd.Parameters.AddWithValue("@StoryId", request.Story.Id);
                    insertCmd.Parameters.AddWithValue("@TopicId", topic.Id);
                    await insertCmd.ExecuteNonQueryAsync();
                  }
                }
              }

              // Commit the transaction
              await transaction.CommitAsync();
              return Ok("Story topics updated successfully.");
            }
            catch
            {
              // Rollback on error
              await transaction.RollbackAsync();
              throw;
            }
          }
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while editing story topics." + ex.Message, null, "SOCIAL", true);
        return StatusCode(500, "An error occurred while editing story topics.");
      }
    }


    [HttpPost("/Social/Hide/", Name = "HideStory")]
    public async Task<IActionResult> HideStory([FromBody] HideStoryRequest request)
    {
      try
      {
        using (var connection = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await connection.OpenAsync();
          using (var transaction = await connection.BeginTransactionAsync())
          {
            // Insert into hidden_files table (no permission check)
            var hideCommand = new MySqlCommand(
                "INSERT INTO maxhanna.hidden_stories (user_id, story_id) VALUES (@userId, @storyId) ON DUPLICATE KEY UPDATE updated = CURRENT_TIMESTAMP",
                connection, transaction);
            hideCommand.Parameters.AddWithValue("@userId", request.UserId);
            hideCommand.Parameters.AddWithValue("@storyId", request.StoryId);

            await hideCommand.ExecuteNonQueryAsync();
            // Commit transaction
            await transaction.CommitAsync();
          }
        }
        return Ok("Post hidden successfully.");
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while hiding the post. " + ex.Message, request.UserId, "SOCIAL", true);
        return StatusCode(500, "An error occurred while hiding the post.");
      }
    }


    [HttpPost("/Social/Unhide/", Name = "UnhideStory")]
    public async Task<IActionResult> UnhideStory([FromBody] HideStoryRequest request)
    {
      try
      {
        using (var connection = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await connection.OpenAsync();
          using (var transaction = await connection.BeginTransactionAsync())
          {
            // Insert into hidden_files table (no permission check)
            var hideCommand = new MySqlCommand(
                "DELETE FROM maxhanna.hidden_stories WHERE user_id = @userId AND story_id = @storyId LIMIT 1;",
                connection, transaction);
            hideCommand.Parameters.AddWithValue("@userId", request.UserId);
            hideCommand.Parameters.AddWithValue("@storyId", request.StoryId);

            await hideCommand.ExecuteNonQueryAsync();

            // Commit transaction
            await transaction.CommitAsync();
          }
        }
        return Ok("Post unhidden successfully.");
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while unhidden the post." + ex.Message, request.UserId, "SOCIAL", true);
        return StatusCode(500, "An error occurred while unhidden the post.");
      }
    }

    [HttpGet("/Social/GetLatestStoryId/", Name = "GetLatestStoryId")]
    public async Task<IActionResult> GetLatestStoryId()
    {
      try
      {
        using (var connection = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await connection.OpenAsync();

          // Create command with the query. Must only return ids that
          // GetStoryById can actually serve: anonymous lookups exclude
          // NSFW-tagged stories and stories attached to private chat boards,
          // so mirror those filters here or the profile's "latest story"
          // deep-links straight into a 404.
          using (var command = new MySqlCommand(
            @"SELECT id FROM maxhanna.stories
               WHERE profile_user_id IS NULL
                 AND COALESCE(visibility, 'public') = 'public'
                 AND NOT EXISTS (
                   SELECT 1 FROM story_topics st JOIN topics t ON st.topic_id = t.id
                   WHERE st.story_id = maxhanna.stories.id AND t.topic = 'NSFW'
                 )
                 AND (chat_id IS NULL OR chat_id = 0 OR EXISTS (
                   SELECT 1 FROM chat_rooms cr
                   WHERE cr.chat_id = maxhanna.stories.chat_id AND cr.is_public = 1
                 ))
               ORDER BY id DESC LIMIT 1;",
            connection))
          {
            // Execute the query and get the result
            var result = await command.ExecuteScalarAsync();

            if (result != null && result != DBNull.Value)
            {
              // Convert the result to int
              int latestId = Convert.ToInt32(result);
              return Ok(latestId);
            }
            return NotFound("No stories found");
          }
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db($"An error occurred while getting latest story ID: {ex.Message}", 0, "SOCIAL", true);
        return StatusCode(500, "An error occurred while getting latest story ID");
      }
    }

    [HttpGet("/Social/GetStoryById/{id}", Name = "GetStoryById")]
    public async Task<IActionResult> GetStoryById(int id, [FromQuery] int? userId = null)
    {
      try
      {
        // Pass the viewer through so visibility is honored (the author can load
        // their own 'self'/'following' posts, followers can load 'following'
        // posts) — but keep user-based block/ignored-topic filters off so a
        // direct link behaves like the old anonymous path.
        var request = new GetStoryRequest { UserId = userId ?? 0, StoryId = id };
        var stories = await GetStoriesAsync(request, null, null, 1, 1, false, ShowPostsFrom.All, includeDetails: true, applyUserFilters: false);
        if (stories?.Stories != null && stories.Stories.Count > 0)
        {
          return Ok(stories.Stories[0]);
        }
        // The story may exist but be visibility-restricted for this viewer —
        // tell the client so it can show a friendly "Follow to view" prompt
        // instead of a bare 404. Includes the author + visibility so the prompt
        // can offer to follow them (an accepted friend request grants access).
        using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await conn.OpenAsync();
          string existsSql = @"
            SELECT s.user_id AS authorId, s.visibility, COALESCE(u.username, '') AS authorName
            FROM maxhanna.stories s
            LEFT JOIN maxhanna.users u ON u.id = s.user_id
            WHERE s.id = @StoryId LIMIT 1;";
          using (var cmd = new MySqlCommand(existsSql, conn))
          {
            cmd.Parameters.AddWithValue("@StoryId", id);
            using (var rdr = await cmd.ExecuteReaderAsync())
            {
              if (await rdr.ReadAsync())
              {
                return StatusCode(403, new
                {
                  accessDenied = true,
                  message = "This post is not visible to you.",
                  visibility = rdr.IsDBNull(1) ? "" : rdr.GetString(1),
                  authorId = rdr.IsDBNull(0) ? 0 : rdr.GetInt32(0),
                  authorName = rdr.IsDBNull(2) ? "" : rdr.GetString(2),
                  storyId = id
                });
              }
            }
          }
        }
        return NotFound();
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while fetching story by id." + ex.Message, id, "SOCIAL", true);
        return StatusCode(500, "An error occurred while fetching story.");
      }
    }

    [HttpPost("/Social/SetMetadata")]
    public async Task<IActionResult> SetMetadata([FromBody] MetadataRequest request, int? storyId)
    {
      try
      {
        if (request.Url != null)
        {
          if (storyId != null && storyId != 0)
          {
            await _storyService.DeleteMetadata(storyId);
            for (int i = 0; i < request.Url.Length; i++)
            {
              Metadata? metadata = await _crawler.ScrapeUrlData(request.Url[i]);
              await _storyService.InsertMetadata((int)storyId, metadata);
            }
            return Ok($"Inserted metadata for storyId {storyId}");
          }
        }
      }
      catch (Exception ex)
      {
        return StatusCode(500, $"An error occurred while fetching metadata: {ex.Message}");
      }
      return Ok();
    }
    private async Task<bool> NotifyFollowers(int? userId, int? userProfileId, int storyId, MySqlConnection conn)
    {
      if (userId == null || userId == 0) return false;

      try
      {
        // Fetch username for userId
        string? username = null;
        using (var userCmd = new MySqlCommand("SELECT username FROM users WHERE id = @userId LIMIT 1", conn))
        {
          userCmd.Parameters.AddWithValue("@userId", userId);
          using (var rdr = await userCmd.ExecuteReaderAsync())
          {
            if (await rdr.ReadAsync())
            {
              username = rdr.IsDBNull("username") ? null : rdr.GetString("username");
            }
          }
        }
        if (string.IsNullOrEmpty(username))
        {
          username = $"UserId: {userId}";
        }

        // Get all followers (friends + pending requests)
        string sql = @"
            SELECT friend_id AS follower_id FROM friends WHERE user_id = @userId
            UNION
            SELECT sender_id AS follower_id FROM friend_requests 
            WHERE receiver_id = @userId AND (status = 'pending' OR status = 'deleted') ";

        var followerIds = new List<int>();

        using (var cmd = new MySqlCommand(sql, conn))
        {
          cmd.Parameters.AddWithValue("@userId", userId);

          using (var rdr = await cmd.ExecuteReaderAsync())
          {
            while (await rdr.ReadAsync())
            {
              followerIds.Add(rdr.GetInt32("follower_id"));
            }
          }
        }

        // Filter out followers who have blocked notifications
        var validFollowerIds = new List<int>();
        foreach (var followerId in followerIds)
        {
          if (await _firebaseNotificationService.CanUserNotifyAsync(userId.Value, followerId))
          {
            validFollowerIds.Add(followerId);
          }
          else
          {
            _ = _log.Db($"Skipping story notification to {followerId} - notifications blocked", userId.Value, "SOCIAL");
          }
        }

        // Insert notifications for each valid follower
        if (validFollowerIds.Count > 0)
        {
          string notificationText = $"New post from {username}.";
          string insertSql = $@"
              INSERT INTO notifications 
              (user_id, from_user_id{(userProfileId != null ? ", user_profile_id" : "")}, story_id, text, date, is_read) 
              VALUES (@userId, @fromUserId{(userProfileId != null ? ", @userProfileId" : "")}, @storyId, @text, UTC_TIMESTAMP(), 0)";

          foreach (var followerId in validFollowerIds)
          {
            using (var insertCmd = new MySqlCommand(insertSql, conn))
            {
              insertCmd.Parameters.AddWithValue("@userId", followerId);
              insertCmd.Parameters.AddWithValue("@fromUserId", userId);
              if (userProfileId != null)
              {
                insertCmd.Parameters.AddWithValue("@userProfileId", userProfileId);
              }
              insertCmd.Parameters.AddWithValue("@storyId", storyId);
              insertCmd.Parameters.AddWithValue("@text", notificationText);

              await insertCmd.ExecuteNonQueryAsync();
            }
          }

          // Send push notifications
          await SendStoryPushNotifications(userId.Value, validFollowerIds, storyId, notificationText, username);
        }

        return true;
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error in NotifyFollowers: {ex.Message}", userId, "SOCIAL", true);
        return false;
      }
    }

    private async Task SendStoryPushNotifications(int fromUserId, List<int> followerIds, int storyId, string message, string username)
    {
      // The push is about one story, so it opens that story; data.url follows it.
      string link = FirebaseNotificationService.NotificationLink(storyId: storyId);
      foreach (var followerId in followerIds)
      {
        try
        {
          var firebaseMessage = new Message()
          {
            Notification = new FirebaseAdmin.Messaging.Notification()
            {
              Title = $"New Story Post from {username}",
              Body = message,
              ImageUrl = "https://bughosted.com/assets/logo.jpg"
            },
            Data = new Dictionary<string, string>
            {
              { "url", link },
              { "storyId", storyId.ToString() },
              { "fromUserId", fromUserId.ToString() },
              { "type", "story_post" }
            },
            // The web SDK only opens a tab on notification click when the push
            // carries fcmOptions.link; data.url alone is never acted on.
            Webpush = new WebpushConfig
            {
              FcmOptions = new WebpushFcmOptions { Link = link }
            },
            Topic = $"notification{followerId}"
          };

          string response = await FirebaseMessaging.DefaultInstance.SendAsync(firebaseMessage);
        }
        catch (Exception ex)
        {
          _ = _log.Db($"Failed to send story notification to {followerId}: {ex.Message}", fromUserId, "SOCIAL");
        }
      }
    }

    private async Task<bool> DeletePollsByStoryId(int storyId)
    {
      try
      {
        string sql = "DELETE FROM poll_votes WHERE component_id = @storyId";

        using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await conn.OpenAsync();

          using (var cmd = new MySqlCommand(sql, conn))
          {
            cmd.Parameters.AddWithValue("@storyId", "storyText" + storyId);

            int rowsAffected = await cmd.ExecuteNonQueryAsync();

            if (rowsAffected == 1)
            {

              return true;
            }
            else
            {
              return false;
            }
          }
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while deleting poll votes." + ex.Message, null, "SOCIAL", true);
        return false;
      }
    }

    private async Task<long> GetStoriesTotalAsync(CancellationToken ct = default)
    {
      var connStr = _config.GetValue<string>("ConnectionStrings:maxhanna");
      await using var conn = new MySqlConnection(connStr);
      await conn.OpenAsync(ct).ConfigureAwait(false);

      // 1) Read cache
      const string selectCacheSql = "SELECT total, updated_at FROM stories_total_count WHERE id = 1;";
      await using var selectCmd = new MySqlCommand(selectCacheSql, conn)
      {
        CommandTimeout = 5
      };

      long cachedTotal = 0;
      DateTime updatedAt = DateTime.MinValue;

      await using (var reader = await selectCmd.ExecuteReaderAsync(ct).ConfigureAwait(false))
      {
        if (await reader.ReadAsync(ct).ConfigureAwait(false))
        {
          cachedTotal = reader.IsDBNull(0) ? 0 : reader.GetInt64(0);
          updatedAt = reader.IsDBNull(1) ? DateTime.MinValue : reader.GetDateTime(1);
        }
      }

      // 2) If cache is fresh (< 30 minutes), return it
      if (updatedAt != DateTime.MinValue && (DateTime.UtcNow - updatedAt).TotalMinutes < 30)
      {
        return cachedTotal;
      }

      // 3) Cache stale -> refresh from stories
      const string countSql = "SELECT COUNT(*) FROM stories;";
      await using var countCmd = new MySqlCommand(countSql, conn)
      {
        CommandTimeout = 10
      };

      var obj = await countCmd.ExecuteScalarAsync(ct).ConfigureAwait(false);
      var freshTotal = (obj == null || obj == DBNull.Value) ? 0 : Convert.ToInt64(obj);

      // 4) Update cache
      const string updateSql = "UPDATE stories_total_count SET total = @total WHERE id = 1;";
      await using var updateCmd = new MySqlCommand(updateSql, conn)
      {
        CommandTimeout = 5
      };
      updateCmd.Parameters.AddWithValue("@total", freshTotal);
      await updateCmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);

      return freshTotal;
    }


  }
}

[System.Text.Json.Serialization.JsonConverter(typeof(System.Text.Json.Serialization.JsonStringEnumConverter))]
public enum ShowPostsFrom
{
  Subscribed,
  Local,
  Popular,
  All,
  Oldest
}