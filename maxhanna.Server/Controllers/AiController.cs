using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net.WebSockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Xml.Linq;
using maxhanna.Server.Controllers.DataContracts.Files;
using Microsoft.AspNetCore.Mvc;
using MySqlConnector;
using ImageMagick;
namespace maxhanna.Server.Controllers
{
  [ApiController]
  [Route("[controller]")]
  public class AiController : ControllerBase
  {
    private readonly Log _log;
    private readonly IConfiguration _config;
    private readonly KrakenService _krakenService;
    private readonly HttpClient _httpClient;
    private readonly HttpClient _visionHttpClient;
    private static readonly SemaphoreSlim _analyzeLock = new SemaphoreSlim(1, 1);
    private static readonly ConcurrentDictionary<string, ComfyImageProgress> _imageProgress = new();
    /// <summary>The error text a cancelled generation answers with.</summary>
    private const string GenerationCancelledMessage = "Generation cancelled.";
    // Last video start time per requester (user id; 0 = guests), for the video cooldown.
    private static readonly ConcurrentDictionary<int, VideoRateLimitState> _videoRateLimits = new();
    private readonly SitemapService _sitemap;
    private readonly int _maxVisionThumbnails;
    private readonly long _maxCombinedImageBytes;
    private readonly int[] _resizeSteps = new[] { 768, 640, 512, 384 };
    private const string LocalAiBaseUrl = "http://localhost:11434/v1";
    private const string LocalAiModel = "gemma4"; 
    private const string LocalFastModel = "gemma3:1b"; 
    private const string DefaultImageServerUrl = "http://127.0.0.1:8188";
    private const string GeneratedPictureDirectory = "E:/Dev/maxhanna/maxhanna.client/src/assets/Uploads/Generated/";
    private readonly string _memeDirectory = "E:/Dev/maxhanna/maxhanna.client/src/assets/Uploads/Meme/";
    private readonly string _generatedDirectory = "E:/Dev/maxhanna/maxhanna.client/src/assets/Uploads/Generated/";
    public AiController(Log log, IConfiguration config, KrakenService krakenService, SitemapService sitemap)
    {
      _log = log;
      _config = config;
      _krakenService = krakenService;
      _sitemap = sitemap;
      _httpClient = new HttpClient
      {
        Timeout = TimeSpan.FromMinutes(20)
      };
      _visionHttpClient = new HttpClient
      {
        Timeout = TimeSpan.FromMinutes(40)
      };
      _maxVisionThumbnails = _config.GetValue<int?>("Ai:MaxVisionThumbnails") ?? 5;
      _maxCombinedImageBytes = _config.GetValue<long?>("Ai:MaxCombinedImageBytes") ?? 4_000_000;
    }
    [HttpPost("/Ai/SendMessageToAi", Name = "SendMessageToAi")]
    public async Task<IActionResult> SendMessageToAi([FromBody] AiRequest request, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      try
      {
        if (request.UserId != 0)
        {
          if (!await _log.ValidateUserLoggedIn(request.UserId, encryptedUserIdHeader))
            return StatusCode(500, "Access Denied.");
        }
        if (request == null || (string.IsNullOrWhiteSpace(request.Message) && request.FileId == null))
        {
          return BadRequest("Message cannot be empty.");
        }
        bool hasExceeded = await HasExceededUsageLimit("text", request.UserId);
        if (hasExceeded)
        {
          return StatusCode(429, new { Reply = "You have exceeded the maximum number of text requests for this hour." });
        }
        string basePrompt = await BuildPromptWithModifiers(request);
        var fullResponse = await SendChatToAI(basePrompt);
        return Ok(new { Reply = fullResponse });
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error in SendMessageToAi: {ex.Message}", null, "AiController", true);
        return StatusCode(500, new { Reply = "Internal server error." });
      }
    }
    [HttpPost("/Ai/ExtractRecipe", Name = "ExtractRecipe")]
    public async Task<IActionResult> ExtractRecipe([FromBody] RecipeExtractionRequest request, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      try
      {
        if (request == null || string.IsNullOrWhiteSpace(request.Content))
          return BadRequest("Recipe content cannot be empty.");
        if (request.Content.Length > 100_000)
          return BadRequest("Recipe content is too long.");
        if (request.UserId != 0 && !await _log.ValidateUserLoggedIn(request.UserId, encryptedUserIdHeader))
          return StatusCode(500, "Access Denied.");
        if (await HasExceededUsageLimit("text", request.UserId))
          return StatusCode(429, new { error = "You have exceeded the maximum number of text requests for this hour." });
        const string instructions = "You extract structured recipe data from pasted text. " +
          "The text may contain headings, ingredient quantities, cooking instructions, captions, and unrelated formatting.\n" +
          "Return ONLY one valid JSON object with exactly these fields:\n" +
          "{\"isRecipe\":true,\"name\":\"\",\"description\":\"\",\"ingredients\":[],\"instructions\":[],\"tags\":[]}\n" +
          "Set isRecipe to false when the content is not a recipe. Use empty strings or arrays for fields that are not present. " +
          "Keep ingredient quantities in each ingredient string, preserve instruction order, and do not invent missing details. " +
          "The description should contain useful introductory or serving information, but never duplicate the ingredient or instruction lists.";
        var prompt = instructions + "\n\nContent to extract:\n" + request.Content;
        var aiText = await SendChatToAI(prompt);
        var parsed = ParseRecipeExtraction(aiText);
        if (parsed == null)
          return StatusCode(502, new { error = "The AI returned an invalid recipe structure." });
        return Ok(parsed);
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error in ExtractRecipe: {ex.Message}", request?.UserId ?? 0, "AiController", true);
        return StatusCode(500, new { error = "Recipe extraction failed." });
      }
    }
    private static RecipeExtractionResult? ParseRecipeExtraction(string? aiText)
    {
      if (string.IsNullOrWhiteSpace(aiText)) return null;
      var json = aiText.Trim();
      if (json.StartsWith("```") && json.EndsWith("```"))
      {
        var firstNewLine = json.IndexOf('\n');
        json = firstNewLine >= 0 ? json[(firstNewLine + 1)..^3].Trim() : json[3..^3].Trim();
      }
      try
      {
        using var document = JsonDocument.Parse(json);
        var root = document.RootElement;
        if (root.ValueKind != JsonValueKind.Object) return null;
        return new RecipeExtractionResult
        {
          IsRecipe = root.TryGetProperty("isRecipe", out var isRecipe) && isRecipe.ValueKind == JsonValueKind.True,
          Name = GetJsonString(root, "name"),
          Description = GetJsonString(root, "description"),
          Ingredients = GetJsonStringList(root, "ingredients"),
          Instructions = GetJsonStringList(root, "instructions"),
          Tags = GetJsonStringList(root, "tags")
        };
      }
      catch (JsonException)
      {
        return null;
      }
    }
    private static string GetJsonString(JsonElement root, string property)
    {
      return root.TryGetProperty(property, out var value) && value.ValueKind == JsonValueKind.String
        ? value.GetString()?.Trim() ?? string.Empty
        : string.Empty;
    }
    private static List<string> GetJsonStringList(JsonElement root, string property)
    {
      if (!root.TryGetProperty(property, out var value) || value.ValueKind != JsonValueKind.Array)
        return new List<string>();
      return value.EnumerateArray()
        .Where(item => item.ValueKind == JsonValueKind.String)
        .Select(item => item.GetString()?.Trim() ?? string.Empty)
        .Where(item => !string.IsNullOrWhiteSpace(item))
        .ToList();
    }
    [HttpPost("/Ai/StreamChat", Name = "StreamChat")]
    public async Task StreamChat([FromBody] AiRequest request, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      Response.Headers.Append("Content-Type", "text/event-stream");
      Response.Headers.Append("Cache-Control", "no-cache, no-transform");
      Response.Headers.Append("Connection", "keep-alive");
      Response.Headers.Append("X-Accel-Buffering", "no");
      var ct = HttpContext.RequestAborted;
      try
      {
        if (request == null || (string.IsNullOrWhiteSpace(request.Message) && request.FileId == null))
        {
          await WriteSseEventAsync("error", "{\"error\":\"Message cannot be empty.\"}");
          await Response.Body.FlushAsync(ct);
          return;
        }
        if (request.UserId != 0)
        {
          if (!await _log.ValidateUserLoggedIn(request.UserId, encryptedUserIdHeader))
          {
            await WriteSseEventAsync("error", "{\"error\":\"Access Denied.\"}");
            await Response.Body.FlushAsync(ct);
            return;
          }
        }
        if (await HasExceededUsageLimit("text", request.UserId))
        {
          await WriteSseEventAsync("error", "{\"error\":\"You have exceeded the maximum number of text requests for this hour.\"}");
          await Response.Body.FlushAsync(ct);
          return;
        }
        string basePrompt = await BuildPromptWithModifiers(request);
        var fullResponse = await StreamChatToAI(basePrompt, async (token, tokenCt) =>
        {
          var tokenJson = JsonSerializer.Serialize(new { text = token });
          await WriteSseEventAsync("token", tokenJson);
          await Response.Body.FlushAsync(tokenCt);
        }, ct,
          model: CleanChatModel(request.Model),
          temperature: request.Temperature,
          topP: request.TopP,
          maxTokens: request.MaxTokens,
          seed: request.Seed);
        if (string.IsNullOrEmpty(fullResponse))
        {
          await WriteSseEventAsync("error", "{\"error\":\"The AI returned an empty response. The model may be busy. Try again.\"}");
        }
        else
        {
          var doneJson = JsonSerializer.Serialize(new { reply = fullResponse });
          await WriteSseEventAsync("done", doneJson);
        }
        await Response.Body.FlushAsync(ct);
      }
      catch (OperationCanceledException)
      {
        // Client disconnected — expected.
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error in StreamChat: {ex.Message}", request?.UserId ?? 0, "AiController", true);
        await WriteSseEventAsync("error", $"{{\"error\":\"{EscapeJsonString(ex.Message)}\"}}");
        await Response.Body.FlushAsync(ct);
      }
    }
    /// <summary>
    /// Applies the MaxCount length modifiers and prepends any media description.
    /// Shared by SendMessageToAi and StreamChat so the two endpoints can't drift.
    /// </summary>
    private async Task<string> BuildPromptWithModifiers(AiRequest request)
    {
      string basePrompt = request.Message;
      // Handle length modifiers
      switch (request.MaxCount)
      {
        case 30: // Super short
          basePrompt += "\n\nRespond in one concise sentence. Do not elaborate.";
          break;
        case 200: // Short
          basePrompt += "\n\nRespond briefly. Keep it to a few sentences and avoid unnecessary detail.";
          break;
        case 450: // Medium
          basePrompt += "\n\nRespond with a moderate amount of detail. Two to three paragraphs is ideal.";
          break;
        case 600: // Long
          basePrompt += "\n\nRespond in detail. Feel free to explain thoroughly and give multiple examples if needed.";
          break;
        case 0: // Unfiltered
                // No modification - allow model to respond freely
          break;
        default:
          basePrompt += "\n\nRespond briefly.";
          break;
      }
      if (request.FileId.HasValue)
      {
        var descRes = await DescribeMedia(request.FileId.GetValueOrDefault(0));
        if (!string.IsNullOrEmpty(descRes))
        {
          // Incorporate media analysis into the prompt
          basePrompt = $"Media analysis: {descRes}\n\nUser question: {basePrompt}";
        }
        else
        {
          _ = _log.Db($"Media analysis failed: no response.", null, "AiController", true);
        }
      }
      return basePrompt;
    }
    private async Task WriteSseEventAsync(string eventType, string data)
    {
      var bytes = Encoding.UTF8.GetBytes($"event: {eventType}\ndata: {data}\n\n");
      await Response.Body.WriteAsync(bytes);
    }
    private static string EscapeJsonString(string text)
    {
      return text
        .Replace("\\", "\\\\")
        .Replace("\"", "\\\"")
        .Replace("\n", "\\n")
        .Replace("\r", "\\r")
        .Replace("\t", "\\t");
    }
    [HttpPost("/Ai/ChatMessage", Name = "ChatMessage")]
    public async Task<IActionResult> ChatMessage([FromBody] JsonElement requestBody)
    {
      try
      {
        var ollamaBaseUrl = LocalAiBaseUrl;
        var chatModel = ReadChatModel(requestBody) ?? LocalAiModel;
        if (!requestBody.TryGetProperty("messages", out var messages))
          return BadRequest(new { error = "No messages were sent." });
        // "stream": true asks for the answer as event-stream tokens, the same
        // frames /Ai/StreamChat sends, so the text shows while it is written.
        var wantsStream = requestBody.TryGetProperty("stream", out var streamFlag)
          && streamFlag.ValueKind == JsonValueKind.True;
        // The General tab's Host AI popup can tune the call: which local model
        // answers, how warm the words are, how wide the choice runs, how long a
        // reply may be, and the seed that makes a reply repeatable.
        var payload = new JsonObject
        {
          ["model"] = chatModel,
          ["messages"] = JsonNode.Parse(messages.GetRawText()),
          ["stream"] = wantsStream,
          ["keep_alive"] = "25m"
        };
        AddNumber(payload, "temperature", ReadNumber(requestBody, "temperature"), 0, 2);
        AddNumber(payload, "top_p",
          ReadNumber(requestBody, "topP") ?? ReadNumber(requestBody, "top_p"), 0, 1);
        AddNumber(payload, "max_tokens",
          ReadNumber(requestBody, "maxTokens") ?? ReadNumber(requestBody, "max_tokens"), 1, 8192);
        AddNumber(payload, "seed", ReadNumber(requestBody, "seed"), 0, int.MaxValue);
        if (wantsStream)
        {
          Response.Headers.Append("Content-Type", "text/event-stream");
          Response.Headers.Append("Cache-Control", "no-cache, no-transform");
          Response.Headers.Append("X-Accel-Buffering", "no");
          var ct = HttpContext.RequestAborted;
          try
          {
            using var streamReq = new HttpRequestMessage(HttpMethod.Post, $"{ollamaBaseUrl}/chat/completions")
            {
              Content = new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json")
            };
            using var streamResp = await _httpClient.SendAsync(
              streamReq, HttpCompletionOption.ResponseHeadersRead, ct);
            if (!streamResp.IsSuccessStatusCode)
            {
              var errBody = await streamResp.Content.ReadAsStringAsync(ct);
              _ = _log.Db($"Chat AI stream error {(int)streamResp.StatusCode}: {errBody}", null, "AiController", true);
              await WriteSseEventAsync("error", "{\"error\":\"Chat AI unavailable\"}");
              await Response.Body.FlushAsync(ct);
              return new EmptyResult();
            }
            var streamedReply = await ReadChatCompletionStream(streamResp, async (token, tokenCt) =>
            {
              await WriteSseEventAsync("token", JsonSerializer.Serialize(new { text = token }));
              await Response.Body.FlushAsync(tokenCt);
            }, ct);
            if (string.IsNullOrEmpty(streamedReply))
              await WriteSseEventAsync("error", "{\"error\":\"The AI returned an empty response. The model may be busy. Try again.\"}");
            else
              await WriteSseEventAsync("done", JsonSerializer.Serialize(new { reply = streamedReply }));
            await Response.Body.FlushAsync(ct);
          }
          catch (OperationCanceledException)
          {
            // Client disconnected — expected.
          }
          catch (Exception ex)
          {
            _ = _log.Db($"Error in ChatMessage stream: {ex.Message}", null, "AiController", true);
            await WriteSseEventAsync("error", $"{{\"error\":\"{EscapeJsonString(ex.Message)}\"}}");
            await Response.Body.FlushAsync(ct);
          }
          return new EmptyResult();
        }
        var jsonContent = new StringContent(
          payload.ToJsonString(),
          Encoding.UTF8,
          "application/json"
        );
        using var httpReq = new HttpRequestMessage(HttpMethod.Post, $"{ollamaBaseUrl}/chat/completions")
        {
          Content = jsonContent
        };
        var response = await _httpClient.SendAsync(httpReq);
        var respBody = await response.Content.ReadAsStringAsync();
        if (!response.IsSuccessStatusCode)
        {
          _ = _log.Db($"Chat AI error {(int)response.StatusCode}: {respBody}", null, "AiController", true);
          return StatusCode((int)response.StatusCode, new { error = "Chat AI unavailable" });
        }
        return Content(respBody, "application/json");
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error in ChatMessage: {ex.Message}", null, "AiController", true);
        return StatusCode(500, new { error = "Chat AI unavailable" });
      }
    }
    /// <summary>
    /// A short, in-character answer from a town NPC. The fast model is used so
    /// the reply can appear over the NPC's head while the player waits. A signed
    /// in player gets one private memory per NPC, so Akara never remembers what
    /// Charsi was told.
    /// </summary>
    /// <summary>
    /// One short reply from the fast model for a server-side caller. The HTTP
    /// action below uses this same method, so both paths share one prompt path.
    /// </summary>
    [NonAction]
    public async Task<string?> SendQuickChat(string message, CancellationToken cancellationToken = default)
    {
      var reply = await SendChatToAI(message, model: LocalFastModel, cancellationToken: cancellationToken);
      if (string.IsNullOrWhiteSpace(reply) || reply == "Service unavailable.") return null;
      return reply;
    }
    [HttpPost("/Ai/SendQuickChat", Name = "SendQuickChat")]
    public async Task<IActionResult> SendQuickChatToAI(
      [FromBody] QuickChatRequest request,
      [FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
    {
      try
      {
        if (request == null || string.IsNullOrWhiteSpace(request.Message))
          return BadRequest(new { error = "Message cannot be empty." });
        var message = request.Message.Trim();
        if (message.Any(char.IsControl))
          return BadRequest(new { error = "Invalid message." });
        var userId = Math.Max(0, request.UserId);
        if (userId > 0 && !await _log.ValidateUserLoggedIn(userId, encryptedUserIdHeader ?? string.Empty))
          return Unauthorized();
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(HttpContext.RequestAborted);
        cts.CancelAfter(TimeSpan.FromSeconds(20));
        var reply = await SendQuickChat(message, cts.Token);
        if (reply is null)
          return StatusCode(502, new { error = "The NPC has nothing to say just now." });
        return Ok(new { reply });
      }
      catch (OperationCanceledException)
      {
        return StatusCode(504, new { error = "The system took too long to answer." });
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error in SendQuickChat: {ex.Message}", null, "AiController", true);
        return StatusCode(500, new { error = "The system has returned an error." });
      }
    }
    /// <summary>
    /// A short, in-character answer from a town NPC. The fast model is used so
    /// the reply can appear over the NPC's head while the player waits. A signed
    /// in player gets one private memory per NPC, so Akara never remembers what
    /// Charsi was told.
    /// </summary>
    [HttpPost("/Ai/NpcChat", Name = "NpcChat")]
    public async Task<IActionResult> NpcChat(
      [FromBody] NpcChatRequest request,
      [FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
    {
      try
      {
        if (request == null || string.IsNullOrWhiteSpace(request.Message))
          return BadRequest(new { error = "Message cannot be empty." });
        var npc = (request.Npc ?? string.Empty).Trim();
        if (npc.Length == 0 || npc.Length > 60)
          return BadRequest(new { error = "NPC name is required." });
        var message = request.Message.Trim();
        if (message.Length > 500 || message.Any(char.IsControl))
          return BadRequest(new { error = "Invalid NPC message." });
        var userId = Math.Max(0, request.UserId);
        if (userId > 0 && !await _log.ValidateUserLoggedIn(userId, encryptedUserIdHeader ?? string.Empty))
          return Unauthorized();
        var area = string.IsNullOrWhiteSpace(request.Area) ? "a town in Sanctuary" : request.Area.Trim();
        if (area.Length > 80) area = area[..80];
        var slug = NpcChatProfiles.ResolveSlug(request.Slug, npc);
        var history = new List<NpcChatMemory>();
        if (userId > 0)
        {
          try
          {
            history = await LoadNpcChatHistoryAsync(userId, slug);
          }
          catch (Exception ex)
          {
            _ = _log.Db($"NPC chat history read failed for {slug}: {ex.Message}", userId, "AI", true);
          }
        }
        var chatMessages = NpcChatProfiles.BuildChatMessages(request, npc, area, message, history);
        if (userId > 0)
        {
          try { await SaveNpcChatMessageAsync(userId, slug, request, "user", message); }
          catch (Exception ex) { _ = _log.Db($"NPC chat user memory failed for {slug}: {ex.Message}", userId, "AI", true); }
        }
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(HttpContext.RequestAborted);
        cts.CancelAfter(TimeSpan.FromSeconds(20));
        var reply = await SendChatToAIMessages(chatMessages, model: LocalFastModel, cancellationToken: cts.Token);
        reply = CleanNpcReply(reply, npc);
        if (string.IsNullOrWhiteSpace(reply) || reply == "Service unavailable.")
          return StatusCode(502, new { error = "The NPC has nothing to say just now." });
        if (userId > 0)
        {
          try { await SaveNpcChatMessageAsync(userId, slug, request, "assistant", reply); }
          catch (Exception ex) { _ = _log.Db($"NPC chat reply memory failed for {slug}: {ex.Message}", userId, "AI", true); }
        }
        return Ok(new { reply });
      }
      catch (OperationCanceledException)
      {
        return StatusCode(504, new { error = "The NPC took too long to answer." });
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error in NpcChat: {ex.Message}", null, "AiController", true);
        return StatusCode(500, new { error = "The NPC has nothing to say just now." });
      }
    }
    /// <summary>
    /// The same NPC reply as /Ai/NpcChat, sent as event-stream tokens so the line
    /// can appear over the NPC's head while the fast model writes it. Sends
    /// event: token {text} for each piece, then event: done {reply} with the
    /// cleaned line, or event: error {error} when there is no line to give.
    /// </summary>
    [HttpPost("/Ai/NpcChatStream", Name = "NpcChatStream")]
    public async Task NpcChatStream(
      [FromBody] NpcChatRequest request,
      [FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
    {
      Response.Headers.Append("Content-Type", "text/event-stream");
      Response.Headers.Append("Cache-Control", "no-cache, no-transform");
      Response.Headers.Append("Connection", "keep-alive");
      Response.Headers.Append("X-Accel-Buffering", "no");
      var ct = HttpContext.RequestAborted;
      var userId = 0;
      try
      {
        if (request == null || string.IsNullOrWhiteSpace(request.Message))
        {
          await WriteSseEventAsync("error", JsonSerializer.Serialize(new { error = "Message cannot be empty." }));
          await Response.Body.FlushAsync(ct);
          return;
        }
        var npc = (request.Npc ?? string.Empty).Trim();
        if (npc.Length == 0 || npc.Length > 60)
        {
          await WriteSseEventAsync("error", JsonSerializer.Serialize(new { error = "NPC name is required." }));
          await Response.Body.FlushAsync(ct);
          return;
        }
        var message = request.Message.Trim();
        if (message.Length > 500 || message.Any(char.IsControl))
        {
          await WriteSseEventAsync("error", JsonSerializer.Serialize(new { error = "Invalid NPC message." }));
          await Response.Body.FlushAsync(ct);
          return;
        }
        userId = Math.Max(0, request.UserId);
        if (userId > 0 && !await _log.ValidateUserLoggedIn(userId, encryptedUserIdHeader ?? string.Empty))
        {
          await WriteSseEventAsync("error", JsonSerializer.Serialize(new { error = "Access Denied." }));
          await Response.Body.FlushAsync(ct);
          return;
        }
        var area = string.IsNullOrWhiteSpace(request.Area) ? "a town in Sanctuary" : request.Area.Trim();
        if (area.Length > 80) area = area[..80];
        var slug = NpcChatProfiles.ResolveSlug(request.Slug, npc);
        var history = new List<NpcChatMemory>();
        if (userId > 0)
        {
          try
          {
            history = await LoadNpcChatHistoryAsync(userId, slug);
          }
          catch (Exception ex)
          {
            _ = _log.Db($"NPC chat history read failed for {slug}: {ex.Message}", userId, "AI", true);
          }
        }
        var chatMessages = NpcChatProfiles.BuildChatMessages(request, npc, area, message, history);
        if (userId > 0)
        {
          try { await SaveNpcChatMessageAsync(userId, slug, request, "user", message); }
          catch (Exception ex) { _ = _log.Db($"NPC chat user memory failed for {slug}: {ex.Message}", userId, "AI", true); }
        }
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(TimeSpan.FromSeconds(20));
        var streamed = await StreamChatToAIMessages(chatMessages, async (token, tokenCt) =>
        {
          await WriteSseEventAsync("token", JsonSerializer.Serialize(new { text = token }));
          await Response.Body.FlushAsync(tokenCt);
        }, cancellationToken: cts.Token, model: LocalFastModel);
        var reply = CleanNpcReply(streamed, npc);
        if (string.IsNullOrWhiteSpace(reply) || reply == "Service unavailable.")
        {
          await WriteSseEventAsync("error", JsonSerializer.Serialize(new { error = "The NPC has nothing to say just now." }));
          await Response.Body.FlushAsync(ct);
          return;
        }
        if (userId > 0)
        {
          try { await SaveNpcChatMessageAsync(userId, slug, request, "assistant", reply); }
          catch (Exception ex) { _ = _log.Db($"NPC chat reply memory failed for {slug}: {ex.Message}", userId, "AI", true); }
        }
        await WriteSseEventAsync("done", JsonSerializer.Serialize(new { reply }));
        await Response.Body.FlushAsync(ct);
      }
      catch (OperationCanceledException)
      {
        // Client disconnected, or the 20 second cap ran out.
        if (!ct.IsCancellationRequested)
        {
          try
          {
            await WriteSseEventAsync("error", JsonSerializer.Serialize(new { error = "The NPC took too long to answer." }));
            await Response.Body.FlushAsync(ct);
          }
          catch { }
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error in NpcChatStream: {ex.Message}", userId, "AiController", true);
        try
        {
          await WriteSseEventAsync("error", JsonSerializer.Serialize(new { error = "The NPC has nothing to say just now." }));
          await Response.Body.FlushAsync(ct);
        }
        catch { }
      }
    }
    /// <summary>Reads only this player's last few talks with this one NPC.</summary>
    private async Task<List<NpcChatMemory>> LoadNpcChatHistoryAsync(int userId, string slug)
    {
      await using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      await conn.OpenAsync();
      const string sql = @"SELECT role, content
        FROM maxhanna.d2_npc_chat_messages
        WHERE user_id = @UserId AND npc_slug = @Slug
        ORDER BY id DESC
        LIMIT 24;";
      await using var cmd = new MySqlCommand(sql, conn);
      cmd.Parameters.AddWithValue("@UserId", userId);
      cmd.Parameters.AddWithValue("@Slug", slug);
      var history = new List<NpcChatMemory>();
      await using var reader = await cmd.ExecuteReaderAsync();
      while (await reader.ReadAsync())
      {
        history.Add(new NpcChatMemory(reader.GetString("role"), reader.GetString("content")));
      }
      history.Reverse();
      return history;
    }
    /// <summary>Writes one line into this player's private history with this NPC.</summary>
    private async Task SaveNpcChatMessageAsync(
      int userId,
      string slug,
      NpcChatRequest request,
      string role,
      string content)
    {
      await using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      await conn.OpenAsync();
      const string sql = @"INSERT INTO maxhanna.d2_npc_chat_messages
        (user_id, npc_slug, character_name, act, difficulty, role, content, created_at)
        VALUES (@UserId, @Slug, @CharacterName, @Act, @Difficulty, @Role, @Content, UTC_TIMESTAMP(3));";
      await using var cmd = new MySqlCommand(sql, conn);
      var characterName = (request.PlayerName ?? string.Empty).Trim();
      if (characterName.Length > 64) characterName = characterName[..64];
      var difficulty = (request.Difficulty ?? string.Empty).Trim().ToLowerInvariant();
      if (difficulty.Length > 16) difficulty = difficulty[..16];
      if (difficulty.Length == 0) difficulty = "normal";
      if (content.Length > 2000) content = content[..2000];
      cmd.Parameters.AddWithValue("@UserId", userId);
      cmd.Parameters.AddWithValue("@Slug", slug);
      cmd.Parameters.AddWithValue("@CharacterName", characterName);
      cmd.Parameters.AddWithValue("@Act", Math.Clamp(request.Act, 1, 5));
      cmd.Parameters.AddWithValue("@Difficulty", difficulty);
      cmd.Parameters.AddWithValue("@Role", role);
      cmd.Parameters.AddWithValue("@Content", content);
      await cmd.ExecuteNonQueryAsync();
    }
    /// <summary>
    /// Keeps an NPC line to one clean sentence pair: no name prefix, no model
    /// chatter, no quoted label, and no run-on paragraph over the NPC's head.
    /// </summary>
    private static string CleanNpcReply(string? reply, string npc)
    {
      if (string.IsNullOrWhiteSpace(reply)) return string.Empty;
      var line = reply.Replace("\r", " ").Replace("\n", " ").Trim();
      line = line.Trim('"', '\'', '“', '”', '‘', '’', ' ');
      if (line.StartsWith($"{npc}:", StringComparison.OrdinalIgnoreCase))
        line = line[(npc.Length + 1)..].Trim();
      if (line.StartsWith("NPC:", StringComparison.OrdinalIgnoreCase))
        line = line[4..].Trim();
      line = line.Trim('"', '\'', '“', '”', '‘', '’', ' ');
      line = Regex.Replace(line, "\\s+", " ");
      if (line.Length <= 220) return line;
      var cut = line.LastIndexOfAny(new[] { '.', '!', '?' }, 219);
      if (cut > 40) return line[..(cut + 1)].Trim();
      return line[..220].TrimEnd() + "…";
    }
    /// <summary>
    /// Draws one picture from a text prompt with a ComfyUI workflow, saves the
    /// PNG in the upload tree, and answers with its URL. A base picture in the
    /// request draws from that picture instead. Same request as before:
    /// ComfyUI replaced the Stable Diffusion web UI that used to answer here.
    /// </summary>
    [HttpPost("/Ai/GenerateImageWithAi", Name = "GenerateImageWithAi")]
    public async Task<IActionResult> GenerateImageWithAi([FromBody] GenerateImageRequest request)
    {
      ComfyImageProgress? progress = null;
      try
      {
        var startedUtc = DateTime.UtcNow;
        if (request == null || string.IsNullOrWhiteSpace(request.Message))
        {
          return BadRequest(new { error = "Say what to draw." });
        }
        var prompt = request.Message.Trim();
        if (prompt.Length > 1200) prompt = prompt[..1200];
        var comfyUrl = (_config.GetValue<string>("Ai:ImageServerUrl") ?? DefaultImageServerUrl).TrimEnd('/');
        // Every knob the client sent, clamped to what the graph can do. The
        // popup's defaults leave each one empty, so an ordinary request keeps
        // the graph's own settings.
        var options = PictureOptions.From(request);
        var enhance = request.Enhance ?? true;
        // A base picture turns the same request into an image-to-image pass:
        // the web UI keeps that picture's shape and lays the prompt over it.
        byte[]? initBytes;
        try
        {
          initBytes = DecodeInitImage(request.InitImage);
        }
        catch (ArgumentException ex)
        {
          return BadRequest(new { error = ex.Message });
        }
        byte[]? modelBytes = null;
        if (initBytes is null && !string.IsNullOrWhiteSpace(request.InitModelUrl))
        {
          try
          {
            modelBytes = ReadGeneratedModel(request.InitModelUrl);
          }
          catch (PictureServerException ex)
          {
            return BadRequest(new { error = ex.Message });
          }
        }
        progress = BeginImageProgress(request.ProgressId);
        // ComfyUI draws by running a workflow graph. Text alone goes to the
        // fast 8-step Z-Image-Turbo graph; a base picture goes to FLUX Kontext,
        // which edits the picture and keeps its subject.
        // The words actually sent to the picture model. An edit may get a
        // longer, clearer prompt from the text model first.
        var sentPrompt = prompt;
        byte[] bytes;
        try
        {
          if (initBytes is null && modelBytes is not null)
          {
            progress?.SetStage("Loading your 3D model…");
            var modelExtension = Path.GetExtension((request.InitModelUrl ?? string.Empty).Split('?')[0]).ToLowerInvariant();
            if (string.IsNullOrWhiteSpace(modelExtension)) modelExtension = ".glb";
            var uploadedModel = await ComfyUploadModel(comfyUrl, modelBytes, modelExtension);
            var renderWorkflow = BuildLoad3DRenderWorkflow(uploadedModel);
            initBytes = await ComfyRun(comfyUrl, renderWorkflow, progress);
          }
          if (initBytes is null)
          {
            sentPrompt = enhance ? await EnhanceTextToImagePrompt(prompt) : prompt;
            _ = _log.Db($"Text-to-image prompt, original: {prompt}", request.UserId, "AiController", true);
            _ = _log.Db($"Text-to-image prompt, sent: {sentPrompt}", request.UserId, "AiController", true);
            bytes = await ComfyDrawFromZImageTurbo(comfyUrl, sentPrompt, options, progress);
          }
          else
          {
            sentPrompt = enhance ? await EnhanceEditPromptForKontext(prompt) : prompt;
            _ = _log.Db($"Kontext prompt, original: {prompt}", request.UserId, "AiController", true);
            _ = _log.Db($"Kontext prompt, sent: {sentPrompt}", request.UserId, "AiController", true);
            bytes = await ComfyEditWithFluxKontext(comfyUrl, sentPrompt, initBytes, options, progress);
          }
        }
        catch (PictureServerException ex)
        {
          return GenerationFailure(progress, ex.Message, "Image AI error");
        }
        catch (HttpRequestException)
        {
          progress?.Fail("Error");
          _ = _log.Db($"Image AI error: no answer from {comfyUrl}", null, "AiController", true);
          return StatusCode(502, new { error = $"ComfyUI did not answer at {comfyUrl}. Start ComfyUI and try again." });
        }
        // Register the picture in file_uploads the same way /File/Upload does,
        // so the file browser and the rest of the site can find it. The picture
        // is a public asset, so the row is public.
        int? width = null;
        int? height = null;
        try
        {
          using var ms = new MemoryStream(bytes);
          var info = new MagickImageInfo(ms);
          if (info.Width > 0 && info.Height > 0)
          {
            width = (int)info.Width;
            height = (int)info.Height;
          }
        }
        catch { }
        var name = await SaveGeneratedFile(request.UserId, "picture", bytes, ".png", width: width, height: height);
        var durationMs = (int)Math.Max(0, (DateTime.UtcNow - startedUtc).TotalMilliseconds);
        progress?.Complete();
        return Ok(new
        {
          Prompt = sentPrompt,
          ImageUrl = $"/assets/Uploads/Generated/{name}",
          ImageToImage = initBytes is not null,
          DurationMs = durationMs
        });
      }
      catch (Exception ex)
      {
        progress?.Fail("Error");
        _ = _log.Db($"Error in GenerateImageWithAi: {ex.Message}", null, "AiController", true);
        return StatusCode(500, new { error = "The picture server is unavailable." });
      }
    }
    /// <summary>A Wan 2.2 clip is short and costly, so one request stops at 8 seconds.</summary>
    private const int ComfyVideoMaxSeconds = 8;
    /// <summary>Five seconds is 81 frames at 16 frames a second: one clip that fits most cards.</summary>
    private const int ComfyVideoDefaultSeconds = 5;
    /// <summary>Wan 2.2 writes 16 frames a second.</summary>
    private const int ComfyVideoFps = 16;
    /// <summary>The largest reference video a video request may carry.</summary>
    private const int MaxVideoUploadBytes = 30 * 1024 * 1024;
    /// <summary>Stage labels for the nodes of the Wan 2.2 video workflow.</summary>
    private static readonly IReadOnlyDictionary<string, string> VideoNodeStages = new Dictionary<string, string>
    {
      ["1"] = "Loading high noise model…",
      ["2"] = "Loading low noise model…",
      ["3"] = "Loading text encoder…",
      ["4"] = "Loading VAE…",
      ["5"] = "Loading high noise speed LoRA…",
      ["6"] = "Loading low noise speed LoRA…",
      ["7"] = "Preparing video model…",
      ["8"] = "Preparing video model…",
      ["9"] = "Reading the prompt…",
      ["10"] = "Reading the negative prompt…",
      ["11"] = "Preparing video frames…",
      ["14"] = "Decoding video…",
      ["15"] = "Encoding video…",
      ["16"] = "Saving video…",
    };
    /// <summary>Stage labels for the nodes of the Wan 2.2 Fun Control video workflow.</summary>
    private static readonly IReadOnlyDictionary<string, string> VideoToVideoNodeStages = new Dictionary<string, string>
    {
      ["1"] = "Loading high noise model…",
      ["2"] = "Loading low noise model…",
      ["3"] = "Loading text encoder…",
      ["4"] = "Loading VAE…",
      ["5"] = "Loading high noise speed LoRA…",
      ["6"] = "Loading low noise speed LoRA…",
      ["7"] = "Preparing video model…",
      ["8"] = "Preparing video model…",
      ["9"] = "Reading the prompt…",
      ["10"] = "Reading the negative prompt…",
      ["11"] = "Reading the reference video…",
      ["12"] = "Reading the reference video…",
      ["13"] = "Preparing video guidance…",
      ["16"] = "Decoding video…",
      ["17"] = "Encoding video…",
      ["18"] = "Saving video…",
    };
    /// <summary>Stage labels for the nodes of the Wan 2.2 image-to-video workflow.</summary>
    private static readonly IReadOnlyDictionary<string, string> ImageToVideoNodeStages = new Dictionary<string, string>
    {
      ["1"] = "Loading high noise model…",
      ["2"] = "Loading low noise model…",
      ["3"] = "Loading text encoder…",
      ["4"] = "Loading VAE…",
      ["5"] = "Loading high noise speed LoRA…",
      ["6"] = "Loading low noise speed LoRA…",
      ["7"] = "Preparing video model…",
      ["8"] = "Preparing video model…",
      ["9"] = "Reading the prompt…",
      ["10"] = "Reading the negative prompt…",
      ["11"] = "Reading the reference picture…",
      ["12"] = "Preparing video frames…",
      ["15"] = "Decoding video…",
      ["16"] = "Encoding video…",
      ["17"] = "Saving video…",
    };
    /// <summary>Stage labels for the nodes of the combined TRELLIS.2 / Pixal3D workflow.</summary>
    private static readonly IReadOnlyDictionary<string, string> ThreeDNodeStages = new Dictionary<string, string>
    {
      ["3"] = "Generating 3D shape…",
      ["4"] = "Building 3D mesh…",
      ["12"] = "Generating 3D textures…",
      ["15"] = "Loading vision encoder…",
      ["18"] = "Refining 3D shape…",
      ["23"] = "Refining 3D textures…",
      ["40"] = "Loading TRELLIS.2 model…",
      ["55"] = "Loading geometry model…",
      ["56"] = "Estimating camera angle…",
      ["87"] = "Preparing 3D shape…",
      ["91"] = "Preparing 3D shape details…",
      ["92"] = "Decoding 3D shape…",
      ["93"] = "Decoding 3D textures…",
      ["94"] = "Upsampling 3D shape…",
      ["98"] = "Preparing 3D texture details…",
      ["108"] = "Preparing 3D model…",
      ["117"] = "Loading shape VAE…",
      ["118"] = "Loading texture VAE…",
      ["119"] = "Decoding 3D shape…",
      ["122"] = "Loading reference picture…",
      ["125"] = "Preparing 3D model…",
      ["126"] = "Preparing 3D model…",
      ["147"] = "Baking 3D textures…",
      ["164"] = "Baking base color…",
      ["186"] = "Simplifying 3D mesh…",
      ["192"] = "Removing picture background…",
      ["193"] = "Loading background removal model…",
      ["196"] = "Unwrapping 3D texture map…",
      ["199"] = "Preparing 3D model…",
      ["202"] = "Measuring 3D mesh…",
      ["207"] = "Baking metal texture…",
      ["208"] = "Baking roughness texture…",
      ["210"] = "Applying textures to mesh…",
      ["224"] = "Baking normal map…",
      ["226"] = "Baking normal map…",
      ["233"] = "Baking ambient shading…",
      ["235"] = "Baking ambient shading…",
      ["238"] = "Smoothing mesh normals…",
      ["241"] = "Remeshing 3D shape…",
      ["242"] = "Estimating camera angle…",
      ["246"] = "Preparing 3D preview…",
      ["247"] = "Building raw 3D file…",
      ["248"] = "Preparing reference picture…",
      ["252"] = "Painting 3D mesh…",
      ["260"] = "Smoothing textured mesh…",
      ["261"] = "Rendering texture atlas…",
      ["262"] = "Rendering texture atlas…",
      ["279"] = "Preparing 3D model…",
      ["282"] = "Building untextured 3D file…",
      ["285"] = "Building 3D model file…",
      ["288"] = "Setting texture size…",
      ["298"] = "Preparing Pixal3D guidance…",
      ["299"] = "Preparing TRELLIS.2 guidance…",
      ["302"] = "Preparing reference picture…",
      ["303"] = "Preparing picture mask…",
      ["312"] = "Cropping reference picture…",
      ["314"] = "Preparing 3D guidance…",
      ["315"] = "Preparing 3D guidance…",
      ["316"] = "Preparing 3D model…",
      ["318"] = "Preparing 3D model…",
      ["319"] = "Loading Pixal3D model…",
      ["322"] = "Saving 3D model…",
      ["323"] = "Preparing 3D preview…",
    };
    /// <summary>File types a 3D workflow can save; the model file comes before preview pictures.</summary>
    private static readonly string[] ThreeDModelExtensions = { ".glb", ".gltf", ".obj", ".fbx", ".ply", ".stl", ".usdz" };
    /// <summary>
    /// The 3D workflow runs four samplers in turn.  Give each one a slice of
    /// the bar so the next sampler does not start again at zero.
    /// </summary>
    private static readonly IReadOnlyDictionary<string, (int Start, int End)> ThreeDSamplerRanges =
      new Dictionary<string, (int Start, int End)>
      {
        ["3"] = (0, 25),
        ["18"] = (25, 50),
        ["23"] = (50, 70),
        ["12"] = (70, 95),
      };
    /// <summary>
    /// Makes one 3D model from a text prompt: Z-Image-Turbo draws a reference
    /// picture, then the combined TRELLIS.2 / Pixal3D workflow in
    /// trellis2_api.json turns that picture into a 3D file.
    /// </summary>
    [HttpPost("/Ai/Generate3DWithAi", Name = "Generate3DWithAi")]
    public async Task<IActionResult> Generate3DWithAi([FromBody] Generate3DRequest request)
    {
      ComfyImageProgress? progress = null;
      try
      {
        var startedUtc = DateTime.UtcNow;
        if (request == null || string.IsNullOrWhiteSpace(request.Message))
        {
          return BadRequest(new { error = "Say what the 3D model should show." });
        }
        var prompt = request.Message.Trim();
        if (prompt.Length > 1200) prompt = prompt[..1200];
        var comfyUrl = (_config.GetValue<string>("Ai:ImageServerUrl") ?? DefaultImageServerUrl).TrimEnd('/');
        byte[]? initBytes = null;
        try
        {
          initBytes = DecodeInitImage(request.InitImage);
        }
        catch (ArgumentException ex)
        {
          return BadRequest(new { error = ex.Message });
        }
        if (initBytes is not null)
        {
          try
          {
            using var image = new MagickImage(initBytes);
            image.AutoOrient();
            image.Format = MagickFormat.Png;
            initBytes = image.ToByteArray();
          }
          catch (Exception ex)
          {
            _ = _log.Db($"3D attached picture error: {ex.Message}", request.UserId, "AiController", true);
            return BadRequest(new { error = "The attached picture is not readable." });
          }
        }
        byte[]? modelBytes = null;
        if (!string.IsNullOrWhiteSpace(request.InitModelUrl))
        {
          try
          {
            modelBytes = ReadGeneratedModel(request.InitModelUrl);
          }
          catch (PictureServerException ex)
          {
            return BadRequest(new { error = ex.Message });
          }
        }
        progress = BeginImageProgress(request.ProgressId);
        var subject = Clean3DRequest(prompt);
        var picturePrompt = $"{subject}, a single centered object, full object visible, isolated on a plain white background, soft studio lighting, high detail";
        const string negative = "multiple objects, cropped, cut off, text, watermark, busy background, people";
        _ = _log.Db($"3D model prompt, original: {prompt}", request.UserId, "AiController", true);
        _ = _log.Db(modelBytes is not null
          ? $"3D reference: previous model {request.InitModelUrl}"
          : initBytes is null
            ? $"3D reference picture prompt: {picturePrompt}"
            : "3D reference picture: attached picture", request.UserId, "AiController", true);
        byte[] bytes;
        string extension;
        try
        {
          byte[] referenceBytes;
          if (modelBytes is not null)
          {
            progress?.SetStage("Loading your 3D model…");
            var modelExtension = Path.GetExtension((request.InitModelUrl ?? string.Empty).Split('?')[0]).ToLowerInvariant();
            if (string.IsNullOrWhiteSpace(modelExtension)) modelExtension = ".glb";
            var uploadedModel = await ComfyUploadModel(comfyUrl, modelBytes, modelExtension);
            var renderWorkflow = BuildLoad3DRenderWorkflow(uploadedModel);
            var renderBytes = await ComfyRun(comfyUrl, renderWorkflow, progress);
            progress?.SetStage("Editing your 3D model…");
            var editOptions = new PictureOptions(1024, 1024, null, null, null, 1.0, ComfySeed(), null);
            referenceBytes = await ComfyEditWithFluxKontext(comfyUrl, prompt, renderBytes, editOptions, progress);
          }
          else if (initBytes is not null)
          {
            progress?.SetStage("Preparing your picture…");
            referenceBytes = initBytes;
          }
          else
          {
            progress?.SetStage("Drawing reference picture…");
            var pictureOptions = new PictureOptions(1024, 1024, null, null, null, 1.0, ComfySeed(), negative);
            referenceBytes = await ComfyDrawFromZImageTurbo(comfyUrl, picturePrompt, pictureOptions, progress);
          }
          progress?.SetStage("Preparing 3D workflow…");
          var uploadedName = await ComfyUploadImage(comfyUrl, referenceBytes);
          var workflow = LoadTrellis3DWorkflow(uploadedName);
          progress?.SetStage("Starting 3D model…");
          var result = await ComfyRunFile(
            comfyUrl, workflow, progress, TimeSpan.FromMinutes(30), ThreeDNodeStages, ThreeDModelExtensions, "Starting 3D model…",
            preferredNodeId: "322", samplerRanges: ThreeDSamplerRanges);
          bytes = result.Bytes;
          extension = Path.GetExtension(result.FileName).ToLowerInvariant();
          if (string.IsNullOrWhiteSpace(extension)) extension = ".glb";
        }
        catch (PictureServerException ex)
        {
          return GenerationFailure(progress, ex.Message, "3D AI error");
        }
        catch (HttpRequestException)
        {
          progress?.Fail("Error");
          _ = _log.Db($"3D AI error: no answer from {comfyUrl}", null, "AiController", true);
          return StatusCode(502, new { error = $"ComfyUI did not answer at {comfyUrl}. Start ComfyUI and try again." });
        }
        var name = await SaveGeneratedFile(request.UserId, "model3d", bytes, extension, picturePrompt);
        var durationMs = (int)Math.Max(0, (DateTime.UtcNow - startedUtc).TotalMilliseconds);
        progress?.Complete();
        return Ok(new
        {
          Prompt = modelBytes is not null || initBytes is not null ? prompt : picturePrompt,
          FromImage = initBytes is not null && modelBytes is null,
          FromModel = modelBytes is not null,
          ModelUrl = $"/assets/Uploads/Generated/{name}",
          Format = extension.TrimStart('.'),
          DurationMs = durationMs
        });
      }
      catch (Exception ex)
      {
        progress?.Fail("Error");
        _ = _log.Db($"Error in Generate3DWithAi: {ex.Message}", null, "AiController", true);
        return StatusCode(500, new { error = "The 3D server is unavailable." });
      }
    }
    /// <summary>Drops "generate a 3D model of" or "generate a model of" from a 3D request to get its subject.</summary>
    private static string Clean3DRequest(string request)
    {
      var original = (request ?? string.Empty).Trim();
      var text = Regex.Replace(original,
        @"^(?:please\s+)?(?:generate|create|make|build|design|render|sculpt|produce)\s+(?:me\s+)?(?:a|an|the)?\s*(?:detailed\s+)?(?:3d|3-d|three[-\s]?dimensional)\s*(?:model|mesh|object|asset|render|print)?\s*(?:of|showing|for)?\s*[:\-–]?\s*",
        "", RegexOptions.IgnoreCase);
      text = Regex.Replace(text,
        @"^(?:please\s+)?(?:generate|create|make|build|design|render|sculpt|produce)\s+(?:me\s+)?(?:a|an|the)?\s*(?:detailed\s+)?(?:model|mesh)\s*(?:of|showing|for)?\s*[:\-–]?\s*",
        "", RegexOptions.IgnoreCase);
      text = text.Trim().Trim('"', '\'', '`', ' ', '-', '–', ':').Trim();
      return text.Length >= 2 ? text : original;
    }
    /// <summary>
    /// Reads trellis2_api.json, puts the uploaded reference picture into its
    /// LoadImage node and gives each sampler a fresh seed.
    /// </summary>
    private JsonObject LoadTrellis3DWorkflow(string uploadedImage)
    {
      var candidates = new List<string>();
      var configured = _config.GetValue<string>("Ai:Comfy3DWorkflow");
      if (!string.IsNullOrWhiteSpace(configured)) candidates.Add(configured.Trim());
      var cwd = Directory.GetCurrentDirectory();
      candidates.Add(Path.Combine(cwd, "trellis2_api.json"));
      candidates.Add(Path.Combine(cwd, "maxhanna.Server", "trellis2_api.json"));
      var dir = new DirectoryInfo(AppContext.BaseDirectory);
      for (var i = 0; i < 6 && dir is not null; i++, dir = dir.Parent)
      {
        candidates.Add(Path.Combine(dir.FullName, "trellis2_api.json"));
        candidates.Add(Path.Combine(dir.FullName, "maxhanna.Server", "trellis2_api.json"));
      }
      var path = candidates.FirstOrDefault(candidate =>
      {
        try { return System.IO.File.Exists(candidate); } catch { return false; }
      });
      if (path is null)
      {
        throw new PictureServerException("The server has no trellis2_api.json workflow file. Put trellis2_api.json in the server folder and restart the server.");
      }
      JsonNode? parsed;
      try
      {
        parsed = JsonNode.Parse(System.IO.File.ReadAllText(path));
      }
      catch (Exception ex)
      {
        throw new PictureServerException($"The trellis2_api.json workflow file is not valid JSON: {ex.Message}");
      }
      var root = parsed as JsonObject;
      if (root is not null && root["122"] is null && root["prompt"] is JsonObject wrapped) root = wrapped;
      if (root is null
        || root["122"] is not JsonObject loadNode || loadNode["inputs"] is not JsonObject loadInputs
        || root["322"] is not JsonObject saveNode || saveNode["inputs"] is not JsonObject saveInputs)
      {
        throw new PictureServerException("The trellis2_api.json workflow file is not the combined 3D template.");
      }
      loadInputs["image"] = uploadedImage;
      saveInputs["filename_prefix"] = "bughosted_3d/model";
      foreach (var entry in root)
      {
        if (entry.Value is JsonObject node && node["inputs"] is JsonObject inputs && inputs["seed"] is JsonValue)
        {
          inputs["seed"] = ComfySeed();
        }
      }
      return root;
    }
    /// <summary>
    /// Makes one short video from a text prompt with Wan 2.2: the high noise
    /// 14B fp8 model starts the clip, the low noise model finishes it, both sped
    /// up by the LightX2V 4-step LoRAs. The file is saved in the upload tree.
    /// </summary>
    [HttpPost("/Ai/GenerateVideoWithAi", Name = "GenerateVideoWithAi")]
    public async Task<IActionResult> GenerateVideoWithAi([FromBody] GenerateVideoRequest request)
    {
      ComfyImageProgress? progress = null;
      try
      {
        var startedUtc = DateTime.UtcNow;
        if (request == null || string.IsNullOrWhiteSpace(request.Message))
        {
          return BadRequest(new { error = "Say what the video should show." });
        }
        var prompt = request.Message.Trim();
        if (prompt.Length > 1200) prompt = prompt[..1200];
        var comfyUrl = (_config.GetValue<string>("Ai:ImageServerUrl") ?? DefaultImageServerUrl).TrimEnd('/');
        var options = VideoOptions.From(request);
        // Guests (user id 0) can make videos up to 8 seconds only: longer clips
        // are chained from several parts and take a long time.
        var maxSeconds = request.UserId <= 0
          ? ComfyVideoMaxSeconds
          : ComfyVideoMaxSeconds * ComfyVideoMaxParts;
        var seconds = Math.Clamp(request.Seconds ?? ComfyVideoDefaultSeconds, 1, maxSeconds);
        // Wan 2.2 needs both sides in steps of 16; 832 x 480 is its 16:9 shape.
        var width = RoundToSixteen(request.Width ?? 832, 256, 1280);
        var height = RoundToSixteen(request.Height ?? 480, 256, 1280);
        (byte[] Bytes, string Extension)? initVideo = null;
        if (!string.IsNullOrWhiteSpace(request.InitVideo))
        {
          try
          {
            initVideo = DecodeInitVideo(request.InitVideo);
          }
          catch (ArgumentException ex)
          {
            return BadRequest(new { error = ex.Message });
          }
        }
        byte[]? initImage = null;
        if (!string.IsNullOrWhiteSpace(request.InitImage))
        {
          try
          {
            initImage = DecodeInitImage(request.InitImage);
          }
          catch (ArgumentException ex)
          {
            return BadRequest(new { error = ex.Message });
          }
        }
        byte[]? maskBytes = null;
        if (!string.IsNullOrWhiteSpace(request.Mask))
        {
          try
          {
            maskBytes = DecodeInitImage(request.Mask);
          }
          catch (ArgumentException ex)
          {
            return BadRequest(new { error = ex.Message });
          }
        }
        if (maskBytes is not null && (initVideo is null || initImage is null))
        {
          return BadRequest(new { error = "A swap mask needs a reference video and a reference picture." });
        }
        // One video per minute (one per 2 minutes for guests, one over 8
        // seconds every 5 minutes for signed-in users).
        var requesterId = Math.Max(0, request.UserId);
        var wantsLongVideo = seconds > ComfyVideoMaxSeconds;
        var rateNow = DateTime.UtcNow;
        var rateState = _videoRateLimits.GetOrAdd(requesterId, _ => new VideoRateLimitState());
        lock (rateState)
        {
          var wait = VideoCooldownRemainingLocked(rateState, requesterId, wantsLongVideo, rateNow);
          if (wait > 0)
          {
            return StatusCode(429, new
            {
              error = VideoCooldownMessage(requesterId, wantsLongVideo, wait),
              retryAfterSeconds = wait,
            });
          }
          rateState.LastVideoUtc = rateNow;
          if (wantsLongVideo) rateState.LastLongVideoUtc = rateNow;
        }
        progress = BeginImageProgress(request.ProgressId);
        // The prompt goes to Wan as typed by default. The text model rewrites it
        // only when the request asks for it, and the rewrite keeps every clause.
        var sentPrompt = options.Enhance ? await EnhanceVideoPrompt(prompt) : prompt;
        var mode = initVideo is not null ? "video-to-video"
          : initImage is not null ? "image-to-video" : "text-to-video";
        // A clip longer than 8 seconds is made as several 8-second parts, each
        // started from the last frame of the part before it.
        var partDurations = new List<int>();
        var leftSeconds = seconds;
        while (leftSeconds > 0)
        {
          var onePart = Math.Min(ComfyVideoMaxSeconds, leftSeconds);
          partDurations.Add(onePart);
          leftSeconds -= onePart;
        }
        var partCount = partDurations.Count;
        progress?.SetRequestDetails(sentPrompt, BuildVideoParameterPayload(
          mode, width, height, seconds, ComfyVideoFrameCount(partDurations[0]),
          initVideo is not null, initImage is not null, options, null, null, null, null, partCount));
        _ = _log.Db($"Video prompt, original: {prompt}", request.UserId, "AiController", true);
        _ = _log.Db($"Video prompt, sent: {sentPrompt}", request.UserId, "AiController", true);
        byte[] bytes;
        string extension;
        try
        {
          var firstPartSeconds = partDurations[0];
          string? uploadedReferenceImage = null;
          if (initImage is not null)
          {
            var imageBytes = initImage;
            if (initVideo is not null && maskBytes is not null)
            {
              progress?.SetStage("Replacing the marked area with the picture…");
              var editedFrame = await SwapFirstFrameAsync(
                initVideo.Value.Bytes, initVideo.Value.Extension, initImage, maskBytes, width, height);
              if (editedFrame is not null && editedFrame.Length > 0)
              {
                imageBytes = editedFrame;
              }
              else
              {
                _ = _log.Db("Could not apply the swap mask; using the picture as the reference.", request.UserId, "AiController", true);
              }
            }
            uploadedReferenceImage = await ComfyUploadImage(comfyUrl, imageBytes);
          }
          if (initVideo is not null)
          {
            var normalized = await NormalizeReferenceVideo(
              initVideo.Value.Bytes, initVideo.Value.Extension, width, height, seconds);
            var referenceVideo = await ComfyUploadVideo(comfyUrl, normalized.Bytes, normalized.Extension);
            (bytes, extension) = await ComfyMakeVideoToVideo(
              comfyUrl, sentPrompt, referenceVideo, uploadedReferenceImage,
              width, height, firstPartSeconds, options, 0, seconds, partCount, progress);
          }
          else if (uploadedReferenceImage is not null)
          {
            (bytes, extension) = await ComfyMakeImageToVideo(
              comfyUrl, sentPrompt, uploadedReferenceImage, width, height, firstPartSeconds,
              options, 0, seconds, partCount, progress);
          }
          else
          {
            (bytes, extension) = await ComfyMakeVideo(
              comfyUrl, sentPrompt, width, height, firstPartSeconds,
              options, 0, seconds, partCount, progress);
          }
          var parts = new List<(byte[] Bytes, string Extension)> { (bytes, extension) };
          for (var part = 1; part < partCount; part++)
          {
            progress?.SetStage($"Making part {part + 1} of {partCount}…");
            var lastFrame = await ExtractLastFrameAsync(bytes, extension);
            if (lastFrame is null || lastFrame.Length == 0)
            {
              throw new PictureServerException("Could not read the last frame to start the next part.");
            }
            var frameName = await ComfyUploadImage(comfyUrl, lastFrame);
            var nextPart = await ComfyMakeImageToVideo(
              comfyUrl, sentPrompt, frameName, width, height, partDurations[part],
              options, part, seconds, partCount, progress);
            bytes = nextPart.Bytes;
            extension = nextPart.Extension;
            parts.Add((bytes, extension));
          }
          if (parts.Count > 1)
          {
            progress?.SetStage("Joining the parts…");
            var joined = await ConcatVideosAsync(parts);
            if (joined is not null)
            {
              bytes = joined.Value.Bytes;
              extension = joined.Value.Extension;
            }
            else
            {
              _ = _log.Db("Could not join the video parts; keeping the first part.", request.UserId, "AiController", true);
              bytes = parts[0].Bytes;
              extension = parts[0].Extension;
            }
          }
          if (!string.IsNullOrWhiteSpace(options.Sound))
          {
            progress?.SetStage("Making the sound…");
            var soundSeconds = Math.Clamp(seconds, 5, ComfySoundMaxSeconds);
            var soundPrompt = await ComposeSoundPrompt(options.Sound!);
            var sound = await ComfyMakeSound(comfyUrl, soundPrompt, soundSeconds, progress);
            progress?.SetStage("Adding the sound to the video…");
            var muxed = await MuxAudioAsync(bytes, extension, sound.Bytes, sound.Extension, seconds);
            if (muxed is not null)
            {
              bytes = muxed.Value.Bytes;
              extension = muxed.Value.Extension;
            }
            else
            {
              _ = _log.Db("Could not add the sound to the video; keeping the silent video.", request.UserId, "AiController", true);
            }
          }
        }
        catch (PictureServerException ex)
        {
          return GenerationFailure(progress, ex.Message, "Video AI error");
        }
        catch (HttpRequestException)
        {
          progress?.Fail("Error");
          _ = _log.Db($"Video AI error: no answer from {comfyUrl}", null, "AiController", true);
          return StatusCode(502, new { error = $"ComfyUI did not answer at {comfyUrl}. Start ComfyUI and try again." });
        }
        var name = await SaveGeneratedFile(request.UserId, "video", bytes, extension, width: width, height: height);
        var durationMs = (int)Math.Max(0, (DateTime.UtcNow - startedUtc).TotalMilliseconds);
        var details = progress?.RequestDetails();
        progress?.Complete();
        return Ok(new
        {
          Prompt = sentPrompt,
          VideoToVideo = initVideo is not null,
          ImageToVideo = initImage is not null,
          VideoUrl = $"/assets/Uploads/Generated/{name}",
          Seconds = seconds,
          Width = width,
          Height = height,
          Parts = partCount,
          PromptRewritten = options.Enhance,
          Sound = !string.IsNullOrWhiteSpace(options.Sound),
          DurationMs = durationMs,
          Parameters = details?.Parameters
        });
      }
      catch (Exception ex)
      {
        progress?.Fail("Error");
        _ = _log.Db($"Error in GenerateVideoWithAi: {ex.Message}", null, "AiController", true);
        return StatusCode(500, new { error = "The video server is unavailable." });
      }
    }
    /// <summary>The wait before the next video for this user and length, for the panel countdown.</summary>
    [HttpGet("/Ai/VideoCooldown", Name = "VideoCooldown")]
    public IActionResult VideoCooldown([FromQuery] int userId = 0, [FromQuery] int seconds = 0)
    {
      var requesterId = Math.Max(0, userId);
      var maxSeconds = requesterId <= 0 ? ComfyVideoMaxSeconds : ComfyVideoMaxSeconds * ComfyVideoMaxParts;
      var wantedSeconds = Math.Clamp(seconds > 0 ? seconds : ComfyVideoDefaultSeconds, 1, maxSeconds);
      var remaining = 0;
      if (_videoRateLimits.TryGetValue(requesterId, out var state))
      {
        lock (state)
        {
          remaining = VideoCooldownRemainingLocked(state, requesterId, wantedSeconds > ComfyVideoMaxSeconds, DateTime.UtcNow);
        }
      }
      return Ok(new { Seconds = wantedSeconds, RemainingSeconds = remaining });
    }
    /// <summary>Seconds left before this requester may make this video.</summary>
    private static int VideoCooldownRemainingLocked(VideoRateLimitState state, int userId, bool isLong, DateTime now)
    {
      int Wait(DateTime last, int windowSeconds)
      {
        if (last == DateTime.MinValue) return 0;
        var left = windowSeconds - (now - last).TotalSeconds;
        return left <= 0 ? 0 : (int)Math.Ceiling(left);
      }
      if (userId <= 0)
      {
        // Guests with user id 0: one video every 2 minutes.
        return Wait(state.LastVideoUtc, 120);
      }
      if (isLong)
      {
        // Signed-in users: a video over 8 seconds every 5 minutes, and still
        // only one video in any minute.
        return Math.Max(Wait(state.LastLongVideoUtc, 300), Wait(state.LastVideoUtc, 60));
      }
      // Signed-in users: one video every minute.
      return Wait(state.LastVideoUtc, 60);
    }
    private static string VideoCooldownMessage(int userId, bool isLong, int retryAfterSeconds)
    {
      var rule = userId <= 0
        ? "Guests can make one video every 2 minutes."
        : isLong
          ? "Videos longer than 8 seconds can be made once every 5 minutes."
          : "You can make one video every minute.";
      return $"{rule} Try again in {retryAfterSeconds} seconds.";
    }
    private sealed class VideoRateLimitState
    {
      public DateTime LastVideoUtc { get; set; } = DateTime.MinValue;
      public DateTime LastLongVideoUtc { get; set; } = DateTime.MinValue;
    }
    /// <summary>The frame count one Wan clip uses: groups of 4 plus the first frame.</summary>
    private static int ComfyVideoFrameCount(int seconds) =>
      Math.Clamp(((int)Math.Round(seconds * (double)ComfyVideoFps) / 4) * 4 + 1, 17, 129);
    /// <summary>The largest number of 8-second parts one request may chain.</summary>
    private const int ComfyVideoMaxParts = 4;
    /// <summary>The smallest edit strength: lower values would barely change the guide clip.</summary>
    private const double ComfyVideoMinStrength = 0.05;
    /// <summary>
    /// The knobs one video request may set, already clamped to what the local
    /// Wan 2.2 graphs can do. The prompt goes to the model as typed unless
    /// Enhance is on, and a fixed seed makes the same request repeatable.
    /// </summary>
    private sealed record VideoOptions(
      string? NegativePrompt,
      long Seed,
      double? Guidance,
      int? Steps,
      string Quality,
      double Denoise,
      bool Enhance,
      string? Sound)
    {
      public const string DefaultNegativePrompt = "static, blurry, low quality, distorted, watermark, text, subtitles";
      public string Negative => string.IsNullOrWhiteSpace(NegativePrompt) ? DefaultNegativePrompt : NegativePrompt!;
      public bool WantsQuality => Quality == "quality";
      public static VideoOptions From(GenerateVideoRequest request)
      {
        var negative = request.NegativePrompt?.Trim();
        if (negative is not null && negative.Length > 600) negative = negative[..600];
        var sound = request.Sound?.Trim();
        if (sound is not null && sound.Length > 600) sound = sound[..600];
        var quality = (request.Quality ?? string.Empty).Trim().ToLowerInvariant();
        return new VideoOptions(
          string.IsNullOrWhiteSpace(negative) ? null : negative,
          request.Seed is long seed && seed > 0 ? seed : ComfySeed(),
          request.Guidance is double guidance && guidance > 0 ? Math.Clamp(guidance, 0.1, 20) : null,
          request.Steps is int steps && steps > 0 ? Math.Clamp(steps, 1, 60) : null,
          quality == "quality" ? "quality" : "fast",
          Math.Clamp(request.Denoise ?? 1.0, ComfyVideoMinStrength, 1.0),
          request.Enhance == true,
          string.IsNullOrWhiteSpace(sound) ? null : sound);
      }
    }
    private static int ResolveVideoSteps(bool distilled, VideoOptions options)
    {
      if (options.Steps.HasValue) return options.Steps.Value;
      if (options.WantsQuality) return distilled ? 8 : 30;
      return distilled ? 4 : 20;
    }
    private static double ResolveVideoCfg(bool distilled, VideoOptions options) =>
      options.Guidance ?? (distilled ? 1.0 : 3.5);
    /// <summary>The real video settings, shown in the chat request details while it renders.</summary>
    private static JsonObject BuildVideoParameterPayload(
      string mode, int width, int height, int seconds, int frames,
      bool hasReferenceVideo, bool hasReferenceImage,
      VideoOptions options,
      int? steps = null, double? cfg = null, long? seed = null,
      double? shift = null, int parts = 1)
    {
      var payload = new JsonObject
      {
        ["Mode"] = mode,
        ["Seconds"] = seconds,
        ["Width"] = width,
        ["Height"] = height,
        ["Fps"] = ComfyVideoFps,
        ["Frames"] = frames,
        ["ReferenceVideo"] = hasReferenceVideo ? "yes" : "no",
        ["ReferenceImage"] = hasReferenceImage ? "yes" : "no",
        ["Seed"] = seed ?? options.Seed,
        ["NegativePrompt"] = options.Negative,
        ["Quality"] = options.WantsQuality ? "quality" : "fast",
        ["PromptRewritten"] = options.Enhance ? "yes" : "no",
      };
      if (steps.HasValue)
      {
        payload["Steps"] = steps.Value;
        payload["Sampler"] = "euler";
        payload["Scheduler"] = "simple";
      }
      if (cfg.HasValue) payload["Cfg"] = cfg.Value;
      if (shift.HasValue) payload["Shift"] = shift.Value;
      if (parts > 1) payload["Parts"] = parts;
      if (mode == "video-to-video") payload["EditStrength"] = Math.Round(options.Denoise, 2);
      if (!string.IsNullOrWhiteSpace(options.Sound)) payload["Sound"] = options.Sound;
      return payload;
    }
    /// <summary>A side of a video in pixels: a step of 16 inside the given limits.</summary>
    private static int RoundToSixteen(int value, int min, int max)
    {
      var clamped = Math.Clamp(value, min, max);
      return Math.Clamp((int)Math.Round(clamped / 16.0) * 16, min, max);
    }
    /// <summary>
    /// Turns one video request into a short prompt for Wan 2.2: subject, action,
    /// camera move, setting, light and style. A reply that loses the subject
    /// falls back to the cleaned words as typed.
    /// </summary>
    private async Task<string> EnhanceVideoPrompt(string videoPrompt)
    {
      var source = CleanVideoRequest(videoPrompt);
      // The 1B fast model does not know enough creatures or follow the
      // "keep the subject" rule well, so it invents a person in a room.
      // Use the default local model, and allow a config override.
      var model = (_config.GetValue<string>("Ai:VideoPromptModel") ?? string.Empty).Trim();
      if (model.Length == 0) model = LocalAiModel;
      const string instructions =
        "Rewrite one video request as one short, literal visual prompt for Wan 2.2 text to video. " +
        "The named subject must stay the main subject and fill the shot. " +
        "Keep the request's subject, action, setting, style, colors and constraints exactly. " +
        "Keep every clause of the request, including short clauses joined by and, with, without or but. Do not merge, drop or shorten any clause or detail. " +
        "Correct an obvious misspelling of a known character, creature or brand name, but do not replace it with a different subject. " +
        "Describe what the subject looks like and how it moves, so the video model can draw it without guessing. " +
        "If the request is short or abstract, make the action concrete and visual, but do not add a new subject, place, story or style. " +
        "Never add a person, room, house or street unless the request asks for one. " +
        "Add only the camera move and light the scene needs, such as a slow push in or drifting dust. " +
        "Do not write commands such as generate, create, make or animate. Write what the video shows. " +
        "Use 12 to 45 words in one sentence. Return only the prompt, with no title, preamble or quotes.";
      string? rejected = null;
      IReadOnlyList<string> missing = Array.Empty<string>();
      for (var attempt = 0; attempt < 2; attempt++)
      {
        var request = $"{instructions}\n\nRequest: {source}";
        if (rejected is not null)
        {
          request = $"{instructions}\n\nKeep every detail from the request, including: {string.Join(", ", missing)}. " +
            "Do not replace the subject and do not add a person or room.\n\n" +
            $"Request: {source}\nYour earlier reply was rejected: {rejected}";
        }
        try
        {
          // gemma4 can take a while to load on the first call, so give the
          // rewrite a little more time than the picture path.
          using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(45));
          var reply = await SendChatToAI(
            request,
            model: model,
            cancellationToken: timeout.Token);
          var enhanced = (reply ?? string.Empty).Trim();
          if (enhanced.Length < 10
            || enhanced.Contains("Service unavailable", StringComparison.OrdinalIgnoreCase))
          {
            return source;
          }
          enhanced = CleanImagePrompt(enhanced);
          missing = MissingRequestWords(source, enhanced);
          if (DropsImportantWords(source, enhanced)
            || missing.Count > 0
            || !KeepsRequestClauses(source, enhanced)
            || WordCount(enhanced) > 60)
          {
            rejected = enhanced;
            continue;
          }
          if (enhanced.Length > 600) enhanced = enhanced[..600];
          return enhanced.Length < 10 ? source : enhanced;
        }
        catch (OperationCanceledException)
        {
          _ = _log.Db("Video prompt enhancement timed out after 45 seconds; using the original prompt.", null, "AiController", true);
          return source;
        }
        catch (Exception ex)
        {
          _ = _log.Db($"Video prompt enhancement failed: {ex.Message}", null, "AiController", true);
          return source;
        }
      }
      if (rejected is not null)
      {
        _ = _log.Db($"Video prompt enhancement rejected the subject twice; using the original prompt. Rejected reply: {rejected}", null, "AiController", true);
      }
      return source;
    }
    /// <summary>
    /// Drops "generate a video of" and a reference command such as "use this
    /// model of" from a video request. The reference command points at the
    /// starting picture, so it is not part of what the video model must draw.
    /// </summary>
    internal static string CleanVideoRequest(string request)
    {
      var original = (request ?? string.Empty).Trim();
      var text = Regex.Replace(original,
        @"^(?:please\s+)?(?:generate|create|make|render|produce|animate)\s+(?:me\s+)?(?:a|an|the)?\s*(?:short\s+)?(?:video|clip|animation|movie|film)\s*(?:of|showing|about)?\s*[:\-–]?\s*",
        "", RegexOptions.IgnoreCase);
      var withoutReference = Regex.Replace(text,
        @"(^|[;,.!?]\s*)(?:please\s+)?(?:use|using|take|from)\s+(?:this|the|that|my)?\s*(?:reference\s+)?(?:model|picture|image|photo)(?:\s+(?:of|showing|with))?\s*",
        "$1", RegexOptions.IgnoreCase).Trim();
      if (withoutReference.Length >= 3) text = withoutReference;
      text = text.Trim().Trim('"', '\'', '`', ' ', '-', '–', ':').Trim();
      return text.Length >= 3 ? text : original;
    }
    /// <summary>
    /// Makes one short video with Wan 2.2: two 14B fp8 models split the work,
    /// the high-noise model starts the clip and the low-noise model finishes
    /// it, both sped up by the LightX2V 4-step LoRAs. The text encoder is umt5,
    /// the VAE is Wan 2.1, and the file is written as an MP4.
    /// </summary>
    private async Task<(byte[] Bytes, string Extension)> ComfyMakeVideo(
      string comfyUrl, string prompt, int width, int height, int seconds,
      VideoOptions options, int partIndex, int totalSeconds, int parts, ComfyImageProgress? progress)
    {
      var highNoise = await ComfyModelFile(comfyUrl, "UNETLoader", "unet_name",
        _config.GetValue<string>("Ai:ComfyVideoHighNoiseModel"),
        "ComfyUI has no high noise video model, so it cannot make a video. Put wan2.2_t2v_high_noise_14B_fp8_scaled.safetensors in ComfyUI/models/diffusion_models and restart ComfyUI.",
        "wan2.2_t2v_high_noise_14b_fp8_scaled", "wan2.2_t2v_high_noise", "high_noise");
      var lowNoise = await ComfyModelFile(comfyUrl, "UNETLoader", "unet_name",
        _config.GetValue<string>("Ai:ComfyVideoLowNoiseModel"),
        "ComfyUI has no low noise video model, so it cannot make a video. Put wan2.2_t2v_low_noise_14B_fp8_scaled.safetensors in ComfyUI/models/diffusion_models and restart ComfyUI.",
        "wan2.2_t2v_low_noise_14b_fp8_scaled", "wan2.2_t2v_low_noise", "low_noise");
      var encoder = await ComfyModelFile(comfyUrl, "CLIPLoader", "clip_name",
        _config.GetValue<string>("Ai:ComfyVideoTextEncoder"),
        "ComfyUI has no video text encoder, so it cannot make a video. Put umt5_xxl_fp8_e4m3fn_scaled.safetensors in ComfyUI/models/text_encoders and restart ComfyUI.",
        "umt5_xxl_fp8_e4m3fn_scaled", "umt5_xxl", "umt5");
      var vae = await ComfyModelFile(comfyUrl, "VAELoader", "vae_name",
        _config.GetValue<string>("Ai:ComfyVideoVae"),
        "ComfyUI has no Wan VAE, so it cannot make a video. Put wan_2.1_vae.safetensors in ComfyUI/models/vae and restart ComfyUI.",
        "wan_2.1_vae", "wan_2.1", "wan");
      var highLora = await ComfyModelFile(comfyUrl, "LoraLoaderModelOnly", "lora_name",
        _config.GetValue<string>("Ai:ComfyVideoHighNoiseLora"),
        "ComfyUI has no video speed LoRA, so it cannot make a video fast. Put wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors in ComfyUI/models/loras and restart ComfyUI.",
        "wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise", "lightx2v_4steps", "high_noise");
      var lowLora = await ComfyModelFile(comfyUrl, "LoraLoaderModelOnly", "lora_name",
        _config.GetValue<string>("Ai:ComfyVideoLowNoiseLora"),
        "ComfyUI has no video speed LoRA, so it cannot make a video fast. Put wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise.safetensors in ComfyUI/models/loras and restart ComfyUI.",
        "wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise", "lightx2v_4steps", "low_noise");
      // The text encoder loads as the Wan type. A build without it cannot run this.
      var clipTypes = await ComfyChoices(comfyUrl, "CLIPLoader", "type");
      if (clipTypes.Count > 0 && !clipTypes.Contains("wan"))
      {
        throw new PictureServerException(
          "This ComfyUI build cannot load the Wan text encoder. Update ComfyUI and restart it.");
      }
      // The 4-step LoRAs want four steps and no CFG; without one, use normal Wan settings.
      var distilled = highLora.Contains("4step", StringComparison.OrdinalIgnoreCase)
        || highLora.Contains("lightx2v", StringComparison.OrdinalIgnoreCase);
      var steps = ResolveVideoSteps(distilled, options);
      var splitAt = steps / 2;
      var cfg = ResolveVideoCfg(distilled, options);
      // Wan writes frames in groups of 4 plus the first frame: 81 frames is 5 seconds at 16 fps.
      var length = ComfyVideoFrameCount(seconds);
      var seed = options.Seed + partIndex;
      var negative = options.Negative;
      progress?.SetRequestDetails(prompt, BuildVideoParameterPayload(
        "text-to-video", width, height, totalSeconds > 0 ? totalSeconds : seconds, length, false, false,
        options, steps, cfg, seed, 5.0, parts));
      var workflow = new JsonObject
      {
        // The two halves of Wan 2.2: high noise writes the shape, low noise the detail.
        ["1"] = ComfyNode("UNETLoader", new JsonObject { ["unet_name"] = highNoise, ["weight_dtype"] = "default" }),
        ["2"] = ComfyNode("UNETLoader", new JsonObject { ["unet_name"] = lowNoise, ["weight_dtype"] = "default" }),
        ["3"] = ComfyNode("CLIPLoader", new JsonObject { ["clip_name"] = encoder, ["type"] = "wan", ["device"] = "default" }),
        ["4"] = ComfyNode("VAELoader", new JsonObject { ["vae_name"] = vae }),
        ["5"] = ComfyNode("LoraLoaderModelOnly", new JsonObject
        {
          ["model"] = ComfyLink("1", 0),
          ["lora_name"] = highLora,
          ["strength_model"] = 1.0,
        }),
        ["6"] = ComfyNode("LoraLoaderModelOnly", new JsonObject
        {
          ["model"] = ComfyLink("2", 0),
          ["lora_name"] = lowLora,
          ["strength_model"] = 1.0,
        }),
        ["7"] = ComfyNode("ModelSamplingSD3", new JsonObject { ["model"] = ComfyLink("5", 0), ["shift"] = 5.0 }),
        ["8"] = ComfyNode("ModelSamplingSD3", new JsonObject { ["model"] = ComfyLink("6", 0), ["shift"] = 5.0 }),
        ["9"] = ComfyNode("CLIPTextEncode", new JsonObject { ["text"] = prompt, ["clip"] = ComfyLink("3", 0) }),
        ["10"] = ComfyNode("CLIPTextEncode", new JsonObject { ["text"] = negative, ["clip"] = ComfyLink("3", 0) }),
        ["11"] = ComfyNode("EmptyHunyuanLatentVideo", new JsonObject
        {
          ["width"] = width,
          ["height"] = height,
          ["length"] = length,
          ["batch_size"] = 1,
        }),
        // High noise runs the first half of the steps and leaves noise for the second half.
        ["12"] = ComfyNode("KSamplerAdvanced", new JsonObject
        {
          ["add_noise"] = "enable",
          ["noise_seed"] = seed,
          ["steps"] = steps,
          ["cfg"] = cfg,
          ["sampler_name"] = "euler",
          ["scheduler"] = "simple",
          ["start_at_step"] = 0,
          ["end_at_step"] = splitAt,
          ["return_with_leftover_noise"] = "enable",
          ["model"] = ComfyLink("7", 0),
          ["positive"] = ComfyLink("9", 0),
          ["negative"] = ComfyLink("10", 0),
          ["latent_image"] = ComfyLink("11", 0),
        }),
        ["13"] = ComfyNode("KSamplerAdvanced", new JsonObject
        {
          ["add_noise"] = "disable",
          ["noise_seed"] = seed,
          ["steps"] = steps,
          ["cfg"] = cfg,
          ["sampler_name"] = "euler",
          ["scheduler"] = "simple",
          ["start_at_step"] = splitAt,
          ["end_at_step"] = steps,
          ["return_with_leftover_noise"] = "disable",
          ["model"] = ComfyLink("8", 0),
          ["positive"] = ComfyLink("9", 0),
          ["negative"] = ComfyLink("10", 0),
          ["latent_image"] = ComfyLink("12", 0),
        }),
        ["14"] = ComfyNode("VAEDecode", new JsonObject { ["samples"] = ComfyLink("13", 0), ["vae"] = ComfyLink("4", 0) }),
        ["15"] = ComfyNode("CreateVideo", new JsonObject { ["images"] = ComfyLink("14", 0), ["fps"] = (double)ComfyVideoFps }),
        ["16"] = ComfyNode("SaveVideo", await ComfyVideoSaveInputs(comfyUrl, ComfyLink("15", 0))),
      };
      var (bytes, fileName) = await ComfyRunFile(comfyUrl, workflow, progress, TimeSpan.FromMinutes(30), VideoNodeStages);
      var extension = Path.GetExtension(fileName);
      if (string.IsNullOrWhiteSpace(extension)) extension = ".mp4";
      return (bytes, extension.ToLowerInvariant());
    }
    /// <summary>
    /// Makes one short video from a reference picture with Wan 2.2 image-to-video:
    /// the picture is the first frame, the high-noise model starts the clip and
    /// the low-noise model finishes it, both sped up by the LightX2V 4-step LoRAs.
    /// </summary>
    private async Task<(byte[] Bytes, string Extension)> ComfyMakeImageToVideo(
      string comfyUrl, string prompt, string referenceImage, int width, int height, int seconds,
      VideoOptions options, int partIndex, int totalSeconds, int parts, ComfyImageProgress? progress)
    {
      var highNoise = await ComfyImageToVideoFile(comfyUrl, "UNETLoader", "unet_name",
        _config.GetValue<string>("Ai:ComfyVideoI2VHighNoiseModel"),
        "ComfyUI has no image-to-video high noise model, so it cannot make a video from a picture. Put wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors in ComfyUI/models/diffusion_models and restart ComfyUI.",
        new[] { "wan2.2_i2v_high_noise_14b_fp8_scaled", "wan2.2_i2v_high_noise", "i2v_high_noise" },
        new[] { "wan", "i2v", "high" });
      var lowNoise = await ComfyImageToVideoFile(comfyUrl, "UNETLoader", "unet_name",
        _config.GetValue<string>("Ai:ComfyVideoI2VLowNoiseModel"),
        "ComfyUI has no image-to-video low noise model, so it cannot make a video from a picture. Put wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors in ComfyUI/models/diffusion_models and restart ComfyUI.",
        new[] { "wan2.2_i2v_low_noise_14b_fp8_scaled", "wan2.2_i2v_low_noise", "i2v_low_noise" },
        new[] { "wan", "i2v", "low" });
      var encoder = await ComfyImageToVideoFile(comfyUrl, "CLIPLoader", "clip_name",
        _config.GetValue<string>("Ai:ComfyVideoTextEncoder"),
        "ComfyUI has no video text encoder, so it cannot make a video. Put umt5_xxl_fp8_e4m3fn_scaled.safetensors in ComfyUI/models/text_encoders and restart ComfyUI.",
        new[] { "umt5_xxl_fp8_e4m3fn_scaled", "umt5_xxl", "umt5" },
        new[] { "umt5" });
      var vae = await ComfyImageToVideoFile(comfyUrl, "VAELoader", "vae_name",
        _config.GetValue<string>("Ai:ComfyVideoVae"),
        "ComfyUI has no Wan VAE, so it cannot make a video. Put wan_2.1_vae.safetensors in ComfyUI/models/vae and restart ComfyUI.",
        new[] { "wan_2.1_vae", "wan_2.1", "wan" },
        new[] { "wan" });
      var highLora = await ComfyImageToVideoFile(comfyUrl, "LoraLoaderModelOnly", "lora_name",
        _config.GetValue<string>("Ai:ComfyVideoI2VHighNoiseLora"),
        "ComfyUI has no Wan 2.2 image-to-video speed LoRA, so it cannot make a video from a picture fast. Put wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors in ComfyUI/models/loras and restart ComfyUI.",
        new[] { "wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise", "i2v_lightx2v_4steps_lora_v1_high_noise", "lightx2v_4steps_lora_v1_high_noise" },
        new[] { "i2v", "high" },
        new[] { "wan", "high" });
      var lowLora = await ComfyImageToVideoFile(comfyUrl, "LoraLoaderModelOnly", "lora_name",
        _config.GetValue<string>("Ai:ComfyVideoI2VLowNoiseLora"),
        "ComfyUI has no Wan 2.2 image-to-video speed LoRA, so it cannot make a video from a picture fast. Put wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors in ComfyUI/models/loras and restart ComfyUI.",
        new[] { "wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise", "i2v_lightx2v_4steps_lora_v1_low_noise", "lightx2v_4steps_lora_v1_low_noise" },
        new[] { "i2v", "low" },
        new[] { "wan", "low" });
      var clipTypes = await ComfyChoices(comfyUrl, "CLIPLoader", "type");
      if (clipTypes.Count > 0 && !clipTypes.Contains("wan"))
      {
        throw new PictureServerException(
          "This ComfyUI build cannot load the Wan text encoder. Update ComfyUI and restart it.");
      }
      var distilled = highLora.Contains("4step", StringComparison.OrdinalIgnoreCase)
        || highLora.Contains("lightx2v", StringComparison.OrdinalIgnoreCase);
      var steps = ResolveVideoSteps(distilled, options);
      var splitAt = steps / 2;
      var cfg = ResolveVideoCfg(distilled, options);
      var length = ComfyVideoFrameCount(seconds);
      var seed = options.Seed + partIndex;
      var negative = options.Negative;
      progress?.SetRequestDetails(prompt, BuildVideoParameterPayload(
        "image-to-video", width, height, totalSeconds > 0 ? totalSeconds : seconds, length, false, true,
        options, steps, cfg, seed, 5.0, parts));
      var workflow = new JsonObject
      {
        // The two halves of Wan 2.2 image-to-video: the reference picture is
        // the first frame, high noise writes the motion and low noise the detail.
        ["1"] = ComfyNode("UNETLoader", new JsonObject { ["unet_name"] = highNoise, ["weight_dtype"] = "default" }),
        ["2"] = ComfyNode("UNETLoader", new JsonObject { ["unet_name"] = lowNoise, ["weight_dtype"] = "default" }),
        ["3"] = ComfyNode("CLIPLoader", new JsonObject { ["clip_name"] = encoder, ["type"] = "wan", ["device"] = "default" }),
        ["4"] = ComfyNode("VAELoader", new JsonObject { ["vae_name"] = vae }),
        ["5"] = ComfyNode("LoraLoaderModelOnly", new JsonObject
        {
          ["model"] = ComfyLink("1", 0),
          ["lora_name"] = highLora,
          ["strength_model"] = 1.0,
        }),
        ["6"] = ComfyNode("LoraLoaderModelOnly", new JsonObject
        {
          ["model"] = ComfyLink("2", 0),
          ["lora_name"] = lowLora,
          ["strength_model"] = 1.0,
        }),
        ["7"] = ComfyNode("ModelSamplingSD3", new JsonObject { ["model"] = ComfyLink("5", 0), ["shift"] = 5.0 }),
        ["8"] = ComfyNode("ModelSamplingSD3", new JsonObject { ["model"] = ComfyLink("6", 0), ["shift"] = 5.0 }),
        ["9"] = ComfyNode("CLIPTextEncode", new JsonObject { ["text"] = prompt, ["clip"] = ComfyLink("3", 0) }),
        ["10"] = ComfyNode("CLIPTextEncode", new JsonObject { ["text"] = negative, ["clip"] = ComfyLink("3", 0) }),
        ["11"] = ComfyNode("LoadImage", new JsonObject { ["image"] = referenceImage }),
        ["12"] = ComfyNode("WanImageToVideo", new JsonObject
        {
          ["positive"] = ComfyLink("9", 0),
          ["negative"] = ComfyLink("10", 0),
          ["vae"] = ComfyLink("4", 0),
          ["start_image"] = ComfyLink("11", 0),
          ["width"] = width,
          ["height"] = height,
          ["length"] = length,
          ["batch_size"] = 1,
        }),
        ["13"] = ComfyNode("KSamplerAdvanced", new JsonObject
        {
          ["add_noise"] = "enable",
          ["noise_seed"] = seed,
          ["steps"] = steps,
          ["cfg"] = cfg,
          ["sampler_name"] = "euler",
          ["scheduler"] = "simple",
          ["start_at_step"] = 0,
          ["end_at_step"] = splitAt,
          ["return_with_leftover_noise"] = "enable",
          ["model"] = ComfyLink("7", 0),
          ["positive"] = ComfyLink("12", 0),
          ["negative"] = ComfyLink("12", 1),
          ["latent_image"] = ComfyLink("12", 2),
        }),
        ["14"] = ComfyNode("KSamplerAdvanced", new JsonObject
        {
          ["add_noise"] = "disable",
          ["noise_seed"] = seed,
          ["steps"] = steps,
          ["cfg"] = cfg,
          ["sampler_name"] = "euler",
          ["scheduler"] = "simple",
          ["start_at_step"] = splitAt,
          ["end_at_step"] = steps,
          ["return_with_leftover_noise"] = "disable",
          ["model"] = ComfyLink("8", 0),
          ["positive"] = ComfyLink("12", 0),
          ["negative"] = ComfyLink("12", 1),
          ["latent_image"] = ComfyLink("13", 0),
        }),
        ["15"] = ComfyNode("VAEDecode", new JsonObject { ["samples"] = ComfyLink("14", 0), ["vae"] = ComfyLink("4", 0) }),
        ["16"] = ComfyNode("CreateVideo", new JsonObject { ["images"] = ComfyLink("15", 0), ["fps"] = (double)ComfyVideoFps }),
        ["17"] = ComfyNode("SaveVideo", await ComfyVideoSaveInputs(comfyUrl, ComfyLink("16", 0))),
      };
      var (bytes, fileName) = await ComfyRunFile(comfyUrl, workflow, progress, TimeSpan.FromMinutes(30), ImageToVideoNodeStages);
      var extension = Path.GetExtension(fileName);
      if (string.IsNullOrWhiteSpace(extension)) extension = ".mp4";
      return (bytes, extension.ToLowerInvariant());
    }
    /// <summary>
    /// Makes one video guided by an uploaded reference video with Wan 2.2 Fun
    /// Control: the clip drives the motion and layout, the prompt sets the look.
    /// </summary>
    private async Task<(byte[] Bytes, string Extension)> ComfyMakeVideoToVideo(
      string comfyUrl, string prompt, string referenceVideo, string? referenceImage,
      int width, int height, int seconds,
      VideoOptions options, int partIndex, int totalSeconds, int parts, ComfyImageProgress? progress)
    {
      var highNoise = await ComfyModelFile(comfyUrl, "UNETLoader", "unet_name",
        _config.GetValue<string>("Ai:ComfyVideoFunControlHighNoiseModel"),
        "ComfyUI has no Fun Control high noise video model, so it cannot make a video from a video. Put wan2.2_fun_control_high_noise_14B_fp8_scaled.safetensors in ComfyUI/models/diffusion_models and restart ComfyUI.",
        "wan2.2_fun_control_high_noise_14b_fp8_scaled", "fun_control_high_noise", "fun_control_high");
      var lowNoise = await ComfyModelFile(comfyUrl, "UNETLoader", "unet_name",
        _config.GetValue<string>("Ai:ComfyVideoFunControlLowNoiseModel"),
        "ComfyUI has no Fun Control low noise video model, so it cannot make a video from a video. Put wan2.2_fun_control_low_noise_14B_fp8_scaled.safetensors in ComfyUI/models/diffusion_models and restart ComfyUI.",
        "wan2.2_fun_control_low_noise_14b_fp8_scaled", "fun_control_low_noise", "fun_control_low");
      var encoder = await ComfyModelFile(comfyUrl, "CLIPLoader", "clip_name",
        _config.GetValue<string>("Ai:ComfyVideoTextEncoder"),
        "ComfyUI has no video text encoder, so it cannot make a video. Put umt5_xxl_fp8_e4m3fn_scaled.safetensors in ComfyUI/models/text_encoders and restart ComfyUI.",
        "umt5_xxl_fp8_e4m3fn_scaled", "umt5_xxl", "umt5");
      var vae = await ComfyModelFile(comfyUrl, "VAELoader", "vae_name",
        _config.GetValue<string>("Ai:ComfyVideoVae"),
        "ComfyUI has no Wan VAE, so it cannot make a video. Put wan_2.1_vae.safetensors in ComfyUI/models/vae and restart ComfyUI.",
        "wan_2.1_vae", "wan_2.1", "wan");
      var highLora = await ComfyModelFile(comfyUrl, "LoraLoaderModelOnly", "lora_name",
        _config.GetValue<string>("Ai:ComfyVideoFunControlHighNoiseLora"),
        "ComfyUI has no Wan 2.2 4-step video speed LoRA, so it cannot make a video fast. Put wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors in ComfyUI/models/loras and restart ComfyUI.",
        "wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise", "i2v_lightx2v_4steps_lora_v1_high_noise", "lightx2v_4steps_lora_v1_high_noise");
      var lowLora = await ComfyModelFile(comfyUrl, "LoraLoaderModelOnly", "lora_name",
        _config.GetValue<string>("Ai:ComfyVideoFunControlLowNoiseLora"),
        "ComfyUI has no Wan 2.2 4-step video speed LoRA, so it cannot make a video fast. Put wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors in ComfyUI/models/loras and restart ComfyUI.",
        "wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise", "i2v_lightx2v_4steps_lora_v1_low_noise", "lightx2v_4steps_lora_v1_low_noise");
      var clipTypes = await ComfyChoices(comfyUrl, "CLIPLoader", "type");
      if (clipTypes.Count > 0 && !clipTypes.Contains("wan"))
      {
        throw new PictureServerException(
          "This ComfyUI build cannot load the Wan text encoder. Update ComfyUI and restart it.");
      }
      var distilled = highLora.Contains("4step", StringComparison.OrdinalIgnoreCase)
        || highLora.Contains("lightx2v", StringComparison.OrdinalIgnoreCase);
      var steps = ResolveVideoSteps(distilled, options);
      var splitAt = steps / 2;
      var cfg = ResolveVideoCfg(distilled, options);
      var length = ComfyVideoFrameCount(seconds);
      var seed = options.Seed + partIndex;
      var negative = options.Negative;
      // Edit strength: lower values start the first sampler later, so the
      // clip changes less. Strength 1 runs the full pass from pure noise.
      var startStep = options.Denoise < 1.0
        ? Math.Clamp((int)Math.Round((1.0 - options.Denoise) * splitAt), 0, Math.Max(0, splitAt - 1))
        : 0;
      progress?.SetRequestDetails(prompt, BuildVideoParameterPayload(
        "video-to-video", width, height, totalSeconds > 0 ? totalSeconds : seconds, length,
        true, referenceImage is not null,
        options, steps, cfg, seed, 8.0, parts));
      var workflow = new JsonObject
      {
        // The two halves of Wan 2.2 Fun Control follow the reference clip and
        // its first frame as the reference picture, so the result stays close to it.
        ["1"] = ComfyNode("UNETLoader", new JsonObject { ["unet_name"] = highNoise, ["weight_dtype"] = "default" }),
        ["2"] = ComfyNode("UNETLoader", new JsonObject { ["unet_name"] = lowNoise, ["weight_dtype"] = "default" }),
        ["3"] = ComfyNode("CLIPLoader", new JsonObject { ["clip_name"] = encoder, ["type"] = "wan", ["device"] = "default" }),
        ["4"] = ComfyNode("VAELoader", new JsonObject { ["vae_name"] = vae }),
        ["5"] = ComfyNode("LoraLoaderModelOnly", new JsonObject
        {
          ["model"] = ComfyLink("1", 0),
          ["lora_name"] = highLora,
          ["strength_model"] = 1.0,
        }),
        ["6"] = ComfyNode("LoraLoaderModelOnly", new JsonObject
        {
          ["model"] = ComfyLink("2", 0),
          ["lora_name"] = lowLora,
          ["strength_model"] = 1.0,
        }),
        ["7"] = ComfyNode("ModelSamplingSD3", new JsonObject { ["model"] = ComfyLink("5", 0), ["shift"] = 8.0 }),
        ["8"] = ComfyNode("ModelSamplingSD3", new JsonObject { ["model"] = ComfyLink("6", 0), ["shift"] = 8.0 }),
        ["9"] = ComfyNode("CLIPTextEncode", new JsonObject { ["text"] = prompt, ["clip"] = ComfyLink("3", 0) }),
        ["10"] = ComfyNode("CLIPTextEncode", new JsonObject { ["text"] = negative, ["clip"] = ComfyLink("3", 0) }),
        ["11"] = ComfyNode("LoadVideo", new JsonObject { ["file"] = referenceVideo }),
        ["12"] = ComfyNode("GetVideoComponents", new JsonObject { ["video"] = ComfyLink("11", 0) }),
        ["13"] = ComfyNode("Wan22FunControlToVideo", new JsonObject
        {
          ["positive"] = ComfyLink("9", 0),
          ["negative"] = ComfyLink("10", 0),
          ["vae"] = ComfyLink("4", 0),
          ["width"] = width,
          ["height"] = height,
          ["length"] = length,
          ["batch_size"] = 1,
          // With a picture, the picture is the new subject reference and the
          // video is only the motion guide. Without one, the video's own first
          // frame is the reference, as before.
          ["ref_image"] = referenceImage is null ? ComfyLink("12", 0) : ComfyLink("19", 0),
          ["control_video"] = ComfyLink("12", 0),
        }),
        ["14"] = ComfyNode("KSamplerAdvanced", new JsonObject
        {
          ["add_noise"] = "enable",
          ["noise_seed"] = seed,
          ["steps"] = steps,
          ["cfg"] = cfg,
          ["sampler_name"] = "euler",
          ["scheduler"] = "simple",
          ["start_at_step"] = startStep,
          ["end_at_step"] = splitAt,
          ["return_with_leftover_noise"] = "enable",
          ["model"] = ComfyLink("7", 0),
          ["positive"] = ComfyLink("13", 0),
          ["negative"] = ComfyLink("13", 1),
          ["latent_image"] = ComfyLink("13", 2),
        }),
        ["15"] = ComfyNode("KSamplerAdvanced", new JsonObject
        {
          ["add_noise"] = "disable",
          ["noise_seed"] = seed,
          ["steps"] = steps,
          ["cfg"] = cfg,
          ["sampler_name"] = "euler",
          ["scheduler"] = "simple",
          ["start_at_step"] = splitAt,
          ["end_at_step"] = steps,
          ["return_with_leftover_noise"] = "disable",
          ["model"] = ComfyLink("8", 0),
          ["positive"] = ComfyLink("13", 0),
          ["negative"] = ComfyLink("13", 1),
          ["latent_image"] = ComfyLink("14", 0),
        }),
        ["16"] = ComfyNode("VAEDecode", new JsonObject { ["samples"] = ComfyLink("15", 0), ["vae"] = ComfyLink("4", 0) }),
        ["17"] = ComfyNode("CreateVideo", new JsonObject { ["images"] = ComfyLink("16", 0), ["fps"] = (double)ComfyVideoFps }),
        ["18"] = ComfyNode("SaveVideo", await ComfyVideoSaveInputs(comfyUrl, ComfyLink("17", 0))),
      };
      if (referenceImage is not null)
      {
        workflow["19"] = ComfyNode("LoadImage", new JsonObject { ["image"] = referenceImage });
      }
      var (bytes, fileName) = await ComfyRunFile(comfyUrl, workflow, progress, TimeSpan.FromMinutes(30), VideoToVideoNodeStages);
      var extension = Path.GetExtension(fileName);
      if (string.IsNullOrWhiteSpace(extension)) extension = ".mp4";
      return (bytes, extension.ToLowerInvariant());
    }
    /// <summary>
    /// Resamples a reference video to 16 fps and the target size, so its motion
    /// matches the requested length. Falls back to the input when ffmpeg fails.
    /// </summary>
    private async Task<(byte[] Bytes, string Extension)> NormalizeReferenceVideo(
      byte[] bytes, string extension, int width, int height, int seconds)
    {
      var tempDir = Path.Combine(Path.GetTempPath(), $"bughosted-v2v-{Guid.NewGuid():N}");
      var inputPath = Path.Combine(tempDir, "reference" + extension);
      var outputPath = Path.Combine(tempDir, "reference.mp4");
      try
      {
        Directory.CreateDirectory(tempDir);
        await System.IO.File.WriteAllBytesAsync(inputPath, bytes);
        var startInfo = new ProcessStartInfo(ResolveFfmpegPath())
        {
          RedirectStandardError = true,
          RedirectStandardOutput = true,
          UseShellExecute = false,
          CreateNoWindow = true,
        };
        startInfo.ArgumentList.Add("-y");
        startInfo.ArgumentList.Add("-i");
        startInfo.ArgumentList.Add(inputPath);
        startInfo.ArgumentList.Add("-t");
        startInfo.ArgumentList.Add(seconds.ToString());
        startInfo.ArgumentList.Add("-vf");
        startInfo.ArgumentList.Add($"fps={ComfyVideoFps},scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2");
        startInfo.ArgumentList.Add("-an");
        startInfo.ArgumentList.Add("-c:v");
        startInfo.ArgumentList.Add("libx264");
        startInfo.ArgumentList.Add("-preset");
        startInfo.ArgumentList.Add("veryfast");
        startInfo.ArgumentList.Add("-crf");
        startInfo.ArgumentList.Add("20");
        startInfo.ArgumentList.Add("-pix_fmt");
        startInfo.ArgumentList.Add("yuv420p");
        startInfo.ArgumentList.Add(outputPath);
        using var process = Process.Start(startInfo);
        if (process is not null)
        {
          var errorTask = process.StandardError.ReadToEndAsync();
          using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(2));
          try
          {
            await process.WaitForExitAsync(timeout.Token);
          }
          catch (OperationCanceledException)
          {
            try { process.Kill(true); } catch { }
          }
          await errorTask;
        }
        if (System.IO.File.Exists(outputPath))
        {
          var normalized = await System.IO.File.ReadAllBytesAsync(outputPath);
          if (normalized.Length > 0) return (normalized, ".mp4");
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Could not resize the reference video; using it as sent: {ex.Message}", null, "AiController", true);
      }
      finally
      {
        try { Directory.Delete(tempDir, true); } catch { }
      }
      return (bytes, extension);
    }
    /// <summary>Runs ffmpeg with the given arguments and returns true when it exits cleanly.</summary>
    private async Task<bool> RunFfmpegAsync(IEnumerable<string> arguments, TimeSpan timeout)
    {
      try
      {
        var startInfo = new ProcessStartInfo(ResolveFfmpegPath())
        {
          RedirectStandardError = true,
          RedirectStandardOutput = true,
          UseShellExecute = false,
          CreateNoWindow = true,
        };
        foreach (var argument in arguments) startInfo.ArgumentList.Add(argument);
        using var process = Process.Start(startInfo);
        if (process is null) return false;
        var errorTask = process.StandardError.ReadToEndAsync();
        var outputTask = process.StandardOutput.ReadToEndAsync();
        using var timeoutToken = new CancellationTokenSource(timeout);
        try
        {
          await process.WaitForExitAsync(timeoutToken.Token);
        }
        catch (OperationCanceledException)
        {
          try { process.Kill(true); } catch { }
          return false;
        }
        await errorTask;
        await outputTask;
        return process.ExitCode == 0;
      }
      catch (Exception ex)
      {
        _ = _log.Db($"ffmpeg step failed: {ex.Message}", null, "AiController", true);
        return false;
      }
    }
    /// <summary>Reads the last frame of a clip as a PNG, so the next part can start from it.</summary>
    private async Task<byte[]?> ExtractLastFrameAsync(byte[] bytes, string extension)
    {
      var tempDir = Path.Combine(Path.GetTempPath(), $"bughosted-frame-{Guid.NewGuid():N}");
      var inputPath = Path.Combine(tempDir, "part" + extension);
      var outputPath = Path.Combine(tempDir, "last.png");
      try
      {
        Directory.CreateDirectory(tempDir);
        await System.IO.File.WriteAllBytesAsync(inputPath, bytes);
        var ok = await RunFfmpegAsync(new[]
        {
          "-y", "-sseof", "-0.5", "-i", inputPath, "-frames:v", "1", "-update", "1", outputPath,
        }, TimeSpan.FromMinutes(1));
        if (!ok || !System.IO.File.Exists(outputPath))
        {
          // Older ffmpeg builds lack -sseof for some inputs: reverse the short clip.
          await RunFfmpegAsync(new[]
          {
            "-y", "-i", inputPath, "-vf", "reverse", "-frames:v", "1", "-update", "1", outputPath,
          }, TimeSpan.FromMinutes(2));
        }
        if (!System.IO.File.Exists(outputPath)) return null;
        return await System.IO.File.ReadAllBytesAsync(outputPath);
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Could not read the last frame: {ex.Message}", null, "AiController", true);
        return null;
      }
      finally
      {
        try { Directory.Delete(tempDir, true); } catch { }
      }
    }
    /// <summary>Joins the 8-second parts into one MP4 with ffmpeg. Null when ffmpeg fails.</summary>
    private async Task<(byte[] Bytes, string Extension)?> ConcatVideosAsync(
      IReadOnlyList<(byte[] Bytes, string Extension)> parts)
    {
      var tempDir = Path.Combine(Path.GetTempPath(), $"bughosted-join-{Guid.NewGuid():N}");
      try
      {
        Directory.CreateDirectory(tempDir);
        var listText = new StringBuilder();
        for (var i = 0; i < parts.Count; i++)
        {
          var partPath = Path.Combine(tempDir, $"part{i}{parts[i].Extension}");
          await System.IO.File.WriteAllBytesAsync(partPath, parts[i].Bytes);
          listText.AppendLine($"file '{partPath.Replace("\\", "/").Replace("'", "'\\''")}'");
        }
        var listPath = Path.Combine(tempDir, "parts.txt");
        await System.IO.File.WriteAllTextAsync(listPath, listText.ToString());
        var outputPath = Path.Combine(tempDir, "joined.mp4");
        var ok = await RunFfmpegAsync(new[]
        {
          "-y", "-f", "concat", "-safe", "0", "-i", listPath, "-c", "copy", outputPath,
        }, TimeSpan.FromMinutes(2));
        if (!ok || !System.IO.File.Exists(outputPath))
        {
          await RunFfmpegAsync(new[]
          {
            "-y", "-f", "concat", "-safe", "0", "-i", listPath,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-an", outputPath,
          }, TimeSpan.FromMinutes(5));
        }
        if (!System.IO.File.Exists(outputPath)) return null;
        var joined = await System.IO.File.ReadAllBytesAsync(outputPath);
        return joined.Length > 0 ? (joined, ".mp4") : null;
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Could not join the video parts: {ex.Message}", null, "AiController", true);
        return null;
      }
      finally
      {
        try { Directory.Delete(tempDir, true); } catch { }
      }
    }
    /// <summary>Adds a sound track to the MP4 with ffmpeg. Null when ffmpeg fails.</summary>
    private async Task<(byte[] Bytes, string Extension)?> MuxAudioAsync(
      byte[] videoBytes, string videoExtension, byte[] audioBytes, string audioExtension, int seconds)
    {
      var tempDir = Path.Combine(Path.GetTempPath(), $"bughosted-mux-{Guid.NewGuid():N}");
      try
      {
        Directory.CreateDirectory(tempDir);
        var videoPath = Path.Combine(tempDir, "video" + videoExtension);
        var audioPath = Path.Combine(tempDir, "sound" + audioExtension);
        var outputPath = Path.Combine(tempDir, "with-sound.mp4");
        await System.IO.File.WriteAllBytesAsync(videoPath, videoBytes);
        await System.IO.File.WriteAllBytesAsync(audioPath, audioBytes);
        var ok = await RunFfmpegAsync(new[]
        {
          "-y", "-i", videoPath, "-i", audioPath,
          "-map", "0:v:0", "-map", "1:a:0",
          "-c:v", "copy", "-c:a", "aac", "-b:a", "128k",
          "-t", seconds.ToString(), outputPath,
        }, TimeSpan.FromMinutes(2));
        if (!ok || !System.IO.File.Exists(outputPath))
        {
          await RunFfmpegAsync(new[]
          {
            "-y", "-i", videoPath, "-i", audioPath,
            "-map", "0:v:0", "-map", "1:a:0",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "128k", "-t", seconds.ToString(), outputPath,
          }, TimeSpan.FromMinutes(5));
        }
        if (!System.IO.File.Exists(outputPath)) return null;
        var muxed = await System.IO.File.ReadAllBytesAsync(outputPath);
        return muxed.Length > 0 ? (muxed, ".mp4") : null;
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Could not add sound to the video: {ex.Message}", null, "AiController", true);
        return null;
      }
      finally
      {
        try { Directory.Delete(tempDir, true); } catch { }
      }
    }
    /// <summary>
    /// Character swap step: takes the first frame of the guide video, puts the
    /// reference picture over the marked area (white in the mask), and returns
    /// the new PNG. The caller uses it as the subject reference for the clip.
    /// </summary>
    private async Task<byte[]?> SwapFirstFrameAsync(
      byte[] videoBytes, string videoExtension, byte[] referenceImageBytes, byte[] maskBytes,
      int width, int height)
    {
      var tempDir = Path.Combine(Path.GetTempPath(), $"bughosted-mask-{Guid.NewGuid():N}");
      var inputPath = Path.Combine(tempDir, "video" + videoExtension);
      var framePath = Path.Combine(tempDir, "frame.png");
      try
      {
        Directory.CreateDirectory(tempDir);
        await System.IO.File.WriteAllBytesAsync(inputPath, videoBytes);
        var ok = await RunFfmpegAsync(new[]
        {
          "-y", "-i", inputPath, "-frames:v", "1", "-update", "1", framePath,
        }, TimeSpan.FromMinutes(1));
        if (!ok || !System.IO.File.Exists(framePath)) return null;
        using var frame = new MagickImage(framePath);
        var frameWidth = frame.Width;
        var frameHeight = frame.Height;
        // Normalize the picture and the mask to PNG, then let ffmpeg blend them:
        // white mask pixels take the picture, black pixels keep the frame.
        var referencePath = Path.Combine(tempDir, "reference.png");
        var maskPath = Path.Combine(tempDir, "mask.png");
        var outputPath = Path.Combine(tempDir, "swapped.png");
        using (var reference = new MagickImage(referenceImageBytes))
        {
          await System.IO.File.WriteAllBytesAsync(referencePath, reference.ToByteArray(MagickFormat.Png));
        }
        using (var mask = new MagickImage(maskBytes))
        {
          mask.Grayscale();
          await System.IO.File.WriteAllBytesAsync(maskPath, mask.ToByteArray(MagickFormat.Png));
        }
        var filter =
          $"[1:v]scale={frameWidth}:{frameHeight}:force_original_aspect_ratio=increase,crop={frameWidth}:{frameHeight}[ref];" +
          $"[2:v]scale={frameWidth}:{frameHeight}[mask];" +
          "[ref][mask]alphamerge[fg];[0:v][fg]overlay=shortest=1";
        var blended = await RunFfmpegAsync(new[]
        {
          "-y", "-i", framePath, "-i", referencePath, "-i", maskPath,
          "-filter_complex", filter, "-frames:v", "1", "-update", "1", outputPath,
        }, TimeSpan.FromMinutes(1));
        if (!blended || !System.IO.File.Exists(outputPath)) return null;
        return await System.IO.File.ReadAllBytesAsync(outputPath);
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Could not apply the swap mask: {ex.Message}", null, "AiController", true);
        return null;
      }
      finally
      {
        try { Directory.Delete(tempDir, true); } catch { }
      }
    }
    private string ResolveFfmpegPath()
    {
      var configured = _config.GetValue<string>("FileUploads:FFmpegPath");
      if (!string.IsNullOrWhiteSpace(configured))
      {
        var exe = Path.Combine(configured, OperatingSystem.IsWindows() ? "ffmpeg.exe" : "ffmpeg");
        if (System.IO.File.Exists(exe)) return exe;
      }
      return "ffmpeg";
    }
    /// <summary>
    /// Puts the reference video where ComfyUI can read it and answers with the
    /// name its LoadVideo node needs.
    /// </summary>
    private async Task<string> ComfyUploadVideo(string comfyUrl, byte[] bytes, string extension)
    {
      var uploadName = $"bughosted-ref-{Guid.NewGuid():N}{extension}";
      using var form = new MultipartFormDataContent();
      var content = new ByteArrayContent(bytes);
      var mime = extension == ".webm" ? "video/webm"
        : extension == ".mov" ? "video/quicktime"
        : extension == ".mkv" ? "video/x-matroska"
        : extension == ".avi" ? "video/x-msvideo"
        : "video/mp4";
      content.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue(mime);
      form.Add(content, "image", uploadName);
      form.Add(new StringContent("input"), "type");
      form.Add(new StringContent("true"), "overwrite");
      var response = await _httpClient.PostAsync($"{comfyUrl}/upload/image", form);
      var body = await response.Content.ReadAsStringAsync();
      if (!response.IsSuccessStatusCode)
      {
        throw new PictureServerException(
          $"ComfyUI could not take the reference video. It said: {(int)response.StatusCode} {ComfyShorten(body)}");
      }
      using var parsed = JsonDocument.Parse(body);
      var name = parsed.RootElement.TryGetProperty("name", out var nameElement) ? nameElement.GetString() : null;
      if (string.IsNullOrWhiteSpace(name)) return uploadName;
      var subfolder = parsed.RootElement.TryGetProperty("subfolder", out var folderElement) ? folderElement.GetString() : null;
      return string.IsNullOrWhiteSpace(subfolder) ? name! : $"{subfolder}/{name}";
    }
    /// <summary>
    /// The inputs of the node that saves a video: an MP4 with H.264 when this
    /// ComfyUI build offers them, so a browser can play the file anywhere.
    /// </summary>
    private async Task<JsonObject> ComfyVideoSaveInputs(string comfyUrl, JsonArray videoLink)
    {
      var inputs = new JsonObject
      {
        ["video"] = videoLink,
        ["filename_prefix"] = "bughosted-video",
        ["format"] = "mp4",
        ["codec"] = "h264",
      };
      try
      {
        var json = await _httpClient.GetStringAsync($"{comfyUrl}/object_info/SaveVideo");
        using var doc = JsonDocument.Parse(json);
        if (doc.RootElement.TryGetProperty("SaveVideo", out var node)
          && node.TryGetProperty("input", out var input)
          && input.TryGetProperty("required", out var required))
        {
          if (required.TryGetProperty("format", out var formatSpec))
          {
            var formats = ComfyCombo(formatSpec);
            if (formats.Count > 0 && !formats.Contains("mp4"))
              inputs["format"] = formats.Contains("auto") ? "auto" : formats[0];
          }
          if (required.TryGetProperty("codec", out var codecSpec))
          {
            var codecs = ComfyCombo(codecSpec);
            if (codecs.Count > 0 && !codecs.Contains("h264"))
              inputs["codec"] = codecs.Contains("auto") ? "auto" : codecs[0];
          }
        }
      }
      catch { }
      return inputs;
    }
    /// <summary>ACE-Step 1.5 writes songs of a few minutes; this caps one request.</summary>
    private const int ComfySongMaxSeconds = 240;
    /// <summary>A full song by default, so the words have room for a verse and a chorus.</summary>
    private const int ComfySongDefaultSeconds = 120;
    /// <summary>Stable Audio Open was trained on 47 seconds, so a sound stops there.</summary>
    private const int ComfySoundMaxSeconds = 47;
    /// <summary>
    /// Makes one song with words from a text prompt with ACE-Step 1.5, saves the
    /// audio in the upload tree, and answers with its URL.
    /// </summary>
    [HttpPost("/Ai/GenerateSongWithAi", Name = "GenerateSongWithAi")]
    public async Task<IActionResult> GenerateSongWithAi([FromBody] GenerateSongRequest request)
    {
      ComfyImageProgress? progress = null;
      try
      {
        var startedUtc = DateTime.UtcNow;
        if (request == null || string.IsNullOrWhiteSpace(request.Message))
        {
          return BadRequest(new { error = "Say what the song should be about." });
        }
        var description = request.Message.Trim();
        if (description.Length > 1200) description = description[..1200];
        var comfyUrl = (_config.GetValue<string>("Ai:ImageServerUrl") ?? DefaultImageServerUrl).TrimEnd('/');
        var seconds = Math.Clamp(request.Seconds ?? ComfySongDefaultSeconds, 10, ComfySongMaxSeconds);
        progress = BeginImageProgress(request.ProgressId);
        var plan = await ComposeSongPlan(description);
        _ = _log.Db($"Song request, original: {description}", request.UserId, "AiController", true);
        _ = _log.Db($"Song tags: {plan.Tags}", request.UserId, "AiController", true);
        var lyricsLog = plan.Lyrics.Replace('\r', ' ').Replace('\n', ' ');
        _ = _log.Db($"Song lyrics: {lyricsLog}", request.UserId, "AiController", true);
        byte[] bytes;
        string extension;
        try
        {
          (bytes, extension) = await ComfyMakeSong(comfyUrl, plan, seconds, progress);
        }
        catch (PictureServerException ex)
        {
          return GenerationFailure(progress, ex.Message, "Song AI error");
        }
        catch (HttpRequestException)
        {
          progress?.Fail("Error");
          _ = _log.Db($"Song AI error: no answer from {comfyUrl}", null, "AiController", true);
          return StatusCode(502, new { error = $"ComfyUI did not answer at {comfyUrl}. Start ComfyUI and try again." });
        }
        var name = await SaveGeneratedFile(request.UserId, "song", bytes, extension);
        var durationMs = (int)Math.Max(0, (DateTime.UtcNow - startedUtc).TotalMilliseconds);
        progress?.Complete();
        return Ok(new
        {
          Prompt = plan.Tags,
          Lyrics = plan.Lyrics,
          SongUrl = $"/assets/Uploads/Generated/{name}",
          Seconds = seconds,
          DurationMs = durationMs
        });
      }
      catch (Exception ex)
      {
        progress?.Fail("Error");
        _ = _log.Db($"Error in GenerateSongWithAi: {ex.Message}", null, "AiController", true);
        return StatusCode(500, new { error = "The music server is unavailable." });
      }
    }
    /// <summary>
    /// Makes one sound effect or piece of ambience with Stable Audio Open: no
    /// singing and no song, just the sound that was asked for.
    /// </summary>
    [HttpPost("/Ai/GenerateSoundWithAi", Name = "GenerateSoundWithAi")]
    public async Task<IActionResult> GenerateSoundWithAi([FromBody] GenerateSongRequest request)
    {
      ComfyImageProgress? progress = null;
      try
      {
        var startedUtc = DateTime.UtcNow;
        if (request == null || string.IsNullOrWhiteSpace(request.Message))
        {
          return BadRequest(new { error = "Say what the sound should be." });
        }
        var description = request.Message.Trim();
        if (description.Length > 1200) description = description[..1200];
        var comfyUrl = (_config.GetValue<string>("Ai:ImageServerUrl") ?? DefaultImageServerUrl).TrimEnd('/');
        var seconds = Math.Clamp(request.Seconds ?? 45, 5, ComfySoundMaxSeconds);
        progress = BeginImageProgress(request.ProgressId);
        var sentPrompt = await ComposeSoundPrompt(description);
        _ = _log.Db($"Sound prompt, original: {description}", request.UserId, "AiController", true);
        _ = _log.Db($"Sound prompt, sent: {sentPrompt}", request.UserId, "AiController", true);
        byte[] bytes;
        string extension;
        try
        {
          (bytes, extension) = await ComfyMakeSound(comfyUrl, sentPrompt, seconds, progress);
        }
        catch (PictureServerException ex)
        {
          return GenerationFailure(progress, ex.Message, "Sound AI error");
        }
        catch (HttpRequestException)
        {
          progress?.Fail("Error");
          _ = _log.Db($"Sound AI error: no answer from {comfyUrl}", null, "AiController", true);
          return StatusCode(502, new { error = $"ComfyUI did not answer at {comfyUrl}. Start ComfyUI and try again." });
        }
        var name = await SaveGeneratedFile(request.UserId, "sound", bytes, extension);
        var durationMs = (int)Math.Max(0, (DateTime.UtcNow - startedUtc).TotalMilliseconds);
        progress?.Complete();
        return Ok(new
        {
          Prompt = sentPrompt,
          SoundUrl = $"/assets/Uploads/Generated/{name}",
          Seconds = seconds,
          DurationMs = durationMs
        });
      }
      catch (Exception ex)
      {
        progress?.Fail("Error");
        _ = _log.Db($"Error in GenerateSoundWithAi: {ex.Message}", null, "AiController", true);
        return StatusCode(500, new { error = "The sound server is unavailable." });
      }
    }
    /// <summary>
    /// Writes one generated audio file into the upload tree and lists it with
    /// the generated pictures, so the file browser can find it.
    /// </summary>
    private async Task<string> SaveGeneratedFile(
      int userId, string prefix, byte[] bytes, string extension, string prompt = "", int? width = null, int? height = null)
    {
      Directory.CreateDirectory(GeneratedPictureDirectory);
      string prefixOrGuid = prefix == "model3d" ? (prompt.Length > 200 ? prompt[..200] : prompt) : Guid.NewGuid().ToString("N");
      var name = $"{prefix}-{DateTime.UtcNow:yyyyMMdd-HHmmss}-{prefixOrGuid}{extension}";
      await System.IO.File.WriteAllBytesAsync(Path.Combine(GeneratedPictureDirectory, name), bytes);
      try
      {
        await using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
        await conn.OpenAsync();
        using var cmd = new MySqlCommand(@"
            INSERT IGNORE INTO maxhanna.file_uploads
              (user_id, file_name, upload_date, folder_path, is_public, is_folder, file_size, width, height, last_updated, last_updated_by_user_id)
            VALUES
              (@user_id, @fileName, UTC_TIMESTAMP(), @folderPath, 1, 0, @file_size, @width, @height, UTC_TIMESTAMP(), @user_id);", conn);
        cmd.Parameters.AddWithValue("@user_id", userId);
        cmd.Parameters.AddWithValue("@fileName", name);
        cmd.Parameters.AddWithValue("@folderPath", GeneratedPictureDirectory);
        cmd.Parameters.AddWithValue("@file_size", bytes.Length);
        cmd.Parameters.AddWithValue("@width", width);
        cmd.Parameters.AddWithValue("@height", height);
        await cmd.ExecuteNonQueryAsync();
      }
      catch (Exception dbEx)
      {
        _ = _log.Db($"Could not register generated file {name}: {dbEx.Message}", userId, "AiController", true);
      }
      return name;
    }
    /// <summary>One fast label for the source and target media workflow.</summary>
    [HttpPost("/Ai/ClassifyMessage", Name = "ClassifyMessage")]
    public async Task<IActionResult> ClassifyMessage([FromBody] ClassifyMessageRequest request)
    {
      if (request == null || string.IsNullOrWhiteSpace(request.Message))
      {
        return Ok(new { intent = "chat" });
      }
      var stopwatch = Stopwatch.StartNew();
      var message = request.Message.Trim();
      if (message.Length > 500) message = message[..500];
      try
      {
        // A slow classifier must not hold a normal chat message. Four seconds
        // is enough for the local fast model to name one intent.
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(4));
        var intent = await ClassifyHostIntent(message, request, timeout.Token);
        stopwatch.Stop();
        // The log write is not part of the answer. A slow database must not keep
        // the browser waiting after the classifier has already replied.
        _ = _log.Db($"Classified message intent: {intent} (took {stopwatch.ElapsedMilliseconds} ms)", request.UserId, "AiController", true);
        return Ok(new { intent });
      }
      catch (OperationCanceledException)
      {
        _ = _log.Db("Message classification timed out.", null, "AiController", true);
        return StatusCode(504, new { error = "The message classifier took too long." });
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Message classification failed: {ex.Message}", null, "AiController", true);
        return StatusCode(502, new { error = "The message classifier is unavailable." });
      }
    }
    private static readonly (string Label, string Meaning, string Example)[] ClassifierLabels =
    {
      ("text-to-picture", "new picture", "draw a red dragon"),
      ("picture-to-picture", "edit or use picture", "make the last picture black and white"),
      ("video-to-picture", "picture from video", "turn the last video into a picture"),
      ("model3d-to-picture", "picture from 3D model", "make a picture of the last 3D model"),
      ("picture-to-video", "video from picture", "make a video from the last picture"),
      ("text-to-video", "new video", "generate a video of a dragon flying"),
      ("video-to-video", "edit or use video", "change the last video to night"),
      ("text-to-model3d", "new 3D model", "generate a 3D model of a chest"),
      ("model3d-to-model3d", "edit or use 3D model", "add a hat to the last 3D model"),
      ("text-to-song", "new song", "generate a song about rain"),
      ("song-to-song", "edit or use song", "make another song like the last one"),
      ("text-to-sound", "new sound", "generate a sound of thunder"),
      ("sound-to-sound", "edit or use sound", "make the last sound quieter"),
      ("chat", "anything else", "what is the weather?"),
    };
    /// <summary>
    /// Drops labels whose source media does not exist in this conversation.
    /// The small model then only chooses from workflows the app can run.
    /// </summary>
    private static List<string> AllowedClassifierLabels(bool hasPicture, ClassifyMessageRequest request)
    {
      var allowed = new List<string>();
      foreach (var entry in ClassifierLabels)
      {
        var label = entry.Label;
        if (label is "picture-to-picture" or "picture-to-video")
        {
          if (hasPicture) allowed.Add(label);
        }
        else if (label is "video-to-picture" or "video-to-video")
        {
          if (request.HasVideo) allowed.Add(label);
        }
        else if (label is "model3d-to-picture" or "model3d-to-model3d")
        {
          if (request.HasModel3d) allowed.Add(label);
        }
        else if (label == "song-to-song")
        {
          if (request.HasSong) allowed.Add(label);
        }
        else if (label == "sound-to-sound")
        {
          if (request.HasSound) allowed.Add(label);
        }
        else
        {
          allowed.Add(label);
        }
      }
      return allowed;
    }
    /// <summary>A short system prompt: one rule line per available label.</summary>
    private static string BuildClassifierSystemPrompt(IReadOnlyList<string> allowed, ClassifyMessageRequest request)
    {
      var lines = new List<string>
      {
        "You label one chat message. Reply with JSON only: {\"intent\":\"LABEL\"}.",
        "text-to-* means create new media from words only.",
        "X-to-Y means use or change an existing X to make Y.",
        "Use X-to-Y only when the message names or clearly refers to X.",
        "Labels:",
      };
      foreach (var entry in ClassifierLabels)
      {
        if (allowed.Contains(entry.Label)) lines.Add($"{entry.Label}: {entry.Meaning}");
      }
      if (request.HasAttachedImage)
      {
        lines.Add("An attached picture is the source for edit requests unless the user asks for new media.");
      }
      if (allowed.Contains("video-to-video"))
      {
        if (request.HasGeneratedVideo)
        {
          lines.Add("A video was just generated in this chat. That video is the existing video for video-to-video.");
        }
        else
        {
          lines.Add("A video from earlier in this chat is the existing video for video-to-video.");
        }
        if (!string.IsNullOrWhiteSpace(request.LastVideoPrompt))
        {
          var lastPrompt = request.LastVideoPrompt.Trim();
          if (lastPrompt.Length > 240) lastPrompt = lastPrompt[..240];
          lines.Add($"The last video was generated from this request: \"{lastPrompt}\".");
        }
        lines.Add("If the message asks to swap, replace, change, edit, restyle or continue that video or a character or object in it, choose video-to-video, even when the message does not say the word \"video\".");
      }
      return string.Join("\n", lines);
    }
    /// <summary>System prompt plus short example pairs that match the current state.</summary>
    private static List<object> BuildClassifierMessages(
      string message,
      IReadOnlyList<string> allowed,
      ClassifyMessageRequest request)
    {
      var messages = new List<object>
      {
        new { role = "system", content = BuildClassifierSystemPrompt(allowed, request) },
      };
      foreach (var entry in ClassifierLabels)
      {
        if (!allowed.Contains(entry.Label)) continue;
        var example = entry.Label switch
        {
          "picture-to-picture" => request.HasAttachedImage
            ? "make this photo black and white"
            : "make the last picture black and white",
          "picture-to-video" => request.HasAttachedImage
            ? "make a video from this photo"
            : "make a video from the last picture",
          _ => entry.Example,
        };
        messages.Add(new { role = "user", content = example });
        messages.Add(new { role = "assistant", content = $"{{\"intent\":\"{entry.Label}\"}}" });
        if (entry.Label == "video-to-video")
        {
          messages.Add(new { role = "user", content = "swap out pikachu for charmander" });
          messages.Add(new { role = "assistant", content = "{\"intent\":\"video-to-video\"}" });
          messages.Add(new { role = "user", content = "use the last video to swap out pikachu in the center stage for a charmander" });
          messages.Add(new { role = "assistant", content = "{\"intent\":\"video-to-video\"}" });
        }
      }
      messages.Add(new { role = "user", content = message });
      return messages;
    }
    /// <summary>Reads the JSON intent, with a plain label fallback for old servers.</summary>
    private static string ExtractClassifierLabel(string content)
    {
      var text = (content ?? string.Empty).Trim();
      if (text.StartsWith("```", StringComparison.Ordinal))
      {
        text = Regex.Replace(text, "^```[a-zA-Z]*\\s*|\\s*```$", string.Empty).Trim();
      }
      if (text.StartsWith("{", StringComparison.Ordinal))
      {
        try
        {
          using var document = JsonDocument.Parse(text);
          if (document.RootElement.ValueKind == JsonValueKind.Object
            && document.RootElement.TryGetProperty("intent", out var intent)
            && intent.ValueKind == JsonValueKind.String)
          {
            return intent.GetString() ?? string.Empty;
          }
        }
        catch (JsonException)
        {
          // Fall through to the plain-label parser.
        }
      }
      return text;
    }
    /// <summary>
    /// Asks the local text model for one label, using only labels the current
    /// conversation can actually use and a JSON schema to constrain decode.
    /// </summary>
    private async Task<string> ClassifyHostIntent(string message, ClassifyMessageRequest request, CancellationToken cancellationToken)
    {
      var hasPicture = request.HasImage || request.HasAttachedImage;
      var allowedLabels = AllowedClassifierLabels(hasPicture, request);
      var messages = BuildClassifierMessages(message, allowedLabels, request);
      var payload = new Dictionary<string, object?>
      {
        ["model"] = LocalFastModel,
        ["messages"] = messages,
        ["stream"] = false,
        ["temperature"] = 0,
        // Enough tokens for the JSON label object, without room for a sentence.
        ["max_tokens"] = 40,
        ["response_format"] = new Dictionary<string, object?>
        {
          ["type"] = "json_schema",
          ["json_schema"] = new Dictionary<string, object?>
          {
            ["name"] = "host_message_intent",
            ["strict"] = true,
            ["schema"] = new Dictionary<string, object?>
            {
              ["type"] = "object",
              ["properties"] = new Dictionary<string, object?>
              {
                ["intent"] = new Dictionary<string, object?>
                {
                  ["type"] = "string",
                  ["enum"] = allowedLabels,
                },
              },
              ["required"] = new[] { "intent" },
              ["additionalProperties"] = false,
            },
          },
        },
      };
      var json = JsonSerializer.Serialize(payload, new JsonSerializerOptions
      {
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
      });
      using var req = new HttpRequestMessage(HttpMethod.Post, $"{LocalAiBaseUrl}/chat/completions")
      {
        Content = new StringContent(json, Encoding.UTF8, "application/json")
      };
      using var resp = await _httpClient.SendAsync(req, cancellationToken);
      var body = await resp.Content.ReadAsStringAsync(cancellationToken);
      if (!resp.IsSuccessStatusCode)
      {
        throw new InvalidOperationException($"The classifier answered {(int)resp.StatusCode}.");
      }
      using var document = JsonDocument.Parse(body);
      if (!document.RootElement.TryGetProperty("choices", out var choices)
        || choices.ValueKind != JsonValueKind.Array
        || choices.GetArrayLength() == 0)
      {
        throw new InvalidOperationException("The classifier returned no answer.");
      }
      var content = choices[0].TryGetProperty("message", out var responseMessage)
        && responseMessage.TryGetProperty("content", out var contentElement)
        && contentElement.ValueKind == JsonValueKind.String
        ? contentElement.GetString() ?? string.Empty
        : string.Empty;
      // The local model can add newlines, spaces or punctuation around the
      // label. Normalize to a compact lowercase word so every label and the
      // old single-word answers still read correctly.
      var rawLabel = ExtractClassifierLabel(content);
      var normalized = Regex.Replace(rawLabel.Trim().ToLowerInvariant(), "[^a-z0-9]+", "-").Trim('-');
      var compact = normalized.Replace("-", string.Empty);
      var intent = compact switch
      {
        "texttopicture" or "texttoimage" => "text-to-picture",
        "picturetopicture" or "imagetopicture" or "imagetoimage" or "picturetoimage" => "picture-to-picture",
        "videotopicture" or "videotoimage" => "video-to-picture",
        "model3dtopicture" or "modeltopicture" or "model3dtoimage" => "model3d-to-picture",
        "picturetovideo" or "imagetovideo" => "picture-to-video",
        "texttovideo" => "text-to-video",
        "videotovideo" => "video-to-video",
        "texttomodel3d" or "texttomodel" => "text-to-model3d",
        "model3dtomodel3d" or "model3dtomodel" or "modeltomodel3d" or "modeltomodel" => "model3d-to-model3d",
        "texttosong" => "text-to-song",
        "songtosong" => "song-to-song",
        "texttosound" => "text-to-sound",
        "soundtosound" => "sound-to-sound",
        "draw" => "text-to-picture",
        "edit" => hasPicture ? "picture-to-picture" : "chat",
        "model" or "model3d" or "modeld" or "dmodel" or "mesh" or "d" => "text-to-model3d",
        "video" or "animation" or "movie" or "film" or "clip" => "text-to-video",
        "song" or "music" => "text-to-song",
        "sound" or "sounds" or "sfx" or "soundeffect" => "text-to-sound",
        "chat" => "chat",
        _ => throw new InvalidOperationException("The classifier returned an unknown word."),
      };
      if (!allowedLabels.Contains(intent))
      {
        throw new InvalidOperationException($"The classifier returned a label that is not available: {intent}.");
      }
      // The small local model can still return text-to-picture when it misses
      // the attached picture. An edit instruction aimed at that picture must
      // use the picture-to-picture workflow.
      if (request.HasAttachedImage && intent == "text-to-picture" && IsAttachedPictureChangeRequest(message))
      {
        return "picture-to-picture";
      }
      // The small model can miss a video edit when the message does not say
      // "video". A change request with a video in the chat uses that video.
      if (request.HasVideo && allowedLabels.Contains("video-to-video")
        && (intent == "chat" || intent == "text-to-video")
        && IsVideoChangeRequest(message))
      {
        return "video-to-video";
      }
      return intent;
    }
    /// <summary>
    /// True when a message asks to change a video that already exists in the
    /// chat, including a swap with no word "video" in the message.
    /// </summary>
    private static bool IsVideoChangeRequest(string message)
    {
      var text = (message ?? string.Empty).Trim();
      if (text.Length == 0) return false;
      if (Regex.IsMatch(text, @"\b(?:generate|make|create|render|produce|animate|film)\s+(?:me\s+)?(?:a|an|another|new|short)\b[\s\S]*\b(?:video|clip|animation|movie|film)\b", RegexOptions.IgnoreCase))
      {
        return false;
      }
      if (Regex.IsMatch(text, @"\b(?:picture|image|photo|drawing|artwork|3d|model|mesh|song|music|sound|sfx)\b", RegexOptions.IgnoreCase))
      {
        return false;
      }
      var hasEditVerb = Regex.IsMatch(text, @"\b(?:swap|replace|recast|change|edit|modify|alter|transform|convert|restyle|recolou?r|repaint|turn|remove|delete|add|put|move|rotate|crop|blur|sharpen|brighten|darken|lighten|update|make)\b", RegexOptions.IgnoreCase);
      if (!hasEditVerb) return false;
      if (Regex.IsMatch(text, @"\b(?:this|the|my|attached|current|last|that|previous|above)\s+(?:video|clip|animation|movie|film)\b", RegexOptions.IgnoreCase))
      {
        return true;
      }
      return Regex.IsMatch(text, @"\b(?:swap|replace|recast)\b", RegexOptions.IgnoreCase);
    }
    /// <summary>
    /// True when a message starts with an edit instruction for an attached
    /// picture, and is not a request for new media from words alone.
    /// </summary>
    private static bool IsAttachedPictureChangeRequest(string message)
    {
      var text = (message ?? string.Empty).Trim();
      if (text.Length == 0) return false;
      if (!Regex.IsMatch(
        text,
        @"^(?:(?:please|now|and|also)\s+)*(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?(?:make|change|turn|add|remove|delete|replace|swap|recolou?r|repaint|fix|adjust|modify|alter|edit|move|rotate|flip|crop|brighten|darken|lighten|blur|sharpen|give|put|set|paint|update|keep|hide|dress|pose|zoom|improve|enhance|restyle|refine|correct|clean)\b",
        RegexOptions.IgnoreCase))
      {
        return false;
      }
      // "make me a picture", "draw a song" and similar requests want new
      // media, not a change to the attached picture.
      if (Regex.IsMatch(
        text,
        @"\b(?:make|create|generate|draw|paint|render)\s+(?:me\s+)?(?:a|an|another|new)\s+(?:picture|image|photo|drawing|artwork|illustration|sketch|portrait|wallpaper|poster|logo|song|sound|soundtrack|music|video|animation|movie|clip|model|3d\s+model|mesh|poem|story|essay|letter|email|joke|recipe|plan|schedule)\b",
        RegexOptions.IgnoreCase))
      {
        return false;
      }
      return true;
    }
    /// <summary>Live ComfyUI step percent for one picture request.</summary>
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [HttpGet("/Ai/ImageProgress/{id:guid}", Name = "GetImageProgress")]
    public IActionResult GetImageProgress(Guid id)
    {
      if (!_imageProgress.TryGetValue(id.ToString("D"), out var progress))
      {
        return NotFound();
      }
      var (percent, stage, done) = progress.Snapshot();
      var (prompt, parameters) = progress.RequestDetails();
      return Ok(new { percent, stage, done, prompt, parameters });
    }
    /// <summary>Starts a live progress slot; a bad or missing id means no slot.</summary>
    private static ComfyImageProgress? BeginImageProgress(string? id)
    {
      if (!Guid.TryParse(id, out var guid)) return null;
      PruneImageProgress();
      var progress = new ComfyImageProgress();
      _imageProgress[guid.ToString("D")] = progress;
      return progress;
    }
    /// <summary>
    /// Stops one running generation: the waiting request sees the cancel flag,
    /// and ComfyUI is told to interrupt the job on the GPU.
    /// </summary>
    [HttpPost("/Ai/CancelGeneration", Name = "CancelGeneration")]
    public async Task<IActionResult> CancelGeneration([FromBody] CancelGenerationRequest request)
    {
      if (request == null || string.IsNullOrWhiteSpace(request.ProgressId)
        || !Guid.TryParse(request.ProgressId, out var guid))
      {
        return BadRequest(new { error = "Say which generation to cancel." });
      }
      if (!_imageProgress.TryGetValue(guid.ToString("D"), out var progress) || !progress.Cancel())
      {
        return Ok(new { cancelled = false });
      }
      var (comfyUrl, promptId) = progress.ComfyJob();
      if (!string.IsNullOrWhiteSpace(comfyUrl) && !string.IsNullOrWhiteSpace(promptId))
      {
        await InterruptComfyJobAsync(comfyUrl!, promptId!);
      }
      return Ok(new { cancelled = true });
    }
    /// <summary>Tells ComfyUI to drop the job from its queue and stop the running one.</summary>
    private async Task InterruptComfyJobAsync(string comfyUrl, string promptId)
    {
      try
      {
        var delete = new JsonObject { ["delete"] = new JsonArray(JsonValue.Create(promptId)) };
        using (var queueContent = new StringContent(delete.ToJsonString(), Encoding.UTF8, "application/json"))
        {
          await _httpClient.PostAsync($"{comfyUrl}/queue", queueContent);
        }
        var interrupt = new JsonObject { ["prompt_id"] = promptId };
        using var interruptContent = new StringContent(interrupt.ToJsonString(), Encoding.UTF8, "application/json");
        await _httpClient.PostAsync($"{comfyUrl}/interrupt", interruptContent);
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Could not interrupt ComfyUI job {promptId}: {ex.Message}", null, "AiController", true);
      }
    }
    /// <summary>Answers a failed ComfyUI run; a user cancel gets its own quiet reply.</summary>
    private IActionResult GenerationFailure(ComfyImageProgress? progress, string message, string logLabel)
    {
      if (progress?.Cancelled == true)
      {
        progress.Fail("Cancelled");
        _ = _log.Db($"{logLabel}: cancelGeneration", null, "AiController", true);
        return StatusCode(409, new { error = GenerationCancelledMessage, cancelled = true });
      }
      progress?.Fail("Error");
      _ = _log.Db($"{logLabel}: {message}", null, "AiController", true);
      return StatusCode(502, new { error = message });
    }
    private static void PruneImageProgress()
    {
      var cutoff = DateTime.UtcNow.AddMinutes(-15);
      foreach (var pair in _imageProgress)
      {
        if (pair.Value.UpdatedAt < cutoff)
        {
          _imageProgress.TryRemove(pair.Key, out _);
        }
      }
    }
    /// <summary>The average time of the last 10 pictures the user drew.</summary>
    [HttpGet("/Ai/GetImageGenerationEstimate", Name = "GetImageGenerationEstimate")]
    public async Task<IActionResult> GetImageGenerationEstimate([FromQuery] int userId, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      if (userId <= 0) return Ok(new { averageMs = 0, sampleCount = 0 });
      if (!await _log.ValidateUserLoggedIn(userId, encryptedUserIdHeader)) return Unauthorized(new { error = "Access Denied." });
      using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      await conn.OpenAsync();
      const string sql = @"
        SELECT generation_ms
        FROM maxhanna.host_ai_messages
        WHERE user_id = @userId
          AND kind = 'image'
          AND generation_ms IS NOT NULL
          AND generation_ms > 0
        ORDER BY created_at DESC
        LIMIT 10;";
      using var cmd = new MySqlCommand(sql, conn);
      cmd.Parameters.AddWithValue("@userId", userId);
      using var reader = await cmd.ExecuteReaderAsync();
      var times = new List<int>();
      while (await reader.ReadAsync()) times.Add(reader.GetInt32("generation_ms"));
      var averageMs = times.Count == 0 ? 0 : (int)Math.Round(times.Average());
      return Ok(new { averageMs, sampleCount = times.Count });
    }
    /// <summary>The largest base picture a drawing request may carry.</summary>
    private const int MaxPictureUploadBytes = 12 * 1024 * 1024;
    /// <summary>
    /// The bytes and file extension of a reference video sent as a data URL or
    /// as bare base64. Null when the request has no video.
    /// </summary>
    private static (byte[] Bytes, string Extension)? DecodeInitVideo(string? initVideo)
    {
      if (string.IsNullOrWhiteSpace(initVideo)) return null;
      var data = initVideo.Trim();
      var extension = ".mp4";
      if (data.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
      {
        var comma = data.IndexOf(',');
        if (comma >= 0)
        {
          var header = data[..comma].ToLowerInvariant();
          if (header.Contains("video/webm")) extension = ".webm";
          else if (header.Contains("video/quicktime")) extension = ".mov";
          else if (header.Contains("video/x-matroska")) extension = ".mkv";
          else if (header.Contains("video/x-msvideo")) extension = ".avi";
          data = data[(comma + 1)..];
        }
      }
      data = data.Trim();
      byte[] bytes;
      try
      {
        bytes = Convert.FromBase64String(data);
      }
      catch (FormatException)
      {
        throw new ArgumentException("The reference video is not readable.");
      }
      if (bytes.Length == 0) throw new ArgumentException("The reference video is empty.");
      if (bytes.Length > MaxVideoUploadBytes)
        throw new ArgumentException("The reference video is too big. Keep it under 30 MB.");
      return (bytes, extension);
    }
    /// <summary>
    /// The bytes of a base picture sent as a data URL or as bare base64. A
    /// request with no picture gives null; one that cannot be read says why.
    /// </summary>
    private static byte[]? DecodeInitImage(string? initImage)
    {
      if (string.IsNullOrWhiteSpace(initImage)) return null;
      var data = initImage.Trim();
      if (data.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
      {
        var comma = data.IndexOf(',');
        if (comma >= 0) data = data[(comma + 1)..];
      }
      data = data.Trim();
      byte[] bytes;
      try
      {
        bytes = Convert.FromBase64String(data);
      }
      catch (FormatException)
      {
        throw new ArgumentException("The base picture is not readable.");
      }
      if (bytes.Length == 0) throw new ArgumentException("The base picture is empty.");
      if (bytes.Length > MaxPictureUploadBytes) throw new ArgumentException("The base picture is too big.");
      try
      {
        using var stream = new MemoryStream(bytes);
        var info = new MagickImageInfo(stream);
        if (info.Width == 0 || info.Height == 0) throw new ArgumentException("The base picture is not readable.");
      }
      catch (ArgumentException)
      {
        throw;
      }
      catch (Exception)
      {
        throw new ArgumentException("The base picture is not readable.");
      }
      return bytes;
    }
    /// <summary>Reads a generated 3D model from the upload tree by its URL.</summary>
    private static byte[] ReadGeneratedModel(string modelUrl)
    {
      var path = (modelUrl ?? string.Empty).Split('?')[0].Split('#')[0];
      var name = Path.GetFileName(path);
      if (string.IsNullOrWhiteSpace(name)
        || name != Path.GetFileName(name)
        || name.Contains("..", StringComparison.Ordinal))
      {
        throw new PictureServerException("The previous 3D model URL is not valid.");
      }
      var extension = Path.GetExtension(name).ToLowerInvariant();
      if (!ThreeDModelExtensions.Contains(extension))
      {
        throw new PictureServerException("The previous file is not a 3D model.");
      }
      var file = Path.Combine(GeneratedPictureDirectory, name);
      if (!System.IO.File.Exists(file))
      {
        throw new PictureServerException("The previous 3D model file was not found.");
      }
      return System.IO.File.ReadAllBytes(file);
    }
    /// <summary>Puts a 3D model where ComfyUI's Load3D node can read it.</summary>
    private async Task<string> ComfyUploadModel(string comfyUrl, byte[] bytes, string extension)
    {
      var uploadName = $"bughosted-{Guid.NewGuid():N}{extension}";
      using var form = new MultipartFormDataContent();
      form.Add(new ByteArrayContent(bytes), "image", uploadName);
      form.Add(new StringContent("input"), "type");
      form.Add(new StringContent("3d"), "subfolder");
      form.Add(new StringContent("true"), "overwrite");
      var response = await _httpClient.PostAsync($"{comfyUrl}/upload/image", form);
      var body = await response.Content.ReadAsStringAsync();
      if (!response.IsSuccessStatusCode)
      {
        throw new PictureServerException(
          $"ComfyUI could not take the 3D model. It said: {(int)response.StatusCode} {ComfyShorten(body)}");
      }
      using var parsed = JsonDocument.Parse(body);
      var name = parsed.RootElement.TryGetProperty("name", out var nameElement) ? nameElement.GetString() : null;
      if (string.IsNullOrWhiteSpace(name)) return $"3d/{uploadName}";
      var subfolder = parsed.RootElement.TryGetProperty("subfolder", out var folderElement) ? folderElement.GetString() : null;
      return string.IsNullOrWhiteSpace(subfolder) ? $"3d/{name}" : $"{subfolder}/{name}";
    }
    /// <summary>The small graph that loads a 3D model and saves one rendered view.</summary>
    private static JsonObject BuildLoad3DRenderWorkflow(string modelName)
    {
      return new JsonObject
      {
        ["1"] = ComfyNode("Load3D", new JsonObject
        {
          ["model_file"] = modelName,
          ["width"] = 1024,
          ["height"] = 1024,
        }),
        ["2"] = ComfyNode("SaveImage", new JsonObject
        {
          ["images"] = ComfyLink("1", 0),
          ["filename_prefix"] = "bughosted_3d/render",
        }),
      };
    }
    /// <summary>A problem ComfyUI reported, in words the user can act on.</summary>
    private sealed class PictureServerException : Exception
    {
      public PictureServerException(string message) : base(message) { }
    }
    /// <summary>The step percent the browser can poll while ComfyUI draws.</summary>
    private sealed class ComfyImageProgress
    {
      private readonly object _gate = new();
      private int _percent;
      private string _stage = "Preparing";
      private bool _done;
      private bool _cancelled;
      private string? _comfyUrl;
      private string? _comfyPromptId;
      private string? _prompt;
      private JsonObject? _parameters;
      private DateTime _updatedAt = DateTime.UtcNow;
      public DateTime UpdatedAt
      {
        get { lock (_gate) return _updatedAt; }
      }
      /// <summary>The user pressed Cancel; the waiting request stops the job.</summary>
      public bool Cancelled
      {
        get { lock (_gate) return _cancelled; }
      }
      /// <summary>Marks a running job cancelled; false when it already ended.</summary>
      public bool Cancel()
      {
        lock (_gate)
        {
          if (_done || _cancelled) return false;
          _cancelled = true;
          _stage = "Cancelling…";
          _updatedAt = DateTime.UtcNow;
          return true;
        }
      }
      /// <summary>The ComfyUI job this request is waiting on, so Cancel can stop it.</summary>
      public void SetComfyJob(string? comfyUrl, string? promptId)
      {
        lock (_gate)
        {
          _comfyUrl = comfyUrl;
          _comfyPromptId = promptId;
          _updatedAt = DateTime.UtcNow;
        }
      }
      public (string? ComfyUrl, string? PromptId) ComfyJob()
      {
        lock (_gate) return (_comfyUrl, _comfyPromptId);
      }
      public void SetPercent(int percent, string stage)
      {
        lock (_gate)
        {
          // Samplers report their own 0..100.  Keep the highest value so a
          // later sampler cannot pull the bar backwards.
          _percent = Math.Max(_percent, Math.Clamp(percent, 0, 100));
          _stage = stage;
          _updatedAt = DateTime.UtcNow;
        }
      }
      public void SetStage(string stage)
      {
        lock (_gate)
        {
          // A new stage is not a new job.  Keep the bar where it is so the
          // many nodes of a 3D run do not send it back to zero.
          _stage = stage;
          _updatedAt = DateTime.UtcNow;
        }
      }
      /// <summary>The real prompt and settings the server sent to the model.</summary>
      public void SetRequestDetails(string? prompt, JsonObject? parameters)
      {
        lock (_gate)
        {
          if (!string.IsNullOrWhiteSpace(prompt)) _prompt = prompt;
          if (parameters is not null) _parameters = (JsonObject?)parameters.DeepClone();
          _updatedAt = DateTime.UtcNow;
        }
      }
      public (string? Prompt, JsonObject? Parameters) RequestDetails()
      {
        lock (_gate)
          return (_prompt, (JsonObject?)_parameters?.DeepClone());
      }
      public void Complete()
      {
        lock (_gate)
        {
          _percent = 100;
          _stage = "Done";
          _done = true;
          _updatedAt = DateTime.UtcNow;
        }
      }
      public void Fail(string stage)
      {
        lock (_gate)
        {
          _stage = stage;
          _done = true;
          _updatedAt = DateTime.UtcNow;
        }
      }
      public (int Percent, string Stage, bool Done) Snapshot()
      {
        lock (_gate) return (_percent, _stage, _done);
      }
    }
    /// <summary>
    /// Listens to ComfyUI's WebSocket while one workflow runs. The progress
    /// message carries the sampler's step value and maximum; the prompt id
    /// keeps a second job on the same ComfyUI out of this bar.
    /// </summary>
    private sealed class ComfyProgressFeed : IAsyncDisposable
    {
      private readonly Log _log;
      private readonly string _comfyUrl;
      private readonly string _clientId;
      private readonly ComfyImageProgress _progress;
      private readonly IReadOnlyDictionary<string, string>? _nodeStages;
      private readonly IReadOnlyDictionary<string, (int Start, int End)>? _samplerRanges;
      private readonly string _startStage;
      private readonly CancellationTokenSource _stop = new();
      private readonly object _promptGate = new();
      private ClientWebSocket? _socket;
      private Task? _receiveTask;
      private string? _promptId;
      private bool _sawExecutionSuccess;
      public ComfyProgressFeed(Log log, string comfyUrl, string clientId, ComfyImageProgress progress, IReadOnlyDictionary<string, string>? nodeStages = null, string startStage = "Starting video…", IReadOnlyDictionary<string, (int Start, int End)>? samplerRanges = null)
      {
        _log = log;
        _comfyUrl = comfyUrl;
        _clientId = clientId;
        _progress = progress;
        _nodeStages = nodeStages;
        _startStage = startStage;
        _samplerRanges = samplerRanges;
      }
      public string? PromptId
      {
        get { lock (_promptGate) return _promptId; }
        set { lock (_promptGate) _promptId = value; }
      }
      public async Task StartAsync()
      {
        try
        {
          var builder = new UriBuilder(_comfyUrl);
          builder.Scheme = string.Equals(builder.Scheme, "https", StringComparison.OrdinalIgnoreCase)
            ? "wss"
            : "ws";
          var basePath = builder.Path.TrimEnd('/');
          builder.Path = $"{basePath}/ws";
          builder.Query = $"clientId={Uri.EscapeDataString(_clientId)}";
          var socket = new ClientWebSocket();
          _socket = socket;
          using var timeout = CancellationTokenSource.CreateLinkedTokenSource(_stop.Token);
          timeout.CancelAfter(TimeSpan.FromSeconds(2));
          await socket.ConnectAsync(builder.Uri, timeout.Token);
          _progress.SetPercent(0, "Queued");
          _receiveTask = ReceiveLoopAsync(_stop.Token);
        }
        catch (Exception ex)
        {
          // The picture still draws over HTTP when progress is unavailable.
          _ = _log.Db($"ComfyUI progress WebSocket did not connect at {_comfyUrl}/ws: {ex.Message}", null, "AiController", true);
          _socket?.Dispose();
          _socket = null;
        }
      }
      private async Task ReceiveLoopAsync(CancellationToken token)
      {
        var socket = _socket;
        if (socket is null) return;
        var buffer = new byte[16 * 1024];
        using var text = new MemoryStream();
        try
        {
          while (!token.IsCancellationRequested)
          {
            var result = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), token);
            if (result.MessageType == WebSocketMessageType.Close)
            {
              if (!_sawExecutionSuccess && !_progress.Snapshot().Done)
              {
                _ = _log.Db($"ComfyUI progress WebSocket closed early at {_comfyUrl}/ws: {result.CloseStatus}", null, "AiController", true);
              }
              break;
            }
            if (result.MessageType == WebSocketMessageType.Binary) continue;
            text.Write(buffer, 0, result.Count);
            if (!result.EndOfMessage) continue;
            if (text.Length == 0) continue;
            var json = Encoding.UTF8.GetString(text.GetBuffer(), 0, (int)text.Length);
            text.SetLength(0);
            HandleMessage(json);
          }
        }
        catch (OperationCanceledException) { }
        catch (WebSocketException ex)
        {
          if (!_sawExecutionSuccess && !_progress.Snapshot().Done)
          {
            _ = _log.Db($"ComfyUI progress WebSocket closed early at {_comfyUrl}/ws: {ex.Message}", null, "AiController", true);
          }
        }
      }
      private void HandleMessage(string json)
      {
        var currentPromptId = PromptId;
        if (string.IsNullOrEmpty(currentPromptId)) return;
        try
        {
          using var document = JsonDocument.Parse(json);
          var root = document.RootElement;
          if (!root.TryGetProperty("type", out var typeElement)
            || typeElement.ValueKind != JsonValueKind.String)
          {
            return;
          }
          var type = typeElement.GetString();
          if (string.IsNullOrEmpty(type)
            || !root.TryGetProperty("data", out var data)
            || data.ValueKind != JsonValueKind.Object)
          {
            return;
          }
          if (data.TryGetProperty("prompt_id", out var promptElement)
            && promptElement.ValueKind == JsonValueKind.String
            && !string.Equals(promptElement.GetString(), currentPromptId, StringComparison.Ordinal))
          {
            return;
          }
          switch (type)
          {
            case "execution_start":
              if (_nodeStages is not null)
              {
                _progress.SetStage(_startStage);
              }
              break;
            case "progress":
              {
                var value = JsonInt(data, "value");
                var maximum = JsonInt(data, "max");
                if (value is int step && maximum is int steps && steps > 0)
                {
                  var start = 0;
                  var end = 95;
                  var nodeId = NodeId(data);
                  if (_samplerRanges is not null && nodeId is not null
                    && _samplerRanges.TryGetValue(nodeId, out var range))
                  {
                    start = range.Start;
                    end = range.End;
                  }
                  var percent = start + (int)Math.Round((end - start) * step / (double)steps);
                  _progress.SetPercent(percent, "Sampling");
                }
                break;
              }
            case "executing":
              if (data.TryGetProperty("node", out var node) && node.ValueKind == JsonValueKind.Null)
              {
                _sawExecutionSuccess = true;
                _progress.SetPercent(100, "Finishing");
              }
              else if (_nodeStages is not null && NodeId(data) is string nodeId
                && _nodeStages.TryGetValue(nodeId, out var stage))
              {
                _progress.SetStage(stage);
              }
              break;
            case "execution_success":
              _sawExecutionSuccess = true;
              _progress.SetPercent(100, "Finishing");
              break;
            case "execution_error":
              _progress.Fail("Error");
              break;
            case "execution_interrupted":
              _progress.Fail("Interrupted");
              break;
          }
        }
        catch (JsonException) { }
      }
      private static string? NodeId(JsonElement data)
      {
        if (!data.TryGetProperty("node", out var node)) return null;
        if (node.ValueKind == JsonValueKind.String) return node.GetString();
        if (node.ValueKind == JsonValueKind.Number) return node.GetRawText();
        return null;
      }
      private static int? JsonInt(JsonElement data, string name)
      {
        if (!data.TryGetProperty(name, out var element) || element.ValueKind != JsonValueKind.Number)
        {
          return null;
        }
        if (element.TryGetInt32(out var value)) return value;
        return element.TryGetDouble(out var number) ? (int)number : null;
      }
      public async ValueTask DisposeAsync()
      {
        try { _stop.Cancel(); } catch { }
        // Abort first so a receive that ignores cancellation cannot hold the picture.
        _socket?.Abort();
        if (_receiveTask is not null)
        {
          try { await _receiveTask; } catch { }
        }
        _socket?.Dispose();
        _stop.Dispose();
      }
    }
    /// <summary>The size of a picture drawn from text only, in pixels.</summary>
    private const int ComfyDrawSize = 768;
    /// <summary>The step count Z-Image-Turbo was distilled to use.</summary>
    private const int ComfyTurboSteps = 8;
    /// <summary>
    /// The knobs one picture request may set, already clamped to what the
    /// picture server can do. A null field keeps the graph's own default.
    /// </summary>
    private sealed record PictureOptions(
      int Width,
      int Height,
      int? Steps,
      double? Cfg,
      double? Guidance,
      double Denoise,
      long Seed,
      string? NegativePrompt)
    {
      public static PictureOptions From(GenerateImageRequest request)
      {
        var negative = request.NegativePrompt?.Trim();
        if (negative is not null && negative.Length > 600) negative = negative[..600];
        return new PictureOptions(
          ClampPictureSize(request.Width),
          ClampPictureSize(request.Height),
          request.Steps is int steps && steps > 0 ? Math.Clamp(steps, 1, 60) : null,
          request.Cfg is double cfg && cfg > 0 ? Math.Clamp(cfg, 0.1, 20) : null,
          request.Guidance is double guidance && guidance > 0 ? Math.Clamp(guidance, 0.1, 10) : null,
          Math.Clamp(request.Denoise ?? 1.0, 0.05, 1.0),
          request.Seed is long seed && seed > 0 ? seed : ComfySeed(),
          string.IsNullOrWhiteSpace(negative) ? null : negative);
      }
      /// <summary>A pixel size the graphs accept: 256 to 1536, in steps of 64.</summary>
      private static int ClampPictureSize(int? size)
      {
        if (size is not int value || value <= 0) return ComfyDrawSize;
        var rounded = (int)Math.Round(value / 64.0) * 64;
        return Math.Clamp(rounded, 256, 1536);
      }
    }
    /// <summary>The model name a chat request asked for, or null for the default.</summary>
    private static string? ReadChatModel(JsonElement body)
    {
      if (!body.TryGetProperty("model", out var model) || model.ValueKind != JsonValueKind.String) return null;
      return CleanChatModel(model.GetString());
    }
    /// <summary>A safe local model name, or null for the default model.</summary>
    private static string? CleanChatModel(string? model)
    {
      var name = model?.Trim() ?? string.Empty;
      // A local model name is letters, digits and a few separators, never a URL
      // or anything the server would have to shell out.
      return Regex.IsMatch(name, @"^[A-Za-z0-9][A-Za-z0-9._:\-]{0,63}$") ? name : null;
    }
    private static double? ReadNumber(JsonElement body, string property)
    {
      if (!body.TryGetProperty(property, out var value)) return null;
      if (value.ValueKind == JsonValueKind.Number && value.TryGetDouble(out var number)) return number;
      if (value.ValueKind == JsonValueKind.String
        && double.TryParse(value.GetString(), out number)) return number;
      return null;
    }
    private static void AddNumber(JsonObject payload, string name, double? value, double min, double max)
    {
      if (value is null) return;
      payload[name] = Math.Clamp(value.Value, min, max);
    }
    /// <summary>Draws a picture from a text prompt alone with Z-Image-Turbo.</summary>
    private async Task<byte[]> ComfyDrawFromZImageTurbo(string comfyUrl, string prompt, PictureOptions options, ComfyImageProgress? progress = null)
    {
      var models = await ComfyModelNames(comfyUrl);
      var (sampler, scheduler) = await ComfySampler(comfyUrl);
      var workflow = new JsonObject
      {
        // Z-Image-Turbo is not a checkpoint: it needs a diffusion model, a
        // text encoder, and a VAE, each from its own loader.
        ["1"] = ComfyNode("UNETLoader", new JsonObject
        {
          ["unet_name"] = models.Unet,
          // The full bf16 file is about 12 GB. Load it as fp8 so it fits in
          // 12 GB of VRAM; ComfyUI quantizes it on the fly.
          ["weight_dtype"] = "fp8_e4m3fn",
        }),
        ["2"] = ComfyNode("CLIPLoader", new JsonObject
        {
          ["clip_name"] = models.Clip,
          ["type"] = models.ClipType,
          ["device"] = "default",
        }),
        ["3"] = ComfyNode("VAELoader", new JsonObject { ["vae_name"] = models.Vae }),
        ["4"] = ComfyNode("CLIPTextEncode", new JsonObject
        {
          ["text"] = prompt,
          ["clip"] = ComfyLink("2", 0),
        }),
        ["5"] = ComfyNode("EmptySD3LatentImage", new JsonObject
        {
          ["width"] = options.Width,
          ["height"] = options.Height,
          ["batch_size"] = 1,
        }),
        ["6"] = ComfyNode("ModelSamplingAuraFlow", new JsonObject
        {
          ["shift"] = 3.0,
          ["sampling"] = "flow",
          ["model"] = ComfyLink("1", 0),
        }),
        // At cfg 1 the sampler ignores the negative prompt, but it still needs
        // one, so pass a zeroed copy of the prompt. A negative prompt the hero
        // typed is encoded instead, and only bites once cfg rises above 1.
        ["7"] = options.NegativePrompt is null
          ? ComfyNode("ConditioningZeroOut", new JsonObject
          {
            ["conditioning"] = ComfyLink("4", 0),
          })
          : ComfyNode("CLIPTextEncode", new JsonObject
          {
            ["text"] = options.NegativePrompt,
            ["clip"] = ComfyLink("2", 0),
          }),
        ["8"] = ComfyNode("KSampler", new JsonObject
        {
          ["seed"] = options.Seed,
          ["steps"] = options.Steps ?? ComfyTurboSteps,
          ["cfg"] = options.Cfg ?? 1.0,
          ["sampler_name"] = sampler,
          ["scheduler"] = scheduler,
          ["denoise"] = 1.0,
          ["model"] = ComfyLink("6", 0),
          ["positive"] = ComfyLink("4", 0),
          ["negative"] = ComfyLink("7", 0),
          ["latent_image"] = ComfyLink("5", 0),
        }),
        ["9"] = ComfyNode("VAEDecode", new JsonObject
        {
          ["samples"] = ComfyLink("8", 0),
          ["vae"] = ComfyLink("3", 0),
        }),
        ["10"] = ComfyNode("SaveImage", new JsonObject
        {
          ["images"] = ComfyLink("9", 0),
          ["filename_prefix"] = "bughosted",
        }),
      };
      return await ComfyRun(comfyUrl, workflow, progress);
    }
    /// <summary>The FLUX.1 Kontext model file that edits base pictures.</summary>
    private const string ComfyKontextModel = "flux1-dev-kontext_fp8_scaled.safetensors";
    /// <summary>The Flux VAE file that both picture paths can read.</summary>
    private const string ComfyFluxVae = "ae.safetensors";
    /// <summary>
    /// Asks the local text model to turn an edit request into a short, literal
    /// instruction for FLUX Kontext. Only the named change is rewritten; the
    /// picture's subject, pose, clothing, background, light and camera stay put.
    /// A short request is sent as written. If the model adds a new scene or
    /// drops a named object, the user's words are used unchanged.
    /// </summary>
    private async Task<string> EnhanceEditPromptForKontext(string editPrompt)
    {
      // A clear request needs no expansion. Expanding it is what changed crocs
      // into boots in a forest.
      if (WordCount(editPrompt) <= 14) return editPrompt.Trim();
      const string instructions =
        "Rewrite one picture edit request as one short, literal instruction for FLUX Kontext. " +
        "Change only what the request names. Keep the picture's existing subject, face, body, pose, clothing, background, lighting, colors, framing and camera angle unchanged. " +
        "Do not add a new place, mood, style, object, story or camera angle unless the request asks for it. " +
        "Do not describe the original picture. Do not invent details to make it richer. " +
        "If the request says \"these\" or \"this\", keep that reference; the picture supplies the subject. " +
        "Keep every fact, object, action and constraint in the request, including instead of, without, only, keep, remove, add and replace. " +
        "Write in the third person. Never write me, my, mine, myself or I. " +
        "Use 10 to 30 words in one sentence. Return only the instruction, with no title, preamble or quotes.";
      try
      {
        // Do not hold the picture back for minutes when the text model is slow.
        // After 30 seconds, the user's own words go to Kontext unchanged.
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        var reply = await SendChatToAI(
          $"{instructions}\n\nEdit request: {editPrompt}",
          model: LocalFastModel,
          cancellationToken: timeout.Token);
        var enhanced = (reply ?? string.Empty).Trim();
        if (enhanced.Length < 10
          || enhanced.Contains("Service unavailable", StringComparison.OrdinalIgnoreCase))
        {
          return editPrompt;
        }
        enhanced = CleanKontextInstruction(enhanced);
        if (DropsImportantWords(editPrompt, enhanced)
          || !KeepsRequestWords(editPrompt, enhanced)
          || WordCount(enhanced) > 50)
        {
          return editPrompt;
        }
        if (enhanced.Length > 600) enhanced = enhanced[..600];
        return enhanced.Length < 10 ? editPrompt : enhanced;
      }
      catch (OperationCanceledException)
      {
        _ = _log.Db("Kontext prompt enhancement timed out after 30 seconds; using the original prompt.", null, "AiController", true);
        return editPrompt;
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Kontext prompt enhancement failed: {ex.Message}", null, "AiController", true);
        return editPrompt;
      }
    }
    /// <summary>
    /// Asks the local text model to turn a draw request into a short, literal
    /// prompt for Z-Image-Turbo. The named subject stays the subject. A short
    /// request is sent as written, and a reply that invents a scene or drops the
    /// subject falls back to the user's words.
    /// </summary>
    private async Task<string> EnhanceTextToImagePrompt(string drawPrompt)
    {
      var source = CleanTextToImageRequest(drawPrompt);
      // "Generate a picture of a mantis UFO" is already clear. It must not
      // become a lone figure beside a nebula.
      if (WordCount(source) <= 14) return source;
      const string instructions =
        "Rewrite one picture request as one short, literal prompt for Z-Image-Turbo. " +
        "Keep the request's subject, action, setting, style, colors and constraints exactly. " +
        "Add only concrete visual detail that the named subject needs to be drawn. Do not add a new subject, place, story, mood, lighting, camera angle or style. " +
        "Do not make the scene richer, grander or more mysterious. " +
        "Do not drop words that change the meaning, such as only, without, keep, remove, add, replace or instead of. " +
        "Do not write commands such as generate, create, draw or make. Write what the picture shows. " +
        "Write in the third person. Never write me, my, mine, myself or I. " +
        "Use 12 to 35 words in one sentence. Return only the prompt, with no title, preamble or quotes.";
      try
      {
        // Do not hold the picture back for minutes when the text model is slow.
        // The wait cap is enforced here as well as on the HTTP call, so a model
        // that ignores cancellation still cannot delay the picture.
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        var replyTask = SendChatToAI(
          $"{instructions}\n\nRequest: {source}",
          model: LocalFastModel,
          cancellationToken: timeout.Token);
        var finished = await Task.WhenAny(replyTask, Task.Delay(TimeSpan.FromSeconds(30)));
        if (finished != replyTask)
        {
          timeout.Cancel();
          _ = _log.Db("Text-to-image prompt enhancement timed out after 30 seconds; using the original prompt.", null, "AiController", true);
          return source;
        }
        var reply = await replyTask;
        var enhanced = (reply ?? string.Empty).Trim();
        if (enhanced.Length < 10
          || enhanced.Contains("Service unavailable", StringComparison.OrdinalIgnoreCase))
        {
          return source;
        }
        enhanced = CleanImagePrompt(enhanced);
        if (DropsImportantWords(source, enhanced)
          || !KeepsRequestWords(source, enhanced)
          || WordCount(enhanced) > 55)
        {
          return source;
        }
        if (enhanced.Length > 600) enhanced = enhanced[..600];
        return enhanced.Length < 10 ? source : enhanced;
      }
      catch (OperationCanceledException)
      {
        _ = _log.Db("Text-to-image prompt enhancement timed out after 30 seconds; using the original prompt.", null, "AiController", true);
        return source;
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Text-to-image prompt enhancement failed: {ex.Message}", null, "AiController", true);
        return source;
      }
    }
    /// <summary>
    /// Strips a friendly opener, a label and wrapping quotes from the text
    /// model's reply, so only the picture prompt remains.
    /// </summary>
    private static string CleanImagePrompt(string reply)
    {
      var text = reply.Replace('\r', ' ').Replace('\n', ' ').Trim();
      // Drop a friendly opener such as "Sure, ..." before the prompt.
      text = Regex.Replace(text,
        @"^(?:sure|certainly|of course|okay|ok)[,.!:\s]+",
        "", RegexOptions.IgnoreCase);
      // Drop a label such as "Here is the prompt:" or "Prompt:".
      text = Regex.Replace(text,
        @"^(?:here(?:'s| is)\s+)?(?:the\s+|your\s+|a\s+)?(?:detailed\s+|rewritten\s+|new\s+|final\s+|generation\s+)?(?:image\s+)?(?:prompt|description)\s*[.:\-–]\s*",
        "", RegexOptions.IgnoreCase);
      return text.Trim().Trim('"', '\'', '`').Trim();
    }
    /// <summary>
    /// Turns the text model's reply into one instruction: no preamble and no
    /// first person. "me" becomes "the person in the picture" and "my"
    /// becomes "the person's".
    /// </summary>
    /// <summary>
    /// Words that do not name the picture's subject. They are not required in
    /// the model's reply, so a clean synonym is not rejected for missing a
    /// command word such as "generate" or "make".
    /// </summary>
    private static readonly HashSet<string> PromptRequestStopWords = new(StringComparer.OrdinalIgnoreCase)
    {
      "please", "generate", "create", "draw", "make", "paint", "render", "illustrate", "design",
      "picture", "image", "photo", "drawing", "illustration", "artwork", "art", "scene",
      "the", "and", "for", "with", "from", "this", "that", "these", "those", "them", "they",
      "their", "there", "into", "like", "look", "looks", "looking", "want", "wants", "would",
      "could", "can", "should", "you", "your", "really", "very", "cool", "nice", "good",
      "awesome", "best", "super", "just", "some", "more", "show", "showing", "give", "put",
      "set", "turn", "change", "add", "remove", "replace", "keep", "only", "without", "instead",
      "unchanged", "same", "original", "existing", "picture's", "image's",
      "use", "using", "together", "scenery",
    };
    /// <summary>Words in one prompt, used to keep an expanded prompt short.</summary>
    private static int WordCount(string text)
    {
      return Regex.Matches(text ?? string.Empty, @"[A-Za-z0-9']+").Count;
    }
    /// <summary>
    /// Drops "generate a picture of" from a draw request. The picture model
    /// should receive the subject, not the chat command.
    /// </summary>
    private static string CleanTextToImageRequest(string request)
    {
      var original = (request ?? string.Empty).Trim();
      var text = Regex.Replace(original,
        @"^(?:please\s+)?(?:generate|create|draw|make|paint|render|illustrate|design)\s+(?:me\s+)?(?:a|an|the)?\s*(?:picture|image|photo|drawing|illustration|artwork)\s*(?:of|showing)?\s*[:\-–]?\s*",
        "", RegexOptions.IgnoreCase);
      text = text.Trim().Trim('"', '\'', '`', ' ', '-', '–', ':').Trim();
      return text.Length >= 3 ? text : original;
    }
    /// <summary>
    /// True when the reply still names every important word of the request.
    /// This is the guard that stops "mantis UFO" from becoming a lone figure
    /// beside a nebula, or crocs from becoming boots in a forest.
    /// </summary>
    internal static bool KeepsRequestWords(string original, string enhanced)
    {
      return MissingRequestWords(original, enhanced).Count == 0;
    }
    /// <summary>
    /// True when the rewrite keeps words from every clause of the request, so
    /// a clause such as "with a red hat" or "without text" is not dropped.
    /// </summary>
    internal static bool KeepsRequestClauses(string original, string enhanced)
    {
      var clauses = Regex.Split(original ?? string.Empty, @"[.;!?]|,\s+|\s+(?:and then|then|but)\s+", RegexOptions.IgnoreCase)
        .Select((clause) => clause.Trim())
        .Where((clause) => clause.Length > 0);
      foreach (var clause in clauses)
      {
        var required = Regex.Matches(clause.ToLowerInvariant(), @"[a-z0-9']+")
          .Select((match) => match.Value)
          .Where((word) => word.Length >= 3 && !PromptRequestStopWords.Contains(word))
          .Distinct()
          .Count();
        if (required < 1) continue;
        if (MissingRequestWords(clause, enhanced).Count > 0) return false;
      }
      return true;
    }
    /// <summary>
    /// Important words from the request that the reply does not contain. A
    /// corrected spelling of a name (Magikarp for Magicarp) and a verb tense
    /// change still count as present, so the guard does not throw away a good
    /// visual expansion for a small spelling fix.
    /// </summary>
    internal static IReadOnlyList<string> MissingRequestWords(string original, string enhanced)
    {
      var required = Regex.Matches((original ?? string.Empty).ToLowerInvariant(), @"[a-z0-9']+")
        .Select((match) => match.Value)
        .Where((word) => word.Length >= 3 && !PromptRequestStopWords.Contains(word))
        .Distinct()
        .ToArray();
      if (required.Length == 0) return Array.Empty<string>();
      var answer = new HashSet<string>(
        Regex.Matches((enhanced ?? string.Empty).ToLowerInvariant(), @"[a-z0-9']+").Select((match) => match.Value),
        StringComparer.Ordinal);
      return required.Where((word) => !PromptWordPresent(word, answer)).ToArray();
    }
    private static bool PromptWordPresent(string word, HashSet<string> answer)
    {
      if (answer.Contains(word)) return true;
      if (word.EndsWith('s') && answer.Contains(word[..^1])) return true;
      if (answer.Contains(word + "s")) return true;
      if (word.EndsWith("ing", StringComparison.Ordinal) && word.Length > 5)
      {
        var baseWord = word[..^3];
        if (answer.Any((candidate) => candidate.StartsWith(baseWord, StringComparison.Ordinal))) return true;
      }
      if (word.EndsWith("ed", StringComparison.Ordinal) && word.Length > 4)
      {
        var baseWord = word[..^2];
        if (answer.Any((candidate) => candidate.StartsWith(baseWord, StringComparison.Ordinal))) return true;
      }
      if (word.EndsWith("es", StringComparison.Ordinal) && word.Length > 4)
      {
        var baseWord = word[..^2];
        if (answer.Any((candidate) => candidate.StartsWith(baseWord, StringComparison.Ordinal))) return true;
      }
      if (word.Length >= 5)
      {
        return answer.Any((candidate) => candidate.Length >= 4 && WithinOneEdit(word, candidate));
      }
      return false;
    }
    private static bool WithinOneEdit(string a, string b)
    {
      if (Math.Abs(a.Length - b.Length) > 1) return false;
      var i = 0;
      var j = 0;
      var edits = 0;
      while (i < a.Length && j < b.Length)
      {
        if (a[i] == b[j])
        {
          i++;
          j++;
          continue;
        }
        if (++edits > 1) return false;
        if (a.Length > b.Length) i++;
        else if (b.Length > a.Length) j++;
        else
        {
          i++;
          j++;
        }
      }
      if (i < a.Length || j < b.Length) edits++;
      return edits <= 1;
    }
    /// <summary>
    /// True when the text model dropped a word that changes the request, such
    /// as "instead of" or "without". The full request is safer to use then.
    /// </summary>
    private static bool DropsImportantWords(string original, string enhanced)
    {
      var markers = new[] { "instead of", "without", "only", "except", "no longer", "keep", "remove", "replace" };
      var source = original.ToLowerInvariant();
      var answer = enhanced.ToLowerInvariant();
      return markers.Any(marker => source.Contains(marker) && !answer.Contains(marker));
    }
    private static string CleanKontextInstruction(string reply)
    {
      var text = reply.Replace('\r', ' ').Replace('\n', ' ').Trim();
      // Drop a friendly opener such as "Sure, ..." before the instruction.
      text = Regex.Replace(text,
        @"^(?:sure|certainly|of course|okay|ok)[,.!:\s]+",
        "", RegexOptions.IgnoreCase);
      // Drop a label such as "Here is the instruction:" or "Prompt:".
      text = Regex.Replace(text,
        @"^(?:here(?:'s| is)\s+)?(?:the\s+|your\s+|a\s+)?(?:detailed\s+|rewritten\s+|new\s+|final\s+)?(?:instruction|prompt)\s*[.:\-–]\s*",
        "", RegexOptions.IgnoreCase);
      // The picture model must hear about the person in the picture, not about
      // the user. This also catches a model reply that ignored the rules.
      text = Regex.Replace(text, @"\bmine\b", "the person's", RegexOptions.IgnoreCase);
      text = Regex.Replace(text, @"\bmyself\b", "the person in the picture", RegexOptions.IgnoreCase);
      text = Regex.Replace(text, @"\bmy\b", "the person's", RegexOptions.IgnoreCase);
      text = Regex.Replace(text, @"\bme\b", "the person in the picture", RegexOptions.IgnoreCase);
      return text.Trim().Trim('"', '\'', '`').Trim();
    }
    /// <summary>
    /// Edits a base picture with FLUX.1 Kontext. The picture is the starting
    /// latent, and ReferenceLatent keeps its faces and details. Denoise stays
    /// at 1.0 because the reference latent does the preserving. The edit prompt
    /// arrives already detailed.
    /// </summary>
    private async Task<byte[]> ComfyEditWithFluxKontext(string comfyUrl, string editPrompt, byte[] initBytes, PictureOptions options, ComfyImageProgress? progress = null)
    {
      var uploadedName = await ComfyUploadImage(comfyUrl, initBytes);
      var workflow = new JsonObject
      {
        // Kontext needs its own diffusion model, a dual text encoder
        // (clip_l and t5xxl), and the Flux VAE.
        ["1"] = ComfyNode("UNETLoader", new JsonObject
        {
          ["unet_name"] = ComfyKontextModel,
          // The file is already fp8_scaled, so keep its own weight type.
          ["weight_dtype"] = "default",
        }),
        ["2"] = ComfyNode("DualCLIPLoader", new JsonObject
        {
          ["clip_name1"] = "clip_l.safetensors",
          ["clip_name2"] = "t5xxl_fp8_e4m3fn_scaled.safetensors",
          ["type"] = "flux",
          ["device"] = "default",
        }),
        ["3"] = ComfyNode("VAELoader", new JsonObject { ["vae_name"] = ComfyFluxVae }),
        ["4"] = ComfyNode("LoadImage", new JsonObject { ["image"] = uploadedName }),
        // Kontext works best on its native bucket sizes, so scale the picture
        // to the nearest one instead of forcing a pixel size.
        ["5"] = ComfyNode("FluxKontextImageScale", new JsonObject
        {
          ["image"] = ComfyLink("4", 0),
        }),
        ["6"] = ComfyNode("VAEEncode", new JsonObject
        {
          ["pixels"] = ComfyLink("5", 0),
          ["vae"] = ComfyLink("3", 0),
        }),
        ["7"] = ComfyNode("CLIPTextEncode", new JsonObject
        {
          ["text"] = editPrompt,
          ["clip"] = ComfyLink("2", 0),
        }),
        // ReferenceLatent ties the edit to the base picture, so faces and
        // subjects stay the same.
        ["8"] = ComfyNode("ReferenceLatent", new JsonObject
        {
          ["conditioning"] = ComfyLink("7", 0),
          ["latent"] = ComfyLink("6", 0),
        }),
        ["9"] = ComfyNode("FluxGuidance", new JsonObject
        {
          ["guidance"] = options.Guidance ?? 2.5,
          ["conditioning"] = ComfyLink("8", 0),
        }),
        ["10"] = options.NegativePrompt is null
          ? ComfyNode("ConditioningZeroOut", new JsonObject
          {
            ["conditioning"] = ComfyLink("7", 0),
          })
          : ComfyNode("CLIPTextEncode", new JsonObject
          {
            ["text"] = options.NegativePrompt,
            ["clip"] = ComfyLink("2", 0),
          }),
        ["11"] = ComfyNode("KSampler", new JsonObject
        {
          ["seed"] = options.Seed,
          ["steps"] = options.Steps ?? 20,
          ["cfg"] = options.Cfg ?? 1.0,
          ["sampler_name"] = "euler",
          ["scheduler"] = "simple",
          // Strength below 1 keeps part of the base picture, so a light edit
          // can move an object without repainting the whole frame.
          ["denoise"] = options.Denoise,
          ["model"] = ComfyLink("1", 0),
          ["positive"] = ComfyLink("9", 0),
          ["negative"] = ComfyLink("10", 0),
          ["latent_image"] = ComfyLink("6", 0),
        }),
        ["12"] = ComfyNode("VAEDecode", new JsonObject
        {
          ["samples"] = ComfyLink("11", 0),
          ["vae"] = ComfyLink("3", 0),
        }),
        ["13"] = ComfyNode("SaveImage", new JsonObject
        {
          ["images"] = ComfyLink("12", 0),
          ["filename_prefix"] = "bughosted_edit",
        }),
      };
      return await ComfyRun(comfyUrl, workflow, progress);
    }
    private static long ComfySeed() => Random.Shared.NextInt64(1, int.MaxValue);
    /// <summary>One node of a ComfyUI workflow, in the API format.</summary>
    private static JsonObject ComfyNode(string classType, JsonObject inputs)
    {
      var node = new JsonObject();
      node["class_type"] = classType;
      node["inputs"] = inputs;
      return node;
    }
    /// <summary>A link to a node's output, as ComfyUI writes it: [node, slot].</summary>
    private static JsonArray ComfyLink(string nodeId, int slot)
    {
      var link = new JsonArray();
      link.Add(JsonValue.Create(nodeId));
      link.Add(JsonValue.Create(slot));
      return link;
    }
    /// <summary>Sends one workflow to ComfyUI and returns the picture it saved.</summary>
    private async Task<byte[]> ComfyRun(string comfyUrl, JsonObject workflow, ComfyImageProgress? progress = null)
    {
      var (bytes, _) = await ComfyRunFile(comfyUrl, workflow, progress, TimeSpan.FromMinutes(10));
      return bytes;
    }
    /// <summary>
    /// Sends one workflow to ComfyUI, waits for the job to finish, and returns
    /// the bytes and the file name it saved. A picture arrives under "images",
    /// a song under "audio", so both are read here.
    /// </summary>
    private async Task<(byte[] Bytes, string FileName)> ComfyRunFile(
      string comfyUrl, JsonObject workflow, ComfyImageProgress? progress, TimeSpan timeout,
      IReadOnlyDictionary<string, string>? nodeStages = null,
      IReadOnlyCollection<string>? preferredExtensions = null,
      string startStage = "Starting video…",
      string? preferredNodeId = null,
      IReadOnlyDictionary<string, (int Start, int End)>? samplerRanges = null)
    {
      if (progress?.Cancelled == true) throw new PictureServerException(GenerationCancelledMessage);
      var clientId = Guid.NewGuid().ToString("N");
      await using var progressFeed = progress is null
        ? null
        : new ComfyProgressFeed(_log, comfyUrl, clientId, progress, nodeStages, startStage, samplerRanges);
      if (progressFeed is not null) await progressFeed.StartAsync();
      var payload = new JsonObject
      {
        ["prompt"] = workflow,
        ["client_id"] = clientId,
      };
      string promptId;
      using (var content = new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json"))
      {
        var response = await _httpClient.PostAsync($"{comfyUrl}/prompt", content);
        var body = await response.Content.ReadAsStringAsync();
        if (!response.IsSuccessStatusCode)
        {
          throw new PictureServerException(
            $"ComfyUI refused the job. It said: {(int)response.StatusCode} {ComfyShorten(body)}");
        }
        using var queued = JsonDocument.Parse(body);
        var id = queued.RootElement.TryGetProperty("prompt_id", out var idElement) ? idElement.GetString() : null;
        if (string.IsNullOrWhiteSpace(id))
        {
          throw new PictureServerException("ComfyUI took the job but gave no job number.");
        }
        promptId = id!;
        if (progressFeed is not null) progressFeed.PromptId = promptId;
        progress?.SetComfyJob(comfyUrl, promptId);
      }
      // The job runs on the GPU. Ask for its result until ComfyUI reports it.
      var deadline = DateTime.UtcNow.Add(timeout);
      JsonElement outputs = default;
      while (true)
      {
        if (DateTime.UtcNow > deadline)
        {
          throw new PictureServerException($"ComfyUI did not finish the job in {timeout.TotalMinutes:0} minutes.");
        }
        await Task.Delay(500);
        if (progress?.Cancelled == true)
        {
          await InterruptComfyJobAsync(comfyUrl, promptId);
          throw new PictureServerException(GenerationCancelledMessage);
        }
        var historyBody = await _httpClient.GetStringAsync($"{comfyUrl}/history/{promptId}");
        using var history = JsonDocument.Parse(historyBody);
        if (!history.RootElement.TryGetProperty(promptId, out var entry)) continue;
        if (entry.TryGetProperty("status", out var status))
        {
          var statusText = status.TryGetProperty("status_str", out var statusStr) ? statusStr.GetString() : null;
          if (string.Equals(statusText, "error", StringComparison.OrdinalIgnoreCase))
          {
            throw new PictureServerException(
              $"ComfyUI could not finish the job. It said: {ComfyErrorText(status)}");
          }
          var done = status.TryGetProperty("completed", out var completed) && completed.ValueKind == JsonValueKind.True;
          if (!done && !string.Equals(statusText, "success", StringComparison.OrdinalIgnoreCase)) continue;
        }
        if (entry.TryGetProperty("outputs", out var nodeOutputs) && nodeOutputs.ValueKind == JsonValueKind.Object)
        {
          outputs = nodeOutputs.Clone();
        }
        break;
      }
      var candidates = new List<(string NodeId, string Name, string Subfolder, string Folder)>();
      if (outputs.ValueKind == JsonValueKind.Object)
      {
        // Any node that saved a file will do: collect each entry that names one.
        // That covers a picture's "images", a song's "audio" and a 3D node's model.
        foreach (var node in outputs.EnumerateObject())
        {
          if (node.Value.ValueKind != JsonValueKind.Object) continue;
          foreach (var field in node.Value.EnumerateObject())
          {
            if (field.Value.ValueKind != JsonValueKind.Array) continue;
            foreach (var item in field.Value.EnumerateArray())
            {
              if (item.ValueKind != JsonValueKind.Object
                || !item.TryGetProperty("filename", out var nameElement)
                || string.IsNullOrWhiteSpace(nameElement.GetString()))
              {
                continue;
              }
              var candidateSubfolder = item.TryGetProperty("subfolder", out var folderElement) ? folderElement.GetString() ?? string.Empty : string.Empty;
              var candidateFolder = item.TryGetProperty("type", out var typeElement) ? typeElement.GetString() ?? "output" : "output";
              candidates.Add((node.Name, nameElement.GetString()!, candidateSubfolder, candidateFolder));
            }
          }
        }
      }
      // A 3D workflow saves several files while it works: the raw voxel mesh,
      // a painted copy and the final textured model.  Preview 3D nodes also
      // write temporary preview files, and those can be the raw mesh.  Keep
      // saved output files first, then pick the node that holds the finished
      // model, not whichever intermediate file ComfyUI lists first.
      var pool = candidates.Where(candidate => candidate.Folder == "output").ToList();
      if (pool.Count == 0) pool = candidates;
      if (!string.IsNullOrWhiteSpace(preferredNodeId))
      {
        var fromNode = pool.Where(candidate => candidate.NodeId == preferredNodeId).ToList();
        if (fromNode.Count > 0) pool = fromNode;
      }
      (string NodeId, string Name, string Subfolder, string Folder)? chosen = null;
      if (preferredExtensions is not null)
      {
        foreach (var preferred in preferredExtensions)
        {
          var match = pool.FirstOrDefault(candidate =>
            string.Equals(Path.GetExtension(candidate.Name), preferred, StringComparison.OrdinalIgnoreCase));
          if (!string.IsNullOrEmpty(match.Name))
          {
            chosen = match;
            break;
          }
        }
      }
      if (chosen is null && pool.Count > 0) chosen = pool[0];
      if (chosen is null && candidates.Count > 0) chosen = candidates[0];
      if (chosen is null)
      {
        throw new PictureServerException("ComfyUI finished the job but sent no file.");
      }
      var fileUrl = $"{comfyUrl}/view?filename={Uri.EscapeDataString(chosen.Value.Name)}"
        + $"&subfolder={Uri.EscapeDataString(chosen.Value.Subfolder)}&type={Uri.EscapeDataString(chosen.Value.Folder)}";
      return (await _httpClient.GetByteArrayAsync(fileUrl), chosen.Value.Name);
    }
    /// <summary>
    /// Makes one song with ACE-Step 1.5 from the all-in-one checkpoint: the
    /// encoder takes the style tags, the lyrics, the tempo and the length, the
    /// AuraFlow sampling shift and eight steps write the clip, and the VAE turns
    /// it into audio.
    /// </summary>
    private async Task<(byte[] Bytes, string Extension)> ComfyMakeSong(
      string comfyUrl, SongPlan plan, int seconds, ComfyImageProgress? progress)
    {
      var checkpoint = await ComfyModelFile(comfyUrl, "CheckpointLoaderSimple", "ckpt_name",
        _config.GetValue<string>("Ai:ComfySongModel"),
        "ComfyUI has no song model, so it cannot make a song. Put ace_step_1.5_turbo_aio.safetensors in ComfyUI/models/checkpoints and restart ComfyUI.",
        "ace_step_1.5_turbo_aio", "ace_step_1.5", "ace_step_1_5", "ace-step", "ace_step");
      var seed = Random.Shared.NextInt64(0, long.MaxValue);
      var workflow = new JsonObject
      {
        // The all-in-one file holds the model, the text encoder and the VAE.
        ["1"] = ComfyNode("CheckpointLoaderSimple", new JsonObject { ["ckpt_name"] = checkpoint }),
        // ACE-Step 1.5 runs with the AuraFlow sampling shift at 3.
        ["2"] = ComfyNode("ModelSamplingAuraFlow", new JsonObject
        {
          ["model"] = ComfyLink("1", 0),
          ["shift"] = 3.0,
        }),
        // The encoder takes the style tags, the words to sing, the tempo and the
        // length. "C major" is one of the keys ComfyUI offers.
        ["3"] = ComfyNode("TextEncodeAceStepAudio1.5", new JsonObject
        {
          ["clip"] = ComfyLink("1", 1),
          ["tags"] = plan.Tags,
          ["lyrics"] = plan.Lyrics,
          ["seed"] = seed,
          ["bpm"] = plan.Bpm,
          ["duration"] = seconds,
          ["timesignature"] = "4",
          ["language"] = "en",
          ["keyscale"] = "C major",
          ["generate_audio_codes"] = true,
          ["cfg_scale"] = 2.0,
          ["temperature"] = 0.85,
          ["top_p"] = 0.9,
          ["top_k"] = 0,
          ["min_p"] = 0.0,
        }),
        // ACE-Step 1.5 takes no negative prompt; a zeroed copy stands in for one.
        ["4"] = ComfyNode("ConditioningZeroOut", new JsonObject
        {
          ["conditioning"] = ComfyLink("3", 0),
        }),
        ["5"] = ComfyNode("EmptyAceStep1.5LatentAudio", new JsonObject
        {
          ["seconds"] = seconds,
          ["batch_size"] = 1,
        }),
        // The turbo model needs eight steps, no CFG, and the euler sampler.
        ["6"] = ComfyNode("KSampler", new JsonObject
        {
          ["seed"] = seed,
          ["steps"] = 8,
          ["cfg"] = 1.0,
          ["sampler_name"] = "euler",
          ["scheduler"] = "simple",
          ["denoise"] = 1.0,
          ["model"] = ComfyLink("2", 0),
          ["positive"] = ComfyLink("3", 0),
          ["negative"] = ComfyLink("4", 0),
          ["latent_image"] = ComfyLink("5", 0),
        }),
        ["7"] = ComfyNode("VAEDecodeAudio", new JsonObject
        {
          ["samples"] = ComfyLink("6", 0),
          ["vae"] = ComfyLink("1", 2),
        }),
        ["8"] = ComfyNode("SaveAudio", await ComfySongSaveInputs(comfyUrl, "bughosted-song", ComfyLink("7", 0))),
      };
      var (bytes, fileName) = await ComfyRunFile(comfyUrl, workflow, progress, TimeSpan.FromMinutes(15));
      var extension = Path.GetExtension(fileName);
      if (string.IsNullOrWhiteSpace(extension)) extension = ".flac";
      return (bytes, extension.ToLowerInvariant());
    }
    /// <summary>
    /// Makes one sound effect or piece of ambience with Stable Audio Open: the
    /// checkpoint holds the model and its VAE, a t5-base encoder turns the
    /// prompt into sound, and the sampler writes a clip of the given length.
    /// </summary>
    private async Task<(byte[] Bytes, string Extension)> ComfyMakeSound(
      string comfyUrl, string prompt, int seconds, ComfyImageProgress? progress)
    {
      var checkpoint = await ComfyModelFile(comfyUrl, "CheckpointLoaderSimple", "ckpt_name",
        _config.GetValue<string>("Ai:ComfyAudioModel"),
        "ComfyUI has no sound model, so it cannot make a sound. Put stable-audio-open-1.0.safetensors in ComfyUI/models/checkpoints and restart ComfyUI.",
        "stable-audio-open-1.0", "stable-audio-open", "stable-audio", "stable_audio");
      var encoder = await ComfyModelFile(comfyUrl, "CLIPLoader", "clip_name",
        _config.GetValue<string>("Ai:ComfyAudioTextEncoder"),
        "ComfyUI has no sound text encoder, so it cannot make a sound. Put t5-base.safetensors in ComfyUI/models/text_encoders and restart ComfyUI.",
        "t5-base", "t5_base", "t5");
      var (sampler, scheduler) = await ComfyAudioSampler(comfyUrl);
      var workflow = new JsonObject
      {
        ["1"] = ComfyNode("CheckpointLoaderSimple", new JsonObject { ["ckpt_name"] = checkpoint }),
        ["2"] = ComfyNode("CLIPLoader", new JsonObject
        {
          ["clip_name"] = encoder,
          ["type"] = "stable_audio",
          ["device"] = "default",
        }),
        ["3"] = ComfyNode("CLIPTextEncode", new JsonObject
        {
          ["text"] = prompt,
          ["clip"] = ComfyLink("2", 0),
        }),
        // Stable Audio reads an empty negative prompt as "no instruction".
        ["4"] = ComfyNode("CLIPTextEncode", new JsonObject
        {
          ["text"] = "",
          ["clip"] = ComfyLink("2", 0),
        }),
        ["5"] = ComfyNode("EmptyLatentAudio", new JsonObject
        {
          ["seconds"] = seconds,
          ["batch_size"] = 1,
        }),
        ["6"] = ComfyNode("KSampler", new JsonObject
        {
          ["seed"] = Random.Shared.NextInt64(0, long.MaxValue),
          ["steps"] = 50,
          ["cfg"] = 5.0,
          ["sampler_name"] = sampler,
          ["scheduler"] = scheduler,
          ["denoise"] = 1.0,
          ["model"] = ComfyLink("1", 0),
          ["positive"] = ComfyLink("3", 0),
          ["negative"] = ComfyLink("4", 0),
          ["latent_image"] = ComfyLink("5", 0),
        }),
        ["7"] = ComfyNode("VAEDecodeAudio", new JsonObject
        {
          ["samples"] = ComfyLink("6", 0),
          ["vae"] = ComfyLink("1", 2),
        }),
        ["8"] = ComfyNode("SaveAudio", await ComfySongSaveInputs(comfyUrl, "bughosted-sound", ComfyLink("7", 0))),
      };
      var (bytes, fileName) = await ComfyRunFile(comfyUrl, workflow, progress, TimeSpan.FromMinutes(15));
      var extension = Path.GetExtension(fileName);
      if (string.IsNullOrWhiteSpace(extension)) extension = ".flac";
      return (bytes, extension.ToLowerInvariant());
    }
    /// <summary>
    /// The inputs of the node that saves a song. A build whose SaveAudio offers
    /// mp3 writes one, so the browser can play the file anywhere; an older build
    /// keeps its own default format.
    /// </summary>
    private async Task<JsonObject> ComfySongSaveInputs(string comfyUrl, string prefix, JsonArray audioLink)
    {
      var inputs = new JsonObject
      {
        ["audio"] = audioLink,
        ["filename_prefix"] = prefix,
      };
      try
      {
        var json = await _httpClient.GetStringAsync($"{comfyUrl}/object_info/SaveAudio");
        using var doc = JsonDocument.Parse(json);
        if (doc.RootElement.TryGetProperty("SaveAudio", out var node)
          && node.TryGetProperty("input", out var input)
          && input.TryGetProperty("required", out var required)
          && required.TryGetProperty("format", out var formatSpec))
        {
          var formats = ComfyCombo(formatSpec);
          if (formats.Contains("mp3")) inputs["format"] = "mp3";
          else if (formats.Count > 0) inputs["format"] = formats[0];
        }
      }
      catch { }
      return inputs;
    }
    /// <summary>
    /// The sampler Stable Audio Open likes. The names this ComfyUI build offers
    /// decide, so a build without them still makes a song.
    /// </summary>
    private async Task<(string Sampler, string Scheduler)> ComfyAudioSampler(string comfyUrl)
    {
      try
      {
        var json = await _httpClient.GetStringAsync($"{comfyUrl}/object_info/KSampler");
        using var doc = JsonDocument.Parse(json);
        if (doc.RootElement.TryGetProperty("KSampler", out var node)
          && node.TryGetProperty("input", out var input)
          && input.TryGetProperty("required", out var required))
        {
          var samplers = required.TryGetProperty("sampler_name", out var samplerSpec)
            ? ComfyCombo(samplerSpec)
            : new List<string>();
          var schedulers = required.TryGetProperty("scheduler", out var schedulerSpec)
            ? ComfyCombo(schedulerSpec)
            : new List<string>();
          return (
            ComfyPick(samplers, "dpmpp_3m_sde_gpu", "dpmpp_3m_sde", "euler"),
            ComfyPick(schedulers, "exponential", "simple", "normal"));
        }
      }
      catch (JsonException)
      {
        // Fall back to names every ComfyUI build has.
      }
      return ("euler", "normal");
    }
    /// <summary>
    /// Turns a sound request into one prompt for Stable Audio Open. That model
    /// makes sound effects and ambience, so the reply names no song and no singer.
    /// </summary>
    private async Task<string> ComposeSoundPrompt(string request)
    {
      const string instructions =
        "Turn one sound request into a short prompt for a sound effect generator. " +
        "Name the sound source, the space it is in, the texture and the distance or movement. " +
        "It makes sound effects and background ambience only, so never write a song, a singer, singing or lyrics. " +
        "Keep the subject and the mood of the request. " +
        "Do not add a title, a preamble or quotes. Use 8 to 30 words in one line.";
      try
      {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        var reply = await SendChatToAI(
          $"{instructions}\n\nRequest: {request}",
          model: LocalFastModel,
          cancellationToken: timeout.Token);
        var line = Regex.Replace((reply ?? string.Empty).Replace('\r', ' ').Replace('\n', ' '), "\\s+", " ").Trim();
        if (line.Length >= 8
          && !line.Contains("Service unavailable", StringComparison.OrdinalIgnoreCase))
        {
          return line.Length > 300 ? line[..300] : line;
        }
      }
      catch (OperationCanceledException)
      {
        _ = _log.Db("Sound prompt writing timed out; using the words as typed.", null, "AiController", true);
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Sound prompt writing failed: {ex.Message}", null, "AiController", true);
      }
      return request;
    }
    /// <summary>The style tags, the words to sing and the tempo one song request turns into.</summary>
    private sealed record SongPlan(string Tags, string Lyrics, int Bpm);
    /// <summary>
    /// Turns one song request into style tags and singable lyrics with a verse
    /// and a chorus. When the text model cannot answer, the words as typed
    /// become the tags and the song stays instrumental.
    /// </summary>
    private async Task<SongPlan> ComposeSongPlan(string request)
    {
      const string instructions =
        "Write a short song outline for a music generator. " +
        "Reply in exactly three parts, in this order and with these labels:\n" +
        "Style tags: one line of 8 to 25 words for the genre, instruments, mood, tempo and voice (for example: warm acoustic folk, fingerpicked guitar, soft male vocal, 96 bpm).\n" +
        "Tempo: one number, the beats per minute, from 60 to 180.\n" +
        "Lyrics: 8 to 16 short lines with the labels [verse] and [chorus] on their own lines. Rhyme where you can. Keep the subject and the mood of the request.\n" +
        "Do not add a title, a preamble, notes or quotes. Keep every line simple and easy to sing.";
      var fallback = new SongPlan(request, "[Instrumental]", 120);
      try
      {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        var reply = await SendChatToAI(
          $"{instructions}\n\nRequest: {request}",
          model: LocalFastModel,
          cancellationToken: timeout.Token);
        var plan = ParseSongPlan(reply);
        if (plan is not null) return plan;
      }
      catch (OperationCanceledException)
      {
        _ = _log.Db("Song writing timed out; making an instrumental instead.", null, "AiController", true);
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Song writing failed: {ex.Message}", null, "AiController", true);
      }
      return fallback;
    }
    /// <summary>Reads the tags, tempo and lyrics out of the text model's reply.</summary>
    private static SongPlan? ParseSongPlan(string? reply)
    {
      if (string.IsNullOrWhiteSpace(reply)
        || reply.Contains("Service unavailable", StringComparison.OrdinalIgnoreCase))
      {
        return null;
      }
      var text = reply.Replace("\r\n", "\n").Replace('\r', '\n');
      var tagsMatch = Regex.Match(text, @"^\s*(?:style\s+tags|tags)\s*:\s*(.+)$", RegexOptions.IgnoreCase | RegexOptions.Multiline);
      var lyricsMatch = Regex.Match(text, @"^\s*lyrics\s*:\s*([\s\S]+)$", RegexOptions.IgnoreCase | RegexOptions.Multiline);
      if (!tagsMatch.Success || !lyricsMatch.Success) return null;
      var tags = Regex.Replace(tagsMatch.Groups[1].Value, @"\s+", " ").Trim();
      var lyrics = lyricsMatch.Groups[1].Value.Trim();
      if (tags.Length < 4 || lyrics.Length < 10) return null;
      if (tags.Length > 400) tags = tags[..400];
      if (lyrics.Length > 4000) lyrics = lyrics[..4000];
      var bpmMatch = Regex.Match(text, @"^\s*(?:tempo|bpm)\s*:\s*(\d{2,3})", RegexOptions.IgnoreCase | RegexOptions.Multiline);
      var bpm = bpmMatch.Success && int.TryParse(bpmMatch.Groups[1].Value, out var parsed)
        ? Math.Clamp(parsed, 60, 180)
        : 120;
      return new SongPlan(tags, lyrics, bpm);
    }
    /// <summary>
    /// Puts the base picture where ComfyUI can read it and answers with the
    /// name its LoadImage node needs. A fresh name keeps two requests apart.
    /// </summary>
    private async Task<string> ComfyUploadImage(string comfyUrl, byte[] bytes)
    {
      var uploadName = $"bughosted-{Guid.NewGuid():N}.png";
      using var form = new MultipartFormDataContent();
      form.Add(new ByteArrayContent(bytes), "image", uploadName);
      form.Add(new StringContent("input"), "type");
      form.Add(new StringContent("true"), "overwrite");
      var response = await _httpClient.PostAsync($"{comfyUrl}/upload/image", form);
      var body = await response.Content.ReadAsStringAsync();
      if (!response.IsSuccessStatusCode)
      {
        throw new PictureServerException(
          $"ComfyUI could not take the base picture. It said: {(int)response.StatusCode} {ComfyShorten(body)}");
      }
      using var parsed = JsonDocument.Parse(body);
      var name = parsed.RootElement.TryGetProperty("name", out var nameElement) ? nameElement.GetString() : null;
      if (string.IsNullOrWhiteSpace(name)) return uploadName;
      var subfolder = parsed.RootElement.TryGetProperty("subfolder", out var folderElement) ? folderElement.GetString() : null;
      return string.IsNullOrWhiteSpace(subfolder) ? name! : $"{subfolder}/{name}";
    }
    /// <summary>The model files and text encoder type Z-Image-Turbo draws with.</summary>
    private sealed record ComfyModels(string Unet, string Clip, string ClipType, string Vae);
    /// <summary>
    /// The files Z-Image-Turbo needs: a diffusion model, a text encoder, and a
    /// VAE. A name set in appsettings wins; else take the matching file ComfyUI
    /// lists, so the standard names work with no setup.
    /// </summary>
    private async Task<ComfyModels> ComfyModelNames(string comfyUrl)
    {
      var unet = await ComfyModelFile(comfyUrl, "UNETLoader", "unet_name",
        _config.GetValue<string>("Ai:ComfyDiffusionModel"),
        "ComfyUI has no diffusion model, so it cannot draw. Put z_image_turbo_bf16.safetensors in ComfyUI/models/diffusion_models and restart ComfyUI.",
        "z_image_turbo", "z-image-turbo", "z_image", "zimage");
      var clip = await ComfyModelFile(comfyUrl, "CLIPLoader", "clip_name",
        _config.GetValue<string>("Ai:ComfyTextEncoder"),
        "ComfyUI has no text encoder, so it cannot draw. Put qwen_3_4b.safetensors in ComfyUI/models/text_encoders and restart ComfyUI.",
        "qwen_3_4b", "qwen");
      var vae = await ComfyModelFile(comfyUrl, "VAELoader", "vae_name",
        _config.GetValue<string>("Ai:ComfyVae"),
        "ComfyUI has no VAE, so it cannot draw. Put ae.safetensors in ComfyUI/models/vae and restart ComfyUI.",
        "ae.safetensors");
      // Z-Image-Turbo's Qwen text encoder loads as the lumina2 clip type.
      var clipTypes = await ComfyChoices(comfyUrl, "CLIPLoader", "type");
      if (clipTypes.Count > 0 && !clipTypes.Contains("lumina2"))
      {
        throw new PictureServerException(
          "This ComfyUI build cannot load the Z-Image text encoder. Update ComfyUI and restart it.");
      }
      return new ComfyModels(unet, clip, "lumina2", vae);
    }
    /// <summary>
    /// One model file name: the configured name when given, else the first
    /// listed name that contains one of the preferred words.
    /// </summary>
    private async Task<string> ComfyModelFile(string comfyUrl, string nodeName, string inputName,
      string? configured, string missingMessage, params string[] preferred)
    {
      if (!string.IsNullOrWhiteSpace(configured)) return configured.Trim();
      var choices = await ComfyChoices(comfyUrl, nodeName, inputName);
      foreach (var word in preferred)
      {
        var match = choices.FirstOrDefault(name => name.Contains(word, StringComparison.OrdinalIgnoreCase));
        if (match is not null) return match;
      }
      if (choices.Count > 0) return choices[0];
      throw new PictureServerException(missingMessage);
    }
    /// <summary>
    /// One file for image-to-video: the configured name when given, else the
    /// first name with a preferred word, else a name that holds every word of
    /// one required group. It never falls back to a model of another family,
    /// such as the Flux or Z-Image model, which fails inside ComfyUI with a
    /// latent shape error. A missing file says what to put in the folder.
    /// </summary>
    private async Task<string> ComfyImageToVideoFile(string comfyUrl, string nodeName, string inputName,
      string? configured, string missingMessage, string[] preferred, params string[][] requiredGroups)
    {
      if (!string.IsNullOrWhiteSpace(configured)) return configured.Trim();
      var choices = await ComfyChoices(comfyUrl, nodeName, inputName);
      foreach (var word in preferred)
      {
        var match = choices.FirstOrDefault(name => name.Contains(word, StringComparison.OrdinalIgnoreCase));
        if (match is not null) return match;
      }
      foreach (var group in requiredGroups)
      {
        var match = choices.FirstOrDefault(name =>
          group.All(word => name.Contains(word, StringComparison.OrdinalIgnoreCase)));
        if (match is not null) return match;
      }
      throw new PictureServerException(missingMessage);
    }
    /// <summary>The names ComfyUI lists for one input of one node.</summary>
    private async Task<List<string>> ComfyChoices(string comfyUrl, string nodeName, string inputName)
    {
      var json = await _httpClient.GetStringAsync($"{comfyUrl}/object_info/{nodeName}");
      try
      {
        using var doc = JsonDocument.Parse(json);
        if (doc.RootElement.TryGetProperty(nodeName, out var node)
          && node.TryGetProperty("input", out var input)
          && input.TryGetProperty("required", out var required)
          && required.TryGetProperty(inputName, out var spec))
        {
          return ComfyCombo(spec);
        }
      }
      catch (JsonException)
      {
        throw new PictureServerException("ComfyUI answered with something that is not its node list.");
      }
      return new List<string>();
    }
    /// <summary>
    /// The sampler ComfyUI should use. Read the names ComfyUI offers and take
    /// one it has, so a build without the preferred names still draws.
    /// </summary>
    private async Task<(string Sampler, string Scheduler)> ComfySampler(string comfyUrl)
    {
      try
      {
        var json = await _httpClient.GetStringAsync($"{comfyUrl}/object_info/KSampler");
        using var doc = JsonDocument.Parse(json);
        if (doc.RootElement.TryGetProperty("KSampler", out var node)
          && node.TryGetProperty("input", out var input)
          && input.TryGetProperty("required", out var required))
        {
          var samplers = required.TryGetProperty("sampler_name", out var samplerSpec)
            ? ComfyCombo(samplerSpec)
            : new List<string>();
          var schedulers = required.TryGetProperty("scheduler", out var schedulerSpec)
            ? ComfyCombo(schedulerSpec)
            : new List<string>();
          return (
            ComfyPick(samplers, "res_multistep", "euler"),
            ComfyPick(schedulers, "simple", "normal"));
        }
      }
      catch (JsonException)
      {
        // Fall back to a sampler every ComfyUI build has.
      }
      return ("euler", "normal");
    }
    /// <summary>The names inside one ComfyUI combo input, which is a list in a list.</summary>
    private static List<string> ComfyCombo(JsonElement spec)
    {
      var choices = new List<string>();
      if (spec.ValueKind == JsonValueKind.Array
        && spec.GetArrayLength() > 0
        && spec[0].ValueKind == JsonValueKind.Array)
      {
        foreach (var item in spec[0].EnumerateArray())
        {
          if (item.GetString() is string text && text.Length > 0) choices.Add(text);
        }
      }
      return choices;
    }
    private static string ComfyPick(List<string> choices, params string[] preferred)
    {
      foreach (var name in preferred)
      {
        if (choices.Contains(name)) return name;
      }
      return choices.Count > 0 ? choices[0] : preferred[^1];
    }
    /// <summary>The first reason inside a ComfyUI error status, kept short.</summary>
    private static string ComfyErrorText(JsonElement status)
    {
      if (status.TryGetProperty("messages", out var messages) && messages.ValueKind == JsonValueKind.Array)
      {
        foreach (var message in messages.EnumerateArray())
        {
          if (message.ValueKind != JsonValueKind.Array || message.GetArrayLength() < 2) continue;
          var detail = message[1];
          if (detail.ValueKind == JsonValueKind.Object
            && detail.TryGetProperty("exception_message", out var reason)
            && reason.GetString() is string text
            && text.Length > 0)
          {
            var shortText = ComfyShorten(text);
            if (detail.TryGetProperty("node_type", out var nodeTypeElement)
              && nodeTypeElement.GetString() is string nodeType
              && nodeType.Length > 0)
            {
              return $"{shortText} (node {nodeType})";
            }
            return shortText;
          }
        }
      }
      return "no reason given";
    }
    /// <summary>A long server message cut to one short line.</summary>
    private static string ComfyShorten(string text)
    {
      var line = text.Replace('\r', ' ').Replace('\n', ' ').Trim();
      if (line.Length > 300) line = line[..300] + "...";
      return line;
    }
    [HttpPost("/Ai/GetMarketSentiment", Name = "GetMarketSentiment")]
    public async Task<IActionResult> GetMarketSentiment([FromBody] MarketSentimentRequest request)
    {
      DateTime utcNow = DateTime.UtcNow;
      DateTime from = request.Start ?? utcNow.AddDays(-7);
      DateTime to = request.End ?? utcNow;
      if (from > to)
        return BadRequest("`start` must be earlier than `end`.");
      var snapshots = new List<object>();
      await using (var conn = new MySqlConnection(
               _config.GetValue<string>("ConnectionStrings:maxhanna")))
      {
        await conn.OpenAsync();
        const string sql = @"
					SELECT id,
						sentiment_score,
						analysis_text,
						created
					FROM   market_sentiment_analysis
					WHERE  created BETWEEN @from AND @to
					ORDER  BY created DESC;";
        using var cmd = new MySqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@from", from);
        cmd.Parameters.AddWithValue("@to", to);
        using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
          snapshots.Add(new
          {
            Id = reader.GetInt32("id"),
            SentimentScore = reader.GetInt32("sentiment_score"),
            Analysis = reader.GetString("analysis_text"),
            CreatedUtc = reader.GetDateTime("created")
          });
        }
      }
      if (snapshots.Count == 0)
        return NoContent();                    // 204 – nothing for that range
      return Ok(snapshots);                      // 200 – JSON array
    }
    [HttpPost("/Ai/AnalyzeWallet", Name = "AnalyzeWallet")]
    public async Task<IActionResult> AnalyzeWallet([FromBody] AnalyzeWalletRequest request, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      try
      {
        if (request.UserId != 0)
        {
          if (!await _log.ValidateUserLoggedIn(request.UserId, encryptedUserIdHeader))
            return StatusCode(500, "Access Denied.");
        }
        // rate limit
        if (await HasExceededUsageLimit("text", request.UserId))
          return StatusCode(429, new { Reply = "You have exceeded the maximum number of text requests for this hour." });
        // Fetch recent wallet balance data server-side
        var body = new { WalletAddress = request.WalletAddress, Currency = request.Currency ?? "btc" };
        // Use internal CoinValueController GetWalletBalanceData logic by querying DB directly here for simplicity
        List<object> latest = new List<object>();
        await using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await conn.OpenAsync();
          string currency = (request.Currency ?? "btc").ToLower();
          if (currency == "xbt") currency = "btc";
          string sql = $@"
						SELECT wb.balance, wb.fetched_at
						FROM user_{currency}_wallet_info wi
						LEFT JOIN user_{currency}_wallet_balance wb ON wi.id = wb.wallet_id
						WHERE wi.{currency}_address = @WalletAddress
						ORDER BY wb.fetched_at DESC
						LIMIT 250";
          using var cmd = new MySqlCommand(sql, conn);
          cmd.Parameters.AddWithValue("@WalletAddress", request.WalletAddress);
          using var reader = await cmd.ExecuteReaderAsync();
          while (await reader.ReadAsync())
          {
            latest.Add(new { balance = reader.GetDecimal("balance"), timestamp = reader.GetDateTime("fetched_at") });
          }
        }
        if (latest.Count == 0)
          return NotFound("No wallet balance data found for that address.");
        // Build prompt
        var prompt = $"Analyze the following {request.Currency ?? "BTC"} wallet balance data: {System.Text.Json.JsonSerializer.Serialize(latest)}. " +
               "Focus on trends, volatility, and price action over the last 5 days. Identify: - Recent trends (uptrend, downtrend, or consolidation). - Volatility and major swings. - Potential buy or sell signals with justification. Avoid disclaimers.";
        var fullResponse = await SendChatToAI(prompt);
        return Ok(new { Reply = fullResponse });
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error in AnalyzeWallet: {ex.Message}", null, "AiController", true);
        return StatusCode(500, new { Reply = "Internal server error." });
      }
    }
    [HttpPost("/Ai/AnalyzeCoin", Name = "AnalyzeCoin")]
    public async Task<IActionResult> AnalyzeCoin([FromBody] AnalyzeCoinRequest request, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      try
      {
        if (request.UserId != 0)
        {
          if (!await _log.ValidateUserLoggedIn(request.UserId, encryptedUserIdHeader))
            return StatusCode(500, "Access Denied.");
        }
        if (await HasExceededUsageLimit("text", request.UserId))
          return StatusCode(429, new { Reply = "You have exceeded the maximum number of text requests for this hour." });
        // Fetch recent coin price history (last 250 points)
        List<object> history = new List<object>();
        await using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await conn.OpenAsync();
          string sql = @"SELECT value_cad as value, timestamp FROM coin_value WHERE LOWER(name) = @Name ORDER BY timestamp DESC LIMIT 250";
          using var cmd = new MySqlCommand(sql, conn);
          cmd.Parameters.AddWithValue("@Name", request.Coin);
          using var reader = await cmd.ExecuteReaderAsync();
          while (await reader.ReadAsync())
          {
            history.Add(new { value = reader.GetDecimal("value"), timestamp = reader.GetDateTime("timestamp") });
          }
        }
        if (history.Count == 0)
          return NotFound("No coin price history found for that coin.");
        // Fetch market volume data for the last 5 hours via KrakenService and include it in the prompt
        List<object> recentVolumes = new List<object>();
        try
        {
          // KrakenService stores trade volumes per pair (e.g., BTCUSDC). Request last 300 minutes (5 hours).
          var vols = await _krakenService.GetTradeMarketVolumesAsync(request.Coin.ToUpper(), "USDC", null, minutes: 300);
          foreach (var v in vols)
          {
            recentVolumes.Add(new
            {
              timestamp = v.Timestamp,
              volume = v.Volume,
              volume_usdc = v.VolumeUSDC,
              close_price = v.ClosePrice
            });
          }
        }
        catch (Exception ex)
        {
          _ = _log.Db($"Error fetching trade market volumes via KrakenService: {ex.Message}", null, "AiController", true);
        }
        var prompt = $"Analyze the following {request.Coin} price history: {System.Text.Json.JsonSerializer.Serialize(history)}. " +
          $"Also consider this market volume snapshot for the last 5 hours: {System.Text.Json.JsonSerializer.Serialize(recentVolumes)}. " +
          "Focus on trends, volatility, major swings, and provide a short recommendation (buy/sell/hold) with justification. In your analysis, explicitly consider volume spikes and how they affect volatility and trade signals. Avoid disclaimers.";
        var fullResponse = await SendChatToAI(prompt);
        return Ok(new { Reply = fullResponse });
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error in AnalyzeCoin: {ex.Message}", null, "AiController", true);
        return StatusCode(500, new { Reply = "Internal server error." });
      }
    }
    /// <summary>
    /// Returns true when either (a) a fresh sentiment row already exists
    /// or (b) one was just generated and inserted.  Returns false only on error.
    /// </summary>
    public async Task<bool> ProvideMarketAnalysis()
    {
      // _ = _log.Db("Providing Market Sentiment Analysis for the last 3 hours...", null, "AIController", outputToConsole: true);
      try
      {
        var newsBlob = await GetLatestNewsDescriptionsAsync();
        // 1.  Do we already have a snapshot from the last 3 h?
        await using (var conn = new MySqlConnection(
                  _config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await conn.OpenAsync();
          const string recentSql = @"
						SELECT id, sentiment_score, analysis_text, created
						FROM   market_sentiment_analysis
						WHERE  created >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 3 HOUR)
						ORDER  BY created DESC
						LIMIT  1";
          using var checkCmd = new MySqlCommand(recentSql, conn);
          using var reader = await checkCmd.ExecuteReaderAsync();
          if (await reader.ReadAsync())
          {
            // Already exists, no need to insert again
            // _ = _log.Db("Market Sentiment Analysis for the last 3 hours already provided. Skipping.", null, "AIController", outputToConsole: true);
            return true;
          }
        }
        // 2.  Build the prompt exactly once
        var prompt = @$"
					Provide a sentiment analysis of the market (0 = black-swan crash imminent, 100 = everyone eager to buy).
					Return ONLY in this exact format:
					Sentiment: <number>
					Analysis: <concise explanation>
					Given the following news articles:
					{newsBlob}";
        var aiText = await SendChatToAI(prompt);
        if (string.IsNullOrEmpty(aiText))
          return false;
        // 5.  Parse “Sentiment: 73, Analysis: …”
        //     (robust split in case the comma is missing or spacing differs)
        var firstLine = aiText.Split('\n', StringSplitOptions.RemoveEmptyEntries)
                    .FirstOrDefault() ?? "";
        var scoreMatch = System.Text.RegularExpressions.Regex.Match(firstLine, @"Sentiment:\s*(\d{1,3})",
                       System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        var sentimentScore = scoreMatch.Success
                   ? int.Parse(scoreMatch.Groups[1].Value)
                   : -1; // sentinel for unexpected format
        var analysisText = aiText.Replace("Sentiment:", "")
                     .Replace($" {sentimentScore}", "")
                     .Replace("Analysis:", "")
                     .Trim();
        // 6.  Store the snapshot
        await using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await conn.OpenAsync();
          const string insertSql = @"
						INSERT INTO market_sentiment_analysis
						(sentiment_score, analysis_text, created)
						VALUES
						(@score, @analysis, UTC_TIMESTAMP());";
          using var insertCmd = new MySqlCommand(insertSql, conn);
          insertCmd.Parameters.AddWithValue("@score", sentimentScore);
          insertCmd.Parameters.AddWithValue("@analysis", analysisText);
          await insertCmd.ExecuteNonQueryAsync();
        }
        return true;
      }
      catch (Exception ex)
      {
        _ = _log.Db($"ProvideMarketAnalysis failed: {ex.Message}", null);
        return false;
      }
    }
    private async Task<string> AnalyzeMediaAsync(FileEntry mediaFile, bool rename)
    {
      try
      {
        // Reuse DescribeMedia functionality for the analysis
        string description = await DescribeMediaContent(mediaFile, detailed: false);
        if (string.IsNullOrEmpty(description))
        {
          _ = _log.Db($"Media analysis returned no description.", null, "AiController", true);
          return "";
        }
        if (rename)
        {
          // Perform DB update for renaming
          var newName = SanitizeFileName(description, mediaFile.FileType ?? "");
          using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
          await conn.OpenAsync();
          using var cmd = new MySqlCommand(
            "UPDATE file_uploads SET given_file_name=@n, last_updated = UTC_TIMESTAMP(), last_updated_by_user_id = 314 WHERE id=@id", conn);
          cmd.Parameters.AddWithValue("@n", newName);
          cmd.Parameters.AddWithValue("@id", mediaFile.Id);
          await cmd.ExecuteNonQueryAsync();
          await UpdateSitemapEntry(mediaFile.Id, newName, newName);
          Console.WriteLine($"Changed filename: {mediaFile.FileName} → {newName}");
          return newName;
        }
        Console.WriteLine($"Media analysis returned: {description}.");
        return description;
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error in AnalyzeMediaAsync: {ex.Message}", null, "AiController", true);
        return "";
      }
    }
    private async Task<string> DescribeMediaContent(FileEntry file, bool detailed = true, string? promptOverride = null)
    {
      const string tempThumbnailDir = @"E:\Dev\maxhanna\maxhanna.Server\TempThumbnails";
      try
      {
        EnsureTempDir(tempThumbnailDir);
        var filePath = Path.Combine(file.Directory ?? string.Empty, file.FileName ?? string.Empty);
        if (!System.IO.File.Exists(filePath))
        {
          _ = _log.Db($"File {file.FileName} not found on disk.", null, "AiController", true);
          return string.Empty;
        }
        var base64Images = new List<string>();
        // Decide if the media is video
        var videoTypes = new[] { "mp4", "mov", "webm", "avi", "mkv" };
        bool isVideo = file.FileType != null && videoTypes.Contains(file.FileType.ToLower());
        // We’ll adapt the size if payload grows too large
        int shortSide = _resizeSteps[0];
        List<byte[]> pngThumbs = new();
        if (isVideo)
        {
          // 1) Prefer pre-generated thumbnails (use up to configured max)
          pngThumbs = await LoadExistingVideoThumbnailsAsync(file, _maxVisionThumbnails, shortSide);
          // 2) If none found, fallback to ffmpeg capture as you had before (2 frames)
          if (pngThumbs.Count == 0)
          {
            double durationSec = file.Duration.GetValueOrDefault(10);
            var capturePoints = new[] { 0.3, 0.6 };
            if (durationSec < 2)
            {
              double t = Math.Min(0.0, durationSec - 0.01);
              capturePoints = new[] { t };
            }
            foreach (var t in capturePoints)
            {
              var jpgPath = Path.Combine(tempThumbnailDir, $"{Guid.NewGuid()}.jpg");
              var ffmpegArgs = $"-i \"{filePath}\" -ss {t} -vframes 1 -vf scale={shortSide}:-1 -q:v 10 \"{jpgPath}\"";
              var proc = Process.Start(new ProcessStartInfo("ffmpeg", ffmpegArgs)
              {
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true
              });
              if (proc != null)
              {
                await proc.WaitForExitAsync();
                if (proc.ExitCode == 0 && System.IO.File.Exists(jpgPath))
                {
                  var jpgBytes = await System.IO.File.ReadAllBytesAsync(jpgPath);
                  var pngBytes = await ConvertImageBytesToPngAsync(jpgBytes, shortSide);
                  pngThumbs.Add(pngBytes);
                  //   _ = _log.Db($"Created video thumbnail (fallback PNG): {jpgPath} → {pngBytes.Length} bytes", null, "AiController", true);
                }
                else
                {
                  var err = proc != null ? await proc.StandardError.ReadToEndAsync() : "ffmpeg start failed";
                  _ = _log.Db($"FFmpeg thumbnail failed: {err}", null, "AiController", true);
                }
              }
            }
          }
        }
        else
        {
          // Image: convert to PNG at initial shortSide
          try
          {
            var pngBytes = await ConvertImageFileToPngAsync(filePath, shortSide);
            pngThumbs.Add(pngBytes);
            // _ = _log.Db($"Converted image to PNG: {filePath} → {pngBytes.Length} bytes", null, "AiController", true);
          }
          catch (Exception ex)
          {
            // Fallback via ffmpeg
            var jpgPath = Path.Combine(tempThumbnailDir, $"{Guid.NewGuid()}.jpg");
            var ffmpegArgs = $"-i \"{filePath}\" -vf scale={shortSide}:-1 -q:v 10 \"{jpgPath}\"";
            var proc = Process.Start(new ProcessStartInfo("ffmpeg", ffmpegArgs)
            {
              RedirectStandardError = true,
              UseShellExecute = false,
              CreateNoWindow = true
            });
            if (proc != null)
            {
              await proc.WaitForExitAsync();
              if (proc.ExitCode == 0 && System.IO.File.Exists(jpgPath))
              {
                var jpgBytes = await System.IO.File.ReadAllBytesAsync(jpgPath);
                var pngBytes = await ConvertImageBytesToPngAsync(jpgBytes, shortSide);
                pngThumbs.Add(pngBytes);
                _ = _log.Db($"Fallback image conversion (ffmpeg→JPG→PNG): {jpgPath} → {pngBytes.Length} bytes", null, "AiController", true);
              }
              else
              {
                var err = proc != null ? await proc.StandardError.ReadToEndAsync() : "ffmpeg start failed";
                _ = _log.Db($"FFmpeg image fallback failed: {err} | Original error: {ex.Message}", null, "AiController", true);
              }
            }
          }
        }
        if (pngThumbs.Count == 0)
        {
          _ = _log.Db("No valid media content to analyze.", null, "AiController", true);
          return string.Empty;
        }
        // Validate as images & compute combined size; adaptively downscale if needed
        List<byte[]> validated = new();
        foreach (var bytes in pngThumbs)
        {
          try
          {
            using var ms = new MemoryStream(bytes);
            var info = new MagickImageInfo(ms);
            if (info.Width > 0 && info.Height > 0) validated.Add(bytes);
          }
          catch (Exception ex)
          {
            _ = _log.Db($"Skipping invalid thumbnail: {ex.Message}", null, "AiController", true);
          }
        }
        if (validated.Count == 0)
        {
          _ = _log.Db("No valid thumbnails after validation.", null, "AiController", true);
          return string.Empty;
        }
        // If over size budget, step down resolution until payload fits (or we hit the smallest step)
        long SumBytes(List<byte[]> arr) => arr.Sum(a => (long)a.Length);
        int stepIdx = 0;
        while (SumBytes(validated) > _maxCombinedImageBytes && stepIdx < _resizeSteps.Length - 1)
        {
          stepIdx++;
          int newShortSide = _resizeSteps[stepIdx];
          var resized = new List<byte[]>();
          foreach (var bytes in validated)
          {
            var smaller = await ConvertImageBytesToPngAsync(bytes, newShortSide);
            resized.Add(smaller);
          }
          validated = resized;
          //  _ = _log.Db($"Downscaled thumbnails to short side {newShortSide}. New combined size: {SumBytes(validated)} bytes.", null, "AiController", true);
        }
        // Convert to clean base64 and (IMPORTANT) keep all available thumbnails up to configured max
        var base64ImagesClean = validated
          .Take(_maxVisionThumbnails)
          .Select(b => ToCleanBase64(b))
          .ToList();
        if (base64ImagesClean.Count == 0)
        {
          _ = _log.Db("No thumbnails available after size adaptation.", null, "AiController", true);
          return string.Empty;
        }
        // _ = _log.Db($"Thumbnails ready: {base64ImagesClean.Count}, combined size: {SumBytes(validated)} bytes.", null, "AiController", true);
        // Build prompt (keep your existing helpers)
        string prompt = promptOverride ?? (detailed ? BuildDetailedPrompt(base64ImagesClean.Count > 1) : BuildConcisePrompt());
        // Build OpenAI-compatible vision payload
        var baseUrl = LocalAiBaseUrl;
        var aiModel = LocalAiModel;
        var contentList = new List<object>();
        contentList.Add(new { type = "text", text = prompt });
        foreach (var b64 in base64ImagesClean)
        {
          contentList.Add(new { type = "image_url", image_url = new { url = $"data:image/png;base64,{b64}" } });
        }
        var payload = new
        {
          model = aiModel,
          stream = false,
          messages = new[]
          {
            new
            {
              role = "user",
              content = contentList.ToArray()
            }
          }
        };
        var json = JsonSerializer.Serialize(payload, new JsonSerializerOptions
        {
          Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
        });
        string? responseBody = null;
        try
        {
          using var req = new HttpRequestMessage(HttpMethod.Post, $"{baseUrl}/chat/completions")
          {
            Content = new StringContent(json, Encoding.UTF8, "application/json")
          };
          using var resp = await _httpClient.SendAsync(req);
          var body = await resp.Content.ReadAsStringAsync();
          if (!resp.IsSuccessStatusCode)
          {
            _ = _log.Db($"AI vision error {(int)resp.StatusCode}: {body}", null, "AiController", true);
            return string.Empty;
          }
          responseBody = body;
        }
        catch (HttpRequestException hre)
        {
          _ = _log.Db($"AI vision request failed: {hre.Message}", null, "AiController", outputToConsole: true);
          return string.Empty;
        }
        catch (Exception ex)
        {
          _ = _log.Db($"Unexpected error sending to AI vision: {ex.Message}", null, "AiController", true);
          return string.Empty;
        }
        if (string.IsNullOrEmpty(responseBody))
        {
          _ = _log.Db("AI vision analysis returned empty body.", null, "AiController", true);
          return string.Empty;
        }
        // Parse and sanitize
        var parsed = JsonSerializer.Deserialize<JsonElement>(responseBody);
        string? contentText = null;
        if (parsed.TryGetProperty("choices", out var choices) && choices.GetArrayLength() > 0)
          contentText = choices[0].GetProperty("message").GetProperty("content").GetString() ?? string.Empty;
        else
          contentText = string.Empty;
        // Callers that supply their own prompt (for example topic selection)
        // need the raw reply, not a cleaned caption.
        if (promptOverride != null)
          return contentText?.Trim() ?? string.Empty;
        var cleaned = CleanCaption(contentText);
        bool needsRetry = string.IsNullOrWhiteSpace(cleaned) || ContainsBannedTokens(cleaned) || cleaned.Length < 8;
        // Retry to a second model if needed (keep your fallback to LLaVA)
        if (needsRetry)
        {
          string gentlePrompt = BuildGentlePrompt(base64ImagesClean.Count > 1);
          string[] stopSeq = { "!!!IMG!!!", "!!!IMAGE!!!", "!!!IMPORTANT!!!", "[IMAGE]", "[CAPTION]" };
          var retry2 = await SendVisionAsync(
            model: LocalAiModel,
            prompt: gentlePrompt,
            base64Images: base64ImagesClean.ToArray(),
            temperature: 0.6,
            stop: stopSeq);
          if (!string.IsNullOrWhiteSpace(retry2))
          {
            var cleaned2 = CleanCaption(retry2);
            if (!ContainsBannedTokens(cleaned2) && cleaned2.Length >= 8) return cleaned2;
          }
          // Final fallback
          cleaned = CleanCaption(contentText);
          if (string.IsNullOrWhiteSpace(cleaned)) cleaned = "untitled media";
          return cleaned;
        }
        return cleaned;
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error in DescribeMediaContent: {ex.Message}", null, "AiController", true);
        return string.Empty;
      }
      finally
      {
        CleanupTempThumbnails(tempThumbnailDir);
      }
    }
    // Centralized vision call with locking and tunable options
    private async Task<string?> SendVisionAsync(
      string model,
      string prompt,
      string[] base64Images,
      double temperature = 0.6,
      string[]? stop = null,
      CancellationToken? ctOpt = null)
    {
      var baseUrl = LocalAiBaseUrl;
      if (string.IsNullOrEmpty(baseUrl)) return null;
      var contentList = new List<object>();
      contentList.Add(new { type = "text", text = prompt });
      foreach (var b64 in base64Images)
      {
        contentList.Add(new { type = "image_url", image_url = new { url = $"data:image/png;base64,{b64}" } });
      }
      var payload = new
      {
        model,
        stream = false,
        messages = new[]
        {
          new
          {
            role = "user",
            content = contentList.ToArray()
          }
        },
        temperature = temperature,
        stop = stop ?? new[] { "!!!IMG!!!", "!!!IMAGE!!!", "!!!IMPORTANT!!!", "[IMAGE]", "[CAPTION]" }
      };
      var json = JsonSerializer.Serialize(payload, new JsonSerializerOptions
      {
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
      });
      var ct = ctOpt ?? HttpContext?.RequestAborted ?? CancellationToken.None;
      using var req = new HttpRequestMessage(HttpMethod.Post, $"{baseUrl}/chat/completions")
      {
        Content = new StringContent(json, Encoding.UTF8, "application/json")
      };
      HttpResponseMessage? resp = null;
      string? responseBody = null;
      try
      {
        resp = await _visionHttpClient.SendAsync(req, ct);
      }
      catch (HttpRequestException hre)
      {
        _ = _log.Db($"AI vision request failed: {hre.Message}", null, "AiController", outputToConsole: true);
        return null;
      }
      if (!resp.IsSuccessStatusCode)
      {
        var errBody = await resp.Content.ReadAsStringAsync();
        _ = _log.Db($"AI vision error {(int)resp.StatusCode}: {errBody}", null, "AiController", true);
        return null;
      }
      responseBody = await resp.Content.ReadAsStringAsync();
      if (string.IsNullOrEmpty(responseBody))
      {
        _ = _log.Db("AI vision analysis returned empty body.", null, "AiController", true);
        return null;
      }
      var parsed = JsonSerializer.Deserialize<JsonElement>(responseBody);
      if (parsed.TryGetProperty("choices", out var choices) && choices.GetArrayLength() > 0)
        return choices[0].GetProperty("message").GetProperty("content").GetString() ?? "";
      return null;
    }
    private static readonly string[] BannedTokens = {
  "!!!IMG!!!","!!!IMAGE!!!","!!!IMPORTANT!!!", "[ALT]", "[TEXT]","[IMAGE]","[CAPTION]", "addCriterion", "startim"
};
    private bool ContainsBannedTokens(string text) =>
      BannedTokens.Any(t => text.IndexOf(t, StringComparison.OrdinalIgnoreCase) >= 0);
    private string CleanCaption(string response)
    {
      if (string.IsNullOrWhiteSpace(response)) return string.Empty;
      foreach (var p in BannedTokens)
      {
        response = response.Replace(p, "", StringComparison.OrdinalIgnoreCase);
      }
      // Remove meta-language phrases (case-insensitive)
      var metaPatterns = new[]
      {
        "image of", "images of", "video of", "videos of",
        "this image", "this video", "these images", "these frames",
        "in the picture", "in the clip", "in these shots",
        "caption reads", "post that says"
      };
      foreach (var pattern in metaPatterns)
      {
        response = System.Text.RegularExpressions.Regex.Replace(
          response, pattern, "", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
      }
      // Collapse extra whitespace
      response = System.Text.RegularExpressions.Regex.Replace(response, @"\s{2,}", " ").Trim();
      response = response.TrimEnd('.', '-', ' ');
      response = response.Replace("_", " ");
      return response;
    }
    // A softer prompt that reduces "DO NOT" pressure and encourages natural phrasing
    private string BuildGentlePrompt(bool multipleFrames)
    {
      var prompt = @"Write a short natural-language caption suitable for alt text.
Focus on the main subject and action with one or two vivid details.
If text is visible, paraphrase the idea without quoting.";
      if (multipleFrames)
      {
        prompt += "\nSummarize the consistent elements across shots and mention one brief difference.";
      }
      // Keep only one clear constraint line to avoid triggering placeholder heuristics
      prompt += "\nAvoid any tags, placeholders, or markup.";
      return prompt;
    }
    private string BuildDetailedPrompt(bool multipleFrames)
    {
      var prompt = @"You are creating a short, funny caption intended for a meme.
Write 1–2 short phrases (max 12 words each) that:
• Capture the joke or vibe of the image.
• Use casual, relatable language (like memes).
• If text is visible, paraphrase the joke without quoting exactly.
Constraints:
• Output should look like a meme filename. 
• Maximum 240 characters. 
• No tags, placeholders, markup, hashtags, emojis, underscores or quotes.
• Avoid meta phrases (e.g., “this image shows”, “caption reads”).
• Keep it in English and ASCII only.";
      if (multipleFrames)
      {
        prompt += "\nIf multiple frames are present, summarize the shared joke and note one key twist.";
      }
      return prompt;
    }
    private string BuildConcisePrompt()
    {
      return @"Write one short, funny phrase (8–12 words) that feels like a meme filename.
Constraints:
• Use underscores instead of spaces.
• Maximum 240 characters. 
• No tags, placeholders, markup, hashtags, emojis, underscores or quotes.
• Avoid meta phrases (“image/post that says”, “caption reads”).
• Keep it in English and ASCII only.";
    }
    public async Task<string?> DescribeMedia([FromBody] int fileEntryId)
    {
      try
      {
        FileEntry? file = await GetFileEntryById(fileEntryId);
        if (file == null)
        {
          _ = _log.Db($"Error in DescribeMedia: File Not Found", null, "AiController", true);
          return null;
        }
        var description = await DescribeMediaContent(file, detailed: true);
        if (string.IsNullOrEmpty(description))
        {
          _ = _log.Db($"Error in DescribeMedia: No description received from DescribeMediaContent", null, "AiController", true);
          return null;
        }
        return description;
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error in DescribeMedia: {ex.Message}", null, "AiController", true);
        return null;
      }
    }
    private async Task<FileEntry?> GetFileEntryById(int fileEntryId)
    {
      using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      await conn.OpenAsync();
      const string selectSql = @"
        SELECT 
            id,  
            file_name AS FileName,
            folder_path AS Directory,
            file_type AS FileType,
            duration as Duration
        FROM file_uploads
        WHERE id = @fileId";
      using var cmd = new MySqlCommand(selectSql, conn);
      cmd.Parameters.AddWithValue("@fileId", fileEntryId);
      using var reader = await cmd.ExecuteReaderAsync();
      if (await reader.ReadAsync())
      {
        return new FileEntry
        {
          Id = reader.GetInt32("id"),
          FileName = reader.GetString("FileName"),
          Directory = reader.GetString("Directory"),
          FileType = reader.GetString("FileType"),
          Duration = reader.IsDBNull(reader.GetOrdinal("Duration")) ? null : reader.GetInt32(reader.GetOrdinal("Duration")),
        };
      }
      return null;
    }
    public async Task<IActionResult> AnalyzeAndRenameFile()
    {
      if (!await _analyzeLock.WaitAsync(0)) // non-blocking wait
      {
        _ = _log.Db("AnalyzeAndRenameFile skipped because a previous operation is still in progress.", null, "AiController", true);
        return Conflict(new { Message = "Analyze and rename is already running." });
      }
      try
      {
        Console.WriteLine("AI Analyzing and renaming a random file.");
        // Get random file meeting criteria
        FileEntry? fileToRename = null;
        using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await conn.OpenAsync();
          const string selectSql = @"
            SELECT 
              id, file_name, folder_path, file_type, duration
            FROM file_uploads
            WHERE given_file_name IS NULL
              AND (folder_path = @MemeFolder OR folder_path = @GeneratedFolder)
              AND file_type IN ('jpg','jpeg','png','gif','bmp','webp','mp4','mov','webm','avi','mkv','flv')
              AND (  
                (
                  file_name LIKE '%.%' AND file_name NOT LIKE '% %'
                  AND (
                      REGEXP_LIKE(file_name, '^[0-9]+[.][A-Za-z0-9]+$', 'i')      -- Pure numeric + extension
                    OR REGEXP_LIKE(file_name, '^[A-Za-z0-9]+_[A-Za-z0-9]+[.][A-Za-z0-9]+$', 'i') -- two segments with underscore + ext
                    OR REGEXP_LIKE(file_name, '^[0-9]+-[0-9]+[.][A-Za-z0-9]+$', 'i') -- two segments with dash + ext
                  )
                ) 
                OR REGEXP_LIKE(
                    file_name,
                    '^(FB_IMG_|IMG_|VID_|RDT_|IMG-|VID-|Screenshot_|video-|picture-)',
                    'i'
                ) 
              )
            ORDER BY RAND()
						LIMIT 1;";
          var cmd = new MySqlCommand(selectSql, conn);
          cmd.Parameters.AddWithValue("@MemeFolder", _memeDirectory);
          cmd.Parameters.AddWithValue("@GeneratedFolder", _generatedDirectory);
          using var reader = await cmd.ExecuteReaderAsync();
          if (await reader.ReadAsync())
          {
            fileToRename = new FileEntry
            {
              Id = reader.GetInt32("id"),
              FileName = reader.GetString("file_name"),
              Directory = reader.GetString("folder_path"),
              FileType = reader.GetString("file_type"),
              Duration = reader.IsDBNull(reader.GetOrdinal("duration")) ? null : reader.GetInt32(reader.GetOrdinal("duration")),
            };
          }
        }
        if (fileToRename == null)
        {
          Console.WriteLine("No suitable files to rename. Aborting.");
          return Ok(new { Message = "No suitable files found for renaming." });
        }
        await AnalyzeMediaAsync(fileToRename, true);
        return Ok();
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error in AnalyzeAndRenameFile: {ex.Message}", null, "AiController", true);
        return StatusCode(500, new { Message = "Internal server error" });
      }
      finally
      {
        _analyzeLock.Release();
      }
    }
    /// <summary>Returns a plain topic name with hashtag markers and wrapping punctuation removed.</summary>
    public static string NormalizeTopicName(string? topic)
    {
      if (string.IsNullOrWhiteSpace(topic)) return string.Empty;
      var text = Regex.Replace(topic.Trim(), @"^(?:[-*•]\s*)+", string.Empty).Trim();
      text = text.Trim('"', '\'').Trim();
      // Strip hashtag markers only at the start of a word, so names like "C#" stay intact.
      text = Regex.Replace(text, @"(^|\s)#+", "$1");
      text = Regex.Replace(text, @"\s+", " ");
      return text.Trim().TrimEnd('.', ',', ';').Trim();
    }
    public async Task<IActionResult> AnalyzeAndTagFile()
    {
      if (!await _analyzeLock.WaitAsync(0)) // non-blocking wait
      {
        _ = _log.Db("AnalyzeAndTagFile skipped because a previous operation is still in progress.", null, "AiController", true);
        return Conflict(new { Message = "Analyze and tag is already running." });
      }
      try
      {
        Console.WriteLine("AI analyzing a random file to add relevant topics.");
        var connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna");
        var existingTopics = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        using (var conn = new MySqlConnection(connectionString))
        {
          await conn.OpenAsync(); 
          await using (var topicsCmd = new MySqlCommand(@"SELECT id, topic FROM maxhanna.topics ORDER BY topic ASC LIMIT 500;", conn))
          await using (var reader = await topicsCmd.ExecuteReaderAsync())
          {
            while (await reader.ReadAsync())
            {
              var topicText = reader.GetString("topic").Trim();
              var normalizedTopic = NormalizeTopicName(topicText);
              // Ignore old hashtag-named rows so the analyzer does not keep suggesting them.
              if (normalizedTopic.Length > 0 && string.Equals(normalizedTopic, topicText, StringComparison.Ordinal))
              {
                existingTopics[normalizedTopic] = reader.GetInt32("id");
              }
            }
          }
        }
        FileEntry? fileToTag = null;
        using (var conn = new MySqlConnection(connectionString))
        {
          await conn.OpenAsync();
          const string selectSql = @"
            SELECT
              fu.id, fu.file_name, fu.folder_path, fu.file_type, fu.duration
            FROM file_uploads fu
            LEFT JOIN file_ai_topic_analysis a ON a.file_id = fu.id
            WHERE a.file_id IS NULL
              AND fu.is_folder = 0
              AND (fu.folder_path = @MemeFolder OR fu.folder_path = @GeneratedFolder)
              AND fu.file_type IN ('jpg','jpeg','png','gif','bmp','webp','mp4','mov','webm','avi','mkv','flv')
            ORDER BY RAND()
            LIMIT 1;";
          var cmd = new MySqlCommand(selectSql, conn);
          cmd.Parameters.AddWithValue("@MemeFolder", _memeDirectory);
          cmd.Parameters.AddWithValue("@GeneratedFolder", _generatedDirectory);
          using var reader = await cmd.ExecuteReaderAsync();
          if (await reader.ReadAsync())
          {
            fileToTag = new FileEntry
            {
              Id = reader.GetInt32("id"),
              FileName = reader.GetString("file_name"),
              Directory = reader.GetString("folder_path"),
              FileType = reader.GetString("file_type"),
              Duration = reader.IsDBNull(reader.GetOrdinal("duration")) ? null : reader.GetInt32(reader.GetOrdinal("duration")),
            };
          }
        }
        if (fileToTag == null)
        {
          Console.WriteLine("No suitable files to tag. Aborting.");
          return Ok(new { Message = "No suitable files found for tagging." });
        }

        var topicList = string.Join("\n", existingTopics.Keys.Select(t => $"- {t}"));
        var prompt = @$"You are tagging media with topics.
Study the attached image(s) or video frames carefully.
Choose at most 3 topics that are supremely relevant to the media.
Rules:
- You may pick an existing topic from the list below when it fits exactly.
- If no existing topic fits, create a new short topic name (1 to 4 words, plain words).
- Never put a # in front of a topic or use hashtag markers.
- Choose a topic only when it clearly and directly describes the media's main subject or meaning.
- Do not choose loose, generic, tangential, or guessed topics.
- If fewer than 3 topics truly fit, choose fewer. If none fit, output NONE.
- Output one topic per line. No numbers, bullets, explanations, or quotes.
Existing topics:
{topicList}";

        var response = await DescribeMediaContent(fileToTag, detailed: false, promptOverride: prompt);
        var selectedNames = new List<string>();
        if (!string.IsNullOrWhiteSpace(response))
        {
          foreach (var rawLine in response.Split('\n', StringSplitOptions.RemoveEmptyEntries))
          {
            var line = Regex.Replace(rawLine.Trim(), @"^\d+[\.,\):]\s*", "");
            line = NormalizeTopicName(line);
            if (line.Length == 0 || line.StartsWith("NONE", StringComparison.OrdinalIgnoreCase)) continue;
            if (line.Length > 60) continue;
            if (selectedNames.Any(n => string.Equals(n, line, StringComparison.OrdinalIgnoreCase))) continue;
            selectedNames.Add(line);
            if (selectedNames.Count == 3) break;
          }
        }

        var selectedTopics = new List<(string Name, int Id)>();
        using (var conn = new MySqlConnection(connectionString))
        {
          await conn.OpenAsync();
          foreach (var name in selectedNames)
          {
            int topicId;
            if (!existingTopics.TryGetValue(name, out topicId))
            {
              await using (var lookupCmd = new MySqlCommand(
                "SELECT id FROM maxhanna.topics WHERE LOWER(topic) = LOWER(@topic) LIMIT 1;", conn))
              {
                lookupCmd.Parameters.AddWithValue("@topic", name);
                var found = await lookupCmd.ExecuteScalarAsync();
                if (found != null && found != DBNull.Value)
                {
                  topicId = Convert.ToInt32(found);
                }
                else
                {
                  await using var createCmd = new MySqlCommand(
                    "INSERT INTO maxhanna.topics (topic, created_by_user_id) VALUES (@topic, 314); SELECT LAST_INSERT_ID();", conn);
                  createCmd.Parameters.AddWithValue("@topic", name);
                  topicId = Convert.ToInt32(await createCmd.ExecuteScalarAsync());
                  Console.WriteLine($"Created new topic: {name}");
                }
                existingTopics[name] = topicId;
              }
            }
            if (topicId <= 0) continue;
            selectedTopics.Add((name, topicId));
            await using var insertCmd = new MySqlCommand(
              "INSERT IGNORE INTO maxhanna.file_topics (file_id, topic_id) VALUES (@fileId, @topicId);", conn);
            insertCmd.Parameters.AddWithValue("@fileId", fileToTag.Id);
            insertCmd.Parameters.AddWithValue("@topicId", topicId);
            await insertCmd.ExecuteNonQueryAsync();
          }
          await using var markCmd = new MySqlCommand(@"INSERT INTO maxhanna.file_ai_topic_analysis (file_id, analyzed_at)
            VALUES (@fileId, UTC_TIMESTAMP())
            ON DUPLICATE KEY UPDATE analyzed_at = VALUES(analyzed_at);", conn);
          markCmd.Parameters.AddWithValue("@fileId", fileToTag.Id);
          await markCmd.ExecuteNonQueryAsync();
        }

        if (selectedTopics.Count > 0)
        {
          Console.WriteLine($"Added topics to {fileToTag.FileName}: {string.Join(", ", selectedTopics.Select(t => t.Name))}");
        }
        else
        {
          Console.WriteLine($"No relevant topics found for {fileToTag.FileName}.");
        }
        return Ok(new { FileId = fileToTag.Id, Topics = selectedTopics.Select(t => t.Name).ToArray() });
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error in AnalyzeAndTagFile: {ex.Message}", null, "AiController", true);
        return StatusCode(500, new { Message = "Internal server error" });
      }
      finally
      {
        _analyzeLock.Release();
      }
    }
    private void CleanupTempThumbnails(string tempDir)
    {
      try
      {
        // Ensure directory exists
        if (!Directory.Exists(tempDir))
        {
          Directory.CreateDirectory(tempDir);
          return;
        }
        // Delete all existing temp thumbnails
        foreach (var file in Directory.GetFiles(tempDir))
        {
          try
          {
            System.IO.File.Delete(file);
            _ = _log.Db($"Deleted temp thumbnail: {file}", null, "AiController", true);
          }
          catch (Exception ex)
          {
            _ = _log.Db($"Failed to delete temp thumbnail: {ex.Message}", null, "AiController", true);
          }
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Temp thumbnail cleanup failed: {ex.Message}", null, "AiController", true);
      }
    }
    private static string SanitizeFileName(string name, string extension)
    {
      if (string.IsNullOrWhiteSpace(name))
        name = "media-file";
      var invalidChars = Path.GetInvalidFileNameChars();
      var sanitized = new string(name
        .Where(c => !invalidChars.Contains(c))
        .ToArray());
      int maxLength = 240 - (extension?.Length ?? 0);
      if (sanitized.Length > maxLength)
      {
        sanitized = sanitized.Substring(0, maxLength);
      }
      sanitized = sanitized.TrimEnd('.', '-', ' ');
      return $"{sanitized}";
    }
    public async Task<string> GetLatestNewsDescriptionsAsync()
    {
      using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      await conn.OpenAsync();
      const string sql = @"
				SELECT description
				FROM news_headlines
				WHERE saved_at >= NOW() - INTERVAL 1 DAY
				AND description IS NOT NULL;";
      using var cmd = new MySqlCommand(sql, conn);
      using var reader = await cmd.ExecuteReaderAsync();
      var descriptions = new List<string>();
      while (await reader.ReadAsync())
      {
        if (!reader.IsDBNull(0))
          descriptions.Add(reader.GetString(0));
      }
      return string.Join("\n\n", descriptions);
    }
    private async Task<bool> HasExceededUsageLimit(string callType, int userId)
    {
      string sql = "";
      long currentCount = 0;
      long limit = 0;
      int MaxTextRequestsPerHourGlobal = 600;
      int MaxTextRequestsPerHourUser = 100;
      int MaxImageRequestsPerHour = 60;
      using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      await conn.OpenAsync();
      if (callType == "text")
      {
        // Check global text requests in the last hour
        limit = MaxTextRequestsPerHourGlobal;
        sql = @"
					SELECT COUNT(*)
					FROM maxhanna.host_ai_messages
					WHERE role = 'user'
					AND kind = 'text'
					AND created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 HOUR);";
        using var cmdTextGlobal = new MySqlCommand(sql, conn);
        long globalCount = (long)(await cmdTextGlobal.ExecuteScalarAsync() ?? 0L);
        if (userId == 0)
        {
          return globalCount >= MaxTextRequestsPerHourGlobal;
        }
        // Check user-specific text requests in the last hour
        sql = @"
					SELECT COUNT(*)
					FROM maxhanna.host_ai_messages
					WHERE role = 'user'
					AND kind = 'text'
					AND user_id = @userId
					AND created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 HOUR);";
        using var cmdTextUser = new MySqlCommand(sql, conn);
        cmdTextUser.Parameters.AddWithValue("@userId", userId);
        long userCount = (long)(await cmdTextUser.ExecuteScalarAsync() ?? 0L);
        // Return true if either limit is exceeded
        return globalCount >= MaxTextRequestsPerHourGlobal || userCount >= MaxTextRequestsPerHourUser;
      }
      else
      {
        // Check image requests in the last hour
        limit = MaxImageRequestsPerHour;
        sql = @"
					SELECT COUNT(*)
					FROM maxhanna.host_ai_messages
					WHERE role = 'user'
					AND kind = 'image'
					AND created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 HOUR);";
        using var cmdImage = new MySqlCommand(sql, conn);
        currentCount = (long)(await cmdImage.ExecuteScalarAsync() ?? 0L);
        _ = _log.Db($"Current image requests this hour: {currentCount} (Limit: {limit})", null);
        return currentCount >= limit;
      }
    }
    /// <summary>
    /// Stores a thumbs up or thumbs down rating for one HostAI response, along
    /// with the optional comment the user typed in the feedback popup.
    /// </summary>
    [HttpPost("/Ai/HostAiFeedback", Name = "HostAiFeedback")]
    public async Task<IActionResult> HostAiFeedback(
      [FromBody] HostAiFeedbackRequest request,
      [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      if (request == null || request.UserId < 0) return BadRequest("Invalid request.");
      if (request.UserId > 0 && !await _log.ValidateUserLoggedIn(request.UserId, encryptedUserIdHeader ?? string.Empty))
      {
        return Unauthorized(new { error = "Access Denied." });
      }
      var rating = (request.Rating ?? string.Empty).Trim().ToLowerInvariant();
      if (rating == "thumbsup" || rating == "thumbs-up" || rating == "like") rating = "up";
      else if (rating == "thumbsdown" || rating == "thumbs-down" || rating == "dislike") rating = "down";
      if (rating != "up" && rating != "down") return BadRequest("Rating must be up or down.");
      var comment = (request.Comment ?? string.Empty).Trim();
      if (comment.Length > 4000) comment = comment[..4000];
      var message = (request.Message ?? string.Empty).Trim();
      if (message.Length > 8000) message = message[..8000];
      var conversationId = (request.ConversationId ?? string.Empty).Trim();
      if (conversationId.Length > 64) conversationId = conversationId[..64];
      try
      {
        string connStr = _config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
        using var conn = new MySqlConnection(connStr);
        await conn.OpenAsync(); 
        string username = string.Empty;
        if (request.UserId > 0)
        {
          using var userCmd = new MySqlCommand("SELECT username FROM maxhanna.users WHERE id = @UserId LIMIT 1;", conn);
          userCmd.Parameters.AddWithValue("@UserId", request.UserId);
          username = Convert.ToString(await userCmd.ExecuteScalarAsync()) ?? string.Empty;
        }
        using var cmd = new MySqlCommand(@"
          INSERT INTO maxhanna.host_ai_feedback (user_id, username, rating, `comment`, message, conversation_id, created_at)
          VALUES (@UserId, @Username, @Rating, @Comment, @Message, @ConversationId, UTC_TIMESTAMP(3));", conn);
        cmd.Parameters.AddWithValue("@UserId", request.UserId);
        cmd.Parameters.AddWithValue("@Username", username);
        cmd.Parameters.AddWithValue("@Rating", rating);
        cmd.Parameters.AddWithValue("@Comment", comment);
        cmd.Parameters.AddWithValue("@Message", message);
        cmd.Parameters.AddWithValue("@ConversationId", conversationId.Length > 0 ? (object)conversationId : DBNull.Value);
        await cmd.ExecuteNonQueryAsync();
        return Ok(new { ok = true, id = cmd.LastInsertedId });
      }
      catch (Exception ex)
      {
        _ = _log.Db("Error in HostAiFeedback: " + ex.Message, request.UserId, "AiController", true);
        return StatusCode(500, new { error = "Failed to save feedback." });
      }
    }
    /// <summary>
    /// The saved chats for the signed-in user. The browser copy is only a
    /// migration source now; this is the history that survives a cleared
    /// browser. The rate-limit table is not read here.
    /// </summary>
    [HttpGet("/Ai/GetChats", Name = "GetChats")]
    public async Task<IActionResult> GetChats([FromQuery] int userId, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      if (userId <= 0) return Ok(Array.Empty<HostAiChatDto>());
      if (!await _log.ValidateUserLoggedIn(userId, encryptedUserIdHeader))
      {
        return Unauthorized(new { error = "Access Denied." });
      }
      var chats = new Dictionary<string, HostAiChatDto>(StringComparer.Ordinal);
      using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      await conn.OpenAsync();
      const string chatsSql = @"
        SELECT id, title, created_at, updated_at, memory, medical AS chat
        FROM maxhanna.host_ai_conversations
        WHERE user_id = @userId
        ORDER BY updated_at DESC
        LIMIT 20;";
      using (var cmd = new MySqlCommand(chatsSql, conn))
      {
        cmd.Parameters.AddWithValue("@userId", userId);
        using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
          var chat = new HostAiChatDto
          {
            Id = reader.GetString("id"),
            Title = reader.GetString("title"),
            CreatedAt = ToUnixMilliseconds(reader.GetDateTime("created_at")),
            UpdatedAt = ToUnixMilliseconds(reader.GetDateTime("updated_at")),
            Memory = ReadStringList(reader, "memory"),
            Chat = ReadJson(reader, "chat"),
          };
          chats[chat.Id] = chat;
        }
      }
      if (chats.Count > 0)
      {
        const string messagesSql = @"
          SELECT m.conversation_id, m.role, m.kind, m.content, m.generation_ms, m.created_at
          FROM maxhanna.host_ai_messages m
          JOIN (
            SELECT id FROM maxhanna.host_ai_conversations
            WHERE user_id = @userId
            ORDER BY updated_at DESC
            LIMIT 20
          ) c ON c.id = m.conversation_id
          WHERE m.user_id = @userId
          ORDER BY m.conversation_id, m.position;";
        using var cmd = new MySqlCommand(messagesSql, conn);
        cmd.Parameters.AddWithValue("@userId", userId);
        using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
          if (!chats.TryGetValue(reader.GetString("conversation_id"), out var chat)) continue;
          chat.Messages.Add(new HostAiChatMessageDto
          {
            Role = reader.GetString("role"),
            Kind = reader.GetString("kind"),
            Content = reader.GetString("content"),
            DurationMs = reader.IsDBNull(reader.GetOrdinal("generation_ms"))
              ? null
              : reader.GetInt32("generation_ms"),
            CreatedAt = ToUnixMilliseconds(reader.GetDateTime("created_at")),
          });
        }
      }
      return Ok(chats.Values.OrderByDescending(chat => chat.UpdatedAt).ToList());
    }
    /// <summary>
    /// Saves one or more chats. The browser sends the local chats once after
    /// sign-in; later saves send only the chat that changed. A stale save never
    /// replaces a newer server copy.
    /// </summary>
    [HttpPost("/Ai/SyncChats", Name = "SyncChats")]
    public async Task<IActionResult> SyncChats([FromBody] HostAiChatSyncRequest request, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      if (request == null || request.UserId <= 0)
      {
        return Unauthorized(new { error = "Access Denied." });
      }
      if (!await _log.ValidateUserLoggedIn(request.UserId, encryptedUserIdHeader))
      {
        return Unauthorized(new { error = "Access Denied." });
      }
      var chats = (request.Chats ?? new List<HostAiChatDto>())
        .Where(chat => chat != null && !string.IsNullOrWhiteSpace(chat.Id) && chat.Id.Length <= 64)
        .Take(20)
        .ToList();
      if (chats.Count == 0) return Ok(new { saved = 0 });
      using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      await conn.OpenAsync();
      await using var transaction = await conn.BeginTransactionAsync();
      var saved = 0;
      foreach (var chat in chats)
      {
        var updated = FromUnixMilliseconds(chat.UpdatedAt);
        var created = chat.CreatedAt > 0 ? FromUnixMilliseconds(chat.CreatedAt) : updated;
        using (var check = new MySqlCommand(
          "SELECT updated_at FROM maxhanna.host_ai_conversations WHERE user_id = @userId AND id = @id;",
          conn, transaction))
        {
          check.Parameters.AddWithValue("@userId", request.UserId);
          check.Parameters.AddWithValue("@id", chat.Id);
          var existing = await check.ExecuteScalarAsync();
          if (existing is DateTime existingUpdated
              && DateTime.SpecifyKind(existingUpdated, DateTimeKind.Utc) > updated)
          {
            continue;
          }
        }
        var title = string.IsNullOrWhiteSpace(chat.Title) ? "New chat" : chat.Title.Trim();
        if (title.Length > 255) title = title[..255];
        var memory = JsonSerializer.Serialize(chat.Memory ?? new List<string>());
        var chatJson = chat.Chat.HasValue ? chat.Chat.Value.GetRawText() : "[]";
        using (var upsert = new MySqlCommand(@"
          INSERT INTO maxhanna.host_ai_conversations
            (user_id, id, title, created_at, updated_at, memory, medical)
          VALUES (@userId, @id, @title, @created, @updated, @memory, @chat)
          ON DUPLICATE KEY UPDATE
            title = VALUES(title),
            updated_at = VALUES(updated_at),
            memory = VALUES(memory),
            medical = VALUES(medical);", conn, transaction))
        {
          upsert.Parameters.AddWithValue("@userId", request.UserId);
          upsert.Parameters.AddWithValue("@id", chat.Id);
          upsert.Parameters.AddWithValue("@title", title);
          upsert.Parameters.AddWithValue("@created", created);
          upsert.Parameters.AddWithValue("@updated", updated);
          upsert.Parameters.AddWithValue("@memory", memory);
          upsert.Parameters.AddWithValue("@chat", chatJson);
          await upsert.ExecuteNonQueryAsync();
        }
        using (var clear = new MySqlCommand(
          "DELETE FROM maxhanna.host_ai_messages WHERE user_id = @userId AND conversation_id = @id;",
          conn, transaction))
        {
          clear.Parameters.AddWithValue("@userId", request.UserId);
          clear.Parameters.AddWithValue("@id", chat.Id);
          await clear.ExecuteNonQueryAsync();
        }
        var position = 0;
        foreach (var message in (chat.Messages ?? new List<HostAiChatMessageDto>()).Take(500))
        {
          var content = message.Content ?? string.Empty;
          if (content.Length > 200_000) content = content[..200_000];
          var messageCreated = message.CreatedAt > 0 ? FromUnixMilliseconds(message.CreatedAt) : updated;
          using var insert = new MySqlCommand(@"
            INSERT INTO maxhanna.host_ai_messages
              (user_id, conversation_id, position, role, kind, content, generation_ms, created_at)
            VALUES (@userId, @id, @position, @role, @kind, @content, @generation_ms, @created);", conn, transaction);
          insert.Parameters.AddWithValue("@userId", request.UserId);
          insert.Parameters.AddWithValue("@id", chat.Id);
          insert.Parameters.AddWithValue("@position", position++);
          insert.Parameters.AddWithValue("@role", NormalizeChatRole(message.Role));
          insert.Parameters.AddWithValue("@kind", NormalizeChatKind(message.Kind));
          insert.Parameters.AddWithValue("@content", content);
          insert.Parameters.AddWithValue("@generation_ms",
            message.DurationMs is > 0 ? message.DurationMs.Value : DBNull.Value);
          insert.Parameters.AddWithValue("@created", messageCreated);
          await insert.ExecuteNonQueryAsync();
        }
        saved++;
      }
      await transaction.CommitAsync();
      return Ok(new { saved });
    }
    [HttpDelete("/Ai/DeleteChat", Name = "DeleteChat")]
    public async Task<IActionResult> DeleteChat([FromQuery] int userId, [FromQuery] string chatId, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      if (userId <= 0 || string.IsNullOrWhiteSpace(chatId)) return BadRequest(new { error = "A user and a chat id are required." });
      if (!await _log.ValidateUserLoggedIn(userId, encryptedUserIdHeader)) return Unauthorized(new { error = "Access Denied." });
      using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      await conn.OpenAsync();
      using var cmd = new MySqlCommand(
        "DELETE FROM maxhanna.host_ai_conversations WHERE user_id = @userId AND id = @id;", conn);
      cmd.Parameters.AddWithValue("@userId", userId);
      cmd.Parameters.AddWithValue("@id", chatId);
      var deleted = await cmd.ExecuteNonQueryAsync();
      return Ok(new { deleted = deleted > 0 });
    }
    [HttpDelete("/Ai/DeleteChats", Name = "DeleteChats")]
    public async Task<IActionResult> DeleteChats([FromQuery] int userId, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
    {
      if (userId <= 0) return BadRequest(new { error = "A user is required." });
      if (!await _log.ValidateUserLoggedIn(userId, encryptedUserIdHeader)) return Unauthorized(new { error = "Access Denied." });
      using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
      await conn.OpenAsync();
      using var cmd = new MySqlCommand(
        "DELETE FROM maxhanna.host_ai_conversations WHERE user_id = @userId;", conn);
      cmd.Parameters.AddWithValue("@userId", userId);
      var deleted = await cmd.ExecuteNonQueryAsync();
      return Ok(new { deleted });
    }
    private static long ToUnixMilliseconds(DateTime value)
      => new DateTimeOffset(DateTime.SpecifyKind(value, DateTimeKind.Utc)).ToUnixTimeMilliseconds();
    private static DateTime FromUnixMilliseconds(long value)
    {
      if (value <= 0) return DateTime.UtcNow;
      try { return DateTimeOffset.FromUnixTimeMilliseconds(value).UtcDateTime; }
      catch { return DateTime.UtcNow; }
    }
    private static List<string> ReadStringList(MySqlDataReader reader, string column)
    {
      var index = reader.GetOrdinal(column);
      if (reader.IsDBNull(index)) return new List<string>();
      try { return JsonSerializer.Deserialize<List<string>>(reader.GetString(index)) ?? new List<string>(); }
      catch { return new List<string>(); }
    }
    private static JsonElement? ReadJson(MySqlDataReader reader, string column)
    {
      var index = reader.GetOrdinal(column);
      if (reader.IsDBNull(index)) return null;
      try
      {
        using var doc = JsonDocument.Parse(reader.GetString(index));
        return doc.RootElement.Clone();
      }
      catch { return null; }
    }
    private static string NormalizeChatRole(string? role)
      => role == "assistant" ? "assistant" : role == "system" ? "system" : "user";
    private static string NormalizeChatKind(string? kind)
      => kind == "image" ? "image" : "text";
    public async Task UpdateSitemapEntry(int? fileId, string? fileName, string? description)
    {
      if (string.IsNullOrEmpty(fileName) || fileId == null)
      {
        _ = _log.Db("FileId and FileName must be provided.", null, "AiController", true);
        return;
      }
      string lastMod = DateTime.UtcNow.ToString("yyyy-MM-dd");
      // Define both URL forms
      var urlPatterns = new[]
      {
        $"https://bughosted.com/File/{fileId}",
        $"https://bughosted.com/Media/{fileId}"
      };
      XNamespace ns = SitemapService.Ns;
      XNamespace vidNs = SitemapService.VideoNs;
      XNamespace imgNs = SitemapService.ImageNs;
      var captionText = !string.IsNullOrEmpty(description) ? description : fileName;
      try
      {
        foreach (var fileUrl in urlPatterns)
        {
          var updated = await _sitemap.UpdateAsync(SitemapCategory.Media, fileUrl, urlElem =>
          {
            urlElem.Element(ns + "lastmod")?.SetValue(lastMod);
            var videoElement = urlElem.Element(vidNs + "video");
            if (videoElement != null)
            {
              videoElement.Element(vidNs + "title")?.SetValue(fileName);
              videoElement.Element(vidNs + "description")?.SetValue(captionText);
            }
            else
            {
              var imageElem = urlElem.Element(imgNs + "image");
              if (imageElem != null)
              {
                imageElem.Element(imgNs + "loc")?.SetValue(fileUrl);
                imageElem.Element(imgNs + "title")?.SetValue(fileName);
                imageElem.Element(imgNs + "caption")?.SetValue(captionText);
              }
              else
              {
                urlElem.Add(new XElement(imgNs + "image",
                  new XElement(imgNs + "loc", fileUrl),
                  new XElement(imgNs + "title", fileName),
                  new XElement(imgNs + "caption", captionText)
                ));
              }
            }
          });
          if (!updated)
          {
            var urlElem = new XElement(ns + "url",
              new XElement(ns + "loc", fileUrl),
              new XElement(ns + "lastmod", lastMod),
              new XElement(imgNs + "image",
                new XElement(imgNs + "loc", fileUrl),
                new XElement(imgNs + "title", fileName),
                new XElement(imgNs + "caption", captionText)
              )
            );
            await _sitemap.UpsertAsync(SitemapCategory.Media, urlElem);
          }
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db("An error occurred while updating the sitemap entry. " + ex.Message, null, "AiController", true);
      }
    }
    static string ToCleanBase64(byte[] bytes)
    {
      var b64 = Convert.ToBase64String(bytes);
      int mod = b64.Length % 4;                      // normalize padding defensively
      if (mod != 0) b64 = b64.PadRight(b64.Length + (4 - mod), '=');
      return b64.Trim();
    }
    static byte[] ToPngBytesResized(MagickImage img, int maxShortSide = 512)
    {
      // Compute target size preserving aspect ratio where SHORT side = maxShortSide
      int w = (int)img.Width, h = (int)img.Height;
      bool widthIsShort = w <= h;
      float scale;
      if (widthIsShort)
        scale = (float)maxShortSide / w;
      else
        scale = (float)maxShortSide / h;
      int targetW = Math.Max(1, (int)Math.Round(w * scale));
      int targetH = Math.Max(1, (int)Math.Round(h * scale));
      // Resize + encode PNG
      using var resized = img.Clone();
      resized.Resize((uint)targetW, (uint)targetH);
      return resized.ToByteArray(MagickFormat.Png);
    }
    static async Task<byte[]> ConvertImageFileToPngAsync(string path, int maxShortSide = 512)
    {
      byte[] fileBytes = await System.IO.File.ReadAllBytesAsync(path);
      using var img = new MagickImage(fileBytes);
      return ToPngBytesResized(img, maxShortSide);
    }
    static async Task<byte[]> ConvertImageBytesToPngAsync(byte[] bytes, int maxShortSide = 512)
    {
      using var img = new MagickImage(bytes);
      return ToPngBytesResized(img, maxShortSide);
    }
    // NEW: Find and load video thumbnails from disk, convert to PNG, and resize.
    private async Task<List<byte[]>> LoadExistingVideoThumbnailsAsync(FileEntry file, int maxCount, int targetShortSide)
    {
      var results = new List<byte[]>();
      try
      {
        if (string.IsNullOrWhiteSpace(file.Directory) || string.IsNullOrWhiteSpace(file.FileName))
          return results;
        var dir = file.Directory!;
        var baseName = Path.GetFileNameWithoutExtension(file.FileName);
        // Candidate directories: same folder + common subfolders
        var candidateDirs = new List<string> { dir };
        var subdirs = new[] { "thumbnails", "Thumbnails", "thumbs", "Thumbs" };
        foreach (var sd in subdirs)
        {
          var sub = Path.Combine(dir, sd);
          if (Directory.Exists(sub)) candidateDirs.Add(sub);
        }
        // Build patterns to match most common thumbnail naming schemes
        // e.g., myvideo_thumb1.jpg, myvideo-thumb2.png, myvideo.thumbnail3.webp, myvideo_001.jpg
        var patterns = new[]
        {
      $"{baseName}_thumb", $"{baseName}-thumb", $"{baseName}.thumb",
      $"{baseName}_thumbnail", $"{baseName}-thumbnail", $"{baseName}.thumbnail",
      $"{baseName}_", $"{baseName}-"
    };
        var exts = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ".jpg", ".jpeg", ".png", ".webp" };
        var candidates = new List<string>();
        foreach (var cdir in candidateDirs.Distinct())
        {
          try
          {
            foreach (var f in Directory.EnumerateFiles(cdir))
            {
              var ext = Path.GetExtension(f);
              if (!exts.Contains(ext)) continue;
              var name = Path.GetFileNameWithoutExtension(f);
              if (patterns.Any(p => name.StartsWith(p, StringComparison.OrdinalIgnoreCase)))
              {
                candidates.Add(f);
              }
            }
          }
          catch { }
        }
        // Try to order thumbnails by numeric suffix if present (…thumb1, …thumb2, …001…)
        int ExtractIndex(string path)
        {
          var n = Path.GetFileNameWithoutExtension(path);
          var m = System.Text.RegularExpressions.Regex.Match(n, @"(\d+)$");
          return m.Success ? int.Parse(m.Groups[1].Value) : int.MaxValue;
        }
        var ordered = candidates
          .OrderBy(ExtractIndex)
          .ThenBy(p => p, StringComparer.OrdinalIgnoreCase)
          .Take(maxCount)
          .ToList();
        foreach (var path in ordered)
        {
          try
          {
            var bytes = await System.IO.File.ReadAllBytesAsync(path);
            // Convert to PNG & resize to targetShortSide
            var png = await ConvertImageBytesToPngAsync(bytes, targetShortSide);
            results.Add(png);
            // _ = _log.Db($"Loaded video thumbnail: {path} → {png.Length} bytes", null, "AiController", true);
          }
          catch (Exception ex)
          {
            _ = _log.Db($"Failed to load/convert thumbnail {path}: {ex.Message}", null, "AiController", true);
          }
        }
      }
      catch (Exception ex)
      {
        _ = _log.Db($"LoadExistingVideoThumbnailsAsync error: {ex.Message}", null, "AiController", true);
      }
      return results;
    }
    static void EnsureTempDir(string dir)
    {
      if (!Directory.Exists(dir))
        Directory.CreateDirectory(dir);
    }
    /// <summary>
    /// Centralized vision call that accepts base64-encoded images directly (no DB file id required).
    /// Uses the local Ollama vision model (gemma4).
    /// </summary>
    [NonAction]
    public async Task<string?> SendVisionBase64Async(string prompt, string[] base64Images, double temperature = 0.2, string? model = null, CancellationToken? ct = null)
    {
      if (base64Images == null || base64Images.Length == 0 || string.IsNullOrWhiteSpace(prompt)) return null;
      var aiModel = model ?? LocalAiModel;
      return await SendVisionAsync(aiModel, prompt, base64Images, temperature, null, ct);
    }
    public async Task<string> SendChatToAI(string prompt, string? url = null, string? model = null, CancellationToken cancellationToken = default)
    {
      return await SendChatToAIMessages(new[] { (Role: "user", Content: prompt) }, url, model, cancellationToken);
    }
    /// <summary>Non-streaming chat call with real role-based messages (system/user/assistant).</summary>
    public async Task<string> SendChatToAIMessages(IEnumerable<(string Role, string Content)> messages, string? url = null, string? model = null, CancellationToken cancellationToken = default)
    {
      var baseUrl = url ?? LocalAiBaseUrl;
      var aiModel = model ?? LocalAiModel;
      var payload = new
      {
        model = aiModel,
        messages = messages.Select(m => new { role = m.Role, content = m.Content }).ToArray(),
        stream = false
      };
      var json = JsonSerializer.Serialize(payload, new JsonSerializerOptions
      {
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
      });
      using var req = new HttpRequestMessage(HttpMethod.Post, $"{baseUrl}/chat/completions")
      {
        Content = new StringContent(json, Encoding.UTF8, "application/json")
      };
      using var resp = await _httpClient.SendAsync(req, cancellationToken);
      var body = await resp.Content.ReadAsStringAsync(cancellationToken);
      if (!resp.IsSuccessStatusCode)
      {
        _ = _log.Db($"AI chat error {(int)resp.StatusCode}: {body}", null, "AI", true);
        return "Service unavailable.";
      }
      var parsed = JsonSerializer.Deserialize<JsonElement>(body);
      if (parsed.TryGetProperty("choices", out var choices) && choices.GetArrayLength() > 0)
        return choices[0].GetProperty("message").GetProperty("content").GetString() ?? "";
      return body;
    }
    /// <summary>
    /// Streams a chat completion token-by-token with real role-based messages
    /// (system/user/assistant). Shares ReadChatCompletionStream with
    /// StreamChatToAI so /Ai/NpcChatStream uses the same SSE consumer shape.
    /// </summary>
    [NonAction]
    public async Task<string?> StreamChatToAIMessages(IEnumerable<(string Role, string Content)> messages, Func<string, CancellationToken, Task> onToken, CancellationToken cancellationToken = default, string? url = null, string? model = null)
    {
      var baseUrl = url ?? LocalAiBaseUrl;
      var aiModel = model ?? LocalAiModel;
      var payload = new
      {
        model = aiModel,
        messages = messages.Select(m => new { role = m.Role, content = m.Content }).ToArray(),
        stream = true
      };
      var json = JsonSerializer.Serialize(payload, new JsonSerializerOptions
      {
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
      });
      using var req = new HttpRequestMessage(HttpMethod.Post, $"{baseUrl}/chat/completions")
      {
        Content = new StringContent(json, Encoding.UTF8, "application/json")
      };
      using var resp = await _httpClient.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
      if (!resp.IsSuccessStatusCode)
      {
        var errBody = await resp.Content.ReadAsStringAsync();
        _ = _log.Db($"StreamChatToAIMessages error {(int)resp.StatusCode}: {errBody}", null, "AI", true);
        return null;
      }
      return await ReadChatCompletionStream(resp, onToken, cancellationToken);
    }
    /// <summary>
    /// Streams a text-only chat completion token-by-token. Mirrors
    /// StreamVisionToAI but without the image payload, so the same SSE consumer
    /// shape (event: token / done) is used by /Ai/StreamChat.
    /// </summary>
    public async Task<string?> StreamChatToAI(string prompt, Func<string, CancellationToken, Task> onToken, CancellationToken ct, string? url = null, string? model = null, double? temperature = null, double? topP = null, double? maxTokens = null, int? seed = null)
    {
      var baseUrl = url ?? LocalAiBaseUrl;
      var aiModel = model ?? LocalAiModel;
      var payload = new JsonObject
      {
        ["model"] = aiModel,
        ["messages"] = new JsonArray(new JsonObject { ["role"] = "user", ["content"] = prompt }),
        ["stream"] = true
      };
      AddNumber(payload, "temperature", temperature, 0, 2);
      AddNumber(payload, "top_p", topP, 0, 1);
      AddNumber(payload, "max_tokens", maxTokens, 1, 8192);
      AddNumber(payload, "seed", seed, 0, int.MaxValue);
      var json = payload.ToJsonString(new JsonSerializerOptions
      {
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
      });
      using var req = new HttpRequestMessage(HttpMethod.Post, $"{baseUrl}/chat/completions")
      {
        Content = new StringContent(json, Encoding.UTF8, "application/json")
      };
      using var resp = await _httpClient.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
      if (!resp.IsSuccessStatusCode)
      {
        var errBody = await resp.Content.ReadAsStringAsync();
        _ = _log.Db($"StreamChatToAI error {(int)resp.StatusCode}: {errBody}", null, "AI", true);
        return null;
      }
      return await ReadChatCompletionStream(resp, onToken, ct);
    }
    /// <summary>
    /// Reads one OpenAI-style chat completion stream and calls onToken for each
    /// delta. Shared by /Ai/StreamChat and /Ai/ChatMessage so their parsing
    /// cannot drift. Returns the whole reply, or null when it stayed empty.
    /// </summary>
    private async Task<string?> ReadChatCompletionStream(
      HttpResponseMessage resp,
      Func<string, CancellationToken, Task> onToken,
      CancellationToken ct)
    {
      var fullText = new StringBuilder();
      try
      {
        using var stream = await resp.Content.ReadAsStreamAsync();
        using var reader = new StreamReader(stream);
        while (!ct.IsCancellationRequested)
        {
          var line = await reader.ReadLineAsync();
          if (line is null) break;
          if (string.IsNullOrEmpty(line)) continue;
          if (!line.StartsWith("data: ")) continue;
          var data = line.Substring(6);
          if (data == "[DONE]") break;
          try
          {
            var chunk = JsonSerializer.Deserialize<JsonElement>(data);
            if (chunk.TryGetProperty("choices", out var choices) && choices.GetArrayLength() > 0)
            {
              var delta = choices[0].GetProperty("delta");
              if (delta.TryGetProperty("content", out var content))
              {
                var token = content.GetString() ?? "";
                if (token.Length == 0) continue;
                fullText.Append(token);
                await onToken(token, ct);
              }
            }
          }
          catch { }
        }
      }
      catch (OperationCanceledException) { }
      catch (Exception ex)
      {
        _ = _log.Db($"Chat stream read error: {ex.Message}", null, "AI", true);
      }
      var result = fullText.ToString();
      return string.IsNullOrWhiteSpace(result) ? null : result;
    }
    public async Task<string> SendVisionToAI(string prompt, int imageFileId, string? url = null, string? model = null)
    {
      var baseUrl = url ?? LocalAiBaseUrl;
      var aiModel = model ?? LocalAiModel;
      var imageBase64 = await LoadImageAsBase64(imageFileId);
      if (imageBase64 == null)
        return "Failed to load image.";
      var payload = new
      {
        model = aiModel,
        messages = new[]
        {
          new
          {
            role = "user",
            content = new object[]
            {
              new { type = "text", text = prompt },
              new { type = "image_url", image_url = new { url = imageBase64 } }
            }
          }
        },
        stream = false
      };
      var json = JsonSerializer.Serialize(payload, new JsonSerializerOptions
      {
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
      });
      using var req = new HttpRequestMessage(HttpMethod.Post, $"{baseUrl}/chat/completions")
      {
        Content = new StringContent(json, Encoding.UTF8, "application/json")
      };
      using var resp = await _httpClient.SendAsync(req);
      var body = await resp.Content.ReadAsStringAsync();
      if (!resp.IsSuccessStatusCode)
      {
        _ = _log.Db($"AI vision error {(int)resp.StatusCode}: {body}", null, "AI", true);
        return "Analysis service unavailable.";
      }
      var parsed = JsonSerializer.Deserialize<JsonElement>(body);
      if (parsed.TryGetProperty("choices", out var choices) && choices.GetArrayLength() > 0)
        return choices[0].GetProperty("message").GetProperty("content").GetString() ?? "";
      return body;
    }
    /// <summary>
    /// Streams vision AI tokens via SSE. Accepts a callback invoked per token chunk and a CancellationToken.
    /// Returns the full accumulated response text when complete, or null on failure.
    /// </summary>
    public async Task<string?> StreamVisionToAI(string prompt, int imageFileId, Func<string, CancellationToken, Task> onToken, CancellationToken ct, string? url = null, string? model = null)
    {
      var baseUrl = url ?? LocalAiBaseUrl;
      var aiModel = model ?? LocalAiModel;
      var imageBase64 = await LoadImageAsBase64(imageFileId);
      if (imageBase64 == null)
        return null;
      var payload = new
      {
        model = aiModel,
        messages = new[]
        {
          new
          {
            role = "user",
            content = new object[]
            {
              new { type = "text", text = prompt },
              new { type = "image_url", image_url = new { url = imageBase64 } }
            }
          }
        },
        stream = true
      };
      var json = JsonSerializer.Serialize(payload, new JsonSerializerOptions
      {
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
      });
      var httpReq = new HttpRequestMessage(HttpMethod.Post, $"{baseUrl}/chat/completions")
      {
        Content = new StringContent(json, Encoding.UTF8, "application/json")
      };
      using var resp = await _httpClient.SendAsync(httpReq, HttpCompletionOption.ResponseHeadersRead, ct);
      httpReq.Dispose();
      if (!resp.IsSuccessStatusCode)
      {
        var errBody = await resp.Content.ReadAsStringAsync();
        _ = _log.Db($"StreamVisionToAI error {(int)resp.StatusCode}: {errBody}", null, "AI", true);
        return null;
      }
      var fullText = new StringBuilder();
      try
      {
        using var stream = await resp.Content.ReadAsStreamAsync();
        using var reader = new StreamReader(stream);
        while (!ct.IsCancellationRequested)
        {
          var line = await reader.ReadLineAsync();
          if (line is null) break;
          if (string.IsNullOrEmpty(line)) continue;
          if (!line.StartsWith("data: ")) continue;
          var data = line.Substring(6);
          if (data == "[DONE]") break;
          try
          {
            var chunk = JsonSerializer.Deserialize<JsonElement>(data);
            if (chunk.TryGetProperty("choices", out var choices) && choices.GetArrayLength() > 0)
            {
              var delta = choices[0].GetProperty("delta");
              if (delta.TryGetProperty("content", out var content))
              {
                var token = content.GetString() ?? "";
                fullText.Append(token);
                await onToken(token, ct);
              }
            }
          }
          catch { }
        }
      }
      catch (OperationCanceledException) { }
      catch (Exception ex)
      {
        _ = _log.Db($"StreamVisionToAI read error: {ex.Message}", null, "AI", true);
      }
      var result = fullText.ToString();
      return string.IsNullOrWhiteSpace(result) ? null : result;
    }
    private async Task<string?> LoadImageAsBase64(int fileId)
    {
      try
      {
        string? fileName = null;
        string? folderPath = null;
        using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
        {
          await conn.OpenAsync();
          using var cmd = new MySqlCommand("SELECT file_name, folder_path FROM maxhanna.file_uploads WHERE id = @FileId", conn);
          cmd.Parameters.AddWithValue("@FileId", fileId);
          using var rdr = await cmd.ExecuteReaderAsync();
          if (await rdr.ReadAsync())
          {
            fileName = rdr.GetString("file_name");
            folderPath = rdr.GetString("folder_path");
          }
        }
        if (fileName == null || folderPath == null) return null;
        var fullPath = Path.Combine(folderPath, fileName);
        if (!System.IO.File.Exists(fullPath)) return null;
        var ext = Path.GetExtension(fileName).ToLower().TrimStart('.');
        var mimeType = ext switch
        {
          "jpg" or "jpeg" => "image/jpeg",
          "png" => "image/png",
          "gif" => "image/gif",
          "webp" => "image/webp",
          "bmp" => "image/bmp",
          _ => "image/jpeg"
        };
        var bytes = await System.IO.File.ReadAllBytesAsync(fullPath);
        return $"data:{mimeType};base64,{Convert.ToBase64String(bytes)}";
      }
      catch (Exception ex)
      {
        _ = _log.Db($"Error loading image for AI: {ex.Message}", null, "AI", true);
        return null;
      }
    }
  }
}
public class RecipeExtractionRequest
{
  public int UserId { get; set; }
  public string Content { get; set; } = string.Empty;
  public bool SkipSave { get; set; }
}
public class RecipeExtractionResult
{
  public bool IsRecipe { get; set; }
  public string Name { get; set; } = string.Empty;
  public string Description { get; set; } = string.Empty;
  public List<string> Ingredients { get; set; } = new();
  public List<string> Instructions { get; set; } = new();
  public List<string> Tags { get; set; } = new();
}
public class ClassifyMessageRequest
{
  public string Message { get; set; } = string.Empty;
  public bool HasImage { get; set; }
  public bool HasAttachedImage { get; set; }
  public bool HasVideo { get; set; }
  public bool HasGeneratedVideo { get; set; }
  public string? LastVideoPrompt { get; set; }
  public bool HasModel3d { get; set; }
  public bool HasSong { get; set; }
  public bool HasSound { get; set; }
  public int UserId { get; set; }
}
public class CancelGenerationRequest
{
  /// <summary>The ProgressId the generation request carried.</summary>
  public string? ProgressId { get; set; }
}
public class GenerateVideoRequest
{
  public int UserId { get; set; }
  public required string Message { get; set; }
  /// <summary>A client-made id for live ComfyUI step progress, when polling.</summary>
  public string? ProgressId { get; set; }
  /// <summary>Length in seconds, held to 1..8; empty keeps 5 seconds.</summary>
  public int? Seconds { get; set; }
  /// <summary>Frame width in pixels, rounded to 16 and held to 256..1280; empty keeps 832.</summary>
  public int? Width { get; set; }
  /// <summary>Frame height in pixels, rounded to 16 and held to 256..1280; empty keeps 480.</summary>
  public int? Height { get; set; }
  /// <summary>A reference video as a data URL or bare base64, for video-to-video (motion guide).</summary>
  public string? InitVideo { get; set; }
  /// <summary>A reference picture as a data URL or bare base64: first frame, or new subject with a video.</summary>
  public string? InitImage { get; set; }
  /// <summary>What the video must not show.</summary>
  public string? NegativePrompt { get; set; }
  /// <summary>A fixed seed, so the same request can be made twice; 0 or empty is random.</summary>
  public long? Seed { get; set; }
  /// <summary>Prompt guidance (CFG); empty keeps the graph default.</summary>
  public double? Guidance { get; set; }
  /// <summary>Sampler steps; empty keeps the quality mode default.</summary>
  public int? Steps { get; set; }
  /// <summary>fast (default) or quality: how many steps each part uses.</summary>
  public string? Quality { get; set; }
  /// <summary>Edit strength for video-to-video: 1 changes all, lower keeps more of the guide.</summary>
  public double? Denoise { get; set; }
  /// <summary>Optional sound prompt: ambience or effects added to the MP4 with ffmpeg.</summary>
  public string? Sound { get; set; }
  /// <summary>Optional swap mask PNG (white marks the area to replace) with a video and a picture.</summary>
  public string? Mask { get; set; }
  /// <summary>True to rewrite the prompt with the text model first; default sends it as typed.</summary>
  public bool? Enhance { get; set; }
}
public class Generate3DRequest
{
  public int UserId { get; set; }
  public required string Message { get; set; }
  /// <summary>A reference picture as a data URL or bare base64, for picture-to-3D.</summary>
  public string? InitImage { get; set; }
  /// <summary>The URL of an earlier generated 3D model, for 3D-to-3D editing.</summary>
  public string? InitModelUrl { get; set; }
  /// <summary>A client-made id for live ComfyUI step progress, when polling.</summary>
  public string? ProgressId { get; set; }
}
public class GenerateSongRequest
{
  public int UserId { get; set; }
  public required string Message { get; set; }
  /// <summary>A client-made id for live ComfyUI step progress, when polling.</summary>
  public string? ProgressId { get; set; }
  /// <summary>Length in seconds; a song holds 10..240 and a sound effect 5..47.</summary>
  public int? Seconds { get; set; }
}
public class GenerateImageRequest
{
  public int UserId { get; set; }
  public required string Message { get; set; }
  /// <summary>A base picture as a data URL or bare base64, for image-to-image.</summary>
  public string? InitImage { get; set; }
  /// <summary>The URL of an earlier generated 3D model, for model3d-to-picture.</summary>
  public string? InitModelUrl { get; set; }
  /// <summary>A client-made id for live ComfyUI step progress, when polling.</summary>
  public string? ProgressId { get; set; }
  /// <summary>Picture width in pixels, rounded to 64 and held to 256..1536.</summary>
  public int? Width { get; set; }
  public int? Height { get; set; }
  /// <summary>Sampler steps; empty keeps the graph's own count.</summary>
  public int? Steps { get; set; }
  /// <summary>How hard the sampler follows the prompt; empty keeps 1.0.</summary>
  public double? Cfg { get; set; }
  /// <summary>Kontext guidance, for picture-to-picture only; empty keeps 2.5.</summary>
  public double? Guidance { get; set; }
  /// <summary>Picture-to-picture strength: 1 repaints all, 0.05 keeps the base.</summary>
  public double? Denoise { get; set; }
  /// <summary>A fixed seed, so the same request can be drawn twice; 0 is random.</summary>
  public long? Seed { get; set; }
  /// <summary>What the picture must not show.</summary>
  public string? NegativePrompt { get; set; }
  /// <summary>False sends the prompt as typed, with no rewriting pass.</summary>
  public bool? Enhance { get; set; }
}
public class AiRequest
{
  public required int UserId { get; set; }
  public required string Message { get; set; }
  public int? FileId { get; set; }
  public required bool SkipSave { get; set; }
  public required int MaxCount { get; set; }
  /// <summary>Optional sampling settings from Host AI's advanced text options.</summary>
  public string? Model { get; set; }
  public double? Temperature { get; set; }
  public double? TopP { get; set; }
  public double? MaxTokens { get; set; }
  public int? Seed { get; set; }
}
public class QuickChatRequest
{
  public int UserId { get; set; }
  public string? Message { get; set; }
}
public class NpcChatRequest
{
  public int UserId { get; set; }
  public string? Npc { get; set; }
  public string? Slug { get; set; }
  public string? Area { get; set; }
  public int Act { get; set; } = 1;
  public string? Difficulty { get; set; }
  public string? PlayerName { get; set; }
  public string? PlayerClass { get; set; }
  public int PlayerLevel { get; set; } = 1;
  public int PlayerHealthPercent { get; set; } = 100;
  public List<string>? CompletedQuests { get; set; }
  public List<string>? OpenQuests { get; set; }
  public string? Message { get; set; }
}
public class HostAiFeedbackRequest
{
  public int UserId { get; set; }
  public string? Rating { get; set; }
  public string? Comment { get; set; }
  public string? Message { get; set; }
  public string? ConversationId { get; set; }
}
public class HostAiChatMessageDto
{
  public string Role { get; set; } = "user";
  public string Kind { get; set; } = "text";
  public string Content { get; set; } = string.Empty;
  public int? DurationMs { get; set; }
  public long CreatedAt { get; set; }
}
public class HostAiChatDto
{
  public string Id { get; set; } = string.Empty;
  public string Title { get; set; } = "New chat";
  public long CreatedAt { get; set; }
  public long UpdatedAt { get; set; }
  public List<HostAiChatMessageDto> Messages { get; set; } = new();
  public List<string> Memory { get; set; } = new();
  public JsonElement? Chat { get; set; }
}
public class HostAiChatSyncRequest
{
  public int UserId { get; set; }
  public List<HostAiChatDto> Chats { get; set; } = new();
}
public class AnalyzeWalletRequest
{
  public required int UserId { get; set; }
  public required string WalletAddress { get; set; }
  public string? Currency { get; set; } // e.g., btc, usdc
  public int MaxCount { get; set; } = 600;
  public bool SkipSave { get; set; } = false;
}
public class AnalyzeCoinRequest
{
  public required int UserId { get; set; }
  public required string Coin { get; set; }
  public int MaxCount { get; set; } = 600;
  public bool SkipSave { get; set; } = false;
}
public class MarketSentimentRequest
{
  public DateTime? Start { get; set; }
  public DateTime? End { get; set; }
}