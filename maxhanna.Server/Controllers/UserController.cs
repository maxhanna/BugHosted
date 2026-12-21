using System.Collections.Concurrent;
using System.Data;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Xml.Linq;
using maxhanna.Server.Controllers.DataContracts.Files;
using maxhanna.Server.Controllers.DataContracts.Users;
using maxhanna.Server.Controllers.DataContracts.Weather;
using maxhanna.Server.Services;
using Microsoft.AspNetCore.Mvc;
using MySqlConnector;
using Newtonsoft.Json;

namespace maxhanna.Server.Controllers
{
  [ApiController]
  [Route("[controller]")]
  public class UserController : ControllerBase
  {
    private Log _log;
    private readonly IConfiguration _config;
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly string _baseTarget;
    private readonly maxhanna.Server.Services.EmailService _emailService;
    private readonly SitemapService _sitemap;
    // Whitelist supported setting column names to avoid SQL injection
    private static readonly HashSet<string> ALLOWED_USER_SETTINGS = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
        "nsfw_enabled","ghost_read","compactness","show_posts_from","notifications_enabled","last_character_name","last_character_color",
        "show_hidden_files","show_favourites_only","mute_sounds","mute_music_ender","mute_sfx_ender","mute_music_emulator","mute_music_bones","mute_sfx_bones","allow_ender_inactivity_notifications",
        "digcraft_fov_distance",
        "digcraft_view_distance",
        "display_profile_location",
        "calendar_notifications_enabled",
        "page_size",
        "weekly_digest_enabled",
        "follow_notifications_push",
        "follow_notifications_email",
        "show_nav_search",
        "timezone",
        "emulator_local_rom_storage",
        "emulator_left_handed",
        "social_posts_encrypted"
    };

    private static readonly ConcurrentDictionary<string, bool> _ensuredSettingColumns = new();

    private static readonly ConcurrentDictionary<string, LoginPinState> _loginPinStates = new();
    private static readonly TimeSpan LoginPinLifetime = TimeSpan.FromMinutes(10);
    private const string LoginPinRequiredMessage = "A login PIN was sent to the email address on this account. It expires in 10 minutes.";

    private class LoginPinState
    {
      public int UserId { get; set; }
      public string IpAddress { get; set; } = "";
      public int FailedAttempts { get; set; }
      public string? RequiredPinHash { get; set; }
      public DateTime ExpiresAtUtc { get; set; }
    }

    private static string LoginPinStateKey(int userId, string ipAddress) => $"{userId}:{ipAddress}";

    public UserController(IHttpClientFactory httpClientFactory, Log log, IConfiguration config, maxhanna.Server.Services.EmailService emailService, SitemapService sitemap)
    {
      _httpClientFactory = httpClientFactory;
      _log = log;
      _config = config;
      _baseTarget = _config.GetValue<string>("ConnectionStrings:baseUploadPath") ?? "";
      _emailService = emailService;
      _sitemap = sitemap;
    }

    /// <summary>
    /// Domain for the HttpOnly session cookie, derived from the request host so
    /// the token survives navigation between the apex host and www (or any
    /// subdomain). Mirrors the client's `user` cookie (domain=.bughosted.com),
    /// which otherwise said "logged in" while the token cookie was host-only
    /// and got dropped — forcing a re-login on every refresh/new tab.
    /// </summary>
    private static string SessionCookieDomain(HttpRequest request)
    {
      var host = request.Host.Host; // no port
      if (string.IsNullOrWhiteSpace(host))
        return string.Empty;
      host = host.StartsWith("www.", StringComparison.OrdinalIgnoreCase) ? host.Substring(4) : host;
      // Only scope to the parent domain for real DNS names (not IPs / localhost).
      if (IPAddress.TryParse(host, out _) || host.Equals("localhost", StringComparison.OrdinalIgnoreCase))
        return string.Empty;
      return "." + host;
    }

    /// <summary>
    /// The address the browser is really on, after the trusted proxy middleware
    /// resolves X-Forwarded-For. Login, the session row and the known-IP log all
    /// read the address through here, so they always agree.
    /// </summary>
    private string ClientAddress() => IpBanService.GetClientAddress(HttpContext);


