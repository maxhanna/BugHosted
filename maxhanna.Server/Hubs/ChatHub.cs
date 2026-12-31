using maxhanna.Server.Controllers;
using maxhanna.Server.Services;
using Microsoft.AspNetCore.SignalR;

namespace maxhanna.Server.Hubs
{
    /// <summary>
    /// SignalR hub for real-time chat. Clients join a per-chat group and are
    /// pushed new-message/edit notifications instead of polling the DB every
    /// few seconds. The ChatController broadcasts into these groups after a
    /// message is persisted, so all open chat windows update instantly.
    /// </summary>
    public class ChatHub : Hub
    {
        public const string ChatGroupPrefix = "chat_";
        private readonly IConfiguration _config;

        public ChatHub(IConfiguration config)
        {
            _config = config;
        }

        public static string GroupName(int chatId) => ChatGroupPrefix + chatId;

        /// <summary>
        /// Adds the connection to a chat group only when the caller has a valid
        /// session and may read that chat. Anonymous, expired and non-member
        /// callers are silently ignored so they receive no live updates.
        /// </summary>
        public async Task JoinChat(int chatId)
        {
            if (!await CanJoinChatAsync(chatId)) return;
            await Groups.AddToGroupAsync(Context.ConnectionId, GroupName(chatId));
        }

        public Task LeaveChat(int chatId) =>
            Groups.RemoveFromGroupAsync(Context.ConnectionId, GroupName(chatId));

        private async Task<bool> CanJoinChatAsync(int chatId)
        {
            try
            {
                var http = Context.GetHttpContext();
                if (http == null) return false;
                string token = http.Request.Headers["Encrypted-UserId"].ToString();
                if (string.IsNullOrWhiteSpace(token))
                    token = http.Request.Cookies["BHUserToken"] ?? string.Empty;
                string connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
                int? userId = null;
                if (!string.IsNullOrWhiteSpace(token))
                {
                    userId = await Log.ValidateSessionUserId(connectionString, token.Trim());
                    if (userId is null) return false;
                }
                // No token is an anonymous user (id 0); only guest chats allow it.
                return await ChatController.CanUserReadChatAsync(connectionString, chatId, userId ?? 0);
            }
            catch
            {
                // Fail closed: a connection that cannot be verified joins no group.
                return false;
            }
        }
    }
}
