using System.Globalization;
using System.Reflection;
using maxhanna.Server.Services;
using Xunit;

namespace maxhanna.Server.Tests;

public sealed class RomEnrichmentServiceTests
{
  private static readonly MethodInfo CleanTitleMethod = typeof(RomEnrichmentService)
    .GetMethod("CleanTitle", BindingFlags.NonPublic | BindingFlags.Static)!;
  private static readonly MethodInfo IsLikelyTagMethod = typeof(RomEnrichmentService)
    .GetMethod("IsLikelyTag", BindingFlags.NonPublic | BindingFlags.Static)!;

  private static string CleanTitle(string fileName) =>
    (string)CleanTitleMethod.Invoke(null, new object[] { fileName })!;

  private static bool IsLikelyTag(string token) =>
    (bool)IsLikelyTagMethod.Invoke(null, new object[] { token })!;

  [Theory]
  [InlineData("Game (USA, CANADA).zip")]
  [InlineData("Game (JAPAN, ASIA).zip")]
  [InlineData("Game (Europe) (En,Fr,De,Es,It).zip")]
  [InlineData("Game (USA) (Track 1).zip")]
  [InlineData("Game (United States, Canada).zip")]
  [InlineData("Game (Japan, Korea, Asia).zip")]
  [InlineData("Game (En, Fr, De, Es, It).zip")]
  [InlineData("Game (Australia).zip")]
  [InlineData("Game (Brazil).zip")]
  [InlineData("Game (United Kingdom).zip")]
  public void StripsCountryAndLanguageTags(string fileName)
  {
    Assert.Equal("Game", CleanTitle(fileName));
  }

  [Fact]
  public void EveryKnownCountryAndRegionNameIsTreatedAsATag()
  {
    foreach (var culture in CultureInfo.GetCultures(CultureTypes.SpecificCultures))
    {
      RegionInfo region;
      try { region = new RegionInfo(culture.Name); }
      catch { continue; }
      foreach (var name in new[]
      {
        region.EnglishName,
        region.TwoLetterISORegionName,
        region.ThreeLetterISORegionName,
      })
      {
        if (string.IsNullOrWhiteSpace(name)) continue;
        Assert.True(IsLikelyTag(name), name);
        // A name that itself has commas is not used inside a comma-separated list.
        if (!name.Contains(','))
          Assert.True(IsLikelyTag($"USA, {name}"), $"USA, {name}");
        // Nested parentheses in a region name are not a bracket-tag shape.
        if (!name.Contains('(') && !name.Contains(')'))
          Assert.Equal("Game", CleanTitle($"Game ({name}).zip"));
      }
    }
  }

  [Theory]
  [InlineData("USA, CANADA", true)]
  [InlineData("JAPAN, ASIA", true)]
  [InlineData("En,Fr,De,Es,It", true)]
  [InlineData("Europe", true)]
  [InlineData("Track 1", true)]
  [InlineData("Disc 1", true)]
  [InlineData("Rev A", true)]
  [InlineData("2M", true)]
  [InlineData("1999", true)]
  [InlineData("Sample", false)]
  [InlineData("Deluxe Edition", false)]
  public void RecognisesTagTokens(string token, bool expected)
  {
    Assert.Equal(expected, IsLikelyTag(token));
  }

  [Fact]
  public void KeepsBracketedTitleTextThatIsNotATag()
  {
    Assert.Equal("Game (Sample)", CleanTitle("Game (Sample) (USA).zip"));
  }

