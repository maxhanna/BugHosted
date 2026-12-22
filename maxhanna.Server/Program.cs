
using FirebaseAdmin;
using FirebaseAdmin.Auth;
using Google.Apis.Auth.OAuth2;
using maxhanna.Api.Extensions;
using maxhanna.Server.Controllers;
using maxhanna.Server.Helpers;
using maxhanna.Server.RestoreSql;
using maxhanna.Server.Services;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.AspNetCore.HttpOverrides;
using maxhanna.Server.Authentication;
using MySqlConnector; 

var builder = WebApplication.CreateBuilder(args);
builder.Logging.AddFilter("TileCacheController", LogLevel.None);
// Don't stop the host on background service exceptions; handle them per-service.
builder.Services.Configure<HostOptions>(o => o.BackgroundServiceExceptionBehavior = BackgroundServiceExceptionBehavior.Ignore);

builder.Services.AddMySqlDataSource(builder.Configuration.GetValue<string>("ConnectionStrings:maxhanna")!);
builder.Services.AddControllers();
builder.Services.AddMemoryCache();
builder.Services.AddAuthentication(options =>
{
  options.DefaultAuthenticateScheme = SessionAuthenticationHandler.SchemeName;
  options.DefaultChallengeScheme = SessionAuthenticationHandler.SchemeName;
}).AddScheme<AuthenticationSchemeOptions, SessionAuthenticationHandler>(
  SessionAuthenticationHandler.SchemeName, _ => { });
builder.Services.AddAuthorization();
// Protect exchange credentials with the server's Data Protection key ring.
// Keep the key ring persistent and back it up securely in production; losing it
// intentionally makes previously stored credentials unreadable.
builder.Services.AddDataProtection();
builder.Services.Configure<FormOptions>(options =>
{
  options.MultipartBodyLengthLimit = long.MaxValue; // Allows for large files 
  options.ValueLengthLimit = int.MaxValue;
  options.MultipartHeadersLengthLimit = int.MaxValue; 
});
// Learn more about configuring Swagger/OpenAPI at https://aka.ms/aspnetcore/swashbuckle
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

builder.Services.AddSignalR();

builder.Services.AddDbOperationQueue();
builder.Services.AddHttpClient();
builder.Services.AddHttpClient<maxhanna.Server.Helpers.NewsHttpClient>();
builder.Services.AddHostedService<SystemBackgroundService>();
builder.Services.AddHostedService<NexusAttackBackgroundService>();
builder.Services.AddHostedService<NexusGoldUpdateBackgroundService>();
builder.Services.AddHostedService<NexusUnitUpgradeBackgroundService>();
builder.Services.AddHostedService<NexusBuildingUpgradeBackgroundService>();
builder.Services.AddHostedService<NexusUnitBackgroundService>(); 
builder.Services.AddHostedService<NexusDefenceBackgroundService>();
builder.Services.AddHttpClient<KrakenService>();
builder.Services.AddHttpClient<maxhanna.Server.Services.EmailService>();
builder.Services.AddHttpClient<WebCrawler>();
builder.Services.AddSingleton<Log>();
builder.Services.AddSingleton<maxhanna.Server.Services.D2SurvivorsLobbyService>();
builder.Services.AddSingleton<WebCrawler>();
builder.Services.AddSingleton<AiController>();
builder.Services.AddSingleton<NewsService>();
builder.Services.AddSingleton<SocialStoryService>();
builder.Services.AddSingleton<SitemapService>();
builder.Services.AddSingleton<CatalogSitemapService>();
builder.Services.AddSingleton<ProfitCalculationService>();
builder.Services.AddSingleton<TradeIndicatorService>();
builder.Services.AddSingleton<KrakenService>();
builder.Services.AddSingleton<maxhanna.Server.Services.EmailService>();
builder.Services.AddSingleton<FirebaseNotificationService>();
builder.Services.AddSingleton<RomEnrichmentService>();
builder.Services.AddSingleton<FlightBatchService>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<FlightBatchService>());
builder.WebHost.ConfigureKestrel(options =>
{
		options.AddServerHeader = false;
		options.Limits.MaxRequestBodySize = long.MaxValue;
    options.Limits.KeepAliveTimeout = TimeSpan.FromMinutes(10); // or more
    options.Limits.RequestHeadersTimeout = TimeSpan.FromMinutes(10); 
    options.Limits.MinRequestBodyDataRate = null;
    options.Limits.MinResponseDataRate = null;

});

