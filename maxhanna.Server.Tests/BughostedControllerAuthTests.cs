using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using maxhanna.Server.Controllers;
using Xunit;

namespace maxhanna.Server.Tests;

public class BughostedControllerAuthTests
{
    private const int SessionUser = 7;
    private const int OtherUser = 8;

    private sealed class TestBughostedController : BughostedController
    {
        public int? SessionUserId { get; set; }
        public int ClientOwnerId { get; set; }
        public int? RequestOwnerId { get; set; }
        public string? LastToken { get; private set; }
        public int SessionChecks { get; private set; }
        public int ClientOwnerChecks { get; private set; }
        public int RequestOwnerChecks { get; private set; }

        public TestBughostedController(IConfiguration config) : base(config)
        {
        }

        protected override Task<int?> ValidateSessionTokenAsync(string connectionString, string token)
        {
            SessionChecks++;
            LastToken = token;
            return Task.FromResult(SessionUserId);
        }

        protected override Task<int> GetUserIdForClientId(string clientId)
        {
            ClientOwnerChecks++;
            return Task.FromResult(ClientOwnerId);
        }

        protected override Task<int?> GetFileRequestOwnerAsync(string connectionString, int requestId)
        {
            RequestOwnerChecks++;
            return Task.FromResult(RequestOwnerId);
        }
    }

    private static TestBughostedController CreateController(
        int? sessionUserId,
        string? headerToken = null,
        string? cookieToken = null,
        int clientOwnerId = SessionUser,
        int? requestOwnerId = null)
    {
        var controller = new TestBughostedController(new ConfigurationBuilder().Build())
        {
            SessionUserId = sessionUserId,
            ClientOwnerId = clientOwnerId,
            RequestOwnerId = requestOwnerId
        };

        var httpContext = new DefaultHttpContext();
        if (headerToken != null)
        {
            httpContext.Request.Headers["Encrypted-UserId"] = headerToken;
        }
        if (cookieToken != null)
        {
            httpContext.Request.Headers.Cookie = $"BHUserToken={cookieToken}";
        }

        controller.ControllerContext = new ControllerContext
        {
            HttpContext = httpContext
        };
        return controller;
    }

    private static Task<IActionResult> Invoke(TestBughostedController controller, string endpoint)
    {
        return endpoint switch
        {
            "create" => controller.CreateRequest(new BughostedFileRequest
            {
                ClientId = "client-1",
                Type = "content",
                Path = "README.md"
            }),
            "pending" => controller.GetPendingRequests("client-1"),
            "fulfill" => controller.FulfillRequest(new BughostedFulfillRequest
            {
                RequestId = 42,
                Status = "fulfilled",
                Result = "contents"
            }),
            "result" => controller.GetRequestResult(42),
            _ => throw new System.ArgumentOutOfRangeException(nameof(endpoint))
        };
    }

    [Theory]
    [InlineData("create")]
    [InlineData("pending")]
    [InlineData("fulfill")]
    [InlineData("result")]
    public async Task EveryEndpoint_WithoutSession_ReturnsUnauthorized(string endpoint)
    {
        var controller = CreateController(sessionUserId: SessionUser);

        var result = await Invoke(controller, endpoint);

        Assert.IsType<UnauthorizedObjectResult>(result);
        Assert.Equal(0, controller.SessionChecks);
        Assert.Equal(0, controller.ClientOwnerChecks);
        Assert.Equal(0, controller.RequestOwnerChecks);
    }

    [Theory]
    [InlineData("create")]
    [InlineData("pending")]
    [InlineData("fulfill")]
    [InlineData("result")]
    public async Task EveryEndpoint_WithInvalidSession_ReturnsUnauthorized(string endpoint)
    {
        var controller = CreateController(sessionUserId: null, headerToken: "invalid-token");

        var result = await Invoke(controller, endpoint);

        Assert.IsType<UnauthorizedObjectResult>(result);
        Assert.Equal(1, controller.SessionChecks);
        Assert.Equal("invalid-token", controller.LastToken);
        Assert.Equal(0, controller.ClientOwnerChecks);
        Assert.Equal(0, controller.RequestOwnerChecks);
    }

