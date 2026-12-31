using System.Data;
using System.Xml.Linq;
using maxhanna.Server.Controllers.DataContracts;
using maxhanna.Server.Controllers.DataContracts.Chat;
using maxhanna.Server.Controllers.DataContracts.Files;
using maxhanna.Server.Controllers.DataContracts.Social;
using maxhanna.Server.Controllers.DataContracts.Users;
using maxhanna.Server.Hubs;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using MySqlConnector;

namespace maxhanna.Server.Controllers
{
	[ApiController]
	[Route("[controller]")]
	public class ChatController : ControllerBase
	{
		private readonly Log _log;
		private readonly IConfiguration _config;
		private readonly IHubContext<ChatHub> _chatHub;
		private readonly SitemapService _sitemap;

		private const string SessionTokenHeader = "Encrypted-UserId";
		private const string SessionTokenCookie = "BHUserToken";

		public ChatController(Log log, IConfiguration config, IHubContext<ChatHub> chatHub, SitemapService sitemap)
		{
			_log = log;
			_config = config;
			_chatHub = chatHub;
			_sitemap = sitemap;
		}

		private string ReadSessionToken()
		{
			string token = Request.Headers[SessionTokenHeader].ToString();
			if (string.IsNullOrWhiteSpace(token))
				token = Request.Cookies[SessionTokenCookie] ?? string.Empty;
			return token.Trim();
		}

		/// <summary>Resolves the signed-in user from the session token. Null means not signed in or expired.</summary>
		protected virtual async Task<int?> ValidateSessionTokenAsync(string connectionString, string token)
		{
			return await Log.ValidateSessionUserId(connectionString, token);
		}

		private async Task<int?> GetSessionUserIdAsync()
		{
			string token = ReadSessionToken();
			if (string.IsNullOrWhiteSpace(token)) return null;
			string connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
			return await ValidateSessionTokenAsync(connectionString, token);
		}

		protected virtual Task<bool> IsPublicChatAsync(int chatId)
		{
			return IsPublicChatAsync(_config.GetValue<string>("ConnectionStrings:maxhanna") ?? "", chatId);
		}

		private static async Task<bool> IsPublicChatAsync(string connectionString, int chatId)
		{
			if (chatId <= 0) return false;
			await using var conn = new MySqlConnection(connectionString);
			await conn.OpenAsync();
			await using var cmd = new MySqlCommand("SELECT COUNT(*) FROM maxhanna.chat_rooms WHERE chat_id = @ChatId AND is_public = 1;", conn);
			cmd.Parameters.AddWithValue("@ChatId", chatId);
			return Convert.ToInt32(await cmd.ExecuteScalarAsync()) > 0;
		}

		/// <summary>Whether the signed-in user may read this chat's members and messages.</summary>
		protected virtual Task<bool> CanReadChatAsync(int chatId, int userId)
		{
			return CanUserReadChatAsync(_config.GetValue<string>("ConnectionStrings:maxhanna") ?? "", chatId, userId);
		}

