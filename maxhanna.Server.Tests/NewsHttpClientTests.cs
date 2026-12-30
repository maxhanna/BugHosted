using maxhanna.Server.Helpers;
using Xunit;

namespace maxhanna.Server.Tests;

public sealed class NewsHttpClientTests
{
  [Fact]
  public void ParsesNewsDataResultsIntoArticles()
  {
    const string json = """
    {
      "status": "success",
      "totalResults": 2,
      "results": [
        {
          "article_id": "abc123",
          "title": "Markets rise today",
          "link": "https://example.com/markets",
          "description": "Stocks moved higher.",
          "content": "Full story text.",
          "pubDate": "2026-12-30 08:15:00",
          "image_url": "https://example.com/markets.jpg",
          "creator": ["Jane Doe", "John Roe"],
          "source_id": "example",
          "source_name": "Example News"
        },
        {
          "title": "Free spins at online casino",
          "link": "https://spam.example/free-spins",
          "description": "Casino offer"
        }
      ]
    }
    """;

    var result = NewsHttpClient.ParseNewsDataResponse(json);

    Assert.NotNull(result);
    Assert.Equal("ok", result!.Status);
    Assert.Equal(1, result.TotalResults);
    var article = Assert.Single(result.Articles!);
    Assert.Equal("Markets rise today", article.Title);
    Assert.Equal("https://example.com/markets", article.Url);
    Assert.Equal("Stocks moved higher.", article.Description);
    Assert.Equal("Full story text.", article.Content);
    Assert.Equal("https://example.com/markets.jpg", article.UrlToImage);
    Assert.Equal("Jane Doe, John Roe", article.Author);
    Assert.Equal("example", article.Source?.Id);
    Assert.Equal("Example News", article.Source?.Name);
    Assert.Equal(new DateTime(2026, 12, 30, 8, 15, 0, DateTimeKind.Utc), article.PublishedAt);
  }

  [Fact]
  public void ParsesNewsDataV2AndReplacesPlanNoticeWithDescription()
  {
    const string json = """
    {
      "status": "success",
      "total_results": 1,
      "results": [
        {
          "id": "abc123",
          "title": "Markets rise today",
          "url": "https://example.com/markets",
          "meta_description": "Stocks moved higher.",
          "content": "ONLY AVAILABLE IN PAID PLANS.",
          "published_at": "2026-12-30T08:15:00Z",
          "creator": ["Jane Doe"],
          "media": { "image_url": "https://example.com/markets.jpg" },
          "source": { "name": "Example News", "url": "https://example.com" },
          "ai": { "summary": "ONLY AVAILABLE IN PAID PLANS." }
        }
      ]
    }
    """;

    var result = NewsHttpClient.ParseNewsDataResponse(json);

    Assert.NotNull(result);
    var article = Assert.Single(result!.Articles!);
    Assert.Equal("Markets rise today", article.Title);
    Assert.Equal("https://example.com/markets", article.Url);
    Assert.Equal("Stocks moved higher.", article.Description);
    Assert.Equal("Stocks moved higher.", article.Content);
    Assert.Equal("https://example.com/markets.jpg", article.UrlToImage);
    Assert.Equal("Example News", article.Source?.Name);
    Assert.Equal(new DateTime(2026, 12, 30, 8, 15, 0, DateTimeKind.Utc), article.PublishedAt);
  }

  [Fact]
  public void NewsDataErrorMessageReturnsNull()
  {
    const string json = """
    {
      "status": "error",
      "results": { "message": "Your API key is invalid.", "code": "Unauthorized" }
    }
    """;

    Assert.Null(NewsHttpClient.ParseNewsDataResponse(json));
  }

  [Fact]
  public void NewsDataMissingResultsReturnsNull()
  {
    Assert.Null(NewsHttpClient.ParseNewsDataResponse("{\"status\":\"success\"}"));
  }
}
