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
}
