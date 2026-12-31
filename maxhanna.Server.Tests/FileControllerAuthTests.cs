using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using maxhanna.Infrastructure;
using maxhanna.Server.Controllers;
using maxhanna.Server.Controllers.DataContracts;
using maxhanna.Server.Controllers.DataContracts.Files;
using maxhanna.Server.Controllers.DataContracts.Topics;
using maxhanna.Server.Controllers.DataContracts.Users;
using maxhanna.Server.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace maxhanna.Server.Tests;

public class FileControllerAuthTests
{
    private const int SessionUser = 7;
    private const int OtherUser = 8;

    private sealed class TestFileController : FileController
    {
        public int? SessionUserId { get; set; }
        public (bool Found, int OwnerId, string SharedWith) Ownership { get; set; }
        public bool CanMoveFileResult { get; set; }
        public string? LastToken { get; private set; }
        public int SessionChecks { get; private set; }
        public int OwnershipChecks { get; private set; }
        public int? LastMoveUserId { get; private set; }

        public TestFileController(Log log, IConfiguration config, FirebaseNotificationService firebase, SitemapService sitemap)
            : base(log, config, firebase, sitemap)
        {
        }

        protected override Task<int?> ValidateSessionTokenAsync(string connectionString, string token)
        {
            SessionChecks++;
            LastToken = token;
            return Task.FromResult(SessionUserId);
        }

        protected override Task<(bool Found, int OwnerId, string SharedWith)> GetFileOwnershipAsync(string connectionString, int fileId)
        {
            OwnershipChecks++;
            return Task.FromResult(Ownership);
        }

        protected override bool CanMoveFile(string from, int userId)
        {
            LastMoveUserId = userId;
            return CanMoveFileResult;
        }

        public bool CheckUploadDirectory(string? folderPath, out string uploadDirectory)
            => TryResolveUploadDirectory(folderPath, out uploadDirectory);

        public static bool CheckUploadFileName(string? fileName, out string safeFileName)
            => TryGetSafeUploadFileName(fileName, out safeFileName);
    }

