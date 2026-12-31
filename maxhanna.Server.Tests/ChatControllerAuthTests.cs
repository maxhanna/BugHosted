using System.Collections.Generic;
using System.Threading.Tasks;
using maxhanna.Infrastructure;
using maxhanna.Server.Controllers;
using maxhanna.Server.Controllers.DataContracts.Chat;
using maxhanna.Server.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace maxhanna.Server.Tests;

public class ChatControllerAuthTests
{
    private const int SessionUser = 7;
    private const int OtherUser = 8;

    private sealed class TestChatController : ChatController
    {
        public int? SessionUserId { get; set; }
        public bool CanRead { get; set; }
        public bool IsPublic { get; set; }
        public int SessionChecks { get; private set; }
        public int? LastCheckedUserId { get; private set; }

        public TestChatController(Log log, IConfiguration config) : base(log, config, null!, null!)
        {
        }

        protected override Task<int?> ValidateSessionTokenAsync(string connectionString, string token)
        {
            SessionChecks++;
            return Task.FromResult(SessionUserId);
        }

        protected override Task<bool> CanReadChatAsync(int chatId, int userId)
        {
            LastCheckedUserId = userId;
            return Task.FromResult(CanRead);
        }

        protected override Task<bool> IsPublicChatAsync(int chatId)
        {
            return Task.FromResult(IsPublic);
        }
    }

    private static TestChatController CreateController(int? sessionUserId, string? headerToken = null,
        string? cookieToken = null, bool canRead = false, bool isPublic = false)
    {
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["ConnectionStrings:maxhanna"] = "" })
            .Build();
        var log = new Log(config, new DbOperationQueue());
        var controller = new TestChatController(log, config)
        {
            SessionUserId = sessionUserId,
            CanRead = canRead,
            IsPublic = isPublic
        };
        var httpContext = new DefaultHttpContext();
        if (headerToken != null) httpContext.Request.Headers["Encrypted-UserId"] = headerToken;
        if (cookieToken != null) httpContext.Request.Headers.Cookie = $"BHUserToken={cookieToken}";
        controller.ControllerContext = new ControllerContext { HttpContext = httpContext };
        return controller;
    }

    [Fact]
    public async Task MessageHistory_Anonymous_NonMember_IsForbidden_AsUserZero()
    {
        var controller = CreateController(sessionUserId: null, canRead: false);
        var result = await controller.GetMessageHistory(new MessageHistoryRequest { ChatId = 42, UserId = OtherUser });
        var denied = Assert.IsType<ObjectResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, denied.StatusCode);
        // Anonymous callers are checked as user 0; a spoofed body id is ignored.
        Assert.Equal(0, controller.LastCheckedUserId);
    }

    [Fact]
    public async Task MessageHistory_ExpiredSession_IsRejected()
    {
        var controller = CreateController(sessionUserId: null, cookieToken: "expired-token");
        var result = await controller.GetMessageHistory(new MessageHistoryRequest { ChatId = 1, UserId = SessionUser });
        Assert.IsType<UnauthorizedObjectResult>(result);
        Assert.Equal(1, controller.SessionChecks);
    }

    [Fact]
    public async Task MessageHistory_NonMember_IsForbidden_AndBodyUserIdIsIgnored()
    {
        var controller = CreateController(sessionUserId: SessionUser, headerToken: "valid-token", canRead: false);
        var result = await controller.GetMessageHistory(new MessageHistoryRequest
        {
            ChatId = 42,
            UserId = OtherUser,
            ReceiverIds = new[] { OtherUser, 9 }
        });
        var denied = Assert.IsType<ObjectResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, denied.StatusCode);
        // The membership check must use the session user, not the spoofed body id.
        Assert.Equal(SessionUser, controller.LastCheckedUserId);
    }

    [Fact]
    public async Task ChatUsers_Anonymous_NonMember_IsForbidden_AsUserZero()
    {
        var controller = CreateController(sessionUserId: null, canRead: false);
        var result = await controller.GetChatUsersByChatId(new GetChatUsersByChatIdRequest { ChatId = 42 });
        var denied = Assert.IsType<ObjectResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, denied.StatusCode);
        Assert.Equal(0, controller.LastCheckedUserId);
    }

    [Fact]
    public async Task ChatUsers_NonMember_IsForbidden()
    {
        var controller = CreateController(sessionUserId: SessionUser, cookieToken: "valid-token", canRead: false);
        var result = await controller.GetChatUsersByChatId(new GetChatUsersByChatIdRequest { ChatId = 42 });
        var denied = Assert.IsType<ObjectResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, denied.StatusCode);
        Assert.Equal(SessionUser, controller.LastCheckedUserId);
    }

    [Fact]
    public async Task ChatTheme_PrivateChat_Anonymous_IsRejected()
    {
        var controller = CreateController(sessionUserId: null, isPublic: false);
        var result = await controller.GetChatTheme(new GetChatThemeRequest { ChatId = 42 });
        Assert.IsType<UnauthorizedObjectResult>(result);
    }

    [Fact]
    public async Task ChatTheme_PrivateChat_NonMember_IsForbidden()
    {
        var controller = CreateController(sessionUserId: SessionUser, headerToken: "valid-token", canRead: false);
        var result = await controller.GetChatTheme(new GetChatThemeRequest { ChatId = 42 });
        var denied = Assert.IsType<ObjectResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, denied.StatusCode);
    }
}