  [Theory]
  [InlineData("Bugs Life, A [PAL] (USA, JP)", "A Bugs Life")]
  [InlineData("Bugs Life, A [PAL] (USA, JP).zip", "A Bugs Life")]
  [InlineData("Bug's Life, A (USA)", "A Bugs Life")]
  [InlineData("A Bug's Life (USA)", "A Bugs Life")]
  [InlineData("Legend of Zelda, The - A Link to the Past (USA).sfc", "The Legend of Zelda - A Link to the Past")]
  [InlineData("Legend of Zelda, The (USA).nes", "The Legend of Zelda")]
  [InlineData("Game, A: Subtitle (Europe)", "A Game: Subtitle")]
  [InlineData("Game (Side Story) (USA)", "Game (Side Story)")]
  [InlineData("Resident Evil 2 (USA) (Disc 1)", "Resident Evil 2")]
  [InlineData("Game (USA) (Rev A) (Side A)", "Game")]
  [InlineData("Game (En,Fr,De) [!]", "Game")]
  [InlineData("Game (UE) (Beta)", "Game")]
  [InlineData("Game (Japan) (Proto)", "Game")]
  [InlineData("Game (Alt)", "Game")]
  [InlineData("Game (Kiosk, Demo)", "Game")]
  [InlineData("Game [T-Eng] (USA)", "Game")]
  [InlineData("Game (1.0) (USA)", "Game")]
  [InlineData("Dr. Mario (USA).nes", "Dr Mario")]
  [InlineData("Game (USA).sfc.zip", "Game")]
  [InlineData("Game [PAL] (USA, JP) (Rev 1)", "Game")]
  public void CleansCommonRomFilenameQuirks(string fileName, string expected)
  {
    Assert.Equal(expected, RomEnrichmentService.CleanTitle(fileName));
  }

  [Fact]
  public void ExtractsTagsFromInvertedArticleFileName()
  {
    var tags = RomEnrichmentService.ExtractTags("Bugs Life, A [PAL] (USA, JP).zip");
    Assert.Contains("PAL", tags);
    Assert.Contains("USA, JP", tags);
  }

  [Theory]
  [InlineData("PAL")]
  [InlineData("USA, JP")]
  [InlineData("JP")]
  [InlineData("UE")]
  [InlineData("JUE")]
  [InlineData("Side A")]
  [InlineData("Alt")]
  [InlineData("Kiosk, Demo")]
  [InlineData("Virtual Console")]
  [InlineData("SGB Enhanced")]
  [InlineData("T-Eng")]
  [InlineData("1.0")]
  public void RecognisesExtraRomTagForms(string token)
  {
    Assert.True(IsLikelyTag(token), token);
  }

  [Fact]
  public void MatchesInvertedArticleAndApostropheTitle()
  {
    var cleaned = RomEnrichmentService.CleanTitle("Bugs Life, A [PAL] (USA, JP)");
    var match = RomEnrichmentService.ScoreName("A Bug's Life", cleaned);
    var sequel = RomEnrichmentService.ScoreName("A Bug's Life 2", cleaned);
    var unrelated = RomEnrichmentService.ScoreName("Crash Bandicoot", cleaned);

    Assert.Equal("A Bugs Life", cleaned);
    Assert.True(match >= 1500, $"Expected a strong match score, got {match}.");
    Assert.True(match > sequel, $"Exact title ({match}) should beat sequel ({sequel}).");
    Assert.True(match > unrelated, $"Exact title ({match}) should beat unrelated title ({unrelated}).");
  }

  [Fact]
  public void MatchesDashSeparatedNoIntroNameToIgdbColonTitle()
  {
    const string fileName = "F-Zero - GP Legend (Europe) (En,Fr,De,Es,It).gba";
    var cleaned = CleanTitle(fileName);
    var terms = RomEnrichmentService.BuildSearchTerms(cleaned).ToList();
    var match = RomEnrichmentService.ScoreName("F-Zero: GP Legend", cleaned);
    var wrongGame = RomEnrichmentService.ScoreName("F-Zero: Maximum Velocity", cleaned);

    Assert.Equal("F-Zero - GP Legend", cleaned);
    Assert.Contains("F-Zero: GP Legend", terms);
    Assert.Contains("F-Zero GP Legend", terms);
    Assert.True(match >= 1500, $"Expected a strong match score, got {match}.");
    Assert.True(match > wrongGame, $"Exact title ({match}) should beat another F-Zero game ({wrongGame}).");
  }