    private static TestFileController CreateController(
        int? sessionUserId,
        string? headerToken = null,
        string? cookieToken = null,
        bool ownershipFound = true,
        int ownerId = SessionUser,
        string sharedWith = "",
        bool canMoveFile = false)
    {
        string tempRoot = Path.Combine(Path.GetTempPath(), "bh-file-auth-" + Guid.NewGuid().ToString("N"));
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:maxhanna"] = "",
                ["FileUploads:BasePath"] = tempRoot,
                ["FileUploads:FFmpegPath"] = Path.Combine(tempRoot, "no-ffmpeg")
            })
            .Build();

        var log = new Log(config, new DbOperationQueue());
        var controller = new TestFileController(
            log,
            config,
            new FirebaseNotificationService(log, config),
            new SitemapService(config))
        {
            SessionUserId = sessionUserId,
            Ownership = (ownershipFound, ownerId, sharedWith),
            CanMoveFileResult = canMoveFile
        };

        try { Directory.Delete(tempRoot, true); } catch { }

        var httpContext = new DefaultHttpContext();
        if (headerToken != null)
        {
            httpContext.Request.Headers["Encrypted-UserId"] = headerToken;
        }
        if (cookieToken != null)
        {
            httpContext.Request.Headers.Cookie = $"BHUserToken={cookieToken}";
        }
        controller.ControllerContext = new ControllerContext { HttpContext = httpContext };
        return controller;
    }

    private static Task<IActionResult> Invoke(TestFileController controller, string endpoint)
    {
        return endpoint switch
        {
            "update-data" => controller.UpdateFileData(new FileDataRequest(1,
                new FileData(42, "name", "description", DateTime.UtcNow, new User(1)))),
            "update-visibility" => controller.UpdateFileVisibility(new UpdateFileVisibilityRequest(1, 42, true)),
            "hide" => controller.HideFile(new HideFileRequest(1, 42)),
            "unhide" => controller.UnhideFile(new HideFileRequest(1, 42)),
            "delete" => controller.DeleteFileOrDirectory(new DeleteFileOrDirectory(1, new FileEntry { Id = 42, FileName = "file.txt" })),
            "massdelete" => controller.MassDelete(new MassDeleteRequest { UserId = 1, FileIds = new List<int> { 42 } }),
            "move" => controller.MoveFile(new MoveFileRequest(1, 42)
            {
                InputFile = "Users/7/a.txt",
                DestinationFolder = "Users/7/b"
            }),
            "share" => controller.ShareFileRequest(new ShareFileRequest(1, 9), 42),
            "edit-topics" => controller.EditFileTopics(new EditTopicRequest(Array.Empty<Topic>(), new FileEntry { Id = 42 }, 1)),
            "add-note" => controller.AddFileNote(new AddFileNoteRequest { UserId = 1, FileId = 42, Note = "hello" }),
            "delete-note" => controller.DeleteFileNote(new DeleteFileNoteRequest { UserId = 1, FileId = 42, TargetUserId = 9 }),
            "toggle-favorite" => controller.ToggleFavorite(new FavoriteRequest { UserId = 1, FileId = 42 }),
            _ => throw new ArgumentOutOfRangeException(nameof(endpoint))
        };
    }

    public static IEnumerable<object[]> ProtectedEndpoints => new[]
    {
        new object[] { "update-data" },
        new object[] { "update-visibility" },
        new object[] { "hide" },
        new object[] { "unhide" },
        new object[] { "delete" },
        new object[] { "massdelete" },
        new object[] { "move" },
        new object[] { "share" },
        new object[] { "edit-topics" },
        new object[] { "add-note" },
        new object[] { "delete-note" },
        new object[] { "toggle-favorite" }
    };

    [Theory]
    [MemberData(nameof(ProtectedEndpoints))]
    public async Task EveryProtectedEndpoint_WithoutSession_ReturnsUnauthorized(string endpoint)
    {
        var controller = CreateController(sessionUserId: SessionUser);

        var result = await Invoke(controller, endpoint);

        Assert.IsType<UnauthorizedObjectResult>(result);
        Assert.Equal(0, controller.SessionChecks);
        Assert.Equal(0, controller.OwnershipChecks);
    }

    [Theory]
    [MemberData(nameof(ProtectedEndpoints))]
    public async Task EveryProtectedEndpoint_WithInvalidSession_ReturnsUnauthorized(string endpoint)
    {
        var controller = CreateController(sessionUserId: null, headerToken: "invalid-token");

        var result = await Invoke(controller, endpoint);

        Assert.IsType<UnauthorizedObjectResult>(result);
        Assert.Equal(1, controller.SessionChecks);
        Assert.Equal("invalid-token", controller.LastToken);
        Assert.Equal(0, controller.OwnershipChecks);
    }

    [Fact]
    public async Task ProtectedEndpoint_AuthCheckRunsBeforeBodyValidation()
    {
        var controller = CreateController(sessionUserId: SessionUser);

        var result = await controller.UpdateFileVisibility(null!);

        Assert.IsType<UnauthorizedObjectResult>(result);
    }

    [Theory]
    [InlineData("update-data")]
    [InlineData("update-visibility")]
    [InlineData("delete")]
    [InlineData("move")]
    [InlineData("share")]
    [InlineData("edit-topics")]
    [InlineData("delete-note")]
    public async Task WriteEndpoints_WithFileOwnedByAnotherUser_ReturnForbidden(string endpoint)
    {
        var controller = CreateController(
            sessionUserId: SessionUser,
            headerToken: "valid-token",
            ownerId: OtherUser);

        var result = await Invoke(controller, endpoint);

        var objectResult = Assert.IsType<ObjectResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, objectResult.StatusCode);
        Assert.Equal(1, controller.SessionChecks);
        Assert.Equal(1, controller.OwnershipChecks);
    }

    [Theory]
    [InlineData("update-data")]
    [InlineData("update-visibility")]
    [InlineData("delete")]
    [InlineData("move")]
    [InlineData("share")]
    [InlineData("edit-topics")]
    [InlineData("delete-note")]
    public async Task WriteEndpoints_WithMissingFile_ReturnNotFound(string endpoint)
    {
        var controller = CreateController(
            sessionUserId: SessionUser,
            headerToken: "valid-token",
            ownershipFound: false);

        var result = await Invoke(controller, endpoint);

        Assert.IsType<NotFoundObjectResult>(result);
        Assert.Equal(1, controller.OwnershipChecks);
    }

    [Fact]
    public async Task Delete_WithBodyUserIdOne_DoesNotBypassOwnership()
    {
        var controller = CreateController(
            sessionUserId: SessionUser,
            headerToken: "valid-token",
            ownerId: OtherUser);

        var result = await controller.DeleteFileOrDirectory(
            new DeleteFileOrDirectory(1, new FileEntry { Id = 42, FileName = "file.txt" }));

        var objectResult = Assert.IsType<ObjectResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, objectResult.StatusCode);
    }

    [Fact]
    public async Task MoveById_WithBodyUserIdOne_DoesNotBypassOwnership()
    {
        var controller = CreateController(
            sessionUserId: SessionUser,
            headerToken: "valid-token",
            ownerId: OtherUser);

        var result = await controller.MoveFile(new MoveFileRequest(1, 42)
        {
            InputFile = "Users/7/a.txt",
            DestinationFolder = "Users/7/b"
        });

        var objectResult = Assert.IsType<ObjectResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, objectResult.StatusCode);
    }

    [Fact]
    public async Task MoveByPath_WithBodyUserIdOne_UsesSessionUserIdAndDoesNotBypassOwnership()
    {
        var controller = CreateController(
            sessionUserId: SessionUser,
            headerToken: "valid-token",
            canMoveFile: false);

        var result = await controller.MoveFile(new MoveFileRequest(1, null)
        {
            InputFile = "Users/7/a.txt",
            DestinationFolder = "Users/7/b"
        });

        var objectResult = Assert.IsType<ObjectResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, objectResult.StatusCode);
        Assert.Equal(SessionUser, controller.LastMoveUserId);
    }

    [Fact]
    public async Task WriteEndpoint_AcceptsSessionCookie_AndStillChecksOwnership()
    {
        var controller = CreateController(
            sessionUserId: SessionUser,
            cookieToken: "cookie-token",
            ownerId: OtherUser);

        var result = await controller.UpdateFileVisibility(new UpdateFileVisibilityRequest(1, 42, true));

        var objectResult = Assert.IsType<ObjectResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, objectResult.StatusCode);
        Assert.Equal(1, controller.SessionChecks);
        Assert.Equal("cookie-token", controller.LastToken);
        Assert.Equal(1, controller.OwnershipChecks);
    }

    [Fact]
    public async Task DeleteNote_ForAnotherUsersNoteOnAnotherUsersFile_ReturnsForbidden()
    {
        var controller = CreateController(
            sessionUserId: SessionUser,
            headerToken: "valid-token",
            ownerId: OtherUser);

        var result = await controller.DeleteFileNote(new DeleteFileNoteRequest
        {
            UserId = 1,
            FileId = 42,
            TargetUserId = OtherUser
        });

        var objectResult = Assert.IsType<ObjectResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, objectResult.StatusCode);
    }

    [Theory]
    [InlineData("../outside")]
    [InlineData("Users/7/../../outside")]
    [InlineData("..%2Foutside")]
    [InlineData("Users\\7\\..\\..\\outside")]
    public void UploadPathCheck_RejectsTraversalOutsideUploadRoot(string folderPath)
    {
        var controller = CreateController(sessionUserId: SessionUser);

        Assert.False(controller.CheckUploadDirectory(folderPath, out _));
    }

    [Fact]
    public void UploadPathCheck_AcceptsPathInsideUploadRoot()
    {
        var controller = CreateController(sessionUserId: SessionUser);

        Assert.True(controller.CheckUploadDirectory("Users/7/Photos", out var uploadDirectory));
        Assert.EndsWith("/Users/7/Photos/", uploadDirectory.Replace("\\", "/"));
    }

    [Theory]
    [InlineData("../evil.png")]
    [InlineData("sub/file.png")]
    [InlineData("sub\\file.png")]
    [InlineData("..")]
    [InlineData(".")]
    [InlineData("")]
    public void UploadPathCheck_RejectsUnsafeFileNames(string fileName)
    {
        Assert.False(TestFileController.CheckUploadFileName(fileName, out _));
    }

    [Fact]
    public void UploadPathCheck_AcceptsSafeFileName()
    {
        Assert.True(TestFileController.CheckUploadFileName("photo.png", out var safeFileName));
        Assert.Equal("photo.png", safeFileName);
    }

    [Theory]
    [InlineData("Users/Max/private.mp4")]
    [InlineData("RomSaveFiles/save.state")]
    [InlineData("Meme/../Users/Max/private.mp4")]
    [InlineData("Meme/.private")]
    public async Task GetPublicFile_RejectsPrivatePathsBeforeDatabaseLookup(string filePath)
    {
        var controller = CreateController(sessionUserId: SessionUser);

        var result = await controller.GetPublicFile(filePath);

        Assert.IsType<NotFoundResult>(result);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public void DirectoryVisibility_AnonymousOnlySeesPublicRows(int callerId)
    {
        string condition = FileController.BuildCallerVisibilityCondition(callerId);

        Assert.Contains("f.is_public = 1", condition);
        Assert.DoesNotContain("@userId", condition);
        Assert.DoesNotContain("shared_with", condition);
    }

    [Fact]
    public void DirectoryVisibility_SignedInUserSeesOwnAndSharedRows()
    {
        string condition = FileController.BuildCallerVisibilityCondition(SessionUser);

        Assert.Contains("f.is_public = 1", condition);
        Assert.Contains("f.user_id = @userId", condition);
        Assert.Contains("JSON_CONTAINS(f.shared_with_json", condition);
    }
}