    [HttpPost("/User/{id}", Name = "GetUserById")]
    public async Task<IActionResult> GetUserById(int id)
    {
      MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      try
      {
        conn.Open();
        string sql = @"
                    SELECT 
                        u.*, 
                        dp.file_id AS latest_file_id,
                        dp.tag_background_file_id AS tag_background_file_id,
                        dpf.file_name,
                        dpf.folder_path,
                        ua.description,
                        ua.phone,
                        ua.email,
                        ua.birthday,
                        ua.website,
                        ua.currency,
                        ua.is_email_public,
                        (SELECT COUNT(*) FROM maxhanna.ip_banned b WHERE b.user_id = u.id AND b.lifted_at IS NULL) > 0 AS is_banned
                    FROM 
                        maxhanna.users u
                    LEFT JOIN 
                        maxhanna.user_display_pictures dp ON dp.user_id = u.id
                    LEFT JOIN 
                        maxhanna.user_about ua ON ua.user_id = u.id
                    LEFT JOIN 
                        maxhanna.file_uploads dpf ON dpf.id = dp.file_id
                    WHERE
                        u.id = @user_id;";

        MySqlCommand cmd = new MySqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@user_id", id);

        using (var reader = await cmd.ExecuteReaderAsync())
        {
          if (reader.Read())
          {
            FileEntry displayPic = new FileEntry()
            {
              Id = reader.IsDBNull(reader.GetOrdinal("latest_file_id")) ? 0 : reader.GetInt32("latest_file_id"),
              FileName = reader.IsDBNull(reader.GetOrdinal("file_name")) ? "" : reader.GetString("file_name"),
              Directory = reader.IsDBNull(reader.GetOrdinal("folder_path")) ? "" : reader.GetString("folder_path"),
            };
            FileEntry userTagBackgroundPic = new FileEntry()
            {
              Id = reader.IsDBNull(reader.GetOrdinal("tag_background_file_id")) ? 0 : reader.GetInt32("tag_background_file_id"),
            };

            UserAbout tmpAbout = new UserAbout()
            {
              UserId = reader.IsDBNull(reader.GetOrdinal("id")) ? 0 : reader.GetInt32("id"),
              Description = reader.IsDBNull(reader.GetOrdinal("description")) ? "" : reader.GetString("description"),
              Phone = reader.IsDBNull(reader.GetOrdinal("phone")) ? "" : reader.GetString("phone"),
              Email = reader.IsDBNull(reader.GetOrdinal("email")) ? "" : reader.GetString("email"),
              Birthday = reader.IsDBNull(reader.GetOrdinal("birthday")) ? null : reader.GetDateTime("birthday"),
              Website = reader.IsDBNull(reader.GetOrdinal("website")) ? "" : reader.GetString("website"),
              Currency = reader.IsDBNull(reader.GetOrdinal("currency")) ? null : reader.GetString("currency"),
              IsEmailPublic = reader.IsDBNull(reader.GetOrdinal("is_email_public")) ? true : reader.GetBoolean("is_email_public"),
            };

            // User found, return the user details
            return Ok(new User
            (
                Convert.ToInt32(reader["id"]),
                reader["username"].ToString()!,
                null, // Password is not returned in this method 
                displayPic.Id == 0 ? null : displayPic,
                userTagBackgroundPic.Id == 0 ? null : userTagBackgroundPic,
                tmpAbout,
                (DateTime)reader["created"],
                (DateTime)reader["last_seen"]
            )
            {
                Banned = reader.IsDBNull(reader.GetOrdinal("is_banned")) ? false : Convert.ToInt32(reader.GetValue(reader.GetOrdinal("is_banned"))) > 0
            });
          }
          else
          {
            // User not found
            return NotFound();
          }
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while processing the GetUserById request. " + ex.Message, id, "USER", true);
        return StatusCode(500, "An error occurred while processing the GetUserById request.");
      }
      finally
      {
        conn.Close();
      }
    }


    [HttpPost("/User/Username/{username}", Name = "GetUserByUsername")]
    public async Task<IActionResult> GetUserByUsername(string username)
    {
      MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      try
      {
        conn.Open();
        string sql = @"
                    SELECT 
                        u.*, 
                        dp.file_id AS latest_file_id,
                        dp.tag_background_file_id AS tag_background_file_id,
                        dpf.file_name,
                        dpf.folder_path,
                        ua.description,
                        ua.phone,
                        ua.email,
                        ua.birthday,
                        ua.website,
                        ua.currency,
                        ua.is_email_public,
                        (SELECT COUNT(*) FROM maxhanna.ip_banned b WHERE b.user_id = u.id AND b.lifted_at IS NULL) > 0 AS is_banned
                    FROM 
                        maxhanna.users u
                    LEFT JOIN 
                        maxhanna.user_display_pictures dp ON dp.user_id = u.id
                    LEFT JOIN 
                        maxhanna.user_about ua ON ua.user_id = u.id
                    LEFT JOIN 
                        maxhanna.file_uploads dpf ON dpf.id = dp.file_id
                    WHERE
                        u.username = @username;";

        MySqlCommand cmd = new MySqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@username", username);

        using (var reader = await cmd.ExecuteReaderAsync())
        {
          if (reader.Read())
          {
            FileEntry displayPic = new FileEntry()
            {
              Id = reader.IsDBNull(reader.GetOrdinal("latest_file_id")) ? 0 : reader.GetInt32("latest_file_id"),
              FileName = reader.IsDBNull(reader.GetOrdinal("file_name")) ? "" : reader.GetString("file_name"),
              Directory = reader.IsDBNull(reader.GetOrdinal("folder_path")) ? "" : reader.GetString("folder_path"),
            };
            FileEntry profileBackgroundPicture = new FileEntry()
            {
              Id = reader.IsDBNull(reader.GetOrdinal("tag_background_file_id")) ? 0 : reader.GetInt32("tag_background_file_id"),
            };

            UserAbout tmpAbout = new UserAbout()
            {
              UserId = reader.IsDBNull(reader.GetOrdinal("id")) ? 0 : reader.GetInt32("id"),
              Description = reader.IsDBNull(reader.GetOrdinal("description")) ? "" : reader.GetString("description"),
              Phone = reader.IsDBNull(reader.GetOrdinal("phone")) ? "" : reader.GetString("phone"),
              Email = reader.IsDBNull(reader.GetOrdinal("email")) ? "" : reader.GetString("email"),
              Birthday = reader.IsDBNull(reader.GetOrdinal("birthday")) ? null : reader.GetDateTime("birthday"),
              Website = reader.IsDBNull(reader.GetOrdinal("website")) ? "" : reader.GetString("website"),
              Currency = reader.IsDBNull(reader.GetOrdinal("currency")) ? null : reader.GetString("currency"),
              IsEmailPublic = reader.IsDBNull(reader.GetOrdinal("is_email_public")) ? true : reader.GetBoolean("is_email_public"),
            };

            // User found, return the user details
            return Ok(new User
            (
                Convert.ToInt32(reader["id"]),
                reader["username"].ToString()!,
                null, // Password is not returned in this method 
                displayPic.Id == 0 ? null : displayPic,
                profileBackgroundPicture.Id == 0 ? null : profileBackgroundPicture,
                tmpAbout,
                (DateTime)reader["created"],
                (DateTime)reader["last_seen"]
            )
            {
                Banned = reader.IsDBNull(reader.GetOrdinal("is_banned")) ? false : Convert.ToInt32(reader.GetValue(reader.GetOrdinal("is_banned"))) > 0
            });
          }
          else
          {
            // User not found
            return NotFound();
          }
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db($"An error occurred while processing the GetUserByUsername request for username: {username}. " + ex.Message, null, "USER", true);
        return StatusCode(500, "An error occurred while processing the GetUserById request.");
      }
      finally
      {
        conn.Close();
      }
    }

    [HttpPost("/User/GetAllUsers", Name = "GetAllUsers")]
    public async Task<IActionResult> GetAllUsers([FromBody] UserSearchRequest? request)
    {
      MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      try
      {
        conn.Open();
        string sql = @"
        SELECT 
          u.id, 
          u.username,
          u.last_seen,
          udp.file_id as display_file_id,
          ua.description as about_description,
          ua.phone as about_phone,
          ua.email as about_email,
          ua.birthday as about_birthday,
          ua.currency as about_currency,
          ua.is_email_public as about_is_email_public,
          ua.website as about_website
        FROM maxhanna.users u 
        LEFT JOIN maxhanna.user_display_pictures udp ON udp.user_id = u.id
        LEFT JOIN maxhanna.user_about ua ON ua.user_id = u.id
        WHERE 1 = 1";

        // Skip block checks if userId is null/0
        if (request?.UserId > 0)
        {
          sql += @"
						AND NOT EXISTS (
							SELECT 1 FROM maxhanna.user_blocks ub1 
							WHERE ub1.user_id = u.id AND ub1.blocked_user_id = @searchingUserId
						)
						AND NOT EXISTS (
							SELECT 1 FROM maxhanna.user_blocks ub2 
							WHERE ub2.user_id = @searchingUserId AND ub2.blocked_user_id = u.id
						)";
        }

        // Add search filter if provided
        if (!string.IsNullOrEmpty(request?.Search))
        {
          sql += " AND u.username LIKE @search";
        }

        MySqlCommand cmd = new MySqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@searchingUserId", request?.UserId ?? 0);

        if (!string.IsNullOrEmpty(request?.Search))
        {
          cmd.Parameters.AddWithValue("@search", "%" + request.Search + "%");
        }

        List<User> users = new List<User>();

        using (var reader = await cmd.ExecuteReaderAsync())
        {
          while (reader.Read())
          {
            int id = Convert.ToInt32(reader["id"]);
            var displayFile = reader.IsDBNull(reader.GetOrdinal("display_file_id")) ? null : new FileEntry(Convert.ToInt32(reader["display_file_id"]));

            var about = new UserAbout()
            {
              UserId = id,
              Description = reader.IsDBNull(reader.GetOrdinal("about_description")) ? null : reader.GetString("about_description"),
              Phone = reader.IsDBNull(reader.GetOrdinal("about_phone")) ? null : reader.GetString("about_phone"),
              Email = reader.IsDBNull(reader.GetOrdinal("about_email")) ? null : reader.GetString("about_email"),
              Birthday = reader.IsDBNull(reader.GetOrdinal("about_birthday")) ? (DateTime?)null : reader.GetDateTime("about_birthday"),
              Currency = reader.IsDBNull(reader.GetOrdinal("about_currency")) ? null : reader.GetString("about_currency"),
              IsEmailPublic = reader.IsDBNull(reader.GetOrdinal("about_is_email_public")) ? true : reader.GetBoolean("about_is_email_public"),
              Website = reader.IsDBNull(reader.GetOrdinal("about_website")) ? null : reader.GetString("about_website")
            };

            User tmpUser = new User
            (
              id,
              (string)reader["username"],
              displayFile
            );
            tmpUser.LastSeen = reader.IsDBNull(reader.GetOrdinal("last_seen")) ? null : reader.GetDateTime("last_seen");
            tmpUser.About = about;
            users.Add(tmpUser);
          }
        }

        return users.Count > 0 ? Ok(users) : NotFound();
      }
      catch (Exception ex)
      {
        _ = _log.Db("Error in GetAllUsers: " + ex.Message, null, "USER", true);
        return StatusCode(500, "An error occurred.");
      }
      finally
      {
        conn.Close();
      }
    }

    [HttpPost("/User/CreateUser", Name = "CreateUser")]
    public async Task<IActionResult> CreateUser([FromBody] User user)
    {
      _ = _log.Db("POST /User/CreateUser", user.Id, "USER", true);
      MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      try
      {
        conn.Open();

        string checkUserSql = @"SELECT COUNT(*) FROM maxhanna.users WHERE LOWER(username) = LOWER(@Username)";
        MySqlCommand checkUserCmd = new MySqlCommand(checkUserSql, conn);
        checkUserCmd.Parameters.AddWithValue("@Username", user.Username);

        int userCount = Convert.ToInt32(await checkUserCmd.ExecuteScalarAsync());

        if (userCount == 0)
        {
          // Generate a random salt
          string salt = GenerateSalt();

          // Hash the password with the salt
          string hashedPassword = HashPassword(user.Pass ?? "", salt);

          string insertSql = @"INSERT INTO maxhanna.users (username, pass, salt, created, last_seen) VALUES (@Username, @Password, @Salt, UTC_TIMESTAMP(), UTC_TIMESTAMP());";
          MySqlCommand insertCmd = new MySqlCommand(insertSql, conn);
          insertCmd.Parameters.AddWithValue("@Username", user.Username);
          insertCmd.Parameters.AddWithValue("@Password", hashedPassword);
          insertCmd.Parameters.AddWithValue("@Salt", salt); // Store salt separately

          int rowsAffected = await insertCmd.ExecuteNonQueryAsync();
          if (rowsAffected > 0)
          {
            string selectIdSql = @"SELECT id FROM maxhanna.users WHERE username = @Username";
            MySqlCommand selectIdCmd = new MySqlCommand(selectIdSql, conn);
            selectIdCmd.Parameters.AddWithValue("@Username", user.Username);

            int userId = Convert.ToInt32(await selectIdCmd.ExecuteScalarAsync());

            if (user.Username != null && !user.Username.ToLower().Contains("guest"))
            {
              await AppendToSitemapAsync(userId);
            }

            // The login page's Guest button generates a "GuestXYZ" username, so
            // any account whose name starts with "guest" is a guest sign-up.
            // Count it in a dedicated single-row table; a counter failure must
            // never block the account itself.
            if (!string.IsNullOrEmpty(user.Username) && user.Username.StartsWith("guest", StringComparison.OrdinalIgnoreCase))
            {
              try
              {
                string guestCountSql = @"INSERT INTO maxhanna.guest_account_counts (id, guest_count) VALUES (1, 1)
ON DUPLICATE KEY UPDATE guest_count = guest_count + 1;";
                using (var guestCountCmd = new MySqlCommand(guestCountSql, conn))
                {
                  await guestCountCmd.ExecuteNonQueryAsync();
                }
              }
              catch (Exception gex)
              {
                _ = _log.Db("Failed to increment guest account counter: " + gex.Message, userId, "USER", false);
              }
            }

            // Ensure a user directory exists under Users/ and mark it private
            try
            {
              string usersRoot = Path.Combine(_baseTarget, "Users");
              string userDir = Path.Combine(usersRoot, user.Username ?? userId.ToString());
              if (!Directory.Exists(userDir))
              {
                Directory.CreateDirectory(userDir);
                // Create a marker file to indicate this folder is private (used by client/server logic)
                string marker = Path.Combine(userDir, ".private");
                try { System.IO.File.WriteAllText(marker, "private"); } catch { }
              }
            }
            catch (Exception ex)
            {
              _ = _log.Db("Failed to create user directory: " + ex.Message, userId, "USER", false);
            }

            // Also create a virtual folder entry in the file_uploads table so the Users/username
            // shows up in the client file browser (mirror of FileController.MakeDirectory behavior).
            try
            {
              string usersRoot = Path.Combine(_baseTarget, "Users");
              string userDir = Path.Combine(usersRoot, user.Username ?? userId.ToString());
              string fileName = Path.GetFileName(userDir);
              string directoryName = (Path.GetDirectoryName(userDir) ?? "").Replace("\\", "/");
              if (!directoryName.EndsWith("/")) directoryName += "/";

              string insertFolderSql = @"INSERT INTO maxhanna.file_uploads (user_id, upload_date, file_name, folder_path, is_public, is_folder) VALUES (@user_id, UTC_TIMESTAMP(), @fileName, @folderPath, @isPublic, @isFolder);";
              using (var insertFolderCmd = new MySqlCommand(insertFolderSql, conn))
              {
                insertFolderCmd.Parameters.AddWithValue("@user_id", userId);
                insertFolderCmd.Parameters.AddWithValue("@fileName", fileName);
                insertFolderCmd.Parameters.AddWithValue("@folderPath", directoryName);
                insertFolderCmd.Parameters.AddWithValue("@isPublic", 0);
                insertFolderCmd.Parameters.AddWithValue("@isFolder", 1);
                try
                {
                  await insertFolderCmd.ExecuteNonQueryAsync();
                }
                catch (MySqlException mex)
                {
                  // Ignore duplicate folder entry or other DB errors but log them
                  _ = _log.Db("Failed to insert virtual folder entry: " + mex.Message, userId, "FILE", true);
                }
              }
            }
            catch (Exception ex2)
            {
              _ = _log.Db("Failed to create virtual folder entry for user directory: " + ex2.Message, userId, "FILE", true);
            }

            _ = _log.Db($"User created successfully with ID: {userId}", userId, "USER", true);
            return Ok(userId);
          }
          else
          {
            return StatusCode(500, new { message = "Error: Failed to create user" });
          }
        }
        else
        {
          return Conflict(new { message = "Error: User already exists" });
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while processing the CreateUser POST request. " + ex.Message, user.Id, "USER", true);
        return StatusCode(500, "An error occurred while processing the request.");
      }
      finally
      {
        conn.Close();
      }
    }

    [HttpPost("/User/ResetPassword", Name = "ResetPassword")]
    public async Task<IActionResult> ResetPassword([FromBody] int userId, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      if (userId <= 0) return BadRequest("Invalid userId");
      // Allow if caller is the target user, or allow if caller is admin (user id 1)
      var callerIsTarget = await _log.ValidateUserLoggedIn(userId, encryptedUserIdHeader);
      if (!callerIsTarget)
      {
        var callerIsAdmin = await _log.ValidateUserLoggedIn(1, encryptedUserIdHeader);
        if (!callerIsAdmin) return StatusCode(500, "Access Denied.");
      }

      var cs = _config?.GetConnectionString("maxhanna") ?? _config?.GetValue<string>("ConnectionStrings:maxhanna");
      if (string.IsNullOrWhiteSpace(cs)) return StatusCode(500, "Missing DB connection string");

      await using var conn = new MySqlConnection(cs);
      try
      {
        await conn.OpenAsync();

        // Reset password to empty string (store hash of empty + new salt)
        string newSalt = GenerateSalt();
        string hashed = HashPassword("", newSalt);

        const string sql = "UPDATE maxhanna.users SET pass = @Password, salt = @Salt WHERE id = @Id";
        await using (var cmd = new MySqlCommand(sql, conn))
        {
          cmd.Parameters.AddWithValue("@Password", hashed);
          cmd.Parameters.AddWithValue("@Salt", newSalt);
          cmd.Parameters.AddWithValue("@Id", userId);
          var rows = await cmd.ExecuteNonQueryAsync();
          if (rows > 0)
          {
            await using (var revokeSessions = new MySqlCommand(
              "DELETE FROM maxhanna.user_sessions WHERE user_id = @Id", conn))
            {
              revokeSessions.Parameters.AddWithValue("@Id", userId);
              await revokeSessions.ExecuteNonQueryAsync();
            }
            await using (var revokeTokens = new MySqlCommand(
              "UPDATE maxhanna.password_reset_tokens SET used_utc = UTC_TIMESTAMP() WHERE user_id = @Id AND used_utc IS NULL", conn))
            {
              revokeTokens.Parameters.AddWithValue("@Id", userId);
              await revokeTokens.ExecuteNonQueryAsync();
            }
            return Ok(new { message = "Password reset" });
          }
          return NotFound("User not found");
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("ResetPassword failed: " + ex.Message, userId, "USER", true);
        return StatusCode(500, "Error resetting password");
      }
      finally
      {
        try { conn.Close(); } catch { }
      }
    }

    [HttpPost("/User/SendPasswordResetEmail", Name = "SendPasswordResetEmail")]
    public async Task<IActionResult> SendPasswordResetEmail([FromBody] string username)
    {
      if (string.IsNullOrWhiteSpace(username)) return BadRequest("Username is required.");

      var cs = _config?.GetConnectionString("maxhanna") ?? _config?.GetValue<string>("ConnectionStrings:maxhanna");
      if (string.IsNullOrWhiteSpace(cs)) return StatusCode(500, "Missing DB connection string");

      try
      {
        await using var conn = new MySqlConnection(cs);
        await conn.OpenAsync();

        const string sql = @"SELECT u.id, ua.email FROM maxhanna.users u
          LEFT JOIN maxhanna.user_about ua ON ua.user_id = u.id
          WHERE LOWER(u.username) = LOWER(@Username)";
        await using var cmd = new MySqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@Username", username.Trim());

        int userId = 0;
        string? email = null;
        await using (var reader = await cmd.ExecuteReaderAsync())
        {
          if (!reader.Read()) return NotFound(new { message = "If the account exists, we’ve sent you an email" });
          userId = reader.GetInt32("id");
          email = reader.IsDBNull(reader.GetOrdinal("email")) ? null : reader.GetString("email");
        }

        if (string.IsNullOrWhiteSpace(email))
          return BadRequest(new { message = "No email address configured for this user." });

        // Generate a cryptographically random, single-use token (OWASP-compliant)
        var tokenBytes = RandomNumberGenerator.GetBytes(32);
        var token = Convert.ToBase64String(tokenBytes)
          .Replace("+", "-").Replace("/", "_").Replace("=", ""); // URL-safe base64

        // Store only the SHA-256 hash of the token in the database
        var tokenHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token))).ToLowerInvariant();
        var expiresUtc = DateTime.UtcNow.AddHours(1);

        const string insertTokenSql = @"INSERT INTO maxhanna.password_reset_tokens
          (user_id, token_hash, created_utc, expires_utc)
          VALUES (@UserId, @TokenHash, UTC_TIMESTAMP(), @ExpiresUtc)";
        await using (var insertCmd = new MySqlCommand(insertTokenSql, conn))
        {
          insertCmd.Parameters.AddWithValue("@UserId", userId);
          insertCmd.Parameters.AddWithValue("@TokenHash", tokenHash);
          insertCmd.Parameters.AddWithValue("@ExpiresUtc", expiresUtc);
          await insertCmd.ExecuteNonQueryAsync();
        }

        var resetLink = $"https://bughosted.com/ResetPassword/{token}/{Uri.EscapeDataString(username.Trim())}";
        var subject = "BugHosted Password Reset";
        var body = $"Hello,\n\nA password reset was requested for your BugHosted account.\n\n" +
                   $"Click the following link to reset your password:\n{resetLink}\n\n" +
                   $"This link will expire in 1 hour.\n\n" +
                   $"If you did not request this, you can safely ignore this email.";

        var sent = await _emailService.SendEmailAsync(email, subject, body);
        if (!sent)
          return StatusCode(500, new { message = "Failed to send reset email. Please try again later." });

        _ = _log.Db($"Password reset email sent to {email} for user {userId}.", userId, "USER", true);
        return Ok(new { message = "If the account exists, we’ve sent you an email" });
      }
      catch (Exception ex)
      {
        _ = _log.Db("SendPasswordResetEmail failed: " + ex.Message, null, "USER", true);
        return StatusCode(500, new { message = "Error sending password reset email." });
      }
    }

    [HttpPost("/User/ResetPasswordByEmail", Name = "ResetPasswordByEmail")]
    public async Task<IActionResult> ResetPasswordByEmail([FromBody] string token)
    {
      if (string.IsNullOrWhiteSpace(token)) return BadRequest(new { message = "Token is required." });

      var cs = _config?.GetConnectionString("maxhanna") ?? _config?.GetValue<string>("ConnectionStrings:maxhanna");
      if (string.IsNullOrWhiteSpace(cs))
        return StatusCode(500, new { message = "Missing DB connection string" });

      // Hash the presented token and look it up
      var tokenHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token))).ToLowerInvariant();

      try
      {
        await using var conn = new MySqlConnection(cs);
        await conn.OpenAsync();

        const string lookupSql = @"SELECT id, user_id, expires_utc, used_utc
          FROM maxhanna.password_reset_tokens
          WHERE token_hash = @TokenHash
          LIMIT 1";
        await using var cmd = new MySqlCommand(lookupSql, conn);
        cmd.Parameters.AddWithValue("@TokenHash", tokenHash);

        long rowId;
        int userId;
        DateTime expiresUtc;
        DateTime? usedUtc;

        await using (var reader = await cmd.ExecuteReaderAsync())
        {
          if (!reader.Read())
            return BadRequest(new { message = "Invalid reset token." });

          rowId = reader.GetInt64("id");
          userId = reader.GetInt32("user_id");
          expiresUtc = reader.GetDateTime("expires_utc");
          usedUtc = reader.IsDBNull(reader.GetOrdinal("used_utc")) ? null : reader.GetDateTime("used_utc");
        }

        if (usedUtc.HasValue)
          return BadRequest(new { message = "This reset link has already been used." });

        if (DateTime.UtcNow > expiresUtc)
          return BadRequest(new { message = "This reset link has expired. Please request a new one." });

        // Mark token as used (single-use)
        const string markUsedSql = @"UPDATE maxhanna.password_reset_tokens
          SET used_utc = UTC_TIMESTAMP() WHERE id = @Id";
        await using (var markCmd = new MySqlCommand(markUsedSql, conn))
        {
          markCmd.Parameters.AddWithValue("@Id", rowId);
          await markCmd.ExecuteNonQueryAsync();
        }

        var resetOk = await ResetPasswordInternal(userId);
        if (!resetOk)
          return StatusCode(500, new { message = "Failed to reset password." });

        _ = _log.Db($"Password reset via email token for user {userId}.", userId, "USER", true);
        return Ok(new { message = "Password has been reset successfully. You can now set a new one or log in with a blank password." });
      }
      catch (Exception ex)
      {
        _ = _log.Db("ResetPasswordByEmail failed: " + ex.Message, null, "USER", true);
        return BadRequest(new { message = "Invalid or corrupted reset token." });
      }
    }

    [HttpPost("/User/CheckUserHasEmail", Name = "CheckUserHasEmail")]
    public async Task<IActionResult> CheckUserHasEmail([FromBody] string username)
    {
      if (string.IsNullOrWhiteSpace(username)) return BadRequest(false);

      var cs = _config?.GetConnectionString("maxhanna") ?? _config?.GetValue<string>("ConnectionStrings:maxhanna");
      if (string.IsNullOrWhiteSpace(cs)) return StatusCode(500, false);

      try
      {
        await using var conn = new MySqlConnection(cs);
        await conn.OpenAsync();
        const string sql = @"SELECT ua.email FROM maxhanna.users u
          LEFT JOIN maxhanna.user_about ua ON ua.user_id = u.id
          WHERE LOWER(u.username) = LOWER(@Username)";
        await using var cmd = new MySqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@Username", username.Trim());
        var result = await cmd.ExecuteScalarAsync();
        var hasEmail = result != null && result != DBNull.Value && !string.IsNullOrWhiteSpace(result.ToString());
        return Ok(hasEmail);
      }
      catch
      {
        return StatusCode(500, false);
      }
    }

    [HttpPost("/User/SaveSecurityQuestions", Name = "SaveSecurityQuestions")]
    public async Task<IActionResult> SaveSecurityQuestions([FromBody] SaveSecurityQuestionsRequest request, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      if (request == null || request.UserId <= 0) return BadRequest("Invalid request");
      if (!await _log.ValidateUserLoggedIn(request.UserId, encryptedUserIdHeader)) return StatusCode(500, "Access Denied.");

      var questions = request.Questions?.Where(q => !string.IsNullOrWhiteSpace(q.Question) && !string.IsNullOrWhiteSpace(q.Answer)).Take(5).ToArray() ?? Array.Empty<QuestionAnswer>();
      if (questions.Length < 3) return BadRequest("You must provide at least 3 question/answer pairs.");

      var cs = _config?.GetConnectionString("maxhanna") ?? _config?.GetValue<string>("ConnectionStrings:maxhanna");
      if (string.IsNullOrWhiteSpace(cs)) return StatusCode(500, "Missing DB connection string");

      // per-user salt for answer hashing
      var answerSalt = GenerateSalt();

      // encryption key for questions (optional)
      var qKeyBase64 = _config?.GetValue<string>("PasswordResetEncryptionKey:Key");

      byte[] EncryptQuestion(string plain)
      {
        if (string.IsNullOrWhiteSpace(qKeyBase64)) return Encoding.UTF8.GetBytes(plain);
        try
        {
          var key = Convert.FromBase64String(qKeyBase64);
          using var aes = Aes.Create();
          aes.Key = key;
          aes.Mode = CipherMode.CBC;
          aes.GenerateIV();
          using var encryptor = aes.CreateEncryptor(aes.Key, aes.IV);
          var plainBytes = Encoding.UTF8.GetBytes(plain);
          var cipher = encryptor.TransformFinalBlock(plainBytes, 0, plainBytes.Length);
          // store IV + cipher
          var outb = new byte[aes.IV.Length + cipher.Length];
          Buffer.BlockCopy(aes.IV, 0, outb, 0, aes.IV.Length);
          Buffer.BlockCopy(cipher, 0, outb, aes.IV.Length, cipher.Length);
          return outb;
        }
        catch
        {
          return Encoding.UTF8.GetBytes(plain);
        }
      }

      try
      {
        await using var conn = new MySqlConnection(cs);
        await conn.OpenAsync();

        // build parameters for upsert
        var sql = @"INSERT INTO password_reset (user_id, q1, a1, q2, a2, q3, a3, q4, a4, q5, a5, salt, created_at, updated_at)
                     VALUES (@userId, @q1, @a1, @q2, @a2, @q3, @a3, @q4, @a4, @q5, @a5, @salt, NOW(), NOW())
                     ON DUPLICATE KEY UPDATE q1=@q1, a1=@a1, q2=@q2, a2=@a2, q3=@q3, a3=@a3, q4=@q4, a4=@a4, q5=@q5, a5=@a5, salt=@salt, updated_at=NOW();";

        await using (var cmd = new MySqlCommand(sql, conn))
        {
          cmd.Parameters.AddWithValue("@userId", request.UserId);

          // default nulls
          for (int i = 1; i <= 5; i++)
          {
            cmd.Parameters.Add(new MySqlParameter("@q" + i, MySqlDbType.LongBlob) { Value = DBNull.Value });
            cmd.Parameters.Add(new MySqlParameter("@a" + i, MySqlDbType.VarChar) { Value = DBNull.Value });
          }

          cmd.Parameters.AddWithValue("@salt", answerSalt);

          for (int i = 0; i < questions.Length; i++)
          {
            var idx = i + 1;
            var q = questions[i].Question!.Trim();
            var aRaw = questions[i].Answer!.Trim();
            // normalize answers to lower-case for case-insensitive verification going forward
            var aNorm = aRaw.ToLowerInvariant();
            var qEnc = EncryptQuestion(q);
            var aHash = HashPassword(aNorm, answerSalt);
            cmd.Parameters["@q" + idx].Value = qEnc;
            cmd.Parameters["@a" + idx].Value = aHash;
          }

          var rows = await cmd.ExecuteNonQueryAsync();
        }

        return Ok(new { message = "Security questions saved." });
      }
      catch (Exception ex)
      {
        return StatusCode(500, "Error saving security questions." + ex.Message);
      }
    }

    [HttpPost("/User/VerifySecurityQuestionsReset", Name = "VerifySecurityQuestionsReset")]
    public async Task<IActionResult> VerifySecurityQuestionsReset([FromBody] VerifySecurityQuestionsRequest request)
    {
      if (request == null || request.UserId <= 0) return BadRequest("Invalid request");
      var answers = request.Answers?.Where(a => a.Index >= 1 && a.Index <= 5 && !string.IsNullOrWhiteSpace(a.Answer)).ToArray() ?? Array.Empty<AnswerEntry>();
      if (answers.Length < 3) return BadRequest("At least 3 answers required for verification.");

      var cs = _config?.GetConnectionString("maxhanna") ?? _config?.GetValue<string>("ConnectionStrings:maxhanna");
      if (string.IsNullOrWhiteSpace(cs)) return StatusCode(500, "Missing DB connection string");

      try
      {
        await using var conn = new MySqlConnection(cs);
        await conn.OpenAsync();

        var sql = "SELECT q1, a1, q2, a2, q3, a3, q4, a4, q5, a5, salt FROM password_reset WHERE user_id = @userId LIMIT 1";
        await using (var cmd = new MySqlCommand(sql, conn))
        {
          cmd.Parameters.AddWithValue("@userId", request.UserId);
          await using var reader = await cmd.ExecuteReaderAsync();
          if (!reader.Read()) return BadRequest("No security questions configured for this user.");

          var stored = new Dictionary<int, string?>();
          var salt = reader.IsDBNull(10) ? null : reader.GetString(10);
          for (int i = 1; i <= 5; i++)
          {
            var aIdx = (i * 2) - 1;
            var aVal = reader.IsDBNull(aIdx) ? null : reader.GetString(aIdx);
            stored[i] = aVal;
          }

          if (string.IsNullOrWhiteSpace(salt)) return StatusCode(500, "Security configuration corrupted.");

          // verify: any provided answer that doesn't match -> fail
          foreach (var ans in answers)
          {
            var expected = stored[ans.Index];
            if (string.IsNullOrWhiteSpace(expected)) return BadRequest("Provided answer index has no stored value.");
            var provided = ans.Answer!.Trim();
            // Accept either the original-case hash (legacy) or the normalized lower-case hash.
            // Legacy SHA-256 answer hashes are still verified; newly saved answers use PBKDF2.
            if (!PasswordHasher.Verify(provided, expected, salt, out _) &&
                !PasswordHasher.Verify(provided.ToLowerInvariant(), expected, salt, out _))
            {
              return BadRequest("Incorrect answer provided.");
            }
          }

          // all provided answers matched and count >= 3 -> reset password
          var resetOk = await ResetPasswordInternal(request.UserId);
          if (!resetOk) return StatusCode(500, "Failed to reset password.");
          return Ok(new { message = "Password reset successful." });
        }
      }
      catch (Exception ex)
      {
        return StatusCode(500, "Error verifying security questions." + ex.Message);
      }
    }

    [HttpPost("/User/GetSecurityQuestions", Name = "GetSecurityQuestions")]
    public async Task<IActionResult> GetSecurityQuestions([FromBody] GetSecurityQuestionsRequest request)
    {
      if (request == null) return BadRequest("Invalid request");

      int targetUserId = 0;
      if (request.UserId > 0) targetUserId = request.UserId;
      else if (!string.IsNullOrWhiteSpace(request.Username))
      {
        // lookup by username
        var uid = await GetUserIdByUsernameInternal(request.Username);
        if (uid == null) return BadRequest("User not found");
        targetUserId = uid.Value;
      }
      if (targetUserId <= 0) return BadRequest("Invalid user identifier");

      var cs = _config?.GetConnectionString("maxhanna") ?? _config?.GetValue<string>("ConnectionStrings:maxhanna");
      if (string.IsNullOrWhiteSpace(cs)) return StatusCode(500, "Missing DB connection string");

      try
      {
        await using var conn = new MySqlConnection(cs);
        await conn.OpenAsync();
        var sql = "SELECT q1, q2, q3, q4, q5 FROM password_reset WHERE user_id = @userId LIMIT 1";
        await using (var cmd = new MySqlCommand(sql, conn))
        {
          cmd.Parameters.AddWithValue("@userId", targetUserId);
          await using var reader = await cmd.ExecuteReaderAsync();
          if (!reader.Read()) return NotFound("No security questions configured for this user.");

          var qKeyBase64 = _config?.GetValue<string>("PasswordResetEncryptionKey:Key");

          string? DecryptQuestion(byte[] data)
          {
            if (data == null || data.Length == 0)
            {
              return null;
            }
            if (string.IsNullOrWhiteSpace(qKeyBase64)) return Encoding.UTF8.GetString(data);
            try
            {
              var key = Convert.FromBase64String(qKeyBase64);
              using var aes = Aes.Create();
              aes.Key = key;
              aes.Mode = CipherMode.CBC;
              var iv = new byte[aes.BlockSize / 8];
              Buffer.BlockCopy(data, 0, iv, 0, iv.Length);
              var cipher = new byte[data.Length - iv.Length];
              Buffer.BlockCopy(data, iv.Length, cipher, 0, cipher.Length);
              using var decryptor = aes.CreateDecryptor(aes.Key, iv);
              var plain = decryptor.TransformFinalBlock(cipher, 0, cipher.Length);
              return Encoding.UTF8.GetString(plain);
            }
            catch
            {
              try { return Encoding.UTF8.GetString(data); } catch { return null; }
            }
          }

          var questions = new List<string>();
          for (int i = 0; i < 5; i++)
          {
            if (reader.IsDBNull(i)) continue;
            var bytes = (byte[])reader.GetValue(i);
            var q = DecryptQuestion(bytes);
            if (!string.IsNullOrWhiteSpace(q)) questions.Add(q);
          }

          return Ok(new { Questions = questions });
        }
      }
      catch (Exception ex)
      {
        return StatusCode(500, "Error retrieving security questions." + ex.Message);
      }
    }

    private async Task<bool> ResetPasswordInternal(int userId)
    {
      var cs = _config?.GetConnectionString("maxhanna") ?? _config?.GetValue<string>("ConnectionStrings:maxhanna");
      if (string.IsNullOrWhiteSpace(cs)) return false;
      try
      {
        await using var conn = new MySqlConnection(cs);
        await conn.OpenAsync();
        await using var transaction = await conn.BeginTransactionAsync();
        var newSalt = GenerateSalt();
        var hashedEmpty = HashPassword("", newSalt);
        var sql = "UPDATE maxhanna.users SET pass = @pass, salt = @salt WHERE id = @id";
        await using (var cmd = new MySqlCommand(sql, conn, transaction))
        {
          cmd.Parameters.AddWithValue("@pass", hashedEmpty);
          cmd.Parameters.AddWithValue("@salt", newSalt);
          cmd.Parameters.AddWithValue("@id", userId);
          var rows = await cmd.ExecuteNonQueryAsync();
          if (rows <= 0)
          {
            await transaction.RollbackAsync();
            return false;
          }
        }

        await using (var revokeSessions = new MySqlCommand(
          "DELETE FROM maxhanna.user_sessions WHERE user_id = @id", conn, transaction))
        {
          revokeSessions.Parameters.AddWithValue("@id", userId);
          await revokeSessions.ExecuteNonQueryAsync();
        }

        await using (var revokeTokens = new MySqlCommand(
          "UPDATE maxhanna.password_reset_tokens SET used_utc = UTC_TIMESTAMP() WHERE user_id = @id AND used_utc IS NULL", conn, transaction))
        {
          revokeTokens.Parameters.AddWithValue("@id", userId);
          await revokeTokens.ExecuteNonQueryAsync();
        }

        await transaction.CommitAsync();
        return true;
      }
      catch
      {
        return false;
      }
    }

    // Generate a random salt
    private string GenerateSalt()
    {
      byte[] saltBytes = new byte[16];
      using (var rng = RandomNumberGenerator.Create())
      {
        rng.GetBytes(saltBytes);
      }
      return Convert.ToBase64String(saltBytes);
    }

    // Hash passwords and security answers with slow PBKDF2-HMAC-SHA256.
    private string HashPassword(string password, string salt)
    {
      return PasswordHasher.Hash(password, salt);
    }

    private static string GenerateLoginPin()
    {
      return RandomNumberGenerator.GetInt32(100000, 1000000).ToString();
    }

    private async Task<bool> TryIssueLoginPinAsync(
      LoginPinState pinState,
      string? email,
      string username,
      string ipAddress,
      string storedSalt)
    {
      if (string.IsNullOrWhiteSpace(email)) return false;

      string pin = GenerateLoginPin();
      pinState.RequiredPinHash = HashPassword(pin, storedSalt);
      pinState.IpAddress = ipAddress;
      pinState.ExpiresAtUtc = DateTime.UtcNow.Add(LoginPinLifetime);

      string subject = "BugHosted Login PIN";
      string body = $"Hello {username},\n\n" +
        $"A login PIN was requested for your BugHosted account from IP address {ipAddress}.\n\n" +
        $"PIN: {pin}\n\n" +
        $"This PIN expires in {LoginPinLifetime.TotalMinutes:0} minutes.\n\n" +
        "If you did not try to log in, change your password immediately.";

      bool sent = await _emailService.SendEmailAsync(email, subject, body);
      if (!sent)
      {
        pinState.RequiredPinHash = null;
        pinState.ExpiresAtUtc = DateTime.MinValue;
      }
      return sent;
    }


    [HttpPatch(Name = "UpdateUser")]
    public async Task<IActionResult> UpdateUser([FromBody] User user, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      if (string.IsNullOrEmpty(user.Username) || user?.Id == null)
      {
        return BadRequest("Username cannot be empty!");
      }
      if (!await _log.ValidateUserLoggedIn(user.Id.Value, encryptedUserIdHeader)) return StatusCode(500, "Access Denied.");

      string connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";

      using (MySqlConnection conn = new MySqlConnection(connectionString))
      {
        try
        {
          await conn.OpenAsync();

          // Check if the user exists and get the current username, password hash, and salt.
          // A password change must prove knowledge of the current password.
          string selectSql = "SELECT username, pass, salt FROM maxhanna.users WHERE id = @Id";
          using (MySqlCommand selectCmd = new MySqlCommand(selectSql, conn))
          {
            selectCmd.Parameters.AddWithValue("@Id", user.Id);

            string oldUsername, existingPassword, existingSalt;
            using (var reader = await selectCmd.ExecuteReaderAsync())
            {
              if (!reader.Read())
              {
                return NotFound("User not found");
              }
              oldUsername = reader.GetString("username");
              existingPassword = reader.IsDBNull(reader.GetOrdinal("pass")) ? "" : reader.GetString("pass");
              existingSalt = reader.IsDBNull(reader.GetOrdinal("salt")) ? GenerateSalt() : reader.GetString("salt");
            }

            // Keep the existing password when only the username is being changed.
            // Never silently replace it with a hash of an empty string.
            string passwordToStore = existingPassword;
            string saltToStore = existingSalt;
            if (!string.IsNullOrEmpty(user.Pass))
            {
              if (string.IsNullOrEmpty(user.CurrentPassword) ||
                  !PasswordHasher.Verify(user.CurrentPassword, existingPassword, existingSalt, out _))
              {
                return BadRequest(new { message = "Current password is incorrect." });
              }
              saltToStore = GenerateSalt();
              passwordToStore = HashPassword(user.Pass, saltToStore);
            }

            // Check if the new username already exists in the database
            string checkUsernameSql = "SELECT COUNT(*) FROM maxhanna.users WHERE username = @Username AND id != @Id";
            using (MySqlCommand checkUsernameCmd = new MySqlCommand(checkUsernameSql, conn))
            {
              checkUsernameCmd.Parameters.AddWithValue("@Username", user.Username);
              checkUsernameCmd.Parameters.AddWithValue("@Id", user.Id);

              int usernameCount = Convert.ToInt32(await checkUsernameCmd.ExecuteScalarAsync());
              if (usernameCount > 0)
              {
                return Conflict("Username already exists!");
              }
            }

            // Handle renaming directories if username changes
            if (!oldUsername.Equals(user.Username, StringComparison.OrdinalIgnoreCase))
            {
              string oldPath = Path.Combine(_baseTarget + "Users/", oldUsername);
              string newPath = Path.Combine(_baseTarget + "Users/", user.Username);

              if (Directory.Exists(oldPath))
              {
                Directory.Move(oldPath, newPath);
              }

              // Update the file paths in the file_uploads table
              string updateFileUploadsSql = @"
                        UPDATE maxhanna.file_uploads 
                        SET folder_path = REPLACE(folder_path, @OldPath, @NewPath) 
                        WHERE user_id = @UserId;
                    ";
              using (MySqlCommand updateFileUploadsCmd = new MySqlCommand(updateFileUploadsSql, conn))
              {
                updateFileUploadsCmd.Parameters.AddWithValue("@OldPath", oldUsername);
                updateFileUploadsCmd.Parameters.AddWithValue("@NewPath", user.Username);
                updateFileUploadsCmd.Parameters.AddWithValue("@UserId", user.Id);
                await updateFileUploadsCmd.ExecuteNonQueryAsync();
              }
            }

            // Update the user record with hashed password
            string updateSql = "UPDATE maxhanna.users SET username = @Username, pass = @Password, salt = @Salt WHERE id = @Id";
            using (MySqlCommand updateCmd = new MySqlCommand(updateSql, conn))
            {
              updateCmd.Parameters.AddWithValue("@Username", user.Username);
              updateCmd.Parameters.AddWithValue("@Password", passwordToStore);
              updateCmd.Parameters.AddWithValue("@Salt", saltToStore);
              updateCmd.Parameters.AddWithValue("@Id", user.Id);

              int rowsAffected = await updateCmd.ExecuteNonQueryAsync();

              if (rowsAffected > 0)
              {
                return Ok(new { message = "User updated successfully" });
              }
              else
              {
                return Ok(new { message = "No changes made to the user" });
              }
            }
          }
        }
        catch (Exception ex)
        {
          _ = _log.Db("An error occurred while processing the UpdateUser PATCH request. " + ex.Message, user.Id, "USER", true);
          return StatusCode(500, "An error occurred while processing the UpdateUser request.");
        }
      }
    }


    [HttpDelete("/User/DeleteUser", Name = "DeleteUser")]
    public async Task<IActionResult> DeleteUser([FromBody] int userId, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      _ = _log.Db($"DELETE /User with ID: {userId}", userId, "USER", true);
      if (userId == 0 || userId == 1)
      {
        return BadRequest("Who do you fucking think you are?");
      }
      if (!await _log.ValidateUserLoggedIn(userId, encryptedUserIdHeader)) return StatusCode(500, "Access Denied.");

      MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      try
      {
        conn.Open();
        string selectSql = "SELECT * FROM maxhanna.users WHERE id = @Id";
        MySqlCommand selectCmd = new MySqlCommand(selectSql, conn);
        selectCmd.Parameters.AddWithValue("@Id", userId);

        using (var reader = await selectCmd.ExecuteReaderAsync())
        {
          if (!reader.Read())
          {
            return NotFound();
          }
        }

        await DeleteUserFiles(userId, conn);

        string deleteSql = "DELETE FROM maxhanna.users WHERE id = @Id";
        MySqlCommand deleteCmd = new MySqlCommand(deleteSql, conn);
        deleteCmd.Parameters.AddWithValue("@Id", userId);

        int rowsAffected = await deleteCmd.ExecuteNonQueryAsync();
        await RemoveFromSitemapAsync(userId);

        if (rowsAffected > 0)
        {
          return Ok(new { message = "User deleted successfully" }); // Return JSON object
        }
        else
        {
          // No rows affected, possibly due to the user not existing
          return Ok(new { message = "User not found or already deleted" }); // Return JSON object
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while processing the DELETE request. " + ex.Message, userId, "USER", true);
        return StatusCode(500, "An error occurred while processing the request.");
      }
      finally
      {
        conn.Close();
      }
    }

    [HttpPost("/User/UpdateLastSeen", Name = "UpdateLastSeen")]
    public async Task<IActionResult> UpdateLastSeen([FromBody] int userId, [FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null, CancellationToken ct = default)
    {
      if (userId <= 0)
        return BadRequest("Invalid userId");

      // Presence updates must come from a real session — otherwise anyone could
      // keep any user's last_seen fresh.
      if (string.IsNullOrWhiteSpace(encryptedUserIdHeader))
        return Unauthorized("Access Denied.");

      try
      {
        if (!await _log.ValidateUserLoggedIn(userId, encryptedUserIdHeader))
          return Unauthorized("Access Denied.");
      }
      catch (Exception ex)
      {
        // A transient DB/connection failure must not read as "session expired"
        // (401) — the client would log the user out. Report retryable instead.
        _ = _log.Db("UpdateLastSeen session validation error: " + ex.Message, userId, "USER", true);
        return StatusCode(503, "Temporarily unavailable. Please retry.");
      }

      // Cache your connection string in the constructor and use a field if possible.
      var cs = _config?.GetConnectionString("maxhanna");
      if (string.IsNullOrWhiteSpace(cs))
        return StatusCode(500, "Missing DB connection string");

      await using var conn = new MySqlConnection(cs);
      try
      {
        await conn.OpenAsync(ct).ConfigureAwait(false);

        // 1) Update presence (fast, single row)
        const string presenceSql = @"
          UPDATE maxhanna.users
            SET last_seen = UTC_TIMESTAMP()
          WHERE id = @UserId
          LIMIT 1;";

        await using (var cmd = new MySqlCommand(presenceSql, conn))
        {
          cmd.Parameters.Add("@UserId", MySqlDbType.Int32).Value = userId;
          var affected = await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
          if (affected == 0)
            return NotFound("User not found");
        }

        // 2) Update login streaks.
        //      - If today already recorded: keep streaks unchanged (no-op other than timestamps).
        //      - If yesterday: increment current, bump longest if needed.
        //      - Otherwise: reset current to 1.
        const string streakUpsertSql = @"
          INSERT INTO maxhanna.user_login_streaks
                (user_id, last_seen_date, current_streak, longest_streak, created_at, updated_at)
          VALUES (@UserId, UTC_DATE(), 1, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
          ON DUPLICATE KEY UPDATE
            current_streak = CASE
              WHEN last_seen_date = UTC_DATE() THEN current_streak
              WHEN DATEDIFF(UTC_DATE(), last_seen_date) = 1 THEN current_streak + 1
              ELSE 1
            END,
            longest_streak = CASE
              WHEN last_seen_date = UTC_DATE() THEN longest_streak
              WHEN DATEDIFF(UTC_DATE(), last_seen_date) = 1 THEN GREATEST(longest_streak, current_streak)
              ELSE GREATEST(longest_streak, 1)
            END,
            last_seen_date = UTC_DATE(),
            updated_at     = UTC_TIMESTAMP();";

        await using (var up = new MySqlCommand(streakUpsertSql, conn))
        {
          up.Parameters.Add("@UserId", MySqlDbType.Int32).Value = userId;
          await up.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
        }

        // Presence keeps the token alive: ValidateUserLoggedIn above already
        // slid expires_at to a full idle window and recorded last_used_at.
        return Ok();
      }
      catch (Exception ex)
      {
        _ = _log.Db("UpdateLastSeen failed: " + ex.Message, userId, "USER", true);
        return StatusCode(500, "Error updating last seen / streak");
      }
    }

    [HttpGet("/User/GetLoginStreak/{userId}", Name = "GetLoginStreak")]
    public async Task<IActionResult> GetLoginStreak(int userId)
    {
      MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      try
      {
        await conn.OpenAsync();

        string sql = @"SELECT current_streak, longest_streak FROM maxhanna.user_login_streaks WHERE user_id = @UserId LIMIT 1;";

        using (var cmd = new MySqlCommand(sql, conn))
        {
          cmd.Parameters.AddWithValue("@UserId", userId);
          using (var reader = await cmd.ExecuteReaderAsync())
          {
            if (await reader.ReadAsync())
            {
              int current = reader.IsDBNull(0) ? 0 : reader.GetInt32(0);
              int longest = reader.IsDBNull(1) ? 0 : reader.GetInt32(1);
              return Ok(new { CurrentStreak = current, LongestStreak = longest });
            }
            else
            {
              // No streak info yet for this user
              return Ok(new { CurrentStreak = 0, LongestStreak = 0 });
            }
          }
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while processing the GetLoginStreak request. " + ex.Message, userId, "USER", true);
        return StatusCode(500, "An error occurred while processing the GetLoginStreak request.");
      }
      finally
      {
        conn.Close();
      }
    }

    [HttpGet(Name = "GetUserCount")]
    public async Task<IActionResult> GetUserCount()
    {
      MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      try
      {
        conn.Open();

        string sql = "SELECT COUNT(*) as count FROM maxhanna.users";

        MySqlCommand cmd = new MySqlCommand(sql, conn);

        using (var reader = await cmd.ExecuteReaderAsync())
        {
          if (reader.Read())
          {
            return Ok(reader["count"].ToString());
          }
          else
          {
            // User not found
            return NotFound();
          }
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while processing the GetUserCount request. " + ex.Message, null, "USER", true);
        return StatusCode(500, "An error occurred while processing the request.");
      }
      finally
      {
        conn.Close();
      }
    }

    [HttpGet("/User/GuestAccountCount", Name = "GetGuestAccountCount")]
    public async Task<IActionResult> GetGuestAccountCount()
    {
      MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      try
      {
        conn.Open();

        string sql = "SELECT guest_count FROM maxhanna.guest_account_counts WHERE id = 1";
        MySqlCommand cmd = new MySqlCommand(sql, conn);
        using (var reader = await cmd.ExecuteReaderAsync())
        {
          if (reader.Read())
          {
            return Ok(reader["guest_count"].ToString());
          }
          return Ok("0");
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while processing the GetGuestAccountCount request. " + ex.Message, null, "USER", true);
        return StatusCode(500, "An error occurred while processing the request.");
      }
      finally
      {
        conn.Close();
      }
    }
    [HttpGet("/User/ActiveGamers", Name = "GetActiveGamers")]
    public async Task<IActionResult> GetActiveGamers()
    {
      using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      try
      {
        await conn.OpenAsync();
        string sql = @"	SELECT t.userId, t.username, t.game, t.lastActivity,
    		 u.created, u.last_seen,
    		 dp.file_id AS latest_file_id, 
    dp.tag_background_file_id AS tag_background_file_id,
    		 dpf.file_name, 
    dpf.folder_path,
    		 ua.description, 
    ua.phone, 
    ua.email, 
    ua.birthday, 
    ua.currency, 
    ua.is_email_public,
    ua.website as about_website
    FROM (
    	SELECT u.id AS userId, u.username AS username, 'bones' AS game, MAX(h.updated) AS lastActivity
    	FROM maxhanna.users u
    	JOIN maxhanna.bones_hero h ON h.user_id = u.id
    	GROUP BY u.id
    	UNION
    	SELECT u.id AS userId, u.username AS username, 'ender' AS game,
    	(
    		SELECT MAX(ebw.created_at) FROM maxhanna.ender_bike_wall ebw
    		JOIN maxhanna.bones_hero bh ON bh.id = ebw.hero_id
    		WHERE bh.user_id = u.id
    	) AS lastActivity
    	FROM maxhanna.users u
    	GROUP BY u.id
    	UNION
    	SELECT u.id AS userId, u.username AS username, 'array' AS game,
    	(
    		SELECT MAX(lastActivity) FROM (
    			SELECT g.timestamp AS lastActivity FROM maxhanna.array_characters_graveyard g WHERE g.user_id = u.id AND g.timestamp IS NOT NULL
    			UNION ALL
    			SELECT NULL
    		) recent_array
    	) AS lastActivity
    	FROM maxhanna.users u
    	LEFT JOIN maxhanna.array_characters ac ON ac.user_id = u.id
    	GROUP BY u.id
    	UNION
    	SELECT u.id AS userId, u.username AS username, 'wordler' AS game, MAX(wg.date) AS lastActivity
    	FROM maxhanna.users u
    	JOIN maxhanna.wordler_guess wg ON wg.user_id = u.id
    	GROUP BY u.id
    	UNION
    	SELECT u.id AS userId, u.username AS username, 'mastermind' AS game, MAX(mg.guess_time_utc) AS lastActivity
    	FROM maxhanna.users u
    	JOIN maxhanna.mastermind_games mg_g ON mg_g.user_id = u.id
    	JOIN maxhanna.mastermind_guesses mg ON mg.game_id = mg_g.id
    	GROUP BY u.id
    	UNION
    	SELECT u.id AS userId, u.username AS username, 'meta' AS game, MAX(p.last_used) AS lastActivity
    	FROM maxhanna.users u
    	JOIN maxhanna.meta_hero mh ON mh.user_id = u.id
    	JOIN maxhanna.meta_bot_part p ON p.hero_id = mh.id
    	GROUP BY u.id
    	UNION
    	SELECT u.id AS userId, u.username AS username, 'digcraft' AS game, MAX(dcp.last_seen) AS lastActivity
    	FROM maxhanna.users u
    	JOIN maxhanna.digcraft_players dcp ON dcp.user_id = u.id 
    	GROUP BY u.id
    	UNION
    	SELECT u.id AS userId, u.username AS username, 'emulation' AS game,
    	(
    		SELECT MAX(lastActivity) FROM (
    			SELECT ept.save_time AS lastActivity FROM maxhanna.emulation_play_time ept WHERE ept.user_id = u.id AND ept.save_time IS NOT NULL
    			UNION ALL
    			SELECT ept.start_time AS lastActivity FROM maxhanna.emulation_play_time ept WHERE ept.user_id = u.id AND ept.start_time IS NOT NULL
    		) recent_emulation
    	) AS lastActivity
    	FROM maxhanna.users u
    	GROUP BY u.id
    	UNION
    	SELECT u.id AS userId, u.username AS username, 'nexus' AS game,
    	(
    		SELECT MAX(lastActivity) FROM (
    			SELECT nas.timestamp AS lastActivity FROM maxhanna.nexus_attacks_sent nas WHERE nas.origin_user_id = u.id AND nas.timestamp IS NOT NULL
    			UNION ALL
    			SELECT nas.timestamp AS lastActivity FROM maxhanna.nexus_attacks_sent nas WHERE nas.destination_user_id = u.id AND nas.timestamp IS NOT NULL
    			UNION ALL
    			SELECT nds.timestamp AS lastActivity FROM maxhanna.nexus_defences_sent nds WHERE nds.origin_user_id = u.id AND nds.timestamp IS NOT NULL
    			UNION ALL
    			SELECT nds.timestamp AS lastActivity FROM maxhanna.nexus_defences_sent nds WHERE nds.destination_user_id = u.id AND nds.timestamp IS NOT NULL
    			UNION ALL
    			SELECT p.timestamp AS lastActivity FROM maxhanna.nexus_unit_purchases p JOIN maxhanna.nexus_bases nb ON nb.coords_x = p.coords_x AND nb.coords_y = p.coords_y WHERE nb.user_id = u.id AND p.timestamp IS NOT NULL
    			UNION ALL
    			SELECT u2.timestamp AS lastActivity FROM maxhanna.nexus_unit_upgrades u2 JOIN maxhanna.nexus_bases nb2 ON nb2.coords_x = u2.coords_x AND nb2.coords_y = u2.coords_y WHERE nb2.user_id = u.id AND u2.timestamp IS NOT NULL
    			UNION ALL
    			SELECT bu.command_center_upgraded AS lastActivity FROM maxhanna.nexus_base_upgrades bu JOIN maxhanna.nexus_bases nb3 ON nb3.coords_x = bu.coords_x AND nb3.coords_y = bu.coords_y WHERE nb3.user_id = u.id AND bu.command_center_upgraded IS NOT NULL
    			UNION ALL
    			SELECT bu.mines_upgraded AS lastActivity FROM maxhanna.nexus_base_upgrades bu JOIN maxhanna.nexus_bases nb3 ON nb3.coords_x = bu.coords_x AND nb3.coords_y = bu.coords_y WHERE nb3.user_id = u.id AND bu.mines_upgraded IS NOT NULL
    			UNION ALL
    			SELECT bu.supply_depot_upgraded AS lastActivity FROM maxhanna.nexus_base_upgrades bu JOIN maxhanna.nexus_bases nb3 ON nb3.coords_x = bu.coords_x AND nb3.coords_y = bu.coords_y WHERE nb3.user_id = u.id AND bu.supply_depot_upgraded IS NOT NULL
    			UNION ALL
    			SELECT bu.factory_upgraded AS lastActivity FROM maxhanna.nexus_base_upgrades bu JOIN maxhanna.nexus_bases nb3 ON nb3.coords_x = bu.coords_x AND nb3.coords_y = bu.coords_y WHERE nb3.user_id = u.id AND bu.factory_upgraded IS NOT NULL
    			UNION ALL
    			SELECT bu.starport_upgraded AS lastActivity FROM maxhanna.nexus_base_upgrades bu JOIN maxhanna.nexus_bases nb3 ON nb3.coords_x = bu.coords_x AND nb3.coords_y = bu.coords_y WHERE nb3.user_id = u.id AND bu.starport_upgraded IS NOT NULL
    			UNION ALL
    			SELECT bu.warehouse_upgraded AS lastActivity FROM maxhanna.nexus_base_upgrades bu JOIN maxhanna.nexus_bases nb3 ON nb3.coords_x = bu.coords_x AND nb3.coords_y = bu.coords_y WHERE nb3.user_id = u.id AND bu.warehouse_upgraded IS NOT NULL
    			UNION ALL
    			SELECT bu.engineering_bay_upgraded AS lastActivity FROM maxhanna.nexus_base_upgrades bu JOIN maxhanna.nexus_bases nb3 ON nb3.coords_x = bu.coords_x AND nb3.coords_y = bu.coords_y WHERE nb3.user_id = u.id AND bu.engineering_bay_upgraded IS NOT NULL
    		) recent_nexus
    	) AS lastActivity
    	FROM maxhanna.users u
    	GROUP BY u.id
    	UNION
    	SELECT u.id AS userId, u.username AS username, 'grandtheft' AS game, MAX(gtps.last_seen) AS lastActivity
    	FROM maxhanna.users u
    	JOIN maxhanna.grandtheft_player_state gtps ON gtps.user_id = u.id
    	WHERE gtps.last_seen >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 5 MINUTE)
    	GROUP BY u.id
    	UNION
    	SELECT u.id AS userId, u.username AS username, 'd2survivors' AS game, MAX(d2s.updated_at) AS lastActivity
    	FROM maxhanna.users u
    	JOIN maxhanna.d2survivors_progress d2s ON d2s.user_id = u.id
    	WHERE d2s.updated_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 5 MINUTE)
    	GROUP BY u.id
    	UNION
    	SELECT u.id AS userId, u.username AS username, 'space-evolves' AS game, MAX(sr.updated_at) AS lastActivity
    	FROM maxhanna.users u
    	JOIN maxhanna.space_evolves_runs sr ON sr.user_id = u.id
    	WHERE sr.active = 1 AND sr.updated_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 5 MINUTE)
    	GROUP BY u.id
    ) t
    LEFT JOIN maxhanna.users u ON u.id = t.userId
    LEFT JOIN maxhanna.user_display_pictures dp ON dp.user_id = u.id
    LEFT JOIN maxhanna.user_about ua ON ua.user_id = u.id
    LEFT JOIN maxhanna.file_uploads dpf ON dpf.id = dp.file_id
    WHERE t.lastActivity >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 5 MINUTE)
    ORDER BY t.lastActivity DESC
    LIMIT 200;";

        using var cmd = new MySqlCommand(sql, conn);
        using var rdr = await cmd.ExecuteReaderAsync();
        var list = new List<maxhanna.Server.Controllers.DataContracts.Users.ActiveGamer>();
        while (await rdr.ReadAsync())
        {
          var userId = rdr.IsDBNull(rdr.GetOrdinal("userId")) ? 0 : rdr.GetInt32("userId");

          var displayPicId = rdr.IsDBNull(rdr.GetOrdinal("latest_file_id")) ? 0 : rdr.GetInt32("latest_file_id");
          var displayPic = new FileEntry()
          {
            Id = displayPicId,
            FileName = rdr.IsDBNull(rdr.GetOrdinal("file_name")) ? string.Empty : rdr.GetString("file_name"),
            Directory = rdr.IsDBNull(rdr.GetOrdinal("folder_path")) ? string.Empty : rdr.GetString("folder_path")
          };

          var bgPicId = rdr.IsDBNull(rdr.GetOrdinal("tag_background_file_id")) ? 0 : rdr.GetInt32("tag_background_file_id");
          var bgPic = new FileEntry() { Id = bgPicId };

          var about = new UserAbout()
          {
            UserId = userId,
            Description = rdr.IsDBNull(rdr.GetOrdinal("description")) ? string.Empty : rdr.GetString("description"),
            Phone = rdr.IsDBNull(rdr.GetOrdinal("phone")) ? string.Empty : rdr.GetString("phone"),
            Email = rdr.IsDBNull(rdr.GetOrdinal("email")) ? string.Empty : rdr.GetString("email"),
            Birthday = rdr.IsDBNull(rdr.GetOrdinal("birthday")) ? (DateTime?)null : rdr.GetDateTime("birthday"),
            Currency = rdr.IsDBNull(rdr.GetOrdinal("currency")) ? null : rdr.GetString("currency"),
            IsEmailPublic = rdr.IsDBNull(rdr.GetOrdinal("is_email_public")) ? true : rdr.GetBoolean("is_email_public"),
            Website = rdr.IsDBNull(rdr.GetOrdinal("about_website")) ? null : rdr.GetString("about_website")
          };

          var fullUser = new maxhanna.Server.Controllers.DataContracts.Users.User()
          {
            Id = userId,
            Username = rdr.IsDBNull(rdr.GetOrdinal("username")) ? "Anonymous" : rdr.GetString("username"),
            Created = rdr.IsDBNull(rdr.GetOrdinal("created")) ? (DateTime?)null : rdr.GetDateTime("created"),
            LastSeen = rdr.IsDBNull(rdr.GetOrdinal("last_seen")) ? (DateTime?)null : rdr.GetDateTime("last_seen"),
            DisplayPictureFile = (displayPic != null && displayPic.Id != 0) ? displayPic : null,
            ProfileBackgroundPictureFile = (bgPic != null && bgPic.Id != 0) ? bgPic : null,
            About = about
          };

          var ag = new maxhanna.Server.Controllers.DataContracts.Users.ActiveGamer
          {
            UserId = userId,
            Username = rdr.IsDBNull(rdr.GetOrdinal("username")) ? null : rdr.GetString("username"),
            Game = rdr.IsDBNull(rdr.GetOrdinal("game")) ? null : rdr.GetString("game"),
            LastActivityUtc = rdr.IsDBNull(rdr.GetOrdinal("lastActivity")) ? (DateTime?)null : rdr.GetDateTime("lastActivity"),
            User = fullUser
          };
          list.Add(ag);
        }
        return Ok(list);
      }
      catch (Exception ex)
      {
        _ = _log.Db("GetActiveGamers failed: " + ex.Message, null, "USER", true);
        return StatusCode(500, "Failed to fetch active gamers");
      }
    }

    [HttpGet("/User/GetUsersWithLocations", Name = "GetUsersWithLocations")]
    public async Task<IActionResult> GetUsersWithLocations()
    {
      MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      try
      {
        conn.Open();
        string sql = @"
          SELECT u.id, u.username, u.created, u.last_seen,
                 dp.file_id AS display_picture_file_id, dpf.id AS dpf_id, dpf.file_name AS dpf_file_name, dpf.folder_path AS dpf_folder_path,
                 ua.description, ua.phone, ua.email, ua.birthday, ua.currency, ua.is_email_public, ua.website as about_website,
                 wl.location, wl.city, wl.country
          FROM maxhanna.users u
          LEFT JOIN maxhanna.user_display_pictures dp ON dp.user_id = u.id
          LEFT JOIN maxhanna.file_uploads dpf ON dpf.id = dp.file_id
          LEFT JOIN maxhanna.user_about ua ON ua.user_id = u.id
          LEFT JOIN maxhanna.weather_location wl ON wl.ownership = u.id
          LEFT JOIN maxhanna.user_settings us ON us.user_id = u.id
          WHERE (us.display_profile_location IS NULL OR us.display_profile_location = 1)
            AND (wl.city IS NOT NULL OR wl.country IS NOT NULL)
          GROUP BY u.id";

        MySqlCommand cmd = new MySqlCommand(sql, conn);
        var users = new List<maxhanna.Server.Controllers.DataContracts.Users.UserWithLocation>();

        using (var reader = await cmd.ExecuteReaderAsync())
        {
          while (await reader.ReadAsync())
          {
            int userId = Convert.ToInt32(reader["id"]);

            int? displayPicId = reader.IsDBNull(reader.GetOrdinal("display_picture_file_id")) ? (int?)null : reader.GetInt32("display_picture_file_id");
            FileEntry? displayPicFile = (displayPicId.HasValue && displayPicId.Value > 0)
              ? new FileEntry { Id = displayPicId.Value, FileName = reader.IsDBNull(reader.GetOrdinal("dpf_file_name")) ? null : reader.GetString("dpf_file_name"), Directory = reader.IsDBNull(reader.GetOrdinal("dpf_folder_path")) ? null : reader.GetString("dpf_folder_path") }
              : null;

            UserAbout about = new UserAbout()
            {
              UserId = userId,
              Description = reader.IsDBNull(reader.GetOrdinal("description")) ? string.Empty : reader.GetString("description"),
              Phone = reader.IsDBNull(reader.GetOrdinal("phone")) ? string.Empty : reader.GetString("phone"),
              Email = reader.IsDBNull(reader.GetOrdinal("email")) ? string.Empty : reader.GetString("email"),
              Birthday = reader.IsDBNull(reader.GetOrdinal("birthday")) ? (DateTime?)null : reader.GetDateTime("birthday"),
              Currency = reader.IsDBNull(reader.GetOrdinal("currency")) ? null : reader.GetString("currency"),
              IsEmailPublic = reader.IsDBNull(reader.GetOrdinal("is_email_public")) ? true : reader.GetBoolean("is_email_public"),
              Website = reader.IsDBNull(reader.GetOrdinal("about_website")) ? null : reader.GetString("about_website")
            };

            string? city = reader.IsDBNull(reader.GetOrdinal("city")) ? null : reader.GetString("city");
            string? country = reader.IsDBNull(reader.GetOrdinal("country")) ? null : reader.GetString("country");

            var user = new maxhanna.Server.Controllers.DataContracts.Users.User()
            {
              Id = userId,
              Username = reader["username"].ToString(),
              Created = reader.IsDBNull(reader.GetOrdinal("created")) ? (DateTime?)null : reader.GetDateTime("created"),
              LastSeen = reader.IsDBNull(reader.GetOrdinal("last_seen")) ? (DateTime?)null : reader.GetDateTime("last_seen"),
              DisplayPictureFile = displayPicFile,
              About = about
            };

            users.Add(new maxhanna.Server.Controllers.DataContracts.Users.UserWithLocation
            {
              User = user,
              City = city,
              Country = country
            });
          }
        }

        return users.Count > 0 ? Ok(users) : NotFound();
      }
      catch (Exception ex)
      {
        _ = _log.Db("Error in GetUsersWithLocations: " + ex.Message, null, "USER", true);
        return StatusCode(500, "An error occurred.");
      }
      finally
      {
        conn.Close();
      }
    }

    [HttpPost(Name = "LogIn")]
    public async Task<IActionResult> LogIn([FromBody] Dictionary<string, string> body)
    {
      string connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
      body.TryGetValue("username", out var username);
      body.TryGetValue("password", out var password);
      body.TryGetValue("pin", out var pin);
      using (MySqlConnection conn = new MySqlConnection(connectionString))
      {
        try
        {
          await conn.OpenAsync();

          // Step 1: Retrieve stored hash and salt for the given username
          string selectSql = @"
                SELECT u.id, u.username, u.pass, u.salt, ua.email
                FROM maxhanna.users u
                LEFT JOIN maxhanna.user_about ua ON ua.user_id = u.id
                WHERE LOWER(u.username) = LOWER(@Username);";

          using (MySqlCommand selectCmd = new MySqlCommand(selectSql, conn))
          {
            selectCmd.Parameters.AddWithValue("@Username", (username ?? "").Trim());

            using (var reader = await selectCmd.ExecuteReaderAsync())
            {
              if (!reader.Read())
              {
                return Unauthorized("Invalid username or password.");
              }

              int userId = reader.GetInt32("id");
              string storedUsername = reader.IsDBNull(reader.GetOrdinal("username")) ? (username ?? "").Trim() : reader.GetString("username");
              string storedHash = reader.GetString("pass");
              string storedSalt = reader.IsDBNull(reader.GetOrdinal("salt")) ? GenerateSalt() : reader.GetString("salt");
              string? accountEmail = reader.IsDBNull(reader.GetOrdinal("email")) ? null : reader.GetString("email");

              reader.Close();

              string ipAddress = ClientAddress();

              var ipBan = await IpBanService.FindActiveBanForIpAsync(connectionString, ipAddress);
              if (ipBan != null && userId != 1)
              {
                return StatusCode(403, new { banned = true, reason = ipBan.Reason, message = "This IP address is banned. Reason: " + ipBan.Reason });
              }

              if (userId != 1)
              {
                var userBan = await IpBanService.FindActiveBanForUserAsync(connectionString, userId);
                if (userBan != null)
                {
                  return StatusCode(403, new { banned = true, reason = userBan.Reason, message = "This account is banned. Reason: " + userBan.Reason });
                }

                // Check if account is locked
                string lockCheckSql = "SELECT id, locked_at, reason FROM maxhanna.user_account_lock WHERE user_id = @UserId AND unlocked_at IS NULL ORDER BY id DESC LIMIT 1;";
                int? lockId = null;
                DateTime? lockedAt = null;
                string? lockReason = null;
                using (var lockCmd = new MySqlCommand(lockCheckSql, conn))
                {
                  lockCmd.Parameters.AddWithValue("@UserId", userId);
                  using (var lockReader = await lockCmd.ExecuteReaderAsync())
                  {
                    if (await lockReader.ReadAsync())
                    {
                      lockId = lockReader.GetInt32("id");
                      lockedAt = lockReader.GetDateTime("locked_at");
                      lockReason = lockReader.IsDBNull(lockReader.GetOrdinal("reason")) ? null : lockReader.GetString("reason");
                    }
                  }
                }

                if (lockId.HasValue)
                {
                  // Check if there's a pending appeal
                  string appealCheckSql = "SELECT COUNT(*) FROM maxhanna.user_appeal WHERE user_id = @UserId AND resolved_at IS NULL;";
                  bool hasPendingAppeal = false;
                  using (var appealCmd = new MySqlCommand(appealCheckSql, conn))
                  {
                    appealCmd.Parameters.AddWithValue("@UserId", userId);
                    var count = await appealCmd.ExecuteScalarAsync();
                    hasPendingAppeal = Convert.ToInt32(count) > 0;
                  }

                  return StatusCode(423, new
                  {
                    isLocked = true,
                    lockedAt = lockedAt,
                    reason = lockReason ?? "Account locked due to suspicious activity",
                    hasPendingAppeal = hasPendingAppeal
                  });
                }
              }

              // Step 2: Check PIN state - after 2 wrong attempts, require a PIN
              // tied to this account and IP until it expires.
              string pinStateKey = LoginPinStateKey(userId, ipAddress);
              var pinState = _loginPinStates.GetOrAdd(pinStateKey, _ => new LoginPinState
              {
                UserId = userId,
                IpAddress = ipAddress
              });
              if (pinState.UserId != userId || !string.Equals(pinState.IpAddress, ipAddress, StringComparison.Ordinal))
              {
                pinState = new LoginPinState { UserId = userId, IpAddress = ipAddress };
                _loginPinStates[pinStateKey] = pinState;
              }
              if (pinState.FailedAttempts >= 2 && pinState.ExpiresAtUtc <= DateTime.UtcNow)
              {
                _loginPinStates.TryRemove(pinStateKey, out _);
                pinState = _loginPinStates.GetOrAdd(pinStateKey, _ => new LoginPinState
                {
                  UserId = userId,
                  IpAddress = ipAddress
                });
              }
              if (pinState.FailedAttempts >= 2)
              {
                string? storedPinHash = pinState.RequiredPinHash;
                bool pinValid = !string.IsNullOrEmpty(pin) && !string.IsNullOrEmpty(storedPinHash)
                  && HashPassword(pin, storedSalt).Equals(storedPinHash, StringComparison.Ordinal);
                if (!pinValid)
                {
                  if (string.IsNullOrEmpty(storedPinHash) &&
                      !await TryIssueLoginPinAsync(pinState, accountEmail, storedUsername, ipAddress, storedSalt))
                  {
                    _loginPinStates.TryRemove(pinStateKey, out _);
                    return Unauthorized("Invalid username or password.");
                  }
                  return StatusCode(428, new
                  {
                    requirePin = true,
                    message = LoginPinRequiredMessage,
                    expiresInMinutes = (int)LoginPinLifetime.TotalMinutes
                  });
                }
              }

              // Step 3: Verify the input password with the slow hash (legacy SHA-256 is migrated after login)
              bool passwordValid = PasswordHasher.Verify(password ?? "", storedHash, storedSalt, out bool needsRehash);

              // Step 4: Compare the hashed input password with the stored hash
              if (!passwordValid)
              {
                pinState.FailedAttempts++;

                if (pinState.FailedAttempts >= 2 && string.IsNullOrEmpty(pinState.RequiredPinHash))
                {
                  if (await TryIssueLoginPinAsync(pinState, accountEmail, storedUsername, ipAddress, storedSalt))
                  {
                    return StatusCode(428, new
                    {
                      requirePin = true,
                      message = LoginPinRequiredMessage,
                      expiresInMinutes = (int)LoginPinLifetime.TotalMinutes
                    });
                  }
                  _loginPinStates.TryRemove(pinStateKey, out _);
                }

                // Check if this IP is known for this user
                string knownIpSql = "SELECT COUNT(*) FROM maxhanna.user_ip_log WHERE user_id = @UserId AND ip_address = @IpAddress;";
                bool isKnownIp = false;
                using (var knownIpCmd = new MySqlCommand(knownIpSql, conn))
                {
                  knownIpCmd.Parameters.AddWithValue("@UserId", userId);
                  knownIpCmd.Parameters.AddWithValue("@IpAddress", ipAddress);
                  var count = await knownIpCmd.ExecuteScalarAsync();
                  isKnownIp = Convert.ToInt32(count) > 0;
                }

                if (!isKnownIp)
                {
                  // Log this unknown-IP attempt
                  string insertAttemptSql = "INSERT INTO maxhanna.user_unknown_ip_attempt (user_id, ip_address, attempted_at) VALUES (@UserId, @IpAddress, UTC_TIMESTAMP());";
                  using (var attemptCmd = new MySqlCommand(insertAttemptSql, conn))
                  {
                    attemptCmd.Parameters.AddWithValue("@UserId", userId);
                    attemptCmd.Parameters.AddWithValue("@IpAddress", ipAddress);
                    await attemptCmd.ExecuteNonQueryAsync();
                  }

                  if (userId != 1)
                  {
                    // Count total unknown-IP attempts for this user
                    string countAttemptsSql = "SELECT COUNT(*) FROM maxhanna.user_unknown_ip_attempt WHERE user_id = @UserId;";
                    int attemptCount = 0;
                    using (var countCmd = new MySqlCommand(countAttemptsSql, conn))
                    {
                      countCmd.Parameters.AddWithValue("@UserId", userId);
                      var count = await countCmd.ExecuteScalarAsync();
                      attemptCount = Convert.ToInt32(count);
                    }

                    if (attemptCount >= 3)
                    {
                      // Lock the account
                      string lockSql = "INSERT INTO maxhanna.user_account_lock (user_id, locked_at, locked_by_ip, reason) VALUES (@UserId, UTC_TIMESTAMP(), @IpAddress, 'Account locked due to multiple failed login attempts from unknown IP addresses.');";
                      using (var lockCmd = new MySqlCommand(lockSql, conn))
                      {
                        lockCmd.Parameters.AddWithValue("@UserId", userId);
                        lockCmd.Parameters.AddWithValue("@IpAddress", ipAddress);
                        await lockCmd.ExecuteNonQueryAsync();
                      }
                    }
                  }
                }

                return Unauthorized("Invalid username or password.");
              }

              // Upgrade a legacy password hash after the password was verified.
              if (needsRehash)
              {
                try
                {
                  string upgradedSalt = GenerateSalt();
                  string upgradedHash = HashPassword(password ?? "", upgradedSalt);
                  await using var upgradeCmd = new MySqlCommand(
                    "UPDATE maxhanna.users SET pass = @Password, salt = @Salt WHERE id = @UserId", conn);
                  upgradeCmd.Parameters.AddWithValue("@Password", upgradedHash);
                  upgradeCmd.Parameters.AddWithValue("@Salt", upgradedSalt);
                  upgradeCmd.Parameters.AddWithValue("@UserId", userId);
                  await upgradeCmd.ExecuteNonQueryAsync();
                }
                catch (Exception upgradeEx)
                {
                  _ = _log.Db("Password hash upgrade failed for userId:" + userId + ": " + upgradeEx.Message, userId, "USER", true);
                }
              }

              // Successful login - clear PIN state
              _loginPinStates.TryRemove(pinStateKey, out _);

              // Log IP address on successful login (once per user+ip pair)
              string insertIpSql = "INSERT IGNORE INTO maxhanna.user_ip_log (user_id, ip_address, created_at) VALUES (@UserId, @IpAddress, UTC_TIMESTAMP());";
              using (var insertCmd = new MySqlCommand(insertIpSql, conn))
              {
                insertCmd.Parameters.AddWithValue("@UserId", userId);
                insertCmd.Parameters.AddWithValue("@IpAddress", ipAddress);
                await insertCmd.ExecuteNonQueryAsync();
              }

              // Clear any unknown-IP attempt records on successful login from known IP
              string clearAttemptsSql = "DELETE FROM maxhanna.user_unknown_ip_attempt WHERE user_id = @UserId;";
              using (var clearCmd = new MySqlCommand(clearAttemptsSql, conn))
              {
                clearCmd.Parameters.AddWithValue("@UserId", userId);
                await clearCmd.ExecuteNonQueryAsync();
              }

              // Step 4: Update last_seen and fetch user details
              string sql = @"
                        UPDATE maxhanna.users 
                        SET last_seen = UTC_TIMESTAMP() 
                        WHERE id = @UserId;

                        SELECT 
                            u.*, 
                            dp.file_id AS latest_file_id,
                            dp.tag_background_file_id AS tag_background_file_id,
                            dpf.file_name,
                            dpf.folder_path,
                            ua.description,
                            ua.phone,
                            ua.email,
                            ua.birthday,
                            ua.currency,
                            ua.is_email_public,
                            ua.website as about_website,
                            ur.role
                        FROM 
                            maxhanna.users u
                        LEFT JOIN  
                            maxhanna.user_display_pictures dp ON dp.user_id = u.id 
                        LEFT JOIN  
                            maxhanna.user_about ua ON ua.user_id = u.id 
                        LEFT JOIN  
                            maxhanna.file_uploads dpf ON dpf.id = dp.file_id 
                        LEFT JOIN
                            maxhanna.user_roles ur ON ur.user_id = u.id
                        WHERE
                            u.id = @UserId;
                    ";

              using (MySqlCommand cmd = new MySqlCommand(sql, conn))
              {
                cmd.Parameters.AddWithValue("@UserId", userId);

                using (var dataReader = await cmd.ExecuteReaderAsync())
                {
                  if (dataReader.Read())
                  {
                    FileEntry displayPic = new FileEntry()
                    {
                      Id = dataReader.IsDBNull(dataReader.GetOrdinal("latest_file_id")) ? 0 : dataReader.GetInt32("latest_file_id"),
                      FileName = dataReader.IsDBNull(dataReader.GetOrdinal("file_name")) ? "" : dataReader.GetString("file_name"),
                      Directory = dataReader.IsDBNull(dataReader.GetOrdinal("folder_path")) ? "" : dataReader.GetString("folder_path"),
                    };
                    FileEntry profileBackgroundPicture = new FileEntry()
                    {
                      Id = dataReader.IsDBNull(dataReader.GetOrdinal("tag_background_file_id")) ? 0 : dataReader.GetInt32("tag_background_file_id"),
                    };
                    UserAbout tmpAbout = new UserAbout()
                    {
                      UserId = dataReader.IsDBNull(dataReader.GetOrdinal("id")) ? 0 : dataReader.GetInt32("id"),
                      Description = dataReader.IsDBNull(dataReader.GetOrdinal("description")) ? "" : dataReader.GetString("description"),
                      Phone = dataReader.IsDBNull(dataReader.GetOrdinal("phone")) ? "" : dataReader.GetString("phone"),
                      Email = dataReader.IsDBNull(dataReader.GetOrdinal("email")) ? "" : dataReader.GetString("email"),
                      Birthday = dataReader.IsDBNull(dataReader.GetOrdinal("birthday")) ? null : dataReader.GetDateTime("birthday"),
                      Currency = dataReader.IsDBNull(dataReader.GetOrdinal("currency")) ? null : dataReader.GetString("currency"),
                      IsEmailPublic = dataReader.IsDBNull(dataReader.GetOrdinal("is_email_public")) ? true : dataReader.GetBoolean("is_email_public"),
                      Website = dataReader.IsDBNull(dataReader.GetOrdinal("about_website")) ? null : dataReader.GetString("about_website")
                    };

                    var user = new User
                    (
                        Convert.ToInt32(dataReader["id"]),
                        dataReader["username"].ToString()!,
                        null,
                        displayPic.Id != 0 ? displayPic : null,
                        profileBackgroundPicture.Id != 0 ? profileBackgroundPicture : null,
                        tmpAbout,
                        (DateTime)dataReader["created"],
                        (DateTime)dataReader["last_seen"]
                    );
                    user.Role = dataReader.IsDBNull(dataReader.GetOrdinal("role")) ? null : dataReader.GetString("role");
                    // Issue a server-side session token (replaces the old client-encrypted
                    // userId). The client stores it and sends it as the Encrypted-UserId
                    // header; ValidateUserLoggedIn checks it against user_sessions. The
                    // User-Agent is captured so the Active Sessions panel can show what
                    // device/browser each session belongs to.
                    string userAgent = Request.Headers["User-Agent"].ToString();
                    // The device's address, so the Active Sessions list can show
                    // which network each session signed in from.
                    string clientIp = ClientAddress();
                    string sessionToken = await Log.CreateSession(connectionString, userId, userAgent, clientIp) ?? "";
                    if (string.IsNullOrEmpty(sessionToken))
                    {
                      _ = _log.Db("Login succeeded but session creation failed for userId:" + userId, userId, "USER", true);
                    }
                    else
                    {
                      // Also deliver the token as an HttpOnly cookie so it never has to
                      // live in JS-readable storage: the browser sends it automatically,
                      // and a pipeline middleware bridges it into the Encrypted-UserId
                      // header for requests that don't carry the in-memory copy (e.g.
                      // after a page reload). The server still enforces the real expiry.
                      // Drop any legacy host-only cookie of the same name first so the
                      // browser never sends a stale copy alongside the domain-scoped one.
                      Response.Cookies.Delete("BHUserToken", new CookieOptions { Path = "/" });
                      Response.Cookies.Append("BHUserToken", sessionToken, new CookieOptions
                      {
                        HttpOnly = true,
                        Secure = Request.IsHttps,
                        SameSite = SameSiteMode.Lax,
                        Path = "/",
                        Domain = SessionCookieDomain(Request),
                        MaxAge = TimeSpan.FromDays(30)
                      });
                    }
                    return Ok(new { user, sessionToken });
                  }
                }
              }
            }
          }

          return Unauthorized("Invalid username or password.");
        }
        catch (Exception ex)
        {
          _ = _log.Db("An error occurred while processing the Login request. " + ex.Message, null, "USER", true);
          return StatusCode(500, "An error occurred while processing the request.");
        }
      }
    }

    [HttpPost("/User/Logout", Name = "Logout")]
    public async Task<IActionResult> Logout([FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
    {
      // The token may arrive via the header (in-memory client copy) or the
      // HttpOnly session cookie (after a reload) — revoke whichever is present.
      string cs = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
      string token = string.IsNullOrWhiteSpace(encryptedUserIdHeader)
        ? (Request.Cookies["BHUserToken"] ?? "")
        : encryptedUserIdHeader;
      bool ok = !string.IsNullOrWhiteSpace(token) && await Log.InvalidateSession(cs, token);
      // Clear the HttpOnly session cookie so the browser stops sending it — the
      // delete must use the same Domain the cookie was set with, otherwise the
      // browser ignores it and the stale token keeps getting re-sent. Also clear
      // the legacy host-only variant so a pre-domain-scope cookie can't linger.
      Response.Cookies.Delete("BHUserToken", new CookieOptions { Path = "/", Domain = SessionCookieDomain(Request) });
      Response.Cookies.Delete("BHUserToken", new CookieOptions { Path = "/" });
      return Ok(new { success = ok });
    }

    /// <summary>
    /// Renewal for a still-valid session (the security warning's "Refresh"
    /// action). Extends the current token to a full idle window. Expired or
    /// unknown tokens are refused so the client falls back to the login prompt.
    /// </summary>
    [HttpPost("/User/RenewSession", Name = "RenewSession")]
    public async Task<IActionResult> RenewSession()
    {
      string token = Request.Headers["Encrypted-UserId"].ToString();
      if (string.IsNullOrWhiteSpace(token)) token = Request.Cookies["BHUserToken"] ?? "";
      if (string.IsNullOrWhiteSpace(token))
        return Unauthorized("Access Denied. Please log in again.");

      string cs = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
      int? userId;
      try
      {
        userId = await Log.ValidateSessionUserId(cs, token);
      }
      catch (Exception ex)
      {
        // Transient DB/connection failure — do NOT report "expired" (401),
        // which the client would treat as a dead session and log the user out.
        _ = _log.Db("RenewSession validation error: " + ex.Message, null, "USER", true);
        return StatusCode(503, "Temporarily unavailable. Please retry.");
      }
      if (userId == null)
        return Unauthorized("Session expired. Please log in again.");

      // Renew the HttpOnly cookie too, so its 30-day lifetime stays aligned
      // with the sliding server-side expiry extended by ValidateSessionUserId.
      Response.Cookies.Delete("BHUserToken", new CookieOptions { Path = "/" });
      Response.Cookies.Append("BHUserToken", token, new CookieOptions
      {
        HttpOnly = true,
        Secure = Request.IsHttps,
        SameSite = SameSiteMode.Lax,
        Path = "/",
        Domain = SessionCookieDomain(Request),
        MaxAge = TimeSpan.FromDays(30)
      });

      _ = _log.Db($"Session renewed for userId:{userId.Value}.", userId.Value, "USER", true);
      return Ok(new { sessionToken = token, userId = userId.Value });
    }

    [HttpGet("/User/Sessions", Name = "Sessions")]
    public async Task<IActionResult> Sessions([FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
    {
      // Validates the session token and slides its expiry (like every other
      // authenticated endpoint). The listed user is derived from the token,
      // never from a request body value.
      string cs = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
      int? userId = await Log.ValidateSessionUserId(cs, encryptedUserIdHeader ?? "");
      if (userId == null)
        return Unauthorized("Invalid or expired session.");
      var sessions = await Log.ListSessions(cs, userId.Value, encryptedUserIdHeader ?? "");
      return Ok(sessions);
    }

    [HttpGet("/User/KnownIpAddresses", Name = "KnownIpAddresses")]
    public async Task<IActionResult> KnownIpAddresses([FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
    {
      // The listed user comes from the token, never from the request.
      string cs = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
      int? userId = await Log.ValidateSessionUserId(cs, encryptedUserIdHeader ?? "");
      if (userId == null)
        return Unauthorized("Invalid or expired session.");
      var addresses = await Log.ListKnownIpAddresses(cs, userId.Value);
      return Ok(addresses);
    }

    [HttpPost("/User/RevokeSession", Name = "RevokeSession")]
    public async Task<IActionResult> RevokeSession([FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null, [FromBody] RevokeSessionRequest request = null!)
    {
      if (request == null || request.SessionId <= 0)
        return BadRequest("Invalid session id.");
      string cs = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
      int? userId = await Log.ValidateSessionUserId(cs, encryptedUserIdHeader ?? "");
      if (userId == null)
        return Unauthorized("Invalid or expired session.");
      bool ok = await Log.RevokeSession(cs, userId.Value, request.SessionId);
      if (!ok)
        return NotFound("Session not found.");
      return Ok(new { success = true });
    }

    public class RevokeSessionRequest
    {
      public long SessionId { get; set; }
    }

    [HttpPost("/User/Appeal", Name = "Appeal")]
    public async Task<IActionResult> Appeal([FromBody] AppealRequest request)
    {
      if (request == null || request.UserId <= 0 || string.IsNullOrWhiteSpace(request.AppealText))
        return BadRequest("Invalid appeal request.");

      string connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
      using (MySqlConnection conn = new MySqlConnection(connectionString))
      {
        try
        {
          await conn.OpenAsync();
          string sql = "INSERT INTO maxhanna.user_appeal (user_id, appeal_text, created_at) VALUES (@UserId, @AppealText, UTC_TIMESTAMP());";
          using (MySqlCommand cmd = new MySqlCommand(sql, conn))
          {
            cmd.Parameters.AddWithValue("@UserId", request.UserId);
            cmd.Parameters.AddWithValue("@AppealText", request.AppealText.Trim());
            await cmd.ExecuteNonQueryAsync();
          }
          return Ok(new { message = "Appeal submitted successfully." });
        }
        catch (Exception ex)
        {
          _ = _log.Db("Error submitting appeal: " + ex.Message, request.UserId, "USER", true);
          return StatusCode(500, "Failed to submit appeal.");
        }
      }
    }

    private async Task<bool> IsModeratorAsync(int userId)
    {
      if (userId == 1) return true;
      try
      {
        string connStr = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
        using var conn = new MySqlConnection(connStr);
        await conn.OpenAsync();
        string sql = "SELECT COUNT(*) FROM maxhanna.user_roles WHERE user_id = @UserId AND role = 'moderator';";
        using var cmd = new MySqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@UserId", userId);
        var count = Convert.ToInt32(await cmd.ExecuteScalarAsync());
        return count > 0;
      }
      catch { return false; }
    }

    [HttpPost("/User/SetRole", Name = "SetRole")]
    public async Task<IActionResult> SetRole(
      [FromBody] SetRoleRequest request,
      [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      if (!await _log.ValidateUserLoggedIn(request.CallerUserId, encryptedUserIdHeader))
        return StatusCode(500, "Access Denied.");
      if (request.CallerUserId != 1 && !await ModeratorController.IsAdminAsync(_config, request.CallerUserId))
        return Unauthorized("Only admins can change roles.");

      if (string.IsNullOrWhiteSpace(request.Role) || request.TargetUserId <= 0)
        return BadRequest("Invalid request.");

      if (request.TargetUserId == 1 && request.Remove)
        return BadRequest("Cannot remove moderator status from the owner.");

      string connStr = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
      try
      {
        using var conn = new MySqlConnection(connStr);
        await conn.OpenAsync();

        if (request.Remove)
        {
          string deleteSql = "DELETE FROM maxhanna.user_roles WHERE user_id = @UserId AND role = @Role;";
          using var delCmd = new MySqlCommand(deleteSql, conn);
          delCmd.Parameters.AddWithValue("@UserId", request.TargetUserId);
          delCmd.Parameters.AddWithValue("@Role", request.Role);
          await delCmd.ExecuteNonQueryAsync();
        }
        else
        {
          string upsertSql = "REPLACE INTO maxhanna.user_roles (user_id, role, assigned_by, assigned_at) VALUES (@UserId, @Role, @AssignedBy, UTC_TIMESTAMP());";
          using var upsCmd = new MySqlCommand(upsertSql, conn);
          upsCmd.Parameters.AddWithValue("@UserId", request.TargetUserId);
          upsCmd.Parameters.AddWithValue("@Role", request.Role);
          upsCmd.Parameters.AddWithValue("@AssignedBy", request.CallerUserId);
          await upsCmd.ExecuteNonQueryAsync();
        }

        return Ok(new { message = request.Remove ? "Role removed." : "Role assigned." });
      }
      catch (Exception ex)
      {
        _ = _log.Db("Error in SetRole: " + ex.Message, request.CallerUserId, "USER", true);
        return StatusCode(500, "Failed to set role.");
      }
    }

    [HttpPost("/User/GetModerators", Name = "GetModerators")]
    public async Task<IActionResult> GetModerators(
      [FromBody] int callerUserId,
      [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      if (!await _log.ValidateUserLoggedIn(callerUserId, encryptedUserIdHeader))
        return StatusCode(500, "Access Denied.");
      if (callerUserId != 1 && !await IsModeratorAsync(callerUserId))
        return Unauthorized("Only moderators can view moderators.");

      string connStr = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
      try
      {
        using var conn = new MySqlConnection(connStr);
        await conn.OpenAsync();

        string sql = @"
          SELECT u.id, u.username, u.last_seen, ur.role, ur.assigned_at, ur.assigned_by,
            udp.file_id as display_file_id
          FROM maxhanna.user_roles ur
          JOIN maxhanna.users u ON u.id = ur.user_id
          LEFT JOIN maxhanna.user_display_pictures udp ON udp.user_id = u.id
          ORDER BY ur.assigned_at ASC;";
        using var cmd = new MySqlCommand(sql, conn);
        using var reader = await cmd.ExecuteReaderAsync();
        var moderators = new List<User>();
        while (await reader.ReadAsync())
        {
          var m = new User(
            reader.GetInt32("id"),
            reader.GetString("username"),
            reader.IsDBNull(reader.GetOrdinal("display_file_id")) ? null : new FileEntry(reader.GetInt32("display_file_id"))
          );
          m.LastSeen = reader.IsDBNull(reader.GetOrdinal("last_seen")) ? null : reader.GetDateTime("last_seen");
          m.Role = reader.GetString("role");
          moderators.Add(m);
        }
        return Ok(moderators);
      }
      catch (Exception ex)
      {
        _ = _log.Db("Error in GetModerators: " + ex.Message, callerUserId, "USER", true);
        return StatusCode(500, "Failed to get moderators.");
      }
    }


    [HttpPost("/User/BanUser", Name = "BanUser")]
    public async Task<IActionResult> BanUser(
      [FromBody] BanUserRequest req,
      [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      if (!await _log.ValidateUserLoggedIn(req.UserId, encryptedUserIdHeader)) return StatusCode(500, "Access Denied.");


      string lockSql = "INSERT INTO maxhanna.user_account_lock (user_id, locked_at, locked_by_ip, reason) VALUES (@UserId, UTC_TIMESTAMP(), (SELECT location FROM maxhanna.user_ip_address WHERE user_id = @ModUserId LIMIT 1), 'Account locked.' + @Reason);";

      string connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
      using (MySqlConnection conn = new MySqlConnection(connectionString))
      {
        try
        {
          await conn.OpenAsync();
          using (var lockCmd = new MySqlCommand(lockSql, conn))
          {
            lockCmd.Parameters.AddWithValue("@UserId", req.TargetUserId);
            lockCmd.Parameters.AddWithValue("@ModUserId", req.UserId);
            lockCmd.Parameters.AddWithValue("@Reason", req.Reason ?? "No reason provided.");
            await lockCmd.ExecuteNonQueryAsync();
          }
        }
        catch (Exception ex)
        {
          _ = _log.Db("Error banning user: " + ex.Message, req.UserId, "USER", true);
          return StatusCode(500, "Failed to ban user.");
        }

        return Ok();
      }
    }

    [HttpPost("/User/GetAppeals", Name = "GetAppeals")]
    public async Task<IActionResult> GetAppeals(
      [FromBody] int adminUserId,
      [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      if (!await _log.ValidateUserLoggedIn(adminUserId, encryptedUserIdHeader))
        return StatusCode(500, "Access Denied.");
      if (adminUserId != 1 && !await ModeratorController.IsAdminAsync(_config, adminUserId)) return Unauthorized("Only admins can view appeals.");

      string connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
      using (MySqlConnection conn = new MySqlConnection(connectionString))
      {
        try
        {
          await conn.OpenAsync();

          string sql = @"
            SELECT a.id, a.user_id, a.appeal_text, a.created_at, a.resolved_at, a.resolved_by, a.resolution, u.username
            FROM maxhanna.user_appeal a
            LEFT JOIN maxhanna.users u ON u.id = a.user_id
            ORDER BY a.resolved_at IS NULL DESC, a.created_at DESC;";
          using (MySqlCommand cmd = new MySqlCommand(sql, conn))
          {
            using (var reader = await cmd.ExecuteReaderAsync())
            {
              var appeals = new List<object>();
              while (await reader.ReadAsync())
              {
                appeals.Add(new
                {
                  id = reader.GetInt32("id"),
                  userId = reader.GetInt32("user_id"),
                  username = reader.IsDBNull(reader.GetOrdinal("username")) ? null : reader.GetString("username"),
                  appealText = reader.GetString("appeal_text"),
                  createdAt = reader.GetDateTime("created_at"),
                  resolvedAt = reader.IsDBNull(reader.GetOrdinal("resolved_at")) ? null : (DateTime?)reader.GetDateTime("resolved_at"),
                  resolvedBy = reader.IsDBNull(reader.GetOrdinal("resolved_by")) ? null : (int?)reader.GetInt32("resolved_by"),
                  resolution = reader.IsDBNull(reader.GetOrdinal("resolution")) ? null : reader.GetString("resolution")
                });
              }
              return Ok(appeals);
            }
          }
        }
        catch (Exception ex)
        {
          _ = _log.Db("Error fetching appeals: " + ex.Message, adminUserId, "USER", true);
          return StatusCode(500, "Failed to fetch appeals.");
        }
      }
    }

    [HttpPost("/User/ResolveAppeal", Name = "ResolveAppeal")]
    public async Task<IActionResult> ResolveAppeal(
      [FromBody] ResolveAppealRequest request,
      [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      if (request == null || request.AppealId <= 0 || request.AdminUserId <= 0)
        return BadRequest("Invalid request.");
      if (!await _log.ValidateUserLoggedIn(request.AdminUserId, encryptedUserIdHeader))
        return StatusCode(500, "Access Denied.");
      if (request.AdminUserId != 1 && !await ModeratorController.IsAdminAsync(_config, request.AdminUserId)) return Unauthorized("Only admins can resolve appeals.");

      string connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
      using (MySqlConnection conn = new MySqlConnection(connectionString))
      {
        try
        {
          await conn.OpenAsync();

          // Resolve the appeal
          string resolveSql = "UPDATE maxhanna.user_appeal SET resolved_at = UTC_TIMESTAMP(), resolved_by = @AdminUserId, resolution = @Resolution WHERE id = @AppealId;";
          using (MySqlCommand cmd = new MySqlCommand(resolveSql, conn))
          {
            cmd.Parameters.AddWithValue("@AppealId", request.AppealId);
            cmd.Parameters.AddWithValue("@AdminUserId", request.AdminUserId);
            cmd.Parameters.AddWithValue("@Resolution", request.Resolution ?? "denied");
            await cmd.ExecuteNonQueryAsync();
          }

          // If resolution is 'approved', unlock the account
          if (request.Resolution == "approved")
          {
            // Get the user_id for this appeal
            string getUserIdSql = "SELECT user_id FROM maxhanna.user_appeal WHERE id = @AppealId;";
            int userId = 0;
            using (var getCmd = new MySqlCommand(getUserIdSql, conn))
            {
              getCmd.Parameters.AddWithValue("@AppealId", request.AppealId);
              var result = await getCmd.ExecuteScalarAsync();
              if (result != null) userId = Convert.ToInt32(result);
            }

            if (userId > 0)
            {
              string unlockSql = "UPDATE maxhanna.user_account_lock SET unlocked_at = UTC_TIMESTAMP(), unlocked_by = @AdminUserId WHERE user_id = @UserId AND unlocked_at IS NULL;";
              using (var unlockCmd = new MySqlCommand(unlockSql, conn))
              {
                unlockCmd.Parameters.AddWithValue("@UserId", userId);
                unlockCmd.Parameters.AddWithValue("@AdminUserId", request.AdminUserId);
                await unlockCmd.ExecuteNonQueryAsync();
              }

              // Clear unknown-IP attempt records
              string clearSql = "DELETE FROM maxhanna.user_unknown_ip_attempt WHERE user_id = @UserId;";
              using (var clearCmd = new MySqlCommand(clearSql, conn))
              {
                clearCmd.Parameters.AddWithValue("@UserId", userId);
                await clearCmd.ExecuteNonQueryAsync();
              }
            }
          }

          return Ok(new { message = "Appeal resolved." });
        }
        catch (Exception ex)
        {
          _ = _log.Db("Error resolving appeal: " + ex.Message, request.AdminUserId, "USER", true);
          return StatusCode(500, "Failed to resolve appeal.");
        }
      }
    }

    [HttpPost("/User/GetIpAndLocation", Name = "GetIpAndLocation")]
    public async Task<IActionResult> GetIpAndLocation([FromBody] string ip)
    {
      using (var client = _httpClientFactory.CreateClient())
      {
        try
        {
          HttpResponseMessage response = await client.GetAsync($"http://ip-api.com/json/{ip}");

          if (!response.IsSuccessStatusCode)
          {
            throw new Exception("Failed to fetch IP information");
          }

          var jsonResponse = await response.Content.ReadAsStringAsync();
          IpApiResponse? data = JsonConvert.DeserializeObject<IpApiResponse>(jsonResponse);

          // Return IP and city
          var result = new
          {
            ip = data?.Query,  // Use explicit properties from the class
            city = data?.City,
            country = data?.Country
          };
          _ = _log.Db($"Logged IP : {result.ip}, City: {result.city}, Country: {result.country}", null, "USER", true);
          return Ok(result);
        }
        catch (Exception ex)
        {
          _ = _log.Db($"Error: {ex.Message}. " + ex.Message, null, "USER", true);
          return StatusCode(500, "Failed to get IP information");
        }
      }
    }


    [HttpPost("/User/GetIpAddress", Name = "GetIpAddress")]
    public async Task<WeatherLocation> GetIpAddress([FromBody] int userId)
    {
      var loc = new WeatherLocation();

      try
      {
        using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await conn.OpenAsync();

          string sql = "SELECT user_id, location, city, country FROM maxhanna.user_ip_address WHERE user_id = @Owner;";
          using (var cmd = new MySqlCommand(sql, conn))
          {
            cmd.Parameters.AddWithValue("@Owner", userId);
            using (var rdr = await cmd.ExecuteReaderAsync())
            {
              while (await rdr.ReadAsync())
              {
                loc.Ownership = rdr.GetInt32(0);
                loc.Location = rdr.IsDBNull(rdr.GetOrdinal("location")) ? null : rdr.GetString("location");
                loc.City = rdr.IsDBNull(rdr.GetOrdinal("city")) ? null : rdr.GetString("city");
                loc.Country = rdr.IsDBNull(rdr.GetOrdinal("country")) ? null : rdr.GetString("country");
              }
            }
          }
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("Error occurred while retrieving IP information. " + ex.Message, userId, "USER", true);
        throw;
      }

      return loc;
    }

    [HttpPut("/User/UpdateIpAddress", Name = "UpdateIpAddress")]
    public async Task<IActionResult> UpdateIpAddress([FromBody] CreateWeatherLocation location)
    {
      _ = _log.Db($"Updating or creating ip information for user ID: {location.userId}", location.userId, "USER", true);
      try
      {
        using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await conn.OpenAsync();

          string sql = "INSERT INTO maxhanna.user_ip_address (user_id, location, city, country) VALUES (@Owner, @Location, @City, @Country) " +
                       "ON DUPLICATE KEY UPDATE location = @Location, city = @City, country = @Country;";
          using (var cmd = new MySqlCommand(sql, conn))
          {
            cmd.Parameters.AddWithValue("@Owner", location.userId);
            cmd.Parameters.AddWithValue("@Location", location.location);
            cmd.Parameters.AddWithValue("@City", location.city);
            cmd.Parameters.AddWithValue("@Country", location.country);
            if (await cmd.ExecuteNonQueryAsync() >= 0)
            {
              return Ok("User ip updated.");
            }
            else
            {
              _ = _log.Db("Returned 500 for UpdateIpAddress.", location.userId, "USER", true);
              return StatusCode(500, "Failed to update or create data");
            }
          }
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("Error occurred while updating or creating IP information. " + ex.Message, location.userId, "USER", true);
        throw;
      }
    }

    private async Task DeleteUserFiles(int userId, MySqlConnection conn)
    {
      string username = string.Empty;
      string getUserSql = "SELECT username FROM maxhanna.users WHERE id = @UserId";
      using (var getUserCmd = new MySqlCommand(getUserSql, conn))
      {
        getUserCmd.Parameters.AddWithValue("@UserId", userId);
        var result = await getUserCmd.ExecuteScalarAsync();
        if (result != null)
        {
          username = result.ToString() ?? string.Empty;
        }
      }

      string selectFilesSql = "SELECT file_name, folder_path FROM maxhanna.file_uploads WHERE user_id = @UserId";
      MySqlCommand selectFilesCmd = new MySqlCommand(selectFilesSql, conn);
      selectFilesCmd.Parameters.AddWithValue("@UserId", userId);
      List<string> filePaths = new List<string>();
      using (var reader = await selectFilesCmd.ExecuteReaderAsync())
      {
        while (reader.Read())
        {
          string fileName = reader["file_name"].ToString() ?? "";
          string folderPath = reader["folder_path"].ToString() ?? "";
          string fullPath = Path.Combine(_baseTarget, folderPath, fileName);
          filePaths.Add(fullPath);
        }
      }
      foreach (var filePath in filePaths)
      {
        if (System.IO.File.Exists(filePath))
        {
          System.IO.File.Delete(filePath);
        }
      }
      var tmpPath = Path.Combine(_baseTarget + "Users/", username);
      if (tmpPath.Contains(_baseTarget + "Users/") && tmpPath.TrimEnd('/') != (_baseTarget + "Users") && Directory.Exists(tmpPath))
      {
        Directory.Delete(tmpPath, true);
      }
    }


    [HttpPost("/User/UpdateDisplayPicture", Name = "UpdateDisplayPicture")]
    public async Task<IActionResult> UpdateDisplayPicture([FromBody] DisplayPictureRequest request)
    {
      MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      try
      {
        conn.Open();

        string checkUserSql = @"
                    INSERT INTO maxhanna.user_display_pictures (user_id, file_id)
                    VALUES (@userId, NULLIF(@fileId, 0))
                    ON DUPLICATE KEY UPDATE file_id = NULLIF(@fileId, 0);
                ";
        MySqlCommand checkUserCmd = new MySqlCommand(checkUserSql, conn);
        checkUserCmd.Parameters.AddWithValue("@userId", request.UserId);
        checkUserCmd.Parameters.AddWithValue("@fileId", request.FileId);
        await checkUserCmd.ExecuteNonQueryAsync();
        return Ok();
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while processing the display picture POST request. " + ex.Message, request.UserId, "USER", true);
        return StatusCode(500, "An error occurred while processing the display picture request.");
      }
      finally
      {
        conn.Close();
      }
    }


    [HttpPost("/User/UpdateProfileBackgroundPicture", Name = "UpdateProfileBackgroundPicture")]
    public async Task<IActionResult> UpdateProfileBackgroundPicture([FromBody] DisplayPictureRequest request)
    {
      MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      try
      {
        conn.Open();

        string checkUserSql = @"
              INSERT INTO maxhanna.user_display_pictures (user_id, tag_background_file_id)
              VALUES (@userId, NULLIF(@fileId, 0))
              ON DUPLICATE KEY UPDATE tag_background_file_id = NULLIF(@fileId, 0);
          ";
        MySqlCommand updateCmd = new MySqlCommand(checkUserSql, conn);
        updateCmd.Parameters.AddWithValue("@userId", request.UserId);
        updateCmd.Parameters.AddWithValue("@fileId", request.FileId);

        await updateCmd.ExecuteNonQueryAsync();
        return Ok();
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while processing the profile background picture POST request. " + ex.Message, request.UserId, "USER", true);
        return StatusCode(500, "An error occurred while processing the profile background picture request.");
      }
      finally
      {
        conn.Close();
      }
    }

    [HttpPost("/User/UpdateAbout", Name = "UpdateAbout")]
    public async Task<IActionResult> UpdateAbout([FromBody] UpdateAboutRequest request)
    {
      MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      try
      {
        conn.Open();

        string checkUserSql = $@"
          INSERT INTO maxhanna.user_about (user_id, description, birthday, phone, email, currency, website, is_email_public)
          VALUES (@userId, @description, @birthday, @phone, @email, @currency, @website, @is_email_public)
          ON DUPLICATE KEY UPDATE 
              description = VALUES(description),
              website = VALUES(website),
              birthday = VALUES(birthday),
              phone = VALUES(phone),
              email = VALUES(email),
              is_email_public = VALUES(is_email_public),
              currency = VALUES(currency);
        ";
        MySqlCommand checkUserCmd = new MySqlCommand(checkUserSql, conn);
        checkUserCmd.Parameters.AddWithValue("@userId", request.UserId);
        checkUserCmd.Parameters.AddWithValue("@description", request.About.Description);
        checkUserCmd.Parameters.AddWithValue("@website", request.About.Website);
        checkUserCmd.Parameters.AddWithValue("@birthday", request.About.Birthday);
        checkUserCmd.Parameters.AddWithValue("@phone", request.About.Phone);
        checkUserCmd.Parameters.AddWithValue("@email", request.About.Email);
        checkUserCmd.Parameters.AddWithValue("@is_email_public", request.About.IsEmailPublic);
        checkUserCmd.Parameters.AddWithValue("@currency", request.About.Currency);
        using (var reader = await checkUserCmd.ExecuteReaderAsync())
        {
          return Ok("Sucessfully updated about information.");
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while processing the user about POST request. " + ex.Message, request.UserId, "USER", true);
        return StatusCode(500, "An error occurred while processing the user about request.");
      }
      finally
      {
        conn.Close();
      }
    }
    [HttpPost("/User/GetUserSettings", Name = "GetUserSettings")]
    public async Task<IActionResult> GetUserSettings([FromBody] int userId)
    {
      string? connStr = _config.GetValue<string>("ConnectionStrings:maxhanna");
      using (MySqlConnection conn = new MySqlConnection(connStr))
      {
        try
        {
          await conn.OpenAsync();
           string selectSql = @"
     SELECT 
     nsfw_enabled, 
     ghost_read, 
     compactness, 
     show_posts_from, 
     notifications_enabled, 
     last_character_name, 
     last_character_color, 
     show_hidden_files, 
     show_favourites_only,
     mute_sounds,
     page_size,
     IFNULL(mute_music_ender,0) AS mute_music_ender, 
     IFNULL(mute_sfx_ender,0) AS mute_sfx_ender,
     IFNULL(mute_music_emulator,0) AS mute_music_emulator, 
     IFNULL(mute_music_bones,0) AS mute_music_bones, 
     IFNULL(mute_sfx_bones,0) AS mute_sfx_bones, 
     IFNULL(allow_ender_inactivity_notifications,0) AS allow_ender_inactivity_notifications,
     digcraft_fov_distance,
     digcraft_view_distance,
     IFNULL(display_profile_location,1) AS display_profile_location,
     IFNULL(calendar_notifications_enabled,0) AS calendar_notifications_enabled,
     IFNULL(weekly_digest_enabled,1) AS weekly_digest_enabled,
     IFNULL(follow_notifications_push,1) AS follow_notifications_push,
     IFNULL(follow_notifications_email,0) AS follow_notifications_email,
     IFNULL(show_nav_search,1) AS show_nav_search,
     IFNULL(timezone,'') AS timezone,
     IFNULL(emulator_local_rom_storage,0) AS emulator_local_rom_storage,
     IFNULL(emulator_left_handed,0) AS emulator_left_handed,
     IFNULL(social_posts_encrypted,0) AS social_posts_encrypted
     FROM maxhanna.user_settings 
     WHERE user_id = @userId;";
          MySqlCommand selectCmd = new MySqlCommand(selectSql, conn);
          selectCmd.Parameters.AddWithValue("@userId", userId);
          var userSettings = new UserSettings
          {
            UserId = userId
          };
          using (var reader = await selectCmd.ExecuteReaderAsync())
          {
            if (await reader.ReadAsync())
            {
              userSettings.NsfwEnabled = reader.GetInt32("nsfw_enabled") == 1;
              userSettings.GhostReadEnabled = reader.GetInt32("ghost_read") == 1;
              userSettings.Compactness = reader.GetString("compactness") ?? "no";
              userSettings.ShowPostsFrom = reader.GetString("show_posts_from") ?? "all";
              userSettings.NotificationsEnabled = reader.IsDBNull("notifications_enabled") ? null : reader.GetInt32("notifications_enabled") == 1;
              userSettings.LastCharacterName = reader.IsDBNull(reader.GetOrdinal("last_character_name")) ? null : reader.GetString("last_character_name");
              userSettings.LastCharacterColor = reader.IsDBNull(reader.GetOrdinal("last_character_color")) ? null : reader.GetString("last_character_color");
              userSettings.ShowHiddenFiles = !reader.IsDBNull(reader.GetOrdinal("show_hidden_files")) && reader.GetInt32("show_hidden_files") == 1;
              userSettings.ShowFavouritesOnly = !reader.IsDBNull(reader.GetOrdinal("show_favourites_only")) && reader.GetInt32("show_favourites_only") == 1;
              userSettings.MuteSounds = !reader.IsDBNull(reader.GetOrdinal("mute_sounds")) && reader.GetInt32("mute_sounds") == 1;
              userSettings.MuteMusicEnder = !reader.IsDBNull(reader.GetOrdinal("mute_music_ender")) && reader.GetInt32("mute_music_ender") == 1;
              userSettings.MuteSfxEnder = !reader.IsDBNull(reader.GetOrdinal("mute_sfx_ender")) && reader.GetInt32("mute_sfx_ender") == 1;
              userSettings.MuteMusicEmulator = !reader.IsDBNull(reader.GetOrdinal("mute_music_emulator")) && reader.GetInt32("mute_music_emulator") == 1;
              userSettings.MuteMusicBones = !reader.IsDBNull(reader.GetOrdinal("mute_music_bones")) && reader.GetInt32("mute_music_bones") == 1;
              userSettings.MuteSfxBones = !reader.IsDBNull(reader.GetOrdinal("mute_sfx_bones")) && reader.GetInt32("mute_sfx_bones") == 1;
              userSettings.AllowEnderInactivityNotifications = !reader.IsDBNull(reader.GetOrdinal("allow_ender_inactivity_notifications")) && reader.GetInt32("allow_ender_inactivity_notifications") == 1;
              userSettings.DigcraftFovDistance = reader.IsDBNull(reader.GetOrdinal("digcraft_fov_distance")) ? null : reader.GetInt32("digcraft_fov_distance");
              userSettings.DigcraftViewDistance = reader.IsDBNull(reader.GetOrdinal("digcraft_view_distance")) ? null : reader.GetInt32("digcraft_view_distance");
              userSettings.DisplayProfileLocation = !reader.IsDBNull(reader.GetOrdinal("display_profile_location")) && reader.GetInt32("display_profile_location") == 1;
              userSettings.CalendarNotificationsEnabled = !reader.IsDBNull(reader.GetOrdinal("calendar_notifications_enabled")) && reader.GetInt32("calendar_notifications_enabled") == 1;
              userSettings.PageSize = reader.IsDBNull(reader.GetOrdinal("page_size")) ? null : reader.GetInt32("page_size");
              userSettings.WeeklyDigestEnabled = !reader.IsDBNull(reader.GetOrdinal("weekly_digest_enabled")) && reader.GetInt32("weekly_digest_enabled") == 1;
              userSettings.FollowNotificationsPush = !reader.IsDBNull(reader.GetOrdinal("follow_notifications_push")) && reader.GetInt32("follow_notifications_push") == 1;
              userSettings.FollowNotificationsEmail = !reader.IsDBNull(reader.GetOrdinal("follow_notifications_email")) && reader.GetInt32("follow_notifications_email") == 1;
              userSettings.ShowNavSearch = !reader.IsDBNull(reader.GetOrdinal("show_nav_search")) && reader.GetInt32("show_nav_search") == 1;
              userSettings.Timezone = reader.IsDBNull(reader.GetOrdinal("timezone")) ? null : reader.GetString("timezone");
              userSettings.EmulatorLocalRomStorage = !reader.IsDBNull(reader.GetOrdinal("emulator_local_rom_storage")) && reader.GetInt32("emulator_local_rom_storage") == 1;
              userSettings.EmulatorLeftHanded = !reader.IsDBNull(reader.GetOrdinal("emulator_left_handed")) && reader.GetInt32("emulator_left_handed") == 1;
              userSettings.SocialPostsEncrypted = !reader.IsDBNull(reader.GetOrdinal("social_posts_encrypted")) && reader.GetInt32("social_posts_encrypted") == 1;
            }
          }

          return Ok(userSettings);
        }
        catch (Exception ex)
        {
          _ = _log.Db("An error occurred while processing the user settings GET request. " + ex.Message, userId, "USER", true);
          return StatusCode(500, "An error occurred while processing the user settings request.");
        }
        finally
        {
          conn.Close();
        }
      }
    }

    public class UpdateUserSettingItem
    {
      public string SettingName { get; set; } = string.Empty;
      public string? StringValue { get; set; }
      public bool? BoolValue { get; set; }
    }

    public class UpdateUserSettingsRequest
    {
      public int UserId { get; set; }
      public List<UpdateUserSettingItem> Settings { get; set; } = new();
    }

    [HttpPost("/User/UpdateUserSettings", Name = "UpdateUserSettings")]
    public async Task<IActionResult> UpdateUserSettings([FromBody] UpdateUserSettingsRequest request)
    {
      if (request == null || request.UserId == 0 || request.Settings == null || request.Settings.Count == 0)
      {
        return BadRequest("Invalid request.");
      }

      // Filter to only valid settings
      var validSettings = request.Settings
        .Where(s => !string.IsNullOrEmpty(s.SettingName) && ALLOWED_USER_SETTINGS.Contains(s.SettingName) && (s.BoolValue.HasValue || !string.IsNullOrEmpty(s.StringValue)))
        .ToList();

      if (validSettings.Count == 0)
      {
        return BadRequest("No valid settings to update.");
      }

      string? connStr = _config.GetValue<string>("ConnectionStrings:maxhanna");
      using (MySqlConnection conn = new MySqlConnection(connStr))
      {
        try
        {
          await conn.OpenAsync();
           var columns = string.Join(", ", validSettings.Select(s => s.SettingName));
          var values = string.Join(", ", validSettings.Select((s, i) => $"@val{i}"));
          var updates = string.Join(", ", validSettings.Select(s => $"{s.SettingName} = VALUES({s.SettingName})"));
          string updateSql = $@"
            INSERT INTO maxhanna.user_settings (user_id, {columns})
            VALUES (@userId, {values})
            ON DUPLICATE KEY UPDATE {updates};";
          MySqlCommand updateCmd = new MySqlCommand(updateSql, conn);
          updateCmd.Parameters.AddWithValue("@userId", request.UserId);
          for (int i = 0; i < validSettings.Count; i++)
          {
            var s = validSettings[i];
            if (s.BoolValue.HasValue)
              updateCmd.Parameters.AddWithValue($"@val{i}", s.BoolValue.Value ? 1 : 0);
            else
              updateCmd.Parameters.AddWithValue($"@val{i}", s.StringValue ?? "");
          }
          await updateCmd.ExecuteNonQueryAsync();
          return Ok($"Successfully updated {validSettings.Count} setting(s).");
        }
        catch (Exception ex)
        {
          _ = _log.Db($"An error occurred while processing the update user settings POST request. " + ex.Message, request.UserId, "USER", true);
          return StatusCode(500, $"An error occurred while processing the update user settings request.");
        }
        finally
        {
          conn.Close();
        }
      }
    } 

    [HttpPost("/User/Menu", Name = "GetUserMenu")]
    public async Task<IActionResult> GetUserMenu([FromBody] int userId)
    {
      MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      try
      {
        conn.Open();

        string sql = "SELECT * FROM maxhanna.menu WHERE ownership = @UserId";

        MySqlCommand cmd = new MySqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@UserId", userId);

        using (var reader = await cmd.ExecuteReaderAsync())
        {
          List<MenuItem> menuItems = [];

          while (reader.Read())
          {
            menuItems.Add(new MenuItem
            {
              Ownership = Convert.ToInt32(reader["ownership"]),
              Title = reader["title"].ToString()!
            });
          }

          if (menuItems.Count > 0)
          {
            return Ok(menuItems);
          }
          else
          {
            return NotFound();
          }
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while processing the GET request for user menu." + ex.Message, userId, "USER", true);
        return StatusCode(500, "An error occurred while processing the request.");
      }
      finally
      {
        conn.Close();
      }
    }

    [HttpDelete("/User/Menu", Name = "DeleteMenuItem")]
    public async Task<IActionResult> DeleteMenuItem([FromBody] MenuItemRequest request)
    {
      if (request.UserId == 0)
      {
        return BadRequest("User missing from DeleteMenuItem request");
      }
      MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      try
      {
        conn.Open();
        int rowsAffected = 0;
        if (request.Titles != null && request.Titles.Length > 0)
        {
          foreach (string item in request.Titles)
          {
            string sql = "DELETE FROM maxhanna.menu WHERE ownership = @UserId AND LOWER(title) = LOWER(@Title) LIMIT 1;";

            MySqlCommand cmd = new MySqlCommand(sql, conn);
            cmd.Parameters.AddWithValue("@UserId", request.UserId);
            cmd.Parameters.AddWithValue("@Title", item);

            rowsAffected += await cmd.ExecuteNonQueryAsync();
          }
        }


        if (rowsAffected > 0)
        {
          return Ok($"{rowsAffected} menu item(s) deleted successfully.");
        }
        else
        {
          return NotFound("Menu item not found for the specified user and title.");
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while processing the DELETE request for menu item. " + ex.Message, request.UserId, "USER", true);
        return StatusCode(500, "An error occurred while processing the request.");
      }
      finally
      {
        conn.Close();
      }
    }

    [HttpPost("/User/Menu/Add", Name = "AddMenuItem")]
    public async Task<IActionResult> AddMenuItem([FromBody] MenuItemRequest request)
    {
      if (request.UserId == 0)
      {
        return BadRequest("User missing from AddMenuItem request");
      }
      MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      try
      {
        conn.Open();
        int rowsAffected = 0;
        if (request.Titles != null && request.Titles.Length > 0)
        {
          foreach (string item in request.Titles)
          {
            string sql = "INSERT INTO maxhanna.menu (ownership, title) VALUES (@UserId, @Title)";

            MySqlCommand cmd = new MySqlCommand(sql, conn);
            cmd.Parameters.AddWithValue("@UserId", request.UserId);
            cmd.Parameters.AddWithValue("@Title", item);
            rowsAffected += await cmd.ExecuteNonQueryAsync();
          }
        }

        if (rowsAffected > 0)
        {
          return Ok($"{rowsAffected} menu item(s) added successfully.");
        }
        else
        {
          return StatusCode(500, "Failed to add menu item(s).");
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while processing the POST request to add menu item. " + ex.Message, request.UserId, "USER", true);
        return StatusCode(500, "An error occurred while processing the request.");
      }
      finally
      {
        conn.Close();
      }
    }

    [HttpPost("/User/Trophies", Name = "GetTrophies")]
    public async Task<IActionResult> GetTrophies([FromBody] int userId)
    {
      if (userId == 0)
      {
        return BadRequest("User missing from request");
      }

      List<Trophy> trophies = new List<Trophy>();

      using (MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
      {
        try
        {
          await conn.OpenAsync();

          string sql = @"
                    SELECT 
                        ut.id AS user_trophy_id,
                        ut.user_id,
                        ut.trophy_id,
                        utt.name AS trophy_name,
                        utt.file_id,
                        ut.date AS awarded_date
                    FROM user_trophy ut
                    JOIN user_trophy_type utt ON ut.trophy_id = utt.id
                    WHERE ut.user_id = @UserId;";

          using (MySqlCommand cmd = new MySqlCommand(sql, conn))
          {
            cmd.Parameters.AddWithValue("@UserId", userId);

            using (MySqlDataReader reader = await cmd.ExecuteReaderAsync())
            {
              while (await reader.ReadAsync())
              {
                trophies.Add(new Trophy
                {
                  Id = reader.GetInt32("user_trophy_id"),
                  Name = reader["trophy_name"] as string,
                  File = reader["file_id"] != DBNull.Value
                        ? new FileEntry { Id = reader.GetInt32("file_id") }
                        : null,
                  Date = reader["awarded_date"] != DBNull.Value
                        ? reader.GetDateTime("awarded_date")
                        : null
                });
              }
            }
          }
        }
        catch (Exception ex)
        {
          _ = _log.Db($"Error fetching trophies: " + ex.Message, userId, "USER", true);
          return StatusCode(500, "An error occurred while retrieving trophies.");
        }
      }

      return Ok(trophies);
    }

    [HttpPost("/User/UpdateUserTheme", Name = "UpdateUserTheme")]
    public async Task<IActionResult> UpdateUserTheme([FromBody] UserThemeRequest request)
    {
      if (request == null)
      {
        return BadRequest("Request was null");
      }
      using (MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
      {
        await conn.OpenAsync();
        using (var transaction = await conn.BeginTransactionAsync())
        {
          try
          {
            // Step 1: Check if a theme with the same name exists
            string checkThemeSql = @"
                    SELECT id, user_id, background_image, background_color, component_background_color, 
                           secondary_component_background_color, font_color, secondary_font_color, 
                           third_font_color, main_highlight_color, main_highlight_color_quarter_opacity, 
                           link_color, font_size, font_family
                    FROM maxhanna.user_theme 
                    WHERE name = @Name 
                    LIMIT 1;";

            MySqlCommand checkCmd = new MySqlCommand(checkThemeSql, conn, transaction);
            checkCmd.Parameters.AddWithValue("@Name", request.Theme.Name);

            int? existingThemeId = null;
            int? existingUserId = null;
            bool isSameTheme = false;

            using (var reader = await checkCmd.ExecuteReaderAsync())
            {
              if (await reader.ReadAsync())
              {
                existingThemeId = Convert.ToInt32(reader["id"]);
                existingUserId = Convert.ToInt32(reader["user_id"]);

                // Check if theme values are identical
                int? dbBackgroundImage = reader["background_image"] == DBNull.Value ? (int?)null : Convert.ToInt32(reader["background_image"]);
                string dbBackgroundColor = GetStringSafe(reader, "background_color");
                string dbComponentBackgroundColor = GetStringSafe(reader, "component_background_color");
                string dbSecondaryComponentBackgroundColor = GetStringSafe(reader, "secondary_component_background_color");
                string dbFontColor = GetStringSafe(reader, "font_color");
                string dbSecondaryFontColor = GetStringSafe(reader, "secondary_font_color");
                string dbThirdFontColor = GetStringSafe(reader, "third_font_color");
                string dbMainHighlightColor = GetStringSafe(reader, "main_highlight_color");
                string dbMainHighlightColorQuarterOpacity = GetStringSafe(reader, "main_highlight_color_quarter_opacity");
                string dbLinkColor = GetStringSafe(reader, "link_color");
                int? dbFontSize = GetNullableInt(reader, "font_size");
                string dbFontFamily = GetStringSafe(reader, "font_family");
                FileEntry? tmpBackgroundImage = dbBackgroundImage.HasValue ? new FileEntry(dbBackgroundImage.Value) : null;

                isSameTheme =
                    tmpBackgroundImage?.Id == request.Theme?.BackgroundImage?.Id &&
                    dbBackgroundColor.Equals(request.Theme?.BackgroundColor?.Trim(), StringComparison.OrdinalIgnoreCase) &&
                    dbComponentBackgroundColor.Equals(request.Theme.ComponentBackgroundColor?.Trim(), StringComparison.OrdinalIgnoreCase) &&
                    dbSecondaryComponentBackgroundColor.Equals(request.Theme.SecondaryComponentBackgroundColor?.Trim(), StringComparison.OrdinalIgnoreCase) &&
                    dbFontColor.Equals(request.Theme.FontColor?.Trim(), StringComparison.OrdinalIgnoreCase) &&
                    dbSecondaryFontColor.Equals(request.Theme.SecondaryFontColor?.Trim(), StringComparison.OrdinalIgnoreCase) &&
                    dbThirdFontColor.Equals(request.Theme.ThirdFontColor?.Trim(), StringComparison.OrdinalIgnoreCase) &&
                    dbMainHighlightColor.Equals(request.Theme.MainHighlightColor?.Trim(), StringComparison.OrdinalIgnoreCase) &&
                    dbMainHighlightColorQuarterOpacity.Equals(request.Theme.MainHighlightColorQuarterOpacity?.Trim(), StringComparison.OrdinalIgnoreCase) &&
                    dbLinkColor.Equals(request.Theme.LinkColor?.Trim(), StringComparison.OrdinalIgnoreCase) &&
                    dbFontSize == request.Theme.FontSize &&
                    dbFontFamily.Equals(request.Theme.FontFamily?.Trim(), StringComparison.OrdinalIgnoreCase);
              }
            }

            if (existingThemeId.HasValue && request.Theme != null)
            {
              // If theme exists for another user, reject request
              if (existingUserId != request.UserId && !isSameTheme)
              {
                return BadRequest("Theme name is already in use by another user.");
              }

              // If theme exists for the same user but with different values, allow update
              if (!isSameTheme)
              {
                string updateSql = @"
                            UPDATE maxhanna.user_theme
                            SET background_image = @BackgroundImage,
                                background_color = @BackgroundColor, 
                                component_background_color = @ComponentBackgroundColor,
                                secondary_component_background_color = @SecondaryComponentBackgroundColor,
                                font_color = @FontColor,
                                secondary_font_color = @SecondaryFontColor,
                                third_font_color = @ThirdFontColor,
                                main_highlight_color = @MainHighlightColor,
                                main_highlight_color_quarter_opacity = @MainHighlightColorQuarterOpacity,
                                link_color = @LinkColor,
                                font_size = @FontSize,
                                font_family = @FontFamily
                            WHERE id = @Id AND user_id = @UserId LIMIT 1;";

                MySqlCommand updateCmd = new MySqlCommand(updateSql, conn, transaction);
                updateCmd.Parameters.AddWithValue("@Id", existingThemeId);
                updateCmd.Parameters.AddWithValue("@UserId", request.UserId);
                updateCmd.Parameters.AddWithValue("@BackgroundImage", request.Theme.BackgroundImage?.Id);
                updateCmd.Parameters.AddWithValue("@BackgroundColor", request.Theme.BackgroundColor);
                updateCmd.Parameters.AddWithValue("@ComponentBackgroundColor", request.Theme.ComponentBackgroundColor);
                updateCmd.Parameters.AddWithValue("@SecondaryComponentBackgroundColor", request.Theme.SecondaryComponentBackgroundColor);
                updateCmd.Parameters.AddWithValue("@FontColor", request.Theme.FontColor);
                updateCmd.Parameters.AddWithValue("@SecondaryFontColor", request.Theme.SecondaryFontColor);
                updateCmd.Parameters.AddWithValue("@ThirdFontColor", request.Theme.ThirdFontColor);
                updateCmd.Parameters.AddWithValue("@MainHighlightColor", request.Theme.MainHighlightColor);
                updateCmd.Parameters.AddWithValue("@MainHighlightColorQuarterOpacity", request.Theme.MainHighlightColorQuarterOpacity);
                updateCmd.Parameters.AddWithValue("@LinkColor", request.Theme.LinkColor);
                updateCmd.Parameters.AddWithValue("@FontSize", request.Theme.FontSize);
                updateCmd.Parameters.AddWithValue("@FontFamily", request.Theme.FontFamily);

                await updateCmd.ExecuteNonQueryAsync();
              }
            }
            else
            {
              if (existingThemeId == null && request.Theme != null)
              {
                string insertSql = @"
                        INSERT INTO maxhanna.user_theme 
                        (user_id, background_image, background_color, component_background_color, 
                         secondary_component_background_color, font_color, secondary_font_color, 
                         third_font_color, main_highlight_color, main_highlight_color_quarter_opacity, 
                         link_color, font_size, font_family, name)
                        VALUES (@UserId, @BackgroundImage, @BackgroundColor, @ComponentBackgroundColor, 
                                @SecondaryComponentBackgroundColor, @FontColor, @SecondaryFontColor, 
                                @ThirdFontColor, @MainHighlightColor, @MainHighlightColorQuarterOpacity, 
                                @LinkColor, @FontSize, @FontFamily, @Name);";

                MySqlCommand insertCmd = new MySqlCommand(insertSql, conn, transaction);
                insertCmd.Parameters.AddWithValue("@UserId", request.UserId);
                insertCmd.Parameters.AddWithValue("@BackgroundImage", request.Theme.BackgroundImage?.Id);
                insertCmd.Parameters.AddWithValue("@BackgroundColor", request.Theme.BackgroundColor);
                insertCmd.Parameters.AddWithValue("@ComponentBackgroundColor", request.Theme.ComponentBackgroundColor);
                insertCmd.Parameters.AddWithValue("@SecondaryComponentBackgroundColor", request.Theme.SecondaryComponentBackgroundColor);
                insertCmd.Parameters.AddWithValue("@FontColor", request.Theme.FontColor);
                insertCmd.Parameters.AddWithValue("@SecondaryFontColor", request.Theme.SecondaryFontColor);
                insertCmd.Parameters.AddWithValue("@ThirdFontColor", request.Theme.ThirdFontColor);
                insertCmd.Parameters.AddWithValue("@MainHighlightColor", request.Theme.MainHighlightColor);
                insertCmd.Parameters.AddWithValue("@MainHighlightColorQuarterOpacity", request.Theme.MainHighlightColorQuarterOpacity);
                insertCmd.Parameters.AddWithValue("@LinkColor", request.Theme.LinkColor);
                insertCmd.Parameters.AddWithValue("@FontSize", request.Theme.FontSize);
                insertCmd.Parameters.AddWithValue("@FontFamily", request.Theme.FontFamily);
                insertCmd.Parameters.AddWithValue("@Name", request.Theme.Name);

                await insertCmd.ExecuteNonQueryAsync();
                existingThemeId = (int)insertCmd.LastInsertedId;
              }
            }

            // Update selected theme
            string updateSelectionSql = @"
                    INSERT INTO maxhanna.user_theme_selected (user_id, theme_id)
                    VALUES (@UserId, @ThemeId)
                    ON DUPLICATE KEY UPDATE theme_id = VALUES(theme_id);";

            MySqlCommand selectionCmd = new MySqlCommand(updateSelectionSql, conn, transaction);
            selectionCmd.Parameters.AddWithValue("@UserId", request.UserId);
            selectionCmd.Parameters.AddWithValue("@ThemeId", existingThemeId);

            await selectionCmd.ExecuteNonQueryAsync();

            await transaction.CommitAsync();
            return Ok("User theme updated successfully.");
          }
          catch (Exception ex)
          {
            _ = _log.Db("Error updating user theme. " + ex.Message, request.UserId, "USER", true);
            await transaction.RollbackAsync();
            return StatusCode(500, "An error occurred while updating the theme.");
          }
        }
      }
    }


    [HttpPost("/User/GetUserTheme", Name = "GetUserTheme")]
    public async Task<IActionResult> GetUserTheme([FromBody] int userId, CancellationToken ct = default)
    {
      try
      {
        await using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
        await conn.OpenAsync(ct).ConfigureAwait(false);

        const string sql = @"
          SELECT 
            ut.id,
            ut.user_id,
            ut.background_image,
            ut.background_color,
            ut.component_background_color,
            ut.secondary_component_background_color,
            ut.font_color,
            ut.secondary_font_color,
            ut.third_font_color,
            ut.main_highlight_color,
            ut.main_highlight_color_quarter_opacity,
            ut.link_color,
            ut.font_size,
            ut.font_family,
            ut.name,
            dpf.id AS bg_id,
            dpf.file_name AS bg_file_name,
            dpf.given_file_name AS bg_given_file_name,
            dpf.folder_path AS bg_folder_path,
            dpf.is_public AS bg_is_public,
            dpf.file_type AS bg_file_type,
            dpf.file_size AS bg_file_size,
            dpf.width AS bg_width,
            dpf.height AS bg_height,
            dpf.upload_date AS bg_upload_date
          FROM maxhanna.user_theme_selected AS uts
          INNER JOIN maxhanna.user_theme AS ut ON uts.theme_id = ut.id
          LEFT JOIN maxhanna.file_uploads dpf ON ut.background_image = dpf.id
          WHERE uts.user_id = @UserId
          LIMIT 1;";

        await using var cmd = new MySqlCommand(sql, conn)
        {
          CommandTimeout = 5
        };
        cmd.Parameters.Add("@UserId", MySqlDbType.Int32).Value = userId;

        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        if (await reader.ReadAsync(ct).ConfigureAwait(false))
        {
          int ordId = reader.GetOrdinal("id");
          int ordUserId = reader.GetOrdinal("user_id");
          int ordBgImg = reader.GetOrdinal("background_image");
          int ordBgColor = reader.GetOrdinal("background_color");
          int ordCompBgColor = reader.GetOrdinal("component_background_color");
          int ordSecCompBgColor = reader.GetOrdinal("secondary_component_background_color");
          int ordFontColor = reader.GetOrdinal("font_color");
          int ordSecFontColor = reader.GetOrdinal("secondary_font_color");
          int ordThirdFontColor = reader.GetOrdinal("third_font_color");
          int ordMainHl = reader.GetOrdinal("main_highlight_color");
          int ordMainHlQuarter = reader.GetOrdinal("main_highlight_color_quarter_opacity");
          int ordLinkColor = reader.GetOrdinal("link_color");
          int ordFontSize = reader.GetOrdinal("font_size");
          int ordFontFamily = reader.GetOrdinal("font_family");
          int ordName = reader.GetOrdinal("name");

          FileEntry? tmpBackgroundImage = null;
          if (!reader.IsDBNull(ordBgImg))
          {
            int ordBgFileName = reader.GetOrdinal("bg_file_name");
            int ordBgGivenFileName = reader.GetOrdinal("bg_given_file_name");
            int ordBgFolderPath = reader.GetOrdinal("bg_folder_path");
            int ordBgIsPublic = reader.GetOrdinal("bg_is_public");
            int ordBgFileType = reader.GetOrdinal("bg_file_type");
            int ordBgFileSize = reader.GetOrdinal("bg_file_size");
            int ordBgWidth = reader.GetOrdinal("bg_width");
            int ordBgHeight = reader.GetOrdinal("bg_height");
            int ordBgUploadDate = reader.GetOrdinal("bg_upload_date");

            var bgIdVal = reader.GetInt32(ordBgImg);
            tmpBackgroundImage = new FileEntry
            {
              Id = bgIdVal,
              FileName = reader.IsDBNull(ordBgFileName) ? null : reader.GetString(ordBgFileName),
              GivenFileName = reader.IsDBNull(ordBgGivenFileName) ? null : reader.GetString(ordBgGivenFileName),
              Directory = reader.IsDBNull(ordBgFolderPath) ? null : reader.GetString(ordBgFolderPath),
              Visibility = reader.IsDBNull(ordBgIsPublic) ? "Public" : (reader.GetBoolean(ordBgIsPublic) ? "Public" : "Private"),
              FileType = reader.IsDBNull(ordBgFileType) ? null : reader.GetString(ordBgFileType),
              FileSize = reader.IsDBNull(ordBgFileSize) ? 0 : reader.GetInt32(ordBgFileSize),
              Width = reader.IsDBNull(ordBgWidth) ? (int?)null : reader.GetInt32(ordBgWidth),
              Height = reader.IsDBNull(ordBgHeight) ? (int?)null : reader.GetInt32(ordBgHeight),
              Date = reader.IsDBNull(ordBgUploadDate) ? DateTime.Now : reader.GetDateTime(ordBgUploadDate)
            };
          }
          var theme = new UserTheme
          {
            Id = reader.GetInt32(ordId),
            UserId = reader.IsDBNull(ordUserId) ? 0 : reader.GetInt32(ordUserId),
            BackgroundImage = tmpBackgroundImage,
            BackgroundColor = reader.IsDBNull(ordBgColor) ? null : reader.GetString(ordBgColor),
            ComponentBackgroundColor = reader.IsDBNull(ordCompBgColor) ? null : reader.GetString(ordCompBgColor),
            SecondaryComponentBackgroundColor = reader.IsDBNull(ordSecCompBgColor) ? null : reader.GetString(ordSecCompBgColor),
            FontColor = reader.IsDBNull(ordFontColor) ? null : reader.GetString(ordFontColor),
            SecondaryFontColor = reader.IsDBNull(ordSecFontColor) ? null : reader.GetString(ordSecFontColor),
            ThirdFontColor = reader.IsDBNull(ordThirdFontColor) ? null : reader.GetString(ordThirdFontColor),
            MainHighlightColor = reader.IsDBNull(ordMainHl) ? null : reader.GetString(ordMainHl),
            MainHighlightColorQuarterOpacity = reader.IsDBNull(ordMainHlQuarter) ? null : reader.GetString(ordMainHlQuarter),
            LinkColor = reader.IsDBNull(ordLinkColor) ? null : reader.GetString(ordLinkColor),
            FontSize = reader.IsDBNull(ordFontSize) ? 16 : reader.GetInt32(ordFontSize),
            FontFamily = reader.IsDBNull(ordFontFamily) ? null : reader.GetString(ordFontFamily),
            Name = reader.IsDBNull(ordName) ? null : reader.GetString(ordName)
          };

          return Ok(theme);
        }

        return NoContent();
      }
      catch (Exception ex)
      {
        _ = _log.Db("Error processing GetUserTheme. " + ex.Message, userId, "USER", true);
        return StatusCode(500, "An error occurred while processing the request.");
      }
    }



    [HttpPost("/User/GetAllThemes", Name = "GetAllThemes")]
    public async Task<IActionResult> GetAllThemes([FromBody] string search)
    {
      using (MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
      {
        try
        {
          await conn.OpenAsync();

          // SQL query to get the top 20 themes, ordered by popularity
          string sql = @"
              SELECT ut.id, ut.user_id, ut.background_image, ut.background_color, ut.component_background_color, 
                ut.secondary_component_background_color, ut.font_color, ut.secondary_font_color, ut.third_font_color, 
                ut.main_highlight_color, ut.main_highlight_color_quarter_opacity, ut.link_color, ut.font_size, ut.font_family, 
                ut.name, COUNT(uts.theme_id) AS popularity,
                dpf.id AS bg_id,
                dpf.file_name AS bg_file_name,
                dpf.given_file_name AS bg_given_file_name,
                dpf.folder_path AS bg_folder_path,
                dpf.is_public AS bg_is_public,
                dpf.file_type AS bg_file_type,
                dpf.file_size AS bg_file_size,
                dpf.width AS bg_width,
                dpf.height AS bg_height,
                dpf.upload_date AS bg_upload_date
              FROM maxhanna.user_theme ut
              LEFT JOIN maxhanna.user_theme_selected uts ON ut.id = uts.theme_id
              LEFT JOIN maxhanna.file_uploads dpf ON ut.background_image = dpf.id
              WHERE ut.name LIKE @Search
              GROUP BY ut.id
              ORDER BY popularity DESC
              LIMIT 20;";

          MySqlCommand cmd = new MySqlCommand(sql, conn);

          // Using '%' around the search term for partial matches
          cmd.Parameters.AddWithValue("@Search", "%" + (search ?? "") + "%");

          using (var reader = await cmd.ExecuteReaderAsync())
          {
            var themes = new List<UserTheme>();

            while (reader.Read())
            {
              FileEntry? tmpBackgroundImage = null;
              int ordBgId = -1;
              try { ordBgId = reader.GetOrdinal("bg_id"); } catch { ordBgId = -1; }
              if (ordBgId >= 0 && !reader.IsDBNull(ordBgId))
              {
                int ordFileName = reader.GetOrdinal("bg_file_name");
                int ordGivenFileName = reader.GetOrdinal("bg_given_file_name");
                int ordFolderPath = reader.GetOrdinal("bg_folder_path");
                int ordIsPublic = reader.GetOrdinal("bg_is_public");
                int ordFileType = reader.GetOrdinal("bg_file_type");
                int ordFileSize = reader.GetOrdinal("bg_file_size");
                int ordWidth = reader.GetOrdinal("bg_width");
                int ordHeight = reader.GetOrdinal("bg_height");
                int ordUploadDate = reader.GetOrdinal("bg_upload_date");

                var bgIdVal = reader.GetInt32(ordBgId);
                tmpBackgroundImage = new FileEntry
                {
                  Id = bgIdVal,
                  FileName = reader.IsDBNull(ordFileName) ? null : reader.GetString(ordFileName),
                  GivenFileName = reader.IsDBNull(ordGivenFileName) ? null : reader.GetString(ordGivenFileName),
                  Directory = reader.IsDBNull(ordFolderPath) ? null : reader.GetString(ordFolderPath),
                  Visibility = reader.IsDBNull(ordIsPublic) ? "Public" : (reader.GetBoolean(ordIsPublic) ? "Public" : "Private"),
                  FileType = reader.IsDBNull(ordFileType) ? null : reader.GetString(ordFileType),
                  FileSize = reader.IsDBNull(ordFileSize) ? 0 : reader.GetInt32(ordFileSize),
                  Width = reader.IsDBNull(ordWidth) ? (int?)null : reader.GetInt32(ordWidth),
                  Height = reader.IsDBNull(ordHeight) ? (int?)null : reader.GetInt32(ordHeight),
                  Date = reader.IsDBNull(ordUploadDate) ? DateTime.Now : reader.GetDateTime(ordUploadDate)
                };
              }

              var theme = new UserTheme()
              {
                Id = Convert.ToInt32(reader["id"]),
                UserId = reader["user_id"] != DBNull.Value ? Convert.ToInt32(reader["user_id"]) : null,
                BackgroundImage = tmpBackgroundImage,
                BackgroundColor = GetStringSafe(reader, "background_color"),
                ComponentBackgroundColor = GetStringSafe(reader, "component_background_color"),
                SecondaryComponentBackgroundColor = GetStringSafe(reader, "secondary_component_background_color"),
                FontColor = GetStringSafe(reader, "font_color"),
                SecondaryFontColor = GetStringSafe(reader, "secondary_font_color"),
                ThirdFontColor = GetStringSafe(reader, "third_font_color"),
                MainHighlightColor = GetStringSafe(reader, "main_highlight_color"),
                MainHighlightColorQuarterOpacity = GetStringSafe(reader, "main_highlight_color_quarter_opacity"),
                LinkColor = GetStringSafe(reader, "link_color"),
                FontSize = GetIntSafe(reader, "font_size", 16),
                FontFamily = GetStringSafe(reader, "font_family"),
                Name = GetStringSafe(reader, "name")
              };

              themes.Add(theme);
            }

            if (themes.Count > 0)
            {
              return Ok(themes);
            }
            else
            {
              return NotFound(new { message = "No themes found matching the search criteria." });
            }
          }
        }
        catch (Exception ex)
        {
          _ = _log.Db("Error processing GetAllThemes. " + ex.Message, null, "USER", true);
          return StatusCode(500, "An error occurred while processing the request.");
        }
      }
    }



    [HttpPost("/User/GetAllUserThemes", Name = "GetAllUserThemes")]
    public async Task<IActionResult> GetAllUserThemes([FromBody] int userId)
    {
      using (MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
      {
        try
        {
          await conn.OpenAsync();

          // SQL query to get the top 20 themes, searching by name (using LIKE)
          string sql = @"
              SELECT ut.id, ut.user_id, ut.background_image, ut.background_color, ut.component_background_color, ut.secondary_component_background_color, 
                ut.font_color, ut.secondary_font_color, ut.third_font_color, ut.main_highlight_color, ut.main_highlight_color_quarter_opacity, 
                ut.link_color, ut.font_size, ut.font_family, ut.name,
                dpf.id AS bg_id,
                dpf.file_name AS bg_file_name,
                dpf.given_file_name AS bg_given_file_name,
                dpf.folder_path AS bg_folder_path,
                dpf.is_public AS bg_is_public,
                dpf.file_type AS bg_file_type,
                dpf.file_size AS bg_file_size,
                dpf.width AS bg_width,
                dpf.height AS bg_height,
                dpf.upload_date AS bg_upload_date
              FROM maxhanna.user_theme ut
              LEFT JOIN maxhanna.file_uploads dpf ON ut.background_image = dpf.id
              WHERE ut.user_id = @UserId;";

          MySqlCommand cmd = new MySqlCommand(sql, conn);

          // Using '%' around the search term for partial matches
          cmd.Parameters.AddWithValue("@UserId", userId);

          using (var reader = await cmd.ExecuteReaderAsync())
          {
            var themes = new List<UserTheme>();

            while (reader.Read())
            {
              FileEntry? tmpBackgroundImage = null;
              int ordBgId = -1;
              try { ordBgId = reader.GetOrdinal("bg_id"); } catch { ordBgId = -1; }
              if (ordBgId >= 0 && !reader.IsDBNull(ordBgId))
              {
                int ordFileName = reader.GetOrdinal("bg_file_name");
                int ordGivenFileName = reader.GetOrdinal("bg_given_file_name");
                int ordFolderPath = reader.GetOrdinal("bg_folder_path");
                int ordIsPublic = reader.GetOrdinal("bg_is_public");
                int ordFileType = reader.GetOrdinal("bg_file_type");
                int ordFileSize = reader.GetOrdinal("bg_file_size");
                int ordWidth = reader.GetOrdinal("bg_width");
                int ordHeight = reader.GetOrdinal("bg_height");
                int ordUploadDate = reader.GetOrdinal("bg_upload_date");

                var bgIdVal = reader.GetInt32(ordBgId);
                tmpBackgroundImage = new FileEntry
                {
                  Id = bgIdVal,
                  FileName = reader.IsDBNull(ordFileName) ? null : reader.GetString(ordFileName),
                  GivenFileName = reader.IsDBNull(ordGivenFileName) ? null : reader.GetString(ordGivenFileName),
                  Directory = reader.IsDBNull(ordFolderPath) ? null : reader.GetString(ordFolderPath),
                  Visibility = reader.IsDBNull(ordIsPublic) ? "Public" : (reader.GetBoolean(ordIsPublic) ? "Public" : "Private"),
                  FileType = reader.IsDBNull(ordFileType) ? null : reader.GetString(ordFileType),
                  FileSize = reader.IsDBNull(ordFileSize) ? 0 : reader.GetInt32(ordFileSize),
                  Width = reader.IsDBNull(ordWidth) ? (int?)null : reader.GetInt32(ordWidth),
                  Height = reader.IsDBNull(ordHeight) ? (int?)null : reader.GetInt32(ordHeight),
                  Date = reader.IsDBNull(ordUploadDate) ? DateTime.Now : reader.GetDateTime(ordUploadDate)
                };
              }

              var theme = new UserTheme()
              {
                Id = Convert.ToInt32(reader["id"]),
                UserId = reader["user_id"] != DBNull.Value ? Convert.ToInt32(reader["user_id"]) : null,
                BackgroundImage = tmpBackgroundImage,
                BackgroundColor = GetStringSafe(reader, "background_color"),
                ComponentBackgroundColor = GetStringSafe(reader, "component_background_color"),
                SecondaryComponentBackgroundColor = GetStringSafe(reader, "secondary_component_background_color"),
                FontColor = GetStringSafe(reader, "font_color"),
                SecondaryFontColor = GetStringSafe(reader, "secondary_font_color"),
                ThirdFontColor = GetStringSafe(reader, "third_font_color"),
                MainHighlightColor = GetStringSafe(reader, "main_highlight_color"),
                MainHighlightColorQuarterOpacity = GetStringSafe(reader, "main_highlight_color_quarter_opacity"),
                LinkColor = GetStringSafe(reader, "link_color"),
                FontSize = GetIntSafe(reader, "font_size", 16),
                FontFamily = GetStringSafe(reader, "font_family"),
                Name = GetStringSafe(reader, "name"),
              };

              themes.Add(theme);
            }

            if (themes.Count > 0)
            {
              return Ok(themes);
            }
            else
            {
              return NotFound(new { message = "No themes found matching for user." });
            }
          }
        }
        catch (Exception ex)
        {
          _ = _log.Db("Error processing GetAllUserThemes. " + ex.Message, userId, "USER", true);
          return StatusCode(500, "An error occurred while processing the request.");
        }
      }
    }

    [HttpGet("/User/NewUsersToday", Name = "GetNewUsersToday")]
    public async Task<IActionResult> GetNewUsersToday()
    {
      using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna") ?? string.Empty);
      try
      {
        await conn.OpenAsync();

        string sql = @"
					SELECT 
						u.id, 
						u.username,
						u.created,
						u.last_seen,
						udp.file_id as display_file_id
					FROM maxhanna.users u 
					LEFT JOIN maxhanna.user_display_pictures udp ON udp.user_id = u.id
					-- include users created in the last 24 hours (UTC) instead of strict date equality
																			WHERE u.created >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 24 HOUR)
						ORDER BY u.created DESC;
						";

        using var cmd = new MySqlCommand(sql, conn);
        var users = new List<User>();
        using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
          var u = new User(
            reader.GetInt32("id"),
            reader["username"]?.ToString() ?? string.Empty,
            reader.IsDBNull(reader.GetOrdinal("display_file_id")) ? null : new FileEntry(reader.GetInt32("display_file_id"))
          );
          // MySQL hands back a bare UTC timestamp, so say it is UTC: the browser
          // then turns it into the viewer's own local time.
          u.Created = reader.IsDBNull(reader.GetOrdinal("created"))
            ? null
            : DateTime.SpecifyKind(reader.GetDateTime("created"), DateTimeKind.Utc);
          u.LastSeen = reader.IsDBNull(reader.GetOrdinal("last_seen")) ? null : reader.GetDateTime("last_seen");
          users.Add(u);
        }

        // Always return the list (may be empty). Client treats empty array as no users today.
        return Ok(users);
      }
      catch (Exception ex)
      {
        _ = _log.Db("Error in GetNewUsersToday: " + ex.Message, null, "USER", true);
        return StatusCode(500, "An error occurred.");
      }
      finally
      {
        conn.Close();
      }
    }


    /// <summary>Every trophy awarded since the start of today (UTC), newest first.</summary>
    [HttpGet("/User/TrophiesToday", Name = "GetTrophiesToday")]
    public async Task<IActionResult> GetTrophiesToday()
    {
      using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna") ?? string.Empty);
      try
      {
        await conn.OpenAsync();

        string sql = @"
					SELECT 
						u.id, 
						u.username,
						udp.file_id AS display_file_id,
						utt.name AS trophy_name,
						ut.date
					FROM maxhanna.user_trophy ut
					JOIN maxhanna.user_trophy_type utt ON utt.id = ut.trophy_id
					JOIN maxhanna.users u ON u.id = ut.user_id
					LEFT JOIN maxhanna.user_display_pictures udp ON udp.user_id = u.id
					WHERE ut.date >= UTC_DATE()
					ORDER BY ut.date DESC
					LIMIT 100;";

        using var cmd = new MySqlCommand(sql, conn);
        var awards = new List<TrophyAward>();
        using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
          var user = new User(
            reader.GetInt32("id"),
            reader["username"]?.ToString() ?? string.Empty,
            reader.IsDBNull(reader.GetOrdinal("display_file_id")) ? null : new FileEntry(reader.GetInt32("display_file_id"))
          );
          awards.Add(new TrophyAward
          {
            User = user,
            TrophyName = reader["trophy_name"]?.ToString(),
            // MySQL hands back a bare UTC timestamp, so say it is UTC and let
            // the browser show the viewer's own local time.
            Date = reader.IsDBNull(reader.GetOrdinal("date"))
              ? null
              : DateTime.SpecifyKind(reader.GetDateTime("date"), DateTimeKind.Utc)
          });
        }

        return Ok(awards);
      }
      catch (Exception ex)
      {
        _ = _log.Db("Error in GetTrophiesToday: " + ex.Message, null, "USER", true);
        return StatusCode(500, "An error occurred.");
      }
      finally
      {
        conn.Close();
      }
    }

    [HttpGet("/User/OnlineUsers", Name = "OnlineUsers")]
    public async Task<IActionResult> GetOnlineUsers()
    {
      using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna") ?? string.Empty);
      try
      {
        await conn.OpenAsync();

        string sql = @"
					SELECT 
						u.id, 
						u.username,
						u.last_seen,
						udp.file_id as display_file_id
					FROM maxhanna.users u 
					LEFT JOIN maxhanna.user_display_pictures udp ON udp.user_id = u.id
					WHERE u.last_seen >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 15 MINUTE);
				";

        using var cmd = new MySqlCommand(sql, conn);
        var users = new List<User>();
        using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
          var u = new User(
            reader.GetInt32("id"),
            reader["username"]?.ToString() ?? string.Empty,
            reader.IsDBNull(reader.GetOrdinal("display_file_id")) ? null : new FileEntry(reader.GetInt32("display_file_id"))
          );
          u.LastSeen = reader.IsDBNull(reader.GetOrdinal("last_seen")) ? null : reader.GetDateTime("last_seen");
          users.Add(u);
        }

        // Always return the list (may be empty). Client treats empty array as no users today.
        return Ok(users);
      }
      catch (Exception ex)
      {
        _ = _log.Db("Error in GetOnlineUsers: " + ex.Message, null, "USER", true);
        return StatusCode(500, "An error occurred.");
      }
      finally
      {
        conn.Close();
      }
    }

    [HttpPost("/User/DeleteUserSelectedTheme", Name = "DeleteUserSelectedTheme")]
    public async Task<IActionResult> DeleteUserSelectedTheme([FromBody] int UserId)
    {
      _ = _log.Db($"POST /user/DeleteUserSelectedTheme/{UserId}", UserId, "USER");

      using (MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
      {
        try
        {
          await conn.OpenAsync();

          // Delete user�s selected theme from user_theme_selected
          string sql = "DELETE FROM maxhanna.user_theme_selected WHERE user_id = @UserId;";

          MySqlCommand cmd = new MySqlCommand(sql, conn);
          cmd.Parameters.AddWithValue("@UserId", UserId);

          int affectedRows = await cmd.ExecuteNonQueryAsync();

          return affectedRows > 0
              ? Ok(new { message = "User theme selection removed." })
              : NotFound(new { message = "No theme selection found for the user." });
        }
        catch (Exception ex)
        {
          _ = _log.Db("Error processing DeleteUserTheme. " + ex.Message, UserId, "USER", true);
          return StatusCode(500, "An error occurred while processing the request.");
        }
      }
    }

    [HttpPost("/User/DeleteUserTheme", Name = "DeleteUserTheme")]
    public async Task<IActionResult> DeleteUserTheme([FromBody] DeleteUserThemeRequest request)
    {
      MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      try
      {
        conn.Open();

        // SQL statement to delete user theme
        string sql = "DELETE FROM maxhanna.user_theme WHERE user_id = @UserId AND id = @Id LIMIT 1;";

        MySqlCommand cmd = new MySqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@UserId", request.UserId);
        cmd.Parameters.AddWithValue("@Id", request.ThemeId);

        int affectedRows = await cmd.ExecuteNonQueryAsync();

        if (affectedRows > 0)
        {
          // If a row is deleted, return a success message
          return Ok(new { message = "User theme successfully deleted." });
        }
        else
        {
          // If no rows are affected, the theme doesn't exist for this user
          return NotFound(new { message = "User theme not found for the given UserId." });
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while processing the POST request. " + ex.Message, request.UserId, "USER", true);
        return StatusCode(500, new { message = "An error occurred while processing the request." });
      }
      finally
      {
        conn.Close();
      }
    }
    [HttpPost("/User/Block", Name = "BlockUser")]
    public async Task<IActionResult> BlockUser([FromBody] BlockRequest request)
    {
      string connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";

      using (MySqlConnection conn = new MySqlConnection(connectionString))
      {
        try
        {
          await conn.OpenAsync();

          // Check if block relationship already exists
          string checkSql = @"
                SELECT COUNT(*) FROM maxhanna.user_blocks 
                WHERE user_id = @UserId AND blocked_user_id = @BlockedUserId;
            ";

          using (MySqlCommand checkCmd = new MySqlCommand(checkSql, conn))
          {
            checkCmd.Parameters.AddWithValue("@UserId", request.UserId);
            checkCmd.Parameters.AddWithValue("@BlockedUserId", request.BlockedUserId);

            long? existingCount = (long?)await checkCmd.ExecuteScalarAsync();
            if (existingCount > 0)
            {
              return Ok("User already blocked");
            }
          }

          // Insert new block relationship
          string insertSql = @"
                INSERT INTO maxhanna.user_blocks (user_id, blocked_user_id, created_at)
                VALUES (@UserId, @BlockedUserId, UTC_TIMESTAMP());
            ";

          using (MySqlCommand insertCmd = new MySqlCommand(insertSql, conn))
          {
            insertCmd.Parameters.AddWithValue("@UserId", request.UserId);
            insertCmd.Parameters.AddWithValue("@BlockedUserId", request.BlockedUserId);

            int rowsAffected = await insertCmd.ExecuteNonQueryAsync();
            if (rowsAffected == 1)
            {
              return Ok("User blocked successfully");
            }
            else
            {
              return StatusCode(500, "Failed to block user");
            }
          }
        }
        catch (Exception ex)
        {
          _ = _log.Db("Error blocking user." + ex.Message, request.UserId, "USER", true);
          return StatusCode(500, "An error occurred while blocking user");
        }
      }
    }

    [HttpPost("/User/Unblock", Name = "UnblockUser")]
    public async Task<IActionResult> UnblockUser([FromBody] BlockRequest request)
    {
      string connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";

      using (MySqlConnection conn = new MySqlConnection(connectionString))
      {
        try
        {
          await conn.OpenAsync();

          string sql = @"
                DELETE FROM maxhanna.user_blocks 
                WHERE user_id = @UserId AND blocked_user_id = @BlockedUserId;
            ";

          using (MySqlCommand cmd = new MySqlCommand(sql, conn))
          {
            cmd.Parameters.AddWithValue("@UserId", request.UserId);
            cmd.Parameters.AddWithValue("@BlockedUserId", request.BlockedUserId);

            int rowsAffected = await cmd.ExecuteNonQueryAsync();
            if (rowsAffected == 1)
            {
              return Ok("User unblocked successfully");
            }
            else
            {
              return NotFound("Block relationship not found");
            }
          }
        }
        catch (Exception ex)
        {
          _ = _log.Db("Error unblocking user." + ex.Message, request.UserId, "USER", true);
          return StatusCode(500, "An error occurred while unblocking user");
        }
      }
    }

    [HttpPost("/User/IsUserBlocked", Name = "IsUserBlocked")]
    public async Task<IActionResult> IsUserBlocked([FromBody] BlockRequest request)
    {
      string connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";

      using (MySqlConnection conn = new MySqlConnection(connectionString))
      {
        try
        {
          await conn.OpenAsync();

          string sql = @"
                SELECT COUNT(*) FROM maxhanna.user_blocks 
                WHERE user_id = @UserId AND blocked_user_id = @BlockedUserId;
            ";

          using (MySqlCommand cmd = new MySqlCommand(sql, conn))
          {
            cmd.Parameters.AddWithValue("@UserId", request.UserId);
            cmd.Parameters.AddWithValue("@BlockedUserId", request.BlockedUserId);

            long? count = (long?)await cmd.ExecuteScalarAsync();
            return Ok(new { IsBlocked = count > 0 });
          }
        }
        catch (Exception ex)
        {
          _ = _log.Db("Error checking block status." + ex.Message, request.UserId, "USER", true);
          return StatusCode(500, "An error occurred while checking block status");
        }
      }
    }

    [HttpPost("/User/GetBlockedUsers", Name = "GetBlockedUsers")]
    public async Task<IActionResult> GetBlockedUsers([FromBody] int userId)
    {
      string connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";

      using (MySqlConnection conn = new MySqlConnection(connectionString))
      {
        try
        {
          await conn.OpenAsync();

          string sql = @"
                SELECT 
                    ub.blocked_user_id,
                    u.username,
                    udp.file_id,
                    ub.created_at AS blocked_at
                FROM maxhanna.user_blocks ub
                JOIN maxhanna.users u ON ub.blocked_user_id = u.id
                LEFT JOIN maxhanna.user_display_pictures udp ON udp.user_id = u.id
                WHERE ub.user_id = @UserId
                ORDER BY ub.created_at DESC;
            ";

          using (MySqlCommand cmd = new MySqlCommand(sql, conn))
          {
            cmd.Parameters.AddWithValue("@UserId", userId);

            var blockedUsers = new List<User>();
            using (var reader = await cmd.ExecuteReaderAsync())
            {
              while (await reader.ReadAsync())
              {
                blockedUsers.Add(new User
                {
                  Id = reader.GetInt32("blocked_user_id"),
                  Username = reader.GetString("username"),
                  DisplayPictureFile = reader.IsDBNull("file_id") ?
                        null : new FileEntry(reader.GetInt32("file_id")),
                });
              }
            }

            return Ok(blockedUsers);
          }
        }
        catch (Exception ex)
        {
          _ = _log.Db($"Error getting blocked users for user {userId}. " + ex.Message, userId, "USER", true);
          return StatusCode(500, "An error occurred while retrieving blocked users");
        }
      }

    }


    public class BlockRequest
    {
      public int UserId { get; set; }
      public int BlockedUserId { get; set; }
    }
    private async Task AppendToSitemapAsync(int targetId)
    {
      string userUrl = $"https://bughosted.com/User/{targetId}";
      string lastMod = DateTime.UtcNow.ToString("yyyy-MM-dd");
      XNamespace ns = SitemapService.Ns;

      XElement newUrlElement = new XElement(ns + "url",
          new XElement(ns + "loc", userUrl),
          new XElement(ns + "lastmod", lastMod),
          new XElement(ns + "changefreq", "daily"),
          new XElement(ns + "priority", "0.8")
      );

      await _sitemap.UpsertAsync(SitemapCategory.Users, newUrlElement);
    }
    private async Task RemoveFromSitemapAsync(int targetId)
    {
      string targetUrl = $"https://bughosted.com/User/{targetId}";
      await _sitemap.RemoveAsync(SitemapCategory.Users, targetUrl);
      _ = _log.Db($"Removed {targetUrl} from sitemap!", null, "USER", true);
    }
    string GetStringSafe(IDataRecord reader, string columnName)
    {
      return reader[columnName] == DBNull.Value ? "" : reader[columnName]?.ToString()?.Trim() ?? "";
    }

    int? GetNullableInt(IDataRecord reader, string columnName)
    {
      return reader[columnName] == DBNull.Value ? (int?)null : Convert.ToInt32(reader[columnName]);
    }
    int GetIntSafe(IDataRecord reader, string columnName, int fallback = 0)
    {
      return reader[columnName] == DBNull.Value ? fallback : Convert.ToInt32(reader[columnName]);
    }
    private async Task<int?> GetUserIdByUsernameInternal(string username)
    {
      try
      {
        var cs = _config?.GetConnectionString("maxhanna") ?? _config?.GetValue<string>("ConnectionStrings:maxhanna");
        if (string.IsNullOrWhiteSpace(cs)) return null;
        await using var conn = new MySqlConnection(cs);
        await conn.OpenAsync();
        var sql = "SELECT id FROM maxhanna.users WHERE username = @username LIMIT 1";
        await using var cmd = new MySqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@username", username);
        var res = await cmd.ExecuteScalarAsync();
        if (res == null || res == DBNull.Value) return null;
        return Convert.ToInt32(res);
      }
      catch
      {
        return null;
      }
    }
  }


}

public class FetchUserSettingsRequest
{
  public int UserId { get; set; }
  public List<string> Keys { get; set; } = new();
}

public class AppealRequest
{
  public int UserId { get; set; }
  public string AppealText { get; set; } = "";
}

public class ResolveAppealRequest
{
  public int AppealId { get; set; }
  public int AdminUserId { get; set; }
  public string Resolution { get; set; } = "denied";
}

public class SetRoleRequest
{
  public int TargetUserId { get; set; }
  public string Role { get; set; } = "moderator";
  public int CallerUserId { get; set; }
  public bool Remove { get; set; }
}
public class BanUserRequest
{
  public int TargetUserId { get; set; }
  public int UserId { get; set; }
  public string Reason { get; set; } = "No reason provided.";
}