    [Fact]
    public async Task CreateRequest_AuthCheckRunsBeforeBodyValidation()
    {
        var controller = CreateController(sessionUserId: SessionUser);

        var result = await controller.CreateRequest(new BughostedFileRequest());

        Assert.IsType<UnauthorizedObjectResult>(result);
    }

    [Theory]
    [InlineData("create")]
    [InlineData("pending")]
    public async Task ClientEndpoints_WithUnownedClientId_ReturnForbidden(string endpoint)
    {
        var controller = CreateController(sessionUserId: SessionUser, headerToken: "valid-token", clientOwnerId: OtherUser);

        var result = await Invoke(controller, endpoint);

        var objectResult = Assert.IsType<ObjectResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, objectResult.StatusCode);
        Assert.Equal(1, controller.SessionChecks);
        Assert.Equal(1, controller.ClientOwnerChecks);
        Assert.Equal(0, controller.RequestOwnerChecks);
    }

    [Theory]
    [InlineData("create")]
    [InlineData("pending")]
    public async Task ClientEndpoints_WithMissingClientHeartbeat_ReturnForbidden(string endpoint)
    {
        var controller = CreateController(sessionUserId: SessionUser, headerToken: "valid-token", clientOwnerId: 0);

        var result = await Invoke(controller, endpoint);

        var objectResult = Assert.IsType<ObjectResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, objectResult.StatusCode);
        Assert.Equal(1, controller.ClientOwnerChecks);
    }

    [Fact]
    public async Task PendingRequests_AcceptsSessionCookie_AndStillChecksClientOwnership()
    {
        var controller = CreateController(
            sessionUserId: SessionUser,
            cookieToken: "cookie-token",
            clientOwnerId: OtherUser);

        var result = await controller.GetPendingRequests("client-1");

        var objectResult = Assert.IsType<ObjectResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, objectResult.StatusCode);
        Assert.Equal(1, controller.SessionChecks);
        Assert.Equal("cookie-token", controller.LastToken);
        Assert.Equal(1, controller.ClientOwnerChecks);
    }

    [Theory]
    [InlineData("fulfill")]
    [InlineData("result")]
    public async Task RequestEndpoints_WithRequestOwnedByAnotherUser_ReturnNotFound(string endpoint)
    {
        var controller = CreateController(
            sessionUserId: SessionUser,
            headerToken: "valid-token",
            requestOwnerId: OtherUser);

        var result = await Invoke(controller, endpoint);

        Assert.IsType<NotFoundObjectResult>(result);
        Assert.Equal(1, controller.SessionChecks);
        Assert.Equal(1, controller.RequestOwnerChecks);
        Assert.Equal(0, controller.ClientOwnerChecks);
    }

    [Theory]
    [InlineData("fulfill")]
    [InlineData("result")]
    public async Task RequestEndpoints_WithMissingRequest_ReturnNotFound(string endpoint)
    {
        var controller = CreateController(
            sessionUserId: SessionUser,
            headerToken: "valid-token",
            requestOwnerId: null);

        var result = await Invoke(controller, endpoint);

        Assert.IsType<NotFoundObjectResult>(result);
        Assert.Equal(1, controller.RequestOwnerChecks);
    }

    [Theory]
    [InlineData("fulfill")]
    [InlineData("result")]
    public async Task RequestEndpoints_WithInvalidSession_DoNotCheckRequestOwnership(string endpoint)
    {
        var controller = CreateController(
            sessionUserId: null,
            headerToken: "invalid-token",
            requestOwnerId: SessionUser);

        var result = await Invoke(controller, endpoint);

        Assert.IsType<UnauthorizedObjectResult>(result);
        Assert.Equal(0, controller.RequestOwnerChecks);
    }
}