  [Fact]
  public void ScoresGbaDashTitleOverAnotherGbaFZeroGame()
  {
    const string fileName = "F-Zero - GP Legend (Europe) (En,Fr,De,Es,It).gba";
    var cleaned = CleanTitle(fileName);
    var kws = new[] { "game boy advance", "gba" };
    var match = Newtonsoft.Json.Linq.JObject.Parse(@"
      { ""name"": ""F-Zero: GP Legend"", ""total_rating_count"": 90,
        ""platforms"": [{ ""name"": ""Game Boy Advance"" }] }");
    var other = Newtonsoft.Json.Linq.JObject.Parse(@"
      { ""name"": ""F-Zero: Maximum Velocity"", ""total_rating_count"": 400,
        ""platforms"": [{ ""name"": ""Game Boy Advance"" }] }");

    var matchScore = RomEnrichmentService.ScoreCandidateImproved(match, cleaned, kws);
    var otherScore = RomEnrichmentService.ScoreCandidateImproved(other, cleaned, kws);

    Assert.True(matchScore > otherScore, $"Exact F-Zero title ({matchScore}) should beat the other GBA game ({otherScore}).");
  }

  [Fact]
  public void BuildsSearchTermsForInvertedArticleTitle()
  {
    var cleaned = RomEnrichmentService.CleanTitle("Bugs Life, A [PAL] (USA, JP)");
    var terms = RomEnrichmentService.BuildSearchTerms(cleaned).ToList();

    Assert.Equal("A Bugs Life", terms[0]);
    Assert.Contains("Bugs Life", terms);
  }

  [Fact]
  public void MatchesAmpersandsRomanNumeralsAndPunctuationVariants()
  {
    Assert.True(RomEnrichmentService.ScoreName("Dungeons & Dragons", "Dungeons and Dragons") >= 1000);
    Assert.True(RomEnrichmentService.ScoreName("Final Fantasy VII", "Final Fantasy 7") >= 1000);
    Assert.True(RomEnrichmentService.ScoreName("Spider-Man", "Spider Man") >= 1000);
    Assert.Contains("Dungeons and Dragons", RomEnrichmentService.BuildSearchTerms("Dungeons & Dragons"));
    Assert.Contains("Dungeons & Dragons", RomEnrichmentService.BuildSearchTerms("Dungeons and Dragons"));
  }

  [Fact]
  public void PopularSequelDoesNotBeatExactTitleMatch()
  {
    var cleaned = RomEnrichmentService.CleanTitle("Bugs Life, A [PAL] (USA, JP)");
    var match = Newtonsoft.Json.Linq.JObject.Parse(@"
      { ""name"": ""A Bug's Life"", ""total_rating_count"": 120,
        ""platforms"": [{ ""name"": ""PlayStation"" }], ""summary"": ""Play as Flik."" }");
    var popularSequel = Newtonsoft.Json.Linq.JObject.Parse(@"
      { ""name"": ""A Bug's Life 2"", ""total_rating_count"": 90000,
        ""platforms"": [{ ""name"": ""PlayStation"" }], ""summary"": ""A sequel."" }");

    var matchScore = RomEnrichmentService.ScoreCandidateImproved(match, cleaned, new[] { "playstation" });
    var sequelScore = RomEnrichmentService.ScoreCandidateImproved(popularSequel, cleaned, new[] { "playstation" });

    Assert.True(matchScore > sequelScore, $"Exact match ({matchScore}) should beat popular sequel ({sequelScore}).");
  }

  [Fact]
  public void ScoresCandidatesAgainstTheStoredNameWhenGivenNameIsMessy()
  {
    var candidate = Newtonsoft.Json.Linq.JObject.Parse(@"{ ""name"": ""A Bug's Life"" }");
    var primary = RomEnrichmentService.CleanTitle("Bug Life A (USA)");
    var secondary = RomEnrichmentService.CleanTitle("Bugs Life, A [PAL] (USA, JP)");

    var primaryOnly = RomEnrichmentService.ScoreCandidateImproved(candidate, primary, null);
    var withSecondary = RomEnrichmentService.ScoreCandidateForTitles(candidate, primary, secondary, null);

    Assert.True(withSecondary > primaryOnly, $"Secondary title should improve score ({withSecondary} vs {primaryOnly}).");
  }
}