// Push notifications need a real service-account key. A checkout without one -
// or with the placeholder key this repository ships - must still boot: the game
// hubs, the session bridge and every REST controller run without Firebase, and
// only the notification paths sit idle until a valid key is installed.
try
{
	var defaultApp = FirebaseApp.Create(new AppOptions
	{
		Credential = GoogleCredential.FromFile("./Properties/bughosted-firebase-adminsdk-yz2go-c8f6d83bb6.json"),
		ProjectId = "bughosted",
	});
	_ = FirebaseAuth.GetAuth(defaultApp);
}
catch (Exception firebaseError)
{
	Console.WriteLine($"Firebase is not configured; push notifications are off: {firebaseError.Message}");
}

var app = builder.Build();

try
{
	await app.Services.GetRequiredService<SitemapService>().EnsureReadyAsync();
	await app.Services.GetRequiredService<NewsService>().BackfillNewsSitemapAsync();
	await app.Services.GetRequiredService<CatalogSitemapService>().BackfillAsync();
}
catch (Exception sitemapError)
{
	Console.WriteLine($"Could not prepare sitemaps: {sitemapError.Message}");
}

// The PBKDF2 password hash is longer than the old SHA-256 hash. Older
// databases still have a short users.pass column, which makes the login hash
// upgrade fail. Widen pass and salt once at startup when needed.
try
{
	var authSchemaConnection = app.Configuration.GetConnectionString("maxhanna");
	if (!string.IsNullOrWhiteSpace(authSchemaConnection))
	{
		await using var schemaConn = new MySqlConnection(authSchemaConnection);
		await schemaConn.OpenAsync();
		await using (var checkCmd = new MySqlCommand(@"SELECT COUNT(*) FROM information_schema.columns
			WHERE table_schema = 'maxhanna' AND table_name = 'users'
			  AND column_name IN ('pass', 'salt')
			  AND data_type IN ('tinytext', 'text', 'mediumtext', 'longtext')
			  AND character_maximum_length >= 255;", schemaConn))
		{
			var wideColumns = Convert.ToInt32(await checkCmd.ExecuteScalarAsync());
			if (wideColumns < 2)
			{
				await using var alterCmd = new MySqlCommand(
					"ALTER TABLE maxhanna.users MODIFY COLUMN pass TEXT NULL, MODIFY COLUMN salt TEXT NULL;", schemaConn);
				await alterCmd.ExecuteNonQueryAsync();
				Console.WriteLine("Widened users.pass and users.salt columns to TEXT.");
			}
		}
	}
}
catch (Exception authSchemaError)
{
	Console.WriteLine($"Could not check users password columns: {authSchemaError.Message}");
}

// Schema restore is manual. Uncomment when the database needs the tables in
// ./restore-sql. The server does not run it on start.
// await RestoreSqlSchema.EnsureCreatedAsync(
//   app.Configuration.GetConnectionString("maxhanna"), app.Logger);

// A bad request or a browser that hung up is not a server fault: answer it with
// a plain 400 before the hosting layer can log it as an unhandled error.
app.UseMiddleware<ClientDisconnectMiddleware>();

// Trust forwarded headers only from loopback proxies such as the local Express
// front end. A direct client cannot spoof X-Forwarded-For to bypass rate limits
// or bans. Keep this explicit so framework default changes cannot widen trust.
app.UseForwardedHeaders(ForwardedHeadersPolicy.Create());

// Blackholed IPs get no response and no endpoint work: abort the connection
// right here so the server looks dead to them.
app.UseMiddleware<IpBlackholeMiddleware>();

// Reject malformed and scanner-style paths before static files or the SPA
// fallback can stat a bad Windows path and turn the probe into a 500.
app.UseMiddleware<SecurityHeadersMiddleware>();
app.UseMiddleware<RequestHardeningMiddleware>();

app.UseDefaultFiles();

app.MapWhen(context => context.Request.Path.Value != null && context.Request.Path.Value.Contains("firebase-messaging-sw.js"), appBranch =>
{
	appBranch.Run(async context =>
	{
		context.Response.StatusCode = StatusCodes.Status403Forbidden;
		await context.Response.WriteAsync("Access Denied");
	});
});
// The game's art, models and sounds only need to reach the browser once: give
// every static file its own cache lifetime instead of letting each visit
// revalidate the whole client.
var staticContentTypes = new FileExtensionContentTypeProvider();
staticContentTypes.Mappings[".glb"] = "model/gltf-binary";
staticContentTypes.Mappings[".gltf"] = "model/gltf+json";
app.UseStaticFiles(new StaticFileOptions
{
	ContentTypeProvider = staticContentTypes,
	OnPrepareResponse = StaticAssetCache.Apply
});

// Configure the HTTP request pipeline.
if (app.Environment.IsDevelopment())
{
	app.UseSwagger(); 
	app.UseSwaggerUI();
}

if (!app.Environment.IsDevelopment())
{
	app.UseHsts();
}

app.UseHttpsRedirection();

app.UseRouting();

// Session-token cookie bridge: the server sets the session token in an
// HttpOnly cookie at login. When a request arrives without the token in the
// Encrypted-UserId header (or with an empty one — e.g. after a page reload,
// when the client's in-memory copy is gone), inject the cookie value into the
// header so the existing header-based validation flow works unchanged.
app.Use(async (context, next) =>
{
	if (!context.Request.Headers.TryGetValue("Encrypted-UserId", out var headerToken) || string.IsNullOrWhiteSpace(headerToken.ToString()))
	{
		string? cookieToken = context.Request.Cookies["BHUserToken"];
		if (!string.IsNullOrWhiteSpace(cookieToken))
		{
			context.Request.Headers["Encrypted-UserId"] = cookieToken;
		}
	}
	await next();
});

app.UseAuthentication();
app.UseAuthorization();

// Site-wide IP/user ban enforcement. The owner (id 1) is never blocked so the
// site cannot lock itself out. Fail-open when the table is missing.
app.Use(async (context, next) =>
{
	string connectionString = app.Configuration.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
	int callerId = 0;
	var idClaim = context.User?.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
	if (int.TryParse(idClaim, out int parsedId)) callerId = parsedId;
	if (callerId == 1)
	{
		await next();
		return;
	}
	string clientIp = IpBanService.GetClientAddress(context);
	var ipBan = await IpBanService.FindActiveBanForIpAsync(connectionString, clientIp);
	if (ipBan != null)
	{
		context.Response.StatusCode = StatusCodes.Status403Forbidden;
		context.Response.ContentType = "text/plain; charset=utf-8";
		await context.Response.WriteAsync("This IP address is banned. Reason: " + ipBan.Reason);
		return;
	}
	if (callerId > 1)
	{
		var userBan = await IpBanService.FindActiveBanForUserAsync(connectionString, callerId);
		if (userBan != null)
		{
			context.Response.StatusCode = StatusCodes.Status403Forbidden;
			context.Response.ContentType = "text/plain; charset=utf-8";
			await context.Response.WriteAsync("This account is banned. Reason: " + userBan.Reason);
			return;
		}
	}
	await next();
});

app.MapControllers();

app.MapHub<maxhanna.Server.Hubs.CoEditHub>("/hubs/coEdit");
app.MapHub<maxhanna.Server.Hubs.RacingHub>("/hubs/racing");
app.MapHub<maxhanna.Server.Hubs.ChatHub>("/hubs/chat");
app.MapHub<maxhanna.Server.Hubs.D2SurvivorsLobbyHub>("/hubs/d2-survivors-lobby");
app.MapHub<maxhanna.Server.Hubs.D2SurvivorsCoopHub>("/hubs/d2-survivors-coop");
app.MapHub<maxhanna.Server.Hubs.MarblesHub>("/hubs/marbles");

app.MapFallbackToFile("/index.html", new StaticFileOptions { OnPrepareResponse = StaticAssetCache.Apply });
try
{
	app.Run();
}
catch (Exception ex)
{
	Console.WriteLine(ex.ToString());
}
