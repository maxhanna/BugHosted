using System.Collections.Generic;
using System.Threading.Tasks;
using maxhanna.Infrastructure;
using maxhanna.Server.Controllers;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace maxhanna.Server.Tests;

public class SearchControllerAuthTests
{
    private const int SessionUser = 7;

    private sealed class TestSearchController : SearchController
    {
        public int? SessionUserId { get; set; }
        public int SessionChecks { get; private set; }

        public TestSearchController(Log log, IConfiguration config) : base(log, config)
        {
        }

        protected override Task<int?> ValidateSessionTokenAsync(string connectionString, string token)
        {
            SessionChecks++;
            return Task.FromResult(SessionUserId);
        }
    }

    private static TestSearchController CreateController(int? sessionUserId, string? headerToken = null)
    {
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["ConnectionStrings:maxhanna"] = "" })
            .Build();
        var log = new Log(config, new DbOperationQueue());
        var controller = new TestSearchController(log, config) { SessionUserId = sessionUserId };
        var httpContext = new DefaultHttpContext();
        if (headerToken != null) httpContext.Request.Headers["Encrypted-UserId"] = headerToken;
        controller.ControllerContext = new ControllerContext { HttpContext = httpContext };
        return controller;
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public void FileVisibility_AnonymousOnlySeesPublicRows(int callerId)
    {
        string condition = SearchController.BuildFileVisibilityCondition(callerId);

        Assert.Contains("f.is_public = 1", condition);
        Assert.DoesNotContain("@uid", condition);
        Assert.DoesNotContain("shared_with", condition);
    }

    [Fact]
    public void FileVisibility_SignedInUserSeesOwnAndSharedRows()
    {
        string condition = SearchController.BuildFileVisibilityCondition(SessionUser);

        Assert.Contains("f.is_public = 1", condition);
        Assert.Contains("f.user_id = @uid", condition);
        Assert.Contains("JSON_CONTAINS(f.shared_with_json", condition);
    }

    [Fact]
    public async Task Suggestions_AnonymousWithoutToken_StillReturnsEmptyGroups()
    {
        var controller = CreateController(sessionUserId: null);

        var result = await controller.GetSuggestions("news");

        Assert.IsType<OkObjectResult>(result);
        Assert.Equal(0, controller.SessionChecks);
    }

    [Fact]
    public async Task Suggestions_SessionTokenHeader_IsValidated()
    {
        var controller = CreateController(sessionUserId: SessionUser, headerToken: "token-123");

        var result = await controller.GetSuggestions("news");

        Assert.IsType<OkObjectResult>(result);
        Assert.Equal(1, controller.SessionChecks);
    }
}