		/// <summary>
		/// Public rooms are readable by any signed-in user. Private rooms are readable
		/// only by their creator or by a member who has not left the chat. Anonymous
		/// callers (userId 0) may read only chats where user 0 is a member or creator.
		/// </summary>
		internal static async Task<bool> CanUserReadChatAsync(string connectionString, int chatId, int userId)
		{
			if (chatId <= 0 || userId < 0) return false;
			await using var conn = new MySqlConnection(connectionString);
			await conn.OpenAsync();
			if (userId > 0)
			{
				await using var publicCmd = new MySqlCommand("SELECT COUNT(*) FROM maxhanna.chat_rooms WHERE chat_id = @ChatId AND is_public = 1;", conn);
				publicCmd.Parameters.AddWithValue("@ChatId", chatId);
				if (Convert.ToInt32(await publicCmd.ExecuteScalarAsync()) > 0) return true;
			}
			await using (var memberCmd = new MySqlCommand(@"SELECT COUNT(*) FROM maxhanna.messages m
				WHERE m.chat_id = @ChatId
				  AND (m.sender = @UserId OR FIND_IN_SET(@UserId, m.receiver) > 0)
				  AND NOT EXISTS (SELECT 1 FROM maxhanna.user_left_chat ulc WHERE ulc.chat_id = @ChatId AND ulc.user_id = @UserId);", conn))
			{
				memberCmd.Parameters.AddWithValue("@ChatId", chatId);
				memberCmd.Parameters.AddWithValue("@UserId", userId);
				if (Convert.ToInt32(await memberCmd.ExecuteScalarAsync()) > 0) return true;
			}
			await using var creatorCmd = new MySqlCommand("SELECT COUNT(*) FROM maxhanna.chat_rooms WHERE chat_id = @ChatId AND created_by = @UserId;", conn);
			creatorCmd.Parameters.AddWithValue("@ChatId", chatId);
			creatorCmd.Parameters.AddWithValue("@UserId", userId);
			return Convert.ToInt32(await creatorCmd.ExecuteScalarAsync()) > 0;
		}

		private IActionResult SignInRequired()
		{
			return Unauthorized(new { error = "Sign in to view this chat." });
		}

		private IActionResult ChatAccessDenied()
		{
			return StatusCode(StatusCodes.Status403Forbidden, new { error = "You do not have access to this chat." });
		}

		[HttpPost("/Chat/Notifications", Name = "GetChatNotifications")]
		public async Task<IActionResult> GetChatNotifications([FromBody] int userId)
		{
			MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
			try
			{
				conn.Open();

				string sql = @"
                    SELECT 
                        COUNT(*) as count
                    FROM 
                        maxhanna.messages m
                    WHERE 
                        (m.receiver = @userId) 
                        AND 
                        (m.seen = 0)";

				MySqlCommand cmd = new MySqlCommand(sql, conn);
				cmd.Parameters.AddWithValue("@userId", userId);

				using (var reader = await cmd.ExecuteReaderAsync())
				{
					while (reader.Read())
					{
						return Ok(Convert.ToInt32(reader["count"]));
					}
				}
			}
			catch (Exception ex)
			{
				_ = _log.Db("An error occurred while processing the POST request for message history. " + ex.Message, userId, "CHAT");
			}
			finally
			{
				conn.Close();
			}
			return StatusCode(500, "An error occurred while processing the request.");
		}

		[HttpPost("/Chat/NotificationsByUser", Name = "GetChatNotificationsByUser")]
		public async Task<IActionResult> GetChatNotificationsByUser([FromBody] int userId)
		{
			List<Notification> notifications = new List<Notification>();

			MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
			try
			{
				conn.Open();

				string sql = @"
					SELECT 
						count(*) AS count, 
						chat_id
					FROM 
						maxhanna.notifications n 
					WHERE 
						n.user_id = @userId  
						AND chat_id IS NOT NULL 
						AND (n.is_read = 0 OR n.is_read IS NULL)
					GROUP BY chat_id;";

				MySqlCommand cmd = new MySqlCommand(sql, conn);
				cmd.Parameters.AddWithValue("@userId", userId);

				using (var reader = await cmd.ExecuteReaderAsync())
				{
					while (await reader.ReadAsync())
					{
						int chatId = Convert.ToInt32(reader["chat_id"]);
						int count = Convert.ToInt32(reader["count"]);

						if (count > 0)
						{
							notifications.Add(new Notification { ChatId = chatId, Count = count });
						}
					}
					if (notifications.Count > 0)
					{
						return Ok(notifications);
					}
					else
					{
						return NoContent();
					}
				}
			}
			catch (Exception ex)
			{
				_ = _log.Db("An error occurred while processing the POST request for message notifications. " + ex.Message, userId, "CHAT");
			}
			finally
			{
				await conn.CloseAsync();
			}
			return StatusCode(500, "An error occurred while processing the request.");
		}

		[HttpPost("/Chat/GetGroupChats", Name = "GetGroupChats")]
		public async Task<List<ChatMessage>> GetGroupChats([FromBody] int userId)
		{
			List<ChatMessage> messages = new List<ChatMessage>();

			// Query to get chat IDs and receiver IDs from messages
			string query = @"
				SELECT 
						m.chat_id,
						m.receiver,
						MAX(m.timestamp) AS latest_timestamp
				FROM 
						messages m  
				WHERE 
						FIND_IN_SET(@ReceiverId, m.receiver) > 0
						AND NOT EXISTS (SELECT 1 FROM maxhanna.user_left_chat WHERE chat_id = m.chat_id AND user_id = @ReceiverId)
				GROUP BY 
						m.chat_id, 
						m.receiver
				ORDER BY 
						latest_timestamp DESC;";

			Dictionary<int, List<int>> chatReceivers = new Dictionary<int, List<int>>();

			using (MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
			{
				await conn.OpenAsync();

				// Fetch chat IDs and receiver lists
				MySqlCommand cmd = new MySqlCommand(query, conn);
				cmd.Parameters.AddWithValue("@ReceiverId", userId);

				using (MySqlDataReader reader = await cmd.ExecuteReaderAsync())
				{
					// Dictionary to store chat IDs and corresponding receiver IDs

					while (reader.Read())
					{
						int chatId = reader.GetInt32("chat_id");
						string[] receiverIds = reader.GetString("receiver").Split(',');

						if (!chatReceivers.ContainsKey(chatId))
						{
							chatReceivers[chatId] = new List<int>();
						}

						foreach (string id in receiverIds)
						{
							if (int.TryParse(id, out int receiverId))
							{
								chatReceivers[chatId].Add(receiverId);
							}
						}
					}
				}
			}


			using (MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
			{
				await conn.OpenAsync();

				// Query to fetch user details for a list of IDs
				foreach (var chat in chatReceivers)
				{
					string idList = string.Join(",", chat.Value);

					string userQuery = @" 
						SELECT 
							u.id, 
							u.username,
							u.last_seen,
							udp.file_id as display_file_id
						FROM maxhanna.users u 
						LEFT JOIN maxhanna.user_display_pictures udp on udp.user_id = u.id
						WHERE id IN (" + idList + @");";
					MySqlCommand userCmd = new MySqlCommand(userQuery, conn);

					using (MySqlDataReader userReader = await userCmd.ExecuteReaderAsync())
					{
						Dictionary<int, User> users = new Dictionary<int, User>();

						while (userReader.Read())
						{
							int id = userReader.GetInt32("id");
							string username = userReader.GetString("username");
							FileEntry? dp =
								userReader.IsDBNull(userReader.GetOrdinal("display_file_id"))
									? null
									: new FileEntry(Convert.ToInt32(userReader["display_file_id"]));
							users[id] = new User(id, username, dp);
							users[id].LastSeen = userReader.IsDBNull(userReader.GetOrdinal("last_seen"))
									? null
									: (DateTime?)userReader.GetDateTime("last_seen");
						}

						List<User> receivers = chat.Value
								.Select(id => users.ContainsKey(id) ? users[id] : new User(id, "Unknown"))
								.ToList();

						// If this is a 2-person chat and one receiver is an 'Unknown' placeholder,
						// skip the entry to avoid displaying invalid chat rows.
						if (receivers.Count == 2 && receivers.Any(r => r.Username != null && r.Username.ToLower() == "unknown"))
						{
							continue;
						}

						messages.Add(new ChatMessage
						{
							// Set other properties as needed
							Receiver = receivers.ToArray(),
							ChatId = chat.Key,
						});
					}
				}
			}
			return messages;
		}

		[HttpPost("/Chat/GetChatUsersByChatId", Name = "GetChatUsersByChatId")]
		public async Task<IActionResult> GetChatUsersByChatId([FromBody] GetChatUsersByChatIdRequest request)
		{
			if (request == null || request.ChatId == null || request.ChatId.Value <= 0) return BadRequest("Invalid request.");
			int chatId = request.ChatId.Value;
			int? sessionUserId = await GetSessionUserIdAsync();
			if (sessionUserId is null && !string.IsNullOrWhiteSpace(ReadSessionToken())) return SignInRequired();
			int viewerId = sessionUserId ?? 0;
			if (!await CanReadChatAsync(chatId, viewerId)) return ChatAccessDenied();

			List<User> users = new List<User>();

			string connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
			using (MySqlConnection conn = new MySqlConnection(connectionString))
			{
				try
				{
					await conn.OpenAsync();

					string sql = @"
						SELECT DISTINCT 
								u.id,
								u.username
						FROM 
								maxhanna.messages m
						JOIN 
								maxhanna.users u
						ON 
								FIND_IN_SET(u.id, m.receiver) > 0
						WHERE 
								m.chat_id = @ChatId;";

					using (MySqlCommand cmd = new MySqlCommand(sql, conn))
					{
						cmd.Parameters.AddWithValue("@ChatId", request.ChatId);

						using (var reader = await cmd.ExecuteReaderAsync())
						{
							while (await reader.ReadAsync())
							{
								users.Add(new User
								{
									Id = reader.GetInt32("id"),
									Username = reader.GetString("username"),
								});
							}
						}
					}

					if (users.Count > 0)
					{
						return Ok(users);
					}
					else
					{
						return NoContent();
					}
				}
				catch (Exception ex)
				{
					_ = _log.Db("An error occurred while processing the request for GetChatUsersByChatId. " + ex.Message, null, "CHAT");
					return StatusCode(500, "An error occurred while processing the request.");
				}

			}
		}

		[HttpPost("/Chat/GetChatTheme", Name = "GetChatTheme")]
		public async Task<IActionResult> GetChatTheme([FromBody] GetChatThemeRequest req)
		{
			if (req == null)
			{
				return BadRequest();
			}

			// Public room themes stay readable for public story tags; private room
			// themes need a session and a member who may read that chat.
			int? sessionUserId = await GetSessionUserIdAsync();
			if (sessionUserId is null)
			{
				if (!string.IsNullOrWhiteSpace(ReadSessionToken())) return SignInRequired();
				if (!await IsPublicChatAsync(req.ChatId) && !await CanReadChatAsync(req.ChatId, 0)) return SignInRequired();
			}
			else if (!await CanReadChatAsync(req.ChatId, sessionUserId.Value))
			{
				return ChatAccessDenied();
			}

			var connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
			await using var conn = new MySqlConnection(connectionString);

			try
			{
				await conn.OpenAsync();

				const string sql = @"
                SELECT ct.theme, ct.user_theme_id,
                      ut.id AS ut_id,
                      ut.user_id AS ut_user_id,
                      ut.background_image AS ut_background_image,
                      ut.font_color AS ut_font_color,
                      ut.secondary_font_color AS ut_secondary_font_color,
                      ut.third_font_color AS ut_third_font_color,
                      ut.background_color AS ut_background_color,
                      ut.component_background_color AS ut_component_background_color,
                      ut.secondary_component_background_color AS ut_secondary_component_background_color,
                      ut.main_highlight_color AS ut_main_highlight_color,
                      ut.main_highlight_color_quarter_opacity AS ut_main_highlight_color_quarter_opacity,
                      ut.link_color AS ut_link_color,
                      ut.font_size AS ut_font_size,
                      ut.font_family AS ut_font_family,
                      ut.name AS ut_name
                FROM maxhanna.chat_themes ct
                LEFT JOIN maxhanna.user_theme ut ON ct.user_theme_id = ut.id
                WHERE ct.chat_id = @ChatId
                LIMIT 1";

				await using var cmd = new MySqlCommand(sql, conn);
				cmd.Parameters.AddWithValue("@ChatId", req?.ChatId);

				await using var reader = await cmd.ExecuteReaderAsync();
				if (await reader.ReadAsync())
				{

					var theme = IsDbNull(reader, "theme") ? "" : reader.GetString(reader.GetOrdinal("theme"));
					int? userThemeId = GetInt32Nullable(reader, "user_theme_id");

					UserTheme? userTheme = null;
					if (!IsDbNull(reader, "ut_id"))
					{
						var bgImageId = GetInt32Nullable(reader, "ut_background_image");
						FileEntry? tmpBackgroundImage = bgImageId.HasValue ? new FileEntry(bgImageId.Value) : null;

						userTheme = new UserTheme
						{
							Id = GetInt32OrDefault(reader, "ut_id"),
							UserId = GetInt32Nullable(reader, "ut_user_id"),
							BackgroundImage = tmpBackgroundImage,
							FontColor = IsDbNull(reader, "ut_font_color") ? null : reader.GetString(reader.GetOrdinal("ut_font_color")),
							SecondaryFontColor = IsDbNull(reader, "ut_secondary_font_color") ? null : reader.GetString(reader.GetOrdinal("ut_secondary_font_color")),
							ThirdFontColor = IsDbNull(reader, "ut_third_font_color") ? null : reader.GetString(reader.GetOrdinal("ut_third_font_color")),
							BackgroundColor = IsDbNull(reader, "ut_background_color") ? null : reader.GetString(reader.GetOrdinal("ut_background_color")),
							ComponentBackgroundColor = IsDbNull(reader, "ut_component_background_color") ? null : reader.GetString(reader.GetOrdinal("ut_component_background_color")),
							SecondaryComponentBackgroundColor = IsDbNull(reader, "ut_secondary_component_background_color") ? null : reader.GetString(reader.GetOrdinal("ut_secondary_component_background_color")),
							MainHighlightColor = IsDbNull(reader, "ut_main_highlight_color") ? null : reader.GetString(reader.GetOrdinal("ut_main_highlight_color")),
							MainHighlightColorQuarterOpacity = IsDbNull(reader, "ut_main_highlight_color_quarter_opacity") ? null : reader.GetString(reader.GetOrdinal("ut_main_highlight_color_quarter_opacity")),
							LinkColor = IsDbNull(reader, "ut_link_color") ? null : reader.GetString(reader.GetOrdinal("ut_link_color")),
							FontSize = GetInt32Nullable(reader, "ut_font_size"),
							FontFamily = IsDbNull(reader, "ut_font_family") ? null : reader.GetString(reader.GetOrdinal("ut_font_family")),
							Name = IsDbNull(reader, "ut_name") ? "" : reader.GetString(reader.GetOrdinal("ut_name")),
						};
					}

					return Ok(new GetChatThemeResponse { Theme = theme, UserThemeId = userThemeId, UserTheme = userTheme });
				}

				return Ok(new GetChatThemeResponse { Theme = "", UserThemeId = null, UserTheme = null });
			}
			catch (Exception ex)
			{
				try { _ = _log.Db("Error in GetChatTheme: " + ex.ToString(), null, "CHAT", outputToConsole: true); } catch { }
				var problem = new ProblemDetails
				{
					Title = "GetChatTheme failed",
					Status = StatusCodes.Status500InternalServerError,
					Detail = ex.InnerException?.Message ?? ex.Message,
					Type = "https://httpstatuses.com/500",
					Instance = HttpContext?.Request?.Path.Value
				};
				problem.Extensions["code"] = "CHAT_THEME_001";
				return StatusCode(StatusCodes.Status500InternalServerError, problem);
			}
		}


		[HttpPost("/Chat/SetChatTheme", Name = "SetChatTheme")]
		public async Task<IActionResult> SetChatTheme([FromBody] SetChatThemeRequest req)
		{
			if (req == null) return BadRequest();
			int chatId = req.ChatId;
			int? userThemeId = req.UserThemeId;
			string theme = req.Theme ?? "";
			string connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
			using (MySqlConnection conn = new MySqlConnection(connectionString))
			{
				try
				{
					await conn.OpenAsync();
					string existsSql = @"SELECT COUNT(*) FROM maxhanna.chat_themes WHERE chat_id = @ChatId";
					MySqlCommand existsCmd = new MySqlCommand(existsSql, conn);
					existsCmd.Parameters.AddWithValue("@ChatId", chatId);
					var count = Convert.ToInt32(await existsCmd.ExecuteScalarAsync());
					if (count > 0)
					{
						string updateSql = @"UPDATE maxhanna.chat_themes SET user_theme_id = @UserThemeId, theme = @Theme WHERE chat_id = @ChatId";
						MySqlCommand updateCmd = new MySqlCommand(updateSql, conn);
						updateCmd.Parameters.AddWithValue("@UserThemeId", (object?)userThemeId ?? DBNull.Value);
						updateCmd.Parameters.AddWithValue("@Theme", theme);
						updateCmd.Parameters.AddWithValue("@ChatId", chatId);
						await updateCmd.ExecuteNonQueryAsync();
					}
					else
					{
						string insertSql = @"INSERT INTO maxhanna.chat_themes (chat_id, user_theme_id, theme) VALUES (@ChatId, @UserThemeId, @Theme)";
						MySqlCommand insertCmd = new MySqlCommand(insertSql, conn);
						insertCmd.Parameters.AddWithValue("@ChatId", chatId);
						insertCmd.Parameters.AddWithValue("@UserThemeId", (object?)userThemeId ?? DBNull.Value);
						insertCmd.Parameters.AddWithValue("@Theme", theme);
						await insertCmd.ExecuteNonQueryAsync();
					}
					return Ok("OK");
				}
				catch (Exception ex)
				{
					_ = _log.Db("Error in SetChatTheme: " + ex.Message, null, "CHAT");
					return StatusCode(500, "Error");
				}
			}
		}

		[HttpPost("/Chat/GetMessageHistory", Name = "GetMessageHistory")]
		public async Task<IActionResult> GetMessageHistory([FromBody] MessageHistoryRequest request)
		{
			if (request == null) return BadRequest("Invalid request.");
			// The caller is taken from the session token, never from the request body.
			// A request with no token is an anonymous user (id 0), who may read only
			// chats where id 0 is a member or creator. An invalid token is refused.
			int? sessionUserId = await GetSessionUserIdAsync();
			if (sessionUserId is null && !string.IsNullOrWhiteSpace(ReadSessionToken())) return SignInRequired();
			request.UserId = sessionUserId ?? 0;

			int pageSize = request.PageSize.HasValue && request.PageSize > 0 ? request.PageSize.Value : 20;
			int pageNumber = request.PageNumber.HasValue && request.PageNumber > 0 ? request.PageNumber.Value : 1; // Default to the first page
			int totalRecords = 0;
			int totalPages = 0;

			string receiverList = request.ReceiverIds != null && request.ReceiverIds.Any()
					? string.Join(",", request.ReceiverIds)
					: string.Empty;

			List<ChatMessage> messages = new List<ChatMessage>();
			int? chatId = null;
			if (request.ChatId == null)
			{
				using (MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
				{
					await conn.OpenAsync();

					if (string.IsNullOrEmpty(receiverList))
					{
						return BadRequest("Receiver list is empty.");
					}

					// Query to find the chatId that matches the sorted receiver list
					string findChatIdQuery = @"
                        SELECT chat_id, receiver
                        FROM messages
                        GROUP BY chat_id, receiver";

					MySqlCommand findChatIdCmd = new MySqlCommand(findChatIdQuery, conn);

					using (var reader = await findChatIdCmd.ExecuteReaderAsync())
					{
						while (await reader.ReadAsync())
						{
							string dbReceiver = reader["receiver"].ToString() ?? "";
							List<int> dbReceiverList = dbReceiver
								.Split(',')
								.Select(s => int.TryParse(s, out var val) ? val : -1) // convert to int, fallback -1 if parse fails
								.Where(i => i != -1) // remove failed parses
								.OrderBy(i => i)
								.ToList();

							if (request.ReceiverIds != null && request.ReceiverIds.Length > 0)
							{
								var requestSet = new HashSet<int>(request.ReceiverIds);
								var dbSet = new HashSet<int>(dbReceiverList);

								if (dbSet.SetEquals(requestSet))
								{
									chatId = Convert.ToInt32(reader["chat_id"]);
									break;
								}
							}
						}
					}

					if (chatId == null)
					{
						_ = _log.Db("No matching chatId found for receivers: " + receiverList, request.UserId, "CHAT", true);
						return Ok(messages);
					}
				}
			}
			else
			{
				chatId = request.ChatId;
			}

			if (chatId == null)
			{
				return Ok(messages);
			}
			// A session alone is not enough: the caller must be allowed to read
			// this chat (public room, or a member who has not left).
			if (!await CanReadChatAsync(chatId.Value, request.UserId))
			{
				return ChatAccessDenied();
			}
			if (chatId != null)
			{
				using (MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
				{
					try
					{
						await conn.OpenAsync();

						// A member who was added (or who joined the public room) without the
						// history may only read what was said from the moment they arrived.
						DateTime? historyFrom = request.UserId > 0
							? await ChatHistoryFromAsync(conn, chatId.Value, request.UserId)
							: null;

						// Get the total number of messages
						string countSql = @"
                            SELECT COUNT(*)
                            FROM maxhanna.messages m
                            WHERE chat_id = @ChatId
                              AND (@HistoryFrom IS NULL OR m.timestamp >= @HistoryFrom)";

						MySqlCommand countCmd = new MySqlCommand(countSql, conn);
						countCmd.Parameters.AddWithValue("@ChatId", chatId);
						countCmd.Parameters.AddWithValue("@HistoryFrom", (object?)historyFrom ?? DBNull.Value);
						totalRecords = Convert.ToInt32(await countCmd.ExecuteScalarAsync());

						// Calculate total number of pages
						if (totalRecords > 0)
						{
							totalPages = (int)Math.Ceiling((double)totalRecords / pageSize);

							int offset = (pageNumber - 1) * pageSize;
							//Console.WriteLine($"totalPages: {totalPages} offset: {offset} totalRecords: {totalRecords}, pageNumber: {pageNumber}");

							string sql = @"
                        SELECT 
                            m.*, 
                            su.id AS sender_id, 
                            su.username AS sender_username,
                            sudpfu.id as senderPicId, 
                            sudpfu.folder_path as senderPicFolderPath,
                            sudpfu.file_name as senderPicFileName,
                            ru.id AS receiver_id, 
                            ru.username AS receiver_username, 
                            rudpfu.id as receiverPicId, 
                            rudpfu.folder_path as receiverPicFolderPath,
                            rudpfu.file_name as receiverPicFileName,
                            r.id AS reaction_id,
                            r.user_id AS reaction_user_id,
                            reactionuser.username AS reaction_username,
							reactionuserdisplaypicture.file_id as reaction_display_picture_file,
                            r.timestamp AS reaction_timestamp,
                            r.type, 
                            f.id as file_id,
                            f.file_name as file_name,
                            f.folder_path as folder_path
                        FROM 
                            maxhanna.messages m
                        JOIN 
                            maxhanna.users su ON m.sender = su.id
                        LEFT JOIN 
                            maxhanna.user_display_pictures sudp ON sudp.user_id = su.id
                        LEFT JOIN 
                            maxhanna.file_uploads sudpfu ON sudp.file_id = sudpfu.id
                        JOIN 
                            maxhanna.users AS ru ON m.receiver = ru.id
                        LEFT JOIN 
                            maxhanna.user_display_pictures AS rudp ON rudp.user_id = ru.id
                        LEFT JOIN 
                            maxhanna.file_uploads AS rudpfu ON rudp.file_id = rudpfu.id
                        LEFT JOIN 
                            maxhanna.reactions AS r ON m.id = r.message_id
                        LEFT JOIN 
                            maxhanna.users AS reactionuser ON reactionuser.id = r.user_id
                        LEFT JOIN 
                            maxhanna.user_display_pictures AS reactionuserdisplaypicture ON reactionuserdisplaypicture.user_id = reactionuser.id
                        LEFT JOIN
                            maxhanna.message_files mf ON m.id = mf.message_id
                        LEFT JOIN
                            maxhanna.file_uploads f ON mf.file_id = f.id
                        WHERE m.chat_id = @ChatId
                          AND (@HistoryFrom IS NULL OR m.timestamp >= @HistoryFrom)
                        ORDER BY 
                            m.timestamp DESC
                        LIMIT @PageSize OFFSET @PageOffset";

							MySqlCommand cmd = new MySqlCommand(sql, conn);
							cmd.Parameters.AddWithValue("@ChatId", chatId);
							cmd.Parameters.AddWithValue("@HistoryFrom", (object?)historyFrom ?? DBNull.Value);
							cmd.Parameters.AddWithValue("@PageSize", pageSize);
							cmd.Parameters.AddWithValue("@PageOffset", offset);

							using (var reader = await cmd.ExecuteReaderAsync())
							{
								Dictionary<int, ChatMessage> messageMap = new Dictionary<int, ChatMessage>();

								while (reader.Read())
								{
									int messageId = Convert.ToInt32(reader["id"]);

									if (!messageMap.ContainsKey(messageId))
									{
										var senderDisplayPicture = new FileEntry
										{
											Id = reader.IsDBNull(reader.GetOrdinal("senderPicId")) ? 0 : reader.GetInt32("senderPicId"),
											FileName = reader.IsDBNull(reader.GetOrdinal("senderPicFileName")) ? null : reader.GetString("senderPicFileName"),
											Directory = reader.IsDBNull(reader.GetOrdinal("senderPicFolderPath")) ? null : reader.GetString("senderPicFolderPath")
										};

										var sender = new User
										(
												Convert.ToInt32(reader["sender_id"]),
												reader["sender_username"].ToString() ?? "Anonymous",
												senderDisplayPicture.Id == 0 ? null : senderDisplayPicture
										);

										var receiverDisplayPicture = new FileEntry
										{
											Id = reader.IsDBNull(reader.GetOrdinal("receiverPicId")) ? 0 : reader.GetInt32("receiverPicId"),
											FileName = reader.IsDBNull(reader.GetOrdinal("receiverPicFileName")) ? null : reader.GetString("receiverPicFileName"),
											Directory = reader.IsDBNull(reader.GetOrdinal("receiverPicFolderPath")) ? null : reader.GetString("receiverPicFolderPath")
										};

										var receiver = new User
										(
												Convert.ToInt32(reader["receiver_id"]),
												reader["receiver_username"].ToString() ?? "Anonymous",
												receiverDisplayPicture.Id == 0 ? null : receiverDisplayPicture
										);

										var message = new ChatMessage
										{
											Id = messageId,
											ChatId = (int)chatId,
											Sender = sender,
											Receiver = [receiver],
											Seen = reader.IsDBNull(reader.GetOrdinal("seen")) ? null : reader.GetString("seen"),
											Content = reader["content"].ToString(),
											Timestamp = Convert.ToDateTime(reader["timestamp"]),
											Reactions = new List<Reaction>(),
											EditDate = reader.IsDBNull(reader.GetOrdinal("edit_date")) ? null : (DateTime?)Convert.ToDateTime(reader["edit_date"]),
										};

										messageMap.Add(messageId, message);
									}

									// Check if reaction data is present and add to reactions list
									if (!reader.IsDBNull(reader.GetOrdinal("reaction_id")))
									{
										var reaction = new Reaction
										{
											Id = Convert.ToInt32(reader["reaction_id"]),
											User = new User(
												reader.IsDBNull(reader.GetOrdinal("reaction_user_id")) ? 0 : Convert.ToInt32(reader["reaction_user_id"]),
												reader.IsDBNull(reader.GetOrdinal("reaction_username")) ? "Anonymous" : reader.GetString("reaction_username"),
												reader.IsDBNull(reader.GetOrdinal("reaction_display_picture_file")) ? null : new FileEntry(reader.GetInt32("reaction_display_picture_file"))
											),
											MessageId = messageId,
											Timestamp = Convert.ToDateTime(reader["reaction_timestamp"]),
											Type = reader["type"].ToString()
										};
										if (messageMap[messageId].Reactions == null)
										{
											messageMap[messageId].Reactions = new List<Reaction>();
										}
										messageMap[messageId].Reactions!.Add(reaction);
									}
									// Check if file data is present and add to files list 
									if (!reader.IsDBNull(reader.GetOrdinal("file_id")))
									{
										var file = new FileEntry
										{
											Id = Convert.ToInt32(reader["file_id"]),
											FileName = reader["file_name"].ToString(),
											Directory = reader["folder_path"].ToString()
										};

										messageMap[messageId].Files.Add(file);
									}
								}

								messages = messageMap.Values.ToList();
							}

						}

					}
					catch (Exception ex)
					{
						_ = _log.Db("An error occurred while processing the POST request for message history. " + ex.Message, request.UserId, "CHAT");
						return StatusCode(500, "An error occurred while processing the request.");
					}
					finally
					{
						await conn.CloseAsync();
					}

					try
					{
						await conn.OpenAsync();

						string updateSql = @"
							UPDATE maxhanna.messages 
							SET seen = CASE 
									WHEN (SELECT ghost_read FROM user_settings WHERE user_id = @SenderId) = 1 THEN seen
									WHEN seen IS NULL THEN @SenderId
									WHEN seen NOT LIKE CONCAT('%', @SenderId, '%') THEN CONCAT(seen, ',', @SenderId)
									ELSE seen
							END
							WHERE chat_id = @ChatId 
							AND sender != @SenderId;

							UPDATE maxhanna.notifications 
							SET is_read = 1 
							WHERE user_id = @SenderId 
							AND chat_id = @ChatId;";

						MySqlCommand updateCmd = new MySqlCommand(updateSql, conn);
						updateCmd.Parameters.AddWithValue("@ChatId", (int)chatId);
						updateCmd.Parameters.AddWithValue("@SenderId", request.UserId);

						await updateCmd.ExecuteNonQueryAsync();
					}
					catch (Exception ex)
					{
						_ = _log.Db("An error occurred while updating message seen status." + ex.Message, request.UserId, "CHAT");
					}
					finally
					{
						await conn.CloseAsync();
					}
				}
			}
			if (messages.Count > 0)
			{
				// Fetch and attach poll votes for chat messages (component ids: messageText{messageId})
				try
				{
					var componentIds = messages.Select(m => "messageText" + m.Id).Distinct().ToList();
					if (componentIds.Count > 0)
					{
						string pollSql = @"
							SELECT 
								pv.id, pv.user_id, pv.component_id, pv.value, pv.timestamp,
								u.username,
								udpfu.folder_path AS display_picture_folder,
								udpfu.file_name AS display_picture_filename
							FROM poll_votes pv
							JOIN users u ON pv.user_id = u.id
							LEFT JOIN user_display_pictures udp ON udp.user_id = u.id
							LEFT JOIN file_uploads udpfu ON udp.file_id = udpfu.id
							WHERE pv.component_id IN ({0})
							ORDER BY pv.timestamp DESC;";
						var parameterPlaceholders = string.Join(",", componentIds.Select((_, i) => "@compId" + i));
						pollSql = string.Format(pollSql, parameterPlaceholders);

						using (var conn2 = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
						{
							await conn2.OpenAsync();
							using (var pollCmd = new MySqlCommand(pollSql, conn2))
							{
								for (int i = 0; i < componentIds.Count; i++)
								{
									pollCmd.Parameters.AddWithValue("@compId" + i, componentIds[i]);
								}

								using (var pollRdr = await pollCmd.ExecuteReaderAsync())
								{
									var pollData = new Dictionary<string, List<DataContracts.Social.PollVote>>();
									while (await pollRdr.ReadAsync())
									{
										var componentId = pollRdr.GetString("component_id");
										if (!pollData.ContainsKey(componentId)) pollData[componentId] = new List<DataContracts.Social.PollVote>();
										string? displayPicPath = null;
										if (!pollRdr.IsDBNull(pollRdr.GetOrdinal("display_picture_folder")) && !pollRdr.IsDBNull(pollRdr.GetOrdinal("display_picture_filename")))
										{
											displayPicPath = $"{pollRdr.GetString("display_picture_folder")}/{pollRdr.GetString("display_picture_filename")}";
										}
										pollData[componentId].Add(new DataContracts.Social.PollVote
										{
											Id = pollRdr.GetInt32("id"),
											UserId = pollRdr.GetInt32("user_id"),
											ComponentId = componentId,
											Value = pollRdr.GetString("value"),
											Timestamp = pollRdr.GetDateTime("timestamp"),
											Username = pollRdr.GetString("username"),
											DisplayPicture = displayPicPath
										});
									}

									// Build Poll objects and attach them directly to their ChatMessage.Polls
									foreach (var msg in messages)
									{
										try
										{
											// Chat messages are encrypted client-side using the chatId as the password.
											// Decrypt using chatId to recover any embedded poll markup.
											string content = _log.DecryptContent(msg.Content ?? string.Empty, (msg.ChatId).ToString());
											string question = ExtractPollQuestion(content);
											List<DataContracts.Social.PollOption> options = ExtractPollOptions(content);
											string compId = "messageText" + msg.Id;

											// Try to get any votes for this component id
											var votes = pollData.TryGetValue(compId, out var v) ? v : new List<DataContracts.Social.PollVote>();

											// If we have explicit poll markup, use it. Otherwise, if there are votes recorded, construct
											// poll options from distinct vote values so we can show aggregated results even for encrypted messages.
											bool hasExplicitPoll = !string.IsNullOrEmpty(question) && options.Any();
											bool hasVotes = votes != null && votes.Any();

											if (hasExplicitPoll || hasVotes)
											{
												var poll = new DataContracts.Social.Poll
												{
													ComponentId = compId,
													Question = hasExplicitPoll ? question : "Poll",
													Options = new List<DataContracts.Social.PollOption>(),
													UserVotes = votes ?? new List<DataContracts.Social.PollVote>(),
													TotalVotes = votes?.Count ?? 0,
													CreatedAt = msg.Timestamp
												};

												if (hasExplicitPoll)
												{
													// Use parsed options and then populate counts
													poll.Options = options;
												}
												else
												{
													// Build options from distinct vote values
													var grouped = (votes ?? Enumerable.Empty<DataContracts.Social.PollVote>()).GroupBy(x => x.Value).Select(g => new
													{
														Text = g.Key,
														Count = g.Count()
													}).ToList();
													int idCounter = 1;
													foreach (var g in grouped)
													{
														poll.Options.Add(new DataContracts.Social.PollOption
														{
															Id = idCounter.ToString(),
															Text = g.Text,
															VoteCount = g.Count,
															Percentage = poll.TotalVotes > 0 ? (int)Math.Round((double)g.Count / poll.TotalVotes * 100) : 0
														});
														idCounter++;
													}
												}

												// If we used explicit options, compute counts and percentages from votes
												if (hasExplicitPoll && poll.UserVotes != null)
												{
													var voteCounts = poll.UserVotes.GroupBy(v => v.Value).ToDictionary(g => g.Key, g => g.Count());
													foreach (var option in poll.Options)
													{
														int voteCount = voteCounts.FirstOrDefault(kvp => kvp.Key.Equals(option.Text, StringComparison.OrdinalIgnoreCase)).Value;
														option.VoteCount = voteCount;
														option.Percentage = poll.TotalVotes > 0 ? (int)Math.Round((double)voteCount / poll.TotalVotes * 100) : 0;
													}
												}

												// attach to the message
												msg.Polls = msg.Polls ?? new List<DataContracts.Social.Poll>();
												msg.Polls.Add(poll);
											}
										}
										catch (Exception ex)
										{
											_ = _log.Db($"Error processing message {msg.Id} for chat {chatId}: {ex.Message}\nStack Trace: {ex.StackTrace}", null, "CHAT", true);
											continue;
										}
									}
								}
							}
						}
					}
				}
				catch (Exception ex)
				{
					_ = _log.Db("Error fetching chat poll votes: " + ex.Message, null, "CHAT", true);
				}

				try
				{
					var safeMessages = messages ?? new List<ChatMessage>();
					int safePageNumber = pageNumber > 0 ? pageNumber : 1;
					int safePageSize = pageSize > 0 ? pageSize : 10;
					safePageNumber = safePageNumber > totalPages ? totalPages : safePageNumber;

					var response = new
					{
						Messages = safeMessages,
						CurrentPage = safePageNumber,
						PageSize = safePageSize,
						TotalPages = totalPages,
						TotalRecords = totalRecords
					};

					return Ok(response);
				}
				catch (Exception ex)
				{

					_ = _log.Db("Chat: Error getting chat history: " + ex.Message, request.UserId, "CHAT", true);
					return StatusCode(500, "An error occurred while processing your chat request.");
				}
			}
			else
			{
				return Ok(messages);
			}
		}


		[HttpPost("/Chat/SendMessage", Name = "SendMessage")]
		public async Task<IActionResult> SendMessage([FromBody] SendMessageRequest request)
		{
			//_ = _log.Db($"POST /Chat/SendMessage from user: {request.Sender?.Id} to chatId: {request.ChatId} with {request.Files?.Count ?? 0} # of files", request.Sender?.Id, "CHAT");

			MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
			try
			{
				conn.Open();
				bool isContained = false;

				// Convert receiver list to a comma-separated string
				string receiverList = request.ReceiverIds != null && request.ReceiverIds.Any()
						? string.Join(",", request.ReceiverIds)
						: string.Empty;
				long targetChatId = 0;
				// Check if the sender's ID is already in the receiver list
				if (!string.IsNullOrEmpty(receiverList) && receiverList.Split(',').Contains(request.SenderId.ToString()))
				{
					isContained = true;
				}

				if (!isContained)
				{
					receiverList = request.SenderId + (string.IsNullOrEmpty(receiverList) ? "" : "," + receiverList);
				}

				if (request.ChatId == null || request.ChatId == 0)
				{
					// Get the maximum chat_id from the messages table and increment it
					string maxChatIdSql = @"
                        SELECT chat_id 
                        FROM maxhanna.messages
                        WHERE receiver = @ReceiverId 
                        UNION ALL 
                        SELECT COALESCE(MAX(chat_id), 0) + 1 
                        FROM maxhanna.messages 
                        WHERE NOT EXISTS (SELECT 1 FROM maxhanna.messages WHERE receiver = @ReceiverId) 
                        LIMIT 1;";
					using (var idcmd = new MySqlCommand(maxChatIdSql, conn))
					{
						idcmd.Parameters.AddWithValue("@ReceiverId", receiverList);
						targetChatId = Convert.ToInt32(await idcmd.ExecuteScalarAsync());
					}
				}
				else
				{
					targetChatId = request.ChatId.Value;
				}
				// The newest message carries the room's current members, so a member
				// added without the older history still receives everything sent from
				// now on. Reading the first row instead could hand back a receiver list
				// captured before they joined.
				string receiverSql = @"
                        SELECT receiver 
                        FROM maxhanna.messages
                        WHERE chat_id = @ChatId  
                        ORDER BY id DESC
                        LIMIT 1;";
				using (var idcmd = new MySqlCommand(receiverSql, conn))
				{
					idcmd.Parameters.AddWithValue("@ChatId", targetChatId);
					string? tmpList = Convert.ToString(await idcmd.ExecuteScalarAsync());
					if (!string.IsNullOrEmpty(tmpList))
					{
						receiverList = tmpList;
					}
				}

				// Low-level chat moderation: a sender who is banned from this chat
				// room (by its chat moderators) can no longer post in it. This only
				// blocks messaging — the ban never leaks into other chats or global
				// privileges.
				if (targetChatId > 0 && await ModeratorController.IsChatUserBannedAsync(_config, (int)targetChatId, request.SenderId))
				{
					return StatusCode(403, "You are banned from this chat.");
				}

				// Creating a chatroom promotes everyone in it to chat_moderator for
				// that specific room (the low-level moderator role scoped to this
				// chat only). Idempotent — re-opening an identical receiver list
				// re-uses the existing chat and simply re-confirms the roles.
				bool isNewChat = request.ChatId == null || request.ChatId == 0;
				if (isNewChat && targetChatId > 0)
				{
					foreach (var idStr in receiverList.Split(','))
					{
						if (int.TryParse(idStr.Trim(), out int participantId) && participantId > 0)
						{
							string roleSql = @"INSERT INTO maxhanna.moderator_roles (user_id, role, target_type, target_id, assigned_by, assigned_at)
							VALUES (@UserId, 'chat_moderator', 'chat', @ChatId, @AssignedBy, UTC_TIMESTAMP())
							ON DUPLICATE KEY UPDATE assigned_by = @AssignedBy;";
							using var roleCmd = new MySqlCommand(roleSql, conn);
							roleCmd.Parameters.AddWithValue("@UserId", participantId);
							roleCmd.Parameters.AddWithValue("@ChatId", targetChatId);
							roleCmd.Parameters.AddWithValue("@AssignedBy", request.SenderId);
							await roleCmd.ExecuteNonQueryAsync();
						}
					}
				}

				string sql = "INSERT INTO maxhanna.messages (sender, receiver, chat_id, content, timestamp) VALUES (@Sender, @Receiver, @ChatId, @Content, UTC_TIMESTAMP())";

				MySqlCommand cmd = new MySqlCommand(sql, conn);
				cmd.Parameters.AddWithValue("@Sender", request.SenderId);
				cmd.Parameters.AddWithValue("@Receiver", receiverList);
				cmd.Parameters.AddWithValue("@ChatId", targetChatId);
				cmd.Parameters.AddWithValue("@Content", request.Content);

				int rowsAffected = await cmd.ExecuteNonQueryAsync();
				long insertedId = 0;

				if (rowsAffected > 0)
				{
					// Retrieve the last inserted ID
					insertedId = cmd.LastInsertedId;
					if (insertedId != 0 && request.Files != null && request.Files.Count > 0)
					{
						for (var x = 0; x < request.Files.Count; x++)
						{
							sql = "INSERT INTO maxhanna.message_files (message_id, file_id) VALUES (@messageId, @fileId)";

							MySqlCommand filecmd = new MySqlCommand(sql, conn);
							filecmd.Parameters.AddWithValue("@messageId", insertedId);
							filecmd.Parameters.AddWithValue("@fileId", request.Files[x].Id);
							await filecmd.ExecuteNonQueryAsync();
						}
					}
				}

				//delete any user_left_chat
				string ulcSql = "DELETE FROM maxhanna.user_left_chat WHERE chat_id = @ChatId;";
				MySqlCommand ulcCmd = new MySqlCommand(ulcSql, conn);
				ulcCmd.Parameters.AddWithValue("@ChatId", targetChatId);
				await ulcCmd.ExecuteNonQueryAsync();

				// Push a real-time notification to everyone with this chat open so
				// they refresh instantly instead of waiting for a poll. The payload
				// carries senderId so the client can skip the refresh on its own
				// message (the sender's post flow already refreshes the bubble).
				try
				{
					await _chatHub.Clients.Group(ChatHub.GroupName((int)targetChatId))
						.SendAsync("OnMessagePosted", new { chatId = (int)targetChatId, messageId = insertedId, senderId = request.SenderId });
				}
				catch { }

				return Ok(targetChatId);
			}
			catch (Exception ex)
			{
				_ = _log.Db("An error occurred while processing the POST request for sending a message. " + ex.Message, request.SenderId, "CHAT");
				return StatusCode(500, "An error occurred while processing the request.");
			}
			finally
			{
				conn.Close();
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


		[HttpPost("/Chat/Edit", Name = "EditChatMessage")]
		public async Task<IActionResult> EditChatMessage([FromBody] EditChatRequest request)
		{
			MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
			try
			{
				conn.Open();
				string sql = "UPDATE maxhanna.messages SET content = @Content, edit_date = UTC_TIMESTAMP() WHERE id = @MessageId AND sender = @UserId LIMIT 1;";

				MySqlCommand cmd = new MySqlCommand(sql, conn);
				cmd.Parameters.AddWithValue("@UserId", request.UserId ?? 0);
				cmd.Parameters.AddWithValue("@Content", request.Content);
				cmd.Parameters.AddWithValue("@MessageId", request.MessageId);

				int rowsAffected = await cmd.ExecuteNonQueryAsync();

				// Push an edit notification so open chat windows refresh the bubble.
				try
				{
					int? editChatId = null;
					string chatIdSql = "SELECT chat_id FROM maxhanna.messages WHERE id = @MessageId LIMIT 1;";
					using (var chatIdCmd = new MySqlCommand(chatIdSql, conn))
					{
						chatIdCmd.Parameters.AddWithValue("@MessageId", request.MessageId);
						var v = await chatIdCmd.ExecuteScalarAsync();
						if (v != null && int.TryParse(v.ToString(), out var cid)) editChatId = cid;
					}
					if (editChatId.HasValue)
					{
						// Payload carries senderId so the editor's own client can skip
						// the refresh (their edit UI already applies the change).
						await _chatHub.Clients.Group(ChatHub.GroupName(editChatId.Value))
							.SendAsync("OnMessageEdited", new { chatId = editChatId.Value, messageId = request.MessageId, senderId = request.UserId ?? 0 });
					}
				}
				catch { }

				return Ok(rowsAffected);
			}
			catch (Exception ex)
			{
				_ = _log.Db("An error occurred while EditChatMessage. " + ex.Message, request.UserId, "CHAT", true);
				return StatusCode(500, "An error occurred while EditChatMessage.");
			}
			finally
			{
				conn.Close();
			}
		}

		[HttpPost("/Chat/LeaveChat", Name = "LeaveChat")]
		public async Task<IActionResult> LeaveChat([FromBody] LeaveChatRequest request)
		{
			//_ = _log.Db($"POST /Chat/SendMessage from user: {request.Sender?.Id} to chatId: {request.ChatId} with {request.Files?.Count ?? 0} # of files", request.Sender?.Id, "CHAT");

			MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
			try
			{
				conn.Open();


				string sql = "INSERT INTO maxhanna.user_left_chat (user_id, chat_id, timestamp) VALUES (@UserId, @ChatId, UTC_TIMESTAMP())";

				MySqlCommand cmd = new MySqlCommand(sql, conn);
				cmd.Parameters.AddWithValue("@UserId", request.UserId);
				cmd.Parameters.AddWithValue("@ChatId", request.ChatId);

				int rowsAffected = await cmd.ExecuteNonQueryAsync();

				return Ok(rowsAffected);
			}
			catch (Exception ex)
			{
				_ = _log.Db("An error occurred while processing the POST request for LeaveChat. " + ex.Message, request.UserId, "CHAT");
				return StatusCode(500, "An error occurred while processing the request.");
			}
			finally
			{
				conn.Close();
			}
		}
		[HttpPost("/Chat/MakePublic", Name = "MakeChatPublic")]
		public async Task<IActionResult> MakeChatPublic([FromBody] MakeChatPublicRequest request, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
		{
			if (request == null || request.ChatId <= 0 || request.UserId <= 0)
				return BadRequest("Invalid request.");

			if (!await _log.ValidateUserLoggedIn(request.UserId, encryptedUserIdHeader))
				return StatusCode(500, "Access Denied.");

			// Only global moderators (or the owner) can make a chat public.
			if (request.UserId != 1 && !await IsGlobalModeratorAsync(request.UserId))
				return Unauthorized("Only moderators can make chats public.");

			// A user banned from this chat cannot manage it (making it public
			// would promote members to chat moderators and change the room).
			if (await ModeratorController.IsChatUserBannedAsync(_config, request.ChatId, request.UserId))
				return StatusCode(403, "You are banned from this chat.");

			MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
			try
			{
				await conn.OpenAsync();

				string name = string.IsNullOrWhiteSpace(request.Name) ? "Public Chat #" + request.ChatId : request.Name.Trim();

				string upsertSql = @"INSERT INTO maxhanna.chat_rooms (chat_id, name, is_public, created_by, created_at)
					VALUES (@ChatId, @Name, 1, @UserId, UTC_TIMESTAMP())
					ON DUPLICATE KEY UPDATE name = @Name, is_public = 1;";
				using (var upsertCmd = new MySqlCommand(upsertSql, conn))
				{
					upsertCmd.Parameters.AddWithValue("@ChatId", request.ChatId);
					upsertCmd.Parameters.AddWithValue("@Name", name);
					upsertCmd.Parameters.AddWithValue("@UserId", request.UserId);
					await upsertCmd.ExecuteNonQueryAsync();
				}

				// Promote everyone currently in the chat to chat_moderator for this chat.
				// Membership is inferred from the receiver lists in messages.
				var memberIds = new HashSet<int>();
				string memberSql = @"SELECT DISTINCT receiver FROM maxhanna.messages WHERE chat_id = @ChatId;";
				using (var memCmd = new MySqlCommand(memberSql, conn))
				{
					memCmd.Parameters.AddWithValue("@ChatId", request.ChatId);
					using var reader = await memCmd.ExecuteReaderAsync();
					while (await reader.ReadAsync())
					{
						string receiver = reader.IsDBNull(0) ? "" : reader.GetString(0);
						foreach (var idStr in receiver.Split(','))
							if (int.TryParse(idStr.Trim(), out int id) && id > 0)
								memberIds.Add(id);
					}
				}

				foreach (var memberId in memberIds)
				{
					string roleSql = @"INSERT INTO maxhanna.moderator_roles (user_id, role, target_type, target_id, assigned_by, assigned_at)
						VALUES (@UserId, 'chat_moderator', 'chat', @ChatId, @AssignedBy, UTC_TIMESTAMP())
						ON DUPLICATE KEY UPDATE assigned_by = @AssignedBy;";
					using var roleCmd = new MySqlCommand(roleSql, conn);
					roleCmd.Parameters.AddWithValue("@UserId", memberId);
					roleCmd.Parameters.AddWithValue("@ChatId", request.ChatId);
					roleCmd.Parameters.AddWithValue("@AssignedBy", request.UserId);
					await roleCmd.ExecuteNonQueryAsync();
				}

				// Remembered for everyone who joins this public room later: shared by
				// default, or withheld so a joiner starts at the moment they arrive.
				bool shareHistory = request.ShareHistory ?? true;
				await SetChatHistorySharingAsync(conn, request.ChatId, 0, shareHistory);

				await AppendChatToSitemapAsync(request.ChatId);
				_ = _log.Db($"Moderator {request.UserId} made chat #{request.ChatId} public (\"{name}\") with {memberIds.Count} members promoted to chat moderators, history {(shareHistory ? "shared" : "withheld")}.", request.UserId, "MODERATOR", true);

				return Ok(new { message = "Chat is now public.", name, memberCount = memberIds.Count, shareHistory });
			}
			catch (Exception ex)
			{
				_ = _log.Db("An error occurred in MakeChatPublic: " + ex.Message, request.UserId, "CHAT", true);
				return StatusCode(500, "Failed to make chat public.");
			}
			finally { conn.Close(); }
		}

		[HttpPost("/Chat/SearchPublic", Name = "SearchPublicChats")]
		public async Task<IActionResult> SearchPublicChats([FromBody] SearchPublicChatsRequest request)
		{
			MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
			try
			{
				await conn.OpenAsync();
				string search = string.IsNullOrWhiteSpace(request?.Search) ? "" : request.Search.Trim();
				string sql = @"
					SELECT cr.chat_id, cr.name, cr.description, cr.icon, cr.created_by, cr.created_at
					FROM maxhanna.chat_rooms cr
					WHERE cr.is_public = 1";
				if (!string.IsNullOrEmpty(search))
					sql += " AND cr.name LIKE @Search";
				sql += " ORDER BY cr.created_at DESC LIMIT 50;";

				using var cmd = new MySqlCommand(sql, conn);
				if (!string.IsNullOrEmpty(search))
					cmd.Parameters.AddWithValue("@Search", "%" + search + "%");

				using var reader = await cmd.ExecuteReaderAsync();
				var results = new List<PublicChatInfo>();
				while (await reader.ReadAsync())
				{
					results.Add(new PublicChatInfo
					{
						ChatId = reader.GetInt32("chat_id"),
						Name = reader.GetString("name"),
						Description = reader.IsDBNull(reader.GetOrdinal("description")) ? "" : reader.GetString("description"),
						Icon = reader.IsDBNull(reader.GetOrdinal("icon")) ? "" : reader.GetString("icon"),
						CreatedAt = reader.IsDBNull(reader.GetOrdinal("created_at")) ? null : reader.GetDateTime("created_at")
					});
				}
				// Close the reader BEFORE running per-chat count queries — issuing
				// a new command on the same connection while a reader is open
				// throws MySqlConnector "connection already in use", which the
				// count helper swallowed and returned 0 for every chat.
				await reader.CloseAsync();
				foreach (var info in results)
				{
					info.MemberCount = await CountChatMembersAsync(conn, info.ChatId);
				}
				return Ok(results);
			}
			catch (Exception ex)
			{
				_ = _log.Db("An error occurred in SearchPublicChats: " + ex.Message, request?.UserId ?? 0, "CHAT", true);
				return StatusCode(500, "Failed to search public chats.");
			}
			finally { conn.Close(); }
		}

		[HttpPost("/Chat/JoinPublic", Name = "JoinPublicChat")]
		public async Task<IActionResult> JoinPublicChat([FromBody] JoinPublicChatRequest request)
		{
			if (request == null || request.ChatId <= 0 || request.UserId <= 0)
				return BadRequest("Invalid request.");

			MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
			try
			{
				await conn.OpenAsync();

				// Verify the chat is public.
				string checkSql = "SELECT COUNT(*) FROM maxhanna.chat_rooms WHERE chat_id = @ChatId AND is_public = 1;";
				using (var checkCmd = new MySqlCommand(checkSql, conn))
				{
					checkCmd.Parameters.AddWithValue("@ChatId", request.ChatId);
					if (Convert.ToInt32(await checkCmd.ExecuteScalarAsync()) == 0)
						return NotFound("Chat is not public.");
				}

				// Remove the user from the left-chat table (in case they left before) and add them
				// to every message receiver list so membership is visible everywhere.
				string unleftSql = "DELETE FROM maxhanna.user_left_chat WHERE chat_id = @ChatId AND user_id = @UserId;";
				using (var unleftCmd = new MySqlCommand(unleftSql, conn))
				{
					unleftCmd.Parameters.AddWithValue("@ChatId", request.ChatId);
					unleftCmd.Parameters.AddWithValue("@UserId", request.UserId);
					await unleftCmd.ExecuteNonQueryAsync();
				}

				// The room's own choice decides what a joiner may read: a room published
				// without its history keeps the older messages for the members who were
				// there, and the joiner starts reading from the moment they join.
				bool shareHistory = await ChatSharesHistoryWithJoinerAsync(conn, request.ChatId);
				string updateSql = shareHistory
					? @"UPDATE maxhanna.messages
					SET receiver = CONCAT(receiver, ',', @UserId)
					WHERE chat_id = @ChatId AND NOT FIND_IN_SET(@UserId, receiver);"
					: @"UPDATE maxhanna.messages
					SET receiver = CONCAT(receiver, ',', @UserId)
					WHERE chat_id = @ChatId AND NOT FIND_IN_SET(@UserId, receiver)
					ORDER BY id DESC LIMIT 1;";
				using (var updCmd = new MySqlCommand(updateSql, conn))
				{
					updCmd.Parameters.AddWithValue("@ChatId", request.ChatId);
					updCmd.Parameters.AddWithValue("@UserId", request.UserId);
					int updated = await updCmd.ExecuteNonQueryAsync();
					await SetChatHistorySharingAsync(conn, request.ChatId, request.UserId, shareHistory);
					_ = _log.Db($"User {request.UserId} joined public chat #{request.ChatId} ({updated} message(s) updated, history {(shareHistory ? "shared" : "withheld")}).", request.UserId, "CHAT", true);
				}

				// Also join any existing group chat membership stored per-receiver list.
				return Ok(new { message = "Joined chat." });
			}
			catch (Exception ex)
			{
				_ = _log.Db("An error occurred in JoinPublicChat: " + ex.Message, request.UserId, "CHAT", true);
				return StatusCode(500, "Failed to join chat.");
			}
			finally { conn.Close(); }
		}

		[HttpPost("/Chat/AddChatMembers", Name = "AddChatMembers")]
		public async Task<IActionResult> AddChatMembers([FromBody] AddChatMembersRequest request)
		{
			if (request == null || request.ChatId <= 0 || request.UserIds == null || request.UserIds.Count == 0)
				return BadRequest("Invalid request.");

			MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
			try
			{
				await conn.OpenAsync();

				// Public rooms can be extended by anyone who can already see them;
				// private chats only by a member, who is choosing to share the
				// conversation they took part in with someone new.
				string checkSql = @"SELECT
						(SELECT COUNT(*) FROM maxhanna.chat_rooms WHERE chat_id = @ChatId AND is_public = 1) +
						(SELECT COUNT(*) FROM maxhanna.messages WHERE chat_id = @ChatId AND FIND_IN_SET(@UserId, receiver) > 0);";
				using (var checkCmd = new MySqlCommand(checkSql, conn))
				{
					checkCmd.Parameters.AddWithValue("@ChatId", request.ChatId);
					checkCmd.Parameters.AddWithValue("@UserId", request.UserId);
					if (Convert.ToInt32(await checkCmd.ExecuteScalarAsync()) == 0)
						return NotFound("Chat is not public and you are not a member.");
				}

				// Sharing is the default and the historic behaviour: the new member is
				// written into every message, so the whole conversation is theirs.
				// Without sharing they go into the newest message only — enough to be a
				// member and to receive everything from now on — and a history cut-off
				// hides what was said before they arrived.
				bool shareHistory = request.ShareHistory ?? true;

				int added = 0;
				foreach (int userId in request.UserIds.Distinct())
				{
					if (userId <= 0) continue;
					// Remove from left-chat so they show as a member again.
					string unleftSql = "DELETE FROM maxhanna.user_left_chat WHERE chat_id = @ChatId AND user_id = @UserId;";
					using (var unleftCmd = new MySqlCommand(unleftSql, conn))
					{
						unleftCmd.Parameters.AddWithValue("@ChatId", request.ChatId);
						unleftCmd.Parameters.AddWithValue("@UserId", userId);
						await unleftCmd.ExecuteNonQueryAsync();
					}

					string updateSql = shareHistory
						? @"UPDATE maxhanna.messages
						SET receiver = CONCAT(receiver, ',', @UserId)
						WHERE chat_id = @ChatId AND NOT FIND_IN_SET(@UserId, receiver);"
						: @"UPDATE maxhanna.messages
						SET receiver = CONCAT(receiver, ',', @UserId)
						WHERE chat_id = @ChatId AND NOT FIND_IN_SET(@UserId, receiver)
						ORDER BY id DESC LIMIT 1;";
					using (var updCmd = new MySqlCommand(updateSql, conn))
					{
						updCmd.Parameters.AddWithValue("@ChatId", request.ChatId);
						updCmd.Parameters.AddWithValue("@UserId", userId);
						added += await updCmd.ExecuteNonQueryAsync();
					}

					// Records the cut-off (or clears it when the history is shared).
					await SetChatHistorySharingAsync(conn, request.ChatId, userId, shareHistory);
				}
				_ = _log.Db($"{request.UserIds.Count} member(s) added to chat #{request.ChatId}.", request.UserId, "CHAT", true);
				return Ok(new { added = added });
			}
			catch (Exception ex)
			{
				_ = _log.Db("An error occurred in AddChatMembers: " + ex.Message, request.UserId, "CHAT", true);
				return StatusCode(500, "Failed to add chat members.");
			}
			finally { conn.Close(); }
		}

		[HttpPost("/Chat/GetChatRoom", Name = "GetChatRoom")]
		public async Task<IActionResult> GetChatRoom([FromBody] GetChatRoomRequest request)
		{
			if (request == null || request.ChatId <= 0)
				return BadRequest("Invalid request.");
			MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
			try
			{
				await conn.OpenAsync();
				string sql = "SELECT name, description, icon, is_public, created_by FROM maxhanna.chat_rooms WHERE chat_id = @ChatId LIMIT 1;";
				using var cmd = new MySqlCommand(sql, conn);
				cmd.Parameters.AddWithValue("@ChatId", request.ChatId);
				using var reader = await cmd.ExecuteReaderAsync();
				if (await reader.ReadAsync())
				{
					return Ok(new PublicChatInfo
					{
						ChatId = request.ChatId,
						Name = reader.IsDBNull(0) ? "" : reader.GetString(0),
						Description = reader.IsDBNull(1) ? "" : reader.GetString(1),
						Icon = reader.IsDBNull(2) ? "" : reader.GetString(2),
						IsPublic = reader.IsDBNull(3) ? false : reader.GetBoolean(3),
						CreatedBy = reader.IsDBNull(4) ? null : reader.GetInt32(4)
					});
				}
				return Ok(new PublicChatInfo { ChatId = request.ChatId, Name = "", IsPublic = false });
			}
			catch (Exception ex)
			{
				_ = _log.Db("An error occurred in GetChatRoom: " + ex.Message, request.ChatId, "CHAT", true);
				return StatusCode(500, "Failed to get chat room.");
			}
			finally { conn.Close(); }
		}

		[HttpPost("/Chat/UpdateRoomInfo", Name = "UpdateChatRoomInfo")]
		public async Task<IActionResult> UpdateChatRoomInfo([FromBody] UpdateChatRoomInfoRequest request, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
		{
			if (request == null || request.ChatId <= 0 || request.UserId <= 0)
				return BadRequest("Invalid request.");

			if (!await _log.ValidateUserLoggedIn(request.UserId, encryptedUserIdHeader))
				return StatusCode(500, "Access Denied.");

			MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
			try
			{
				await conn.OpenAsync();

				string existsSql = "SELECT COUNT(*) FROM maxhanna.chat_rooms WHERE chat_id = @ChatId;";
				using (var existsCmd = new MySqlCommand(existsSql, conn))
				{
					existsCmd.Parameters.AddWithValue("@ChatId", request.ChatId);
					if (Convert.ToInt32(await existsCmd.ExecuteScalarAsync()) == 0)
						return NotFound("This chat has no community board yet.");
				}

				// Only the room owner, a global moderator, or a chat moderator for THIS room can edit its info.
				string ownerSql = "SELECT created_by FROM maxhanna.chat_rooms WHERE chat_id = @ChatId LIMIT 1;";
				int? ownerId = null;
				using (var ownerCmd = new MySqlCommand(ownerSql, conn))
				{
					ownerCmd.Parameters.AddWithValue("@ChatId", request.ChatId);
					using var ownerReader = await ownerCmd.ExecuteReaderAsync();
					if (await ownerReader.ReadAsync())
						ownerId = ownerReader.IsDBNull(0) ? null : ownerReader.GetInt32(0);
				}

				bool isOwner = ownerId.HasValue && ownerId.Value == request.UserId;
				bool isGlobalMod = await IsGlobalModeratorAsync(request.UserId);
				bool isChatMod = await ModeratorController.IsChatModeratorAsync(_config, request.UserId, request.ChatId);
				if (!isOwner && !isGlobalMod && !isChatMod)
					return Unauthorized("Only moderators of this chat can edit its info.");

				if (await ModeratorController.IsChatUserBannedAsync(_config, request.ChatId, request.UserId))
					return StatusCode(403, "You are banned from this chat.");

				string name = string.IsNullOrWhiteSpace(request.Name) ? "Public Chat #" + request.ChatId : request.Name.Trim();
				string description = request.Description?.Trim() ?? "";
				string icon = request.Icon?.Trim() ?? "";

				string updateSql = "UPDATE maxhanna.chat_rooms SET name = @Name, description = @Description, icon = @Icon WHERE chat_id = @ChatId;";
				using (var updateCmd = new MySqlCommand(updateSql, conn))
				{
					updateCmd.Parameters.AddWithValue("@ChatId", request.ChatId);
					updateCmd.Parameters.AddWithValue("@Name", name);
					updateCmd.Parameters.AddWithValue("@Description", string.IsNullOrEmpty(description) ? (object)DBNull.Value : description);
					updateCmd.Parameters.AddWithValue("@Icon", string.IsNullOrEmpty(icon) ? (object)DBNull.Value : icon);
					await updateCmd.ExecuteNonQueryAsync();
				}

				_ = _log.Db($"Moderator {request.UserId} updated room info for chat #{request.ChatId} (name=\"{name}\").", request.UserId, "MODERATOR", true);
				return Ok(new { message = "Chat room info updated.", name, description });
			}
			catch (Exception ex)
			{
				_ = _log.Db("An error occurred in UpdateChatRoomInfo: " + ex.Message, request.UserId, "CHAT", true);
				return StatusCode(500, "Failed to update chat room info.");
			}
			finally { conn.Close(); }
		}

		[HttpPost("/Chat/EditFiles", Name = "EditChatFiles")]
		public async Task<IActionResult> EditChatFiles([FromBody] EditChatFilesRequest request)
		{
			MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
			try
			{
				await conn.OpenAsync();
				string delSql = "DELETE FROM maxhanna.message_files WHERE message_id = @MessageId";
				using (var delCmd = new MySqlCommand(delSql, conn))
				{
					delCmd.Parameters.AddWithValue("@MessageId", request.MessageId);
					await delCmd.ExecuteNonQueryAsync();
				}
				if (request.Files != null && request.Files.Count > 0)
				{
					foreach (var f in request.Files)
					{
						string insSql = "INSERT INTO maxhanna.message_files (message_id, file_id) VALUES (@MessageId, @FileId)";
						using (var insCmd = new MySqlCommand(insSql, conn))
						{
							insCmd.Parameters.AddWithValue("@MessageId", request.MessageId);
							insCmd.Parameters.AddWithValue("@FileId", f.Id);
							await insCmd.ExecuteNonQueryAsync();
						}
					}
				}
				return Ok("Message files updated");
			}
			catch (Exception ex)
			{
				_ = _log.Db("An error occurred while processing EditChatFiles request. " + ex.Message, request.UserId, "CHAT", true);
				return StatusCode(500, "An error occurred while processing the request.");
			}
			finally { conn.Close(); }
		}

		private static int? GetInt32Nullable(IDataRecord r, string name)
		{
			int i = r.GetOrdinal(name);
			if (r.IsDBNull(i)) return null;
			var v = r.GetValue(i); // could be string, long, decimal, etc.
			try { return Convert.ToInt32(v); } catch { return null; }
		}

		private static int GetInt32OrDefault(IDataRecord r, string name, int def = 0)
		{
			int i = r.GetOrdinal(name);
			if (r.IsDBNull(i)) return def;
			var v = r.GetValue(i);
			try { return Convert.ToInt32(v); } catch { return def; }
		}

		private static bool IsDbNull(IDataRecord r, string name) =>
			r.IsDBNull(r.GetOrdinal(name));

		private async Task<bool> IsGlobalModeratorAsync(int userId)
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
				return Convert.ToInt32(await cmd.ExecuteScalarAsync()) > 0;
			}
			catch { return false; }
		}
  
		private async Task<int> CountChatMembersAsync(MySqlConnection conn, int chatId)
		{
			// Membership is inferred from the receiver lists on messages; count distinct member ids.
			string sql = @"
    SELECT COUNT(DISTINCT CAST(TRIM(SUBSTRING_INDEX(SUBSTRING_INDEX(m.receiver, ',', n.n), ',', -1)) AS UNSIGNED)) AS member_count
    FROM maxhanna.messages m
    JOIN (SELECT 1 n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5
          UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9 UNION ALL SELECT 10
          UNION ALL SELECT 11 UNION ALL SELECT 12 UNION ALL SELECT 13 UNION ALL SELECT 14 UNION ALL SELECT 15
          UNION ALL SELECT 16 UNION ALL SELECT 17 UNION ALL SELECT 18 UNION ALL SELECT 19 UNION ALL SELECT 20
          UNION ALL SELECT 21 UNION ALL SELECT 22 UNION ALL SELECT 23 UNION ALL SELECT 24 UNION ALL SELECT 25
          UNION ALL SELECT 26 UNION ALL SELECT 27 UNION ALL SELECT 28 UNION ALL SELECT 29 UNION ALL SELECT 30
          UNION ALL SELECT 31 UNION ALL SELECT 32 UNION ALL SELECT 33 UNION ALL SELECT 34 UNION ALL SELECT 35
          UNION ALL SELECT 36 UNION ALL SELECT 37 UNION ALL SELECT 38 UNION ALL SELECT 39 UNION ALL SELECT 40) n
    WHERE m.chat_id = @ChatId
      AND n.n <= 1 + (LENGTH(m.receiver) - LENGTH(REPLACE(m.receiver, ',', '')))
      AND CAST(TRIM(SUBSTRING_INDEX(SUBSTRING_INDEX(m.receiver, ',', n.n), ',', -1)) AS UNSIGNED) > 0;";
			try
			{
				using var cmd = new MySqlCommand(sql, conn);
				cmd.Parameters.AddWithValue("@ChatId", chatId);
				var result = await cmd.ExecuteScalarAsync();
				return result == null || result == DBNull.Value ? 0 : Convert.ToInt32(result);
			}
			catch
			{
				return 0;
			}
		}

		private async Task AppendChatToSitemapAsync(int chatId)
		{
			string chatUrl = $"https://bughosted.com/Chat/{chatId}";
			string lastMod = DateTime.UtcNow.ToString("yyyy-MM-dd");
			XNamespace ns = SitemapService.Ns;

			XElement newUrlElement = new XElement(ns + "url",
				new XElement(ns + "loc", chatUrl),
				new XElement(ns + "lastmod", lastMod),
				new XElement(ns + "changefreq", "daily"),
				new XElement(ns + "priority", "0.8")
			);

			await _sitemap.UpsertAsync(SitemapCategory.Chats, newUrlElement);
		} 

		/// <summary>Records (or clears) a member's history cut-off.</summary>
		private static async Task SetChatHistorySharingAsync(MySqlConnection conn, long chatId, int userId, bool shareHistory)
		{
 			const string sql = @"INSERT INTO maxhanna.chat_history_sharing (chat_id, user_id, share_history, history_from)
				VALUES (@ChatId, @UserId, @ShareHistory, @HistoryFrom)
				ON DUPLICATE KEY UPDATE share_history = @ShareHistory, history_from = @HistoryFrom;";
			using var cmd = new MySqlCommand(sql, conn);
			cmd.Parameters.AddWithValue("@ChatId", chatId);
			cmd.Parameters.AddWithValue("@UserId", userId);
			cmd.Parameters.AddWithValue("@ShareHistory", shareHistory ? 1 : 0);
			cmd.Parameters.AddWithValue("@HistoryFrom", shareHistory ? DBNull.Value : (object)DateTime.UtcNow);
			await cmd.ExecuteNonQueryAsync();
		}

		/// <summary>The earliest message a member may read, or null for the whole chat.</summary>
		private static async Task<DateTime?> ChatHistoryFromAsync(MySqlConnection conn, long chatId, int userId)
		{
			try
			{
				const string sql = "SELECT history_from FROM maxhanna.chat_history_sharing WHERE chat_id = @ChatId AND user_id = @UserId LIMIT 1;";
				using var cmd = new MySqlCommand(sql, conn);
				cmd.Parameters.AddWithValue("@ChatId", chatId);
				cmd.Parameters.AddWithValue("@UserId", userId);
				var value = await cmd.ExecuteScalarAsync();
				return value == null || value == DBNull.Value ? null : Convert.ToDateTime(value);
			}
			catch
			{
				// No sharing table yet: nothing was ever withheld from this chat.
				return null;
			}
		}

		/// <summary>Whether a public room shares its history with people who join it.</summary>
		private static async Task<bool> ChatSharesHistoryWithJoinerAsync(MySqlConnection conn, long chatId)
		{
			try
			{
 				const string sql = "SELECT share_history FROM maxhanna.chat_history_sharing WHERE chat_id = @ChatId AND user_id = 0 LIMIT 1;";
				using var cmd = new MySqlCommand(sql, conn);
				cmd.Parameters.AddWithValue("@ChatId", chatId);
				var value = await cmd.ExecuteScalarAsync();
				return value == null || value == DBNull.Value || Convert.ToInt32(value) != 0;
			}
			catch
			{
				// Without a stored choice the room behaves as it always has: shared.
				return true;
			}
		}

	}
}

public class SendMessageRequest
{
	public int SenderId { get; set; }
	public int[]? ReceiverIds { get; set; }
	public int? ChatId { get; set; }
	public string? Content { get; set; }
	public List<FileEntry>? Files { get; set; }
}
public class Notification
{
	public int ChatId { get; set; }
	public int Count { get; set; }
}
public class LeaveChatRequest
{
	public int ChatId { get; set; }
	public int UserId { get; set; }
}
public class EditChatRequest
{
	public int? UserId { get; set; }
	public int MessageId { get; set; }
	public string? Content { get; set; }
}

public class EditChatFilesRequest
{
	public int? UserId { get; set; }
	public int MessageId { get; set; }
	public List<FileEntry>? Files { get; set; }
}
public class MakeChatPublicRequest
{
	public int ChatId { get; set; }
	public string? Name { get; set; }
	public int UserId { get; set; }
	/// <summary>Whether people who join later may read what was said before.</summary>
	public bool? ShareHistory { get; set; }
}
public class SearchPublicChatsRequest
{
	public string? Search { get; set; }
	public int UserId { get; set; }
}
public class JoinPublicChatRequest
{
	public int ChatId { get; set; }
	public int UserId { get; set; }
}
public class AddChatMembersRequest
{
	public int ChatId { get; set; }
	public int UserId { get; set; }
	public List<int>? UserIds { get; set; }
	/// <summary>
	/// True (the default) shares the conversation so far with the new members.
	/// False keeps it private to the people already in it: the new members only
	/// see messages sent from the moment they were added.
	/// </summary>
	public bool? ShareHistory { get; set; }
}
public class GetChatRoomRequest
{
	public int ChatId { get; set; }
}
public class PublicChatInfo
{
	public int ChatId { get; set; }
	public string Name { get; set; } = "";
	public string Description { get; set; } = "";
	public string Icon { get; set; } = "";
	public bool IsPublic { get; set; }
	public int MemberCount { get; set; }
	public int? CreatedBy { get; set; }
	public DateTime? CreatedAt { get; set; }
}
public class UpdateChatRoomInfoRequest
{
	public int ChatId { get; set; }
	public int UserId { get; set; }
	public string Name { get; set; } = "";
	public string Description { get; set; } = "";
	public string Icon { get; set; } = "";
}
