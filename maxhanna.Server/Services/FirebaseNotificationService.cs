using FirebaseAdmin.Messaging;
using maxhanna.Server.Controllers.DataContracts.Notification;
using MySqlConnector;

namespace maxhanna.Server.Services
{
	public class FirebaseNotificationService
	{
		private readonly Log _log;
		private readonly IConfiguration _config;

		/// <summary>The site every push links into.</summary>
		public const string SiteUrl = "https://bughosted.com";

		/// <summary>
		/// The page a notification is about: a chat notification opens that chat, a
		/// story one opens that story, a file one opens the file and a profile one
		/// opens the profile. Only a notification with no target falls back to the
		/// notifications list.
		/// </summary>
		public static string NotificationLink(int? chatId = null, int? storyId = null, int? fileId = null, int? userProfileId = null)
		{
			if (chatId is int chat && chat > 0) return $"{SiteUrl}/Chat/{chat}";
			if (storyId is int story && story > 0) return $"{SiteUrl}/Social/{story}";
			if (fileId is int file && file > 0) return $"{SiteUrl}/File/{file}";
			if (userProfileId is int profile && profile > 0) return $"{SiteUrl}/User/{profile}";
			return $"{SiteUrl}/Notifications";
		}

		public FirebaseNotificationService(Log log, IConfiguration config)
		{
			_log = log;
			_config = config;
		}

		public async Task SendFirebaseNotifications(NotificationRequest request)
		{
			string username = "Anonymous";
			using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
			{
				await conn.OpenAsync();
				string followersSql = @"SELECT username FROM users WHERE id = @senderId LIMIT 1;";
				using (var cmd = new MySqlCommand(followersSql, conn))
				{
					cmd.Parameters.AddWithValue("@senderId", request.FromUserId);
					using (var reader = await cmd.ExecuteReaderAsync())
					{
						while (await reader.ReadAsync())
						{
							username = reader.GetString("username");
						}
					}
				}
			}

			var tmpMessage = request.Message ?? $"Notification from {username} at Bughosted.com";
			tmpMessage = tmpMessage.Replace(request.FromUserId.ToString(), username);
			var usersWithoutAnon = request.ToUserIds.Where(x => x != 0).ToList();
			// Every push opens the page it is about, and data.url follows the same link.
			string link = NotificationLink(request.ChatId, request.StoryId, request.FileId, request.UserProfileId);

			foreach (int tmpUserId in usersWithoutAnon)
			{
				if (tmpUserId == request.FromUserId || tmpUserId == 29 || tmpUserId == 0 || !await CanUserNotifyAsync(request.FromUserId, tmpUserId)) continue;

				try
				{
					var message = new Message()
					{
						Notification = new FirebaseAdmin.Messaging.Notification()
						{
							Title = $"Bughosted.com",
							Body = tmpMessage,
							ImageUrl = "https://www.bughosted.com/assets/logo.jpg"
						},
						Data = new Dictionary<string, string>
						{
							{ "url", link }
						},
						// The web SDK only opens a tab on notification click when the push
						// carries fcmOptions.link; data.url alone is never acted on.
						Webpush = new WebpushConfig
						{
							FcmOptions = new WebpushFcmOptions { Link = link }
						},
						Topic = "notification" + tmpUserId
					};

					await FirebaseMessaging.DefaultInstance.SendAsync(message);
				}
				catch (Exception ex)
				{
					_ = _log.Db("An error occurred while sending Firebase notifications. " + ex.Message, null, "NOTIFICATION", true);
				}
			}
		}

		/// <param name="link">The page this push is about; the notifications list when omitted.</param>
		public async Task SendFirebaseNotification(int userId, string passedMessage, string? link = null)
		{
			var tmpMessage = passedMessage ?? "Notification from Bughosted.com";
			string target = string.IsNullOrWhiteSpace(link) ? NotificationLink() : link;
			try
			{
				var message = new Message()
				{
					Notification = new FirebaseAdmin.Messaging.Notification()
					{
						Title = $"Bughosted.com",
						Body = tmpMessage,
						ImageUrl = "https://www.bughosted.com/assets/logo.jpg"
					},
					Data = new Dictionary<string, string>
						{
								{ "url", target }
						},
					// The web SDK only opens a tab on notification click when the push
					// carries fcmOptions.link; data.url alone is never acted on.
					Webpush = new WebpushConfig
					{
						FcmOptions = new WebpushFcmOptions { Link = target }
					},
					Topic = "notification" + userId
				};

				await FirebaseMessaging.DefaultInstance.SendAsync(message);
			}
			catch (Exception ex)
			{
				_ = _log.Db("An error occurred while sending Firebase notifications. " + ex.Message, null, "NOTIFICATION", true);
			}
		}

		public async Task<bool> CanUserNotifyAsync(int senderId, int recipientId)
		{
			MySqlConnection conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
			try
			{
				await conn.OpenAsync();

				string sql = @"
            SELECT 
                (SELECT COUNT(*) 
                 FROM maxhanna.user_prevent_notification 
                 WHERE user_id = @RecipientId 
                 AND from_user_id = @SenderId
                 LIMIT 1) AS is_blocked,
                (SELECT COUNT(*) 
                 FROM maxhanna.notifications 
                 WHERE user_id = @RecipientId 
                 AND from_user_id = @SenderId 
                 AND date > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 5 SECOND)
                 LIMIT 1) AS recently_notified";

				MySqlCommand cmd = new MySqlCommand(sql, conn);
				cmd.Parameters.AddWithValue("@RecipientId", recipientId);
				cmd.Parameters.AddWithValue("@SenderId", senderId);

				using var reader = await cmd.ExecuteReaderAsync();
				if (await reader.ReadAsync())
				{
					int isBlocked = reader.GetInt32("is_blocked");
					int recentlyNotified = reader.GetInt32("recently_notified");
					return isBlocked == 0 && recentlyNotified == 0;
				}
				return true;
			}
			catch (Exception ex)
			{
				_ = _log.Db($"Error in CanUserNotifyAsync: {ex.Message}", senderId, "NOTIFICATION");
				return true;
			}
			finally
			{
				await conn.CloseAsync();
			}
		}
	}
}
