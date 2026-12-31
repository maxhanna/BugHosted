using maxhanna.Server.Controllers;
using Xunit;

public class AiPromptTests
{
  [Fact]
  public void AcceptsCorrectedCreatureNameInVideoPrompt()
  {
    var missing = AiController.MissingRequestWords(
      "Magicarp evolving for a weird funny reason",
      "A red-orange Magikarp with yellow fins evolves in a bright flash with a weird funny reason, slow push in.");
    Assert.Empty(missing);
  }

  [Fact]
  public void RejectsPromptThatSwapsSubjectForPersonInRoom()
  {
    var missing = AiController.MissingRequestWords(
      "Magicarp evolving for a weird funny reason",
      "A person sits in a living room and smiles at the camera.");
    Assert.Contains("magicarp", missing);
    Assert.Contains("evolving", missing);
    Assert.False(AiController.KeepsRequestWords(
      "Magicarp evolving for a weird funny reason",
      "A person sits in a living room and smiles at the camera."));
  }

  [Fact]
  public void RemovesHashtagMarkersFromTopicNames()
  {
    Assert.Equal("Meme", AiController.NormalizeTopicName("#Meme"));
    Assert.Equal("Meme", AiController.NormalizeTopicName("##Meme"));
    Assert.Equal("Meme", AiController.NormalizeTopicName("# Meme"));
    Assert.Equal("Meme", AiController.NormalizeTopicName("- #Meme"));
    Assert.Equal("Meme", AiController.NormalizeTopicName("  '#Meme'  "));
    Assert.Equal("Funny Cat", AiController.NormalizeTopicName("#Funny #Cat"));
    Assert.Equal("Funny Cat", AiController.NormalizeTopicName("Funny #Cat"));
    Assert.Equal("C#", AiController.NormalizeTopicName("C#"));
    Assert.Equal("Meme", AiController.NormalizeTopicName("Meme."));
    Assert.Equal(string.Empty, AiController.NormalizeTopicName("###"));
    Assert.Equal(string.Empty, AiController.NormalizeTopicName("   "));
  }

  [Fact]
  public void RejectsRewriteThatDropsAClause()
  {
    Assert.True(AiController.KeepsRequestClauses(
      "a dragon flying over a castle, with rain falling and no text",
      "A green dragon flying over a stone castle while rain falls, no text."));
    Assert.False(AiController.KeepsRequestClauses(
      "a dragon flying over a castle, with rain falling",
      "A green dragon flies over a stone castle."));
  }

  [Fact]
  public void AcceptsVerbTenseChangeButNotMissingSubject()
  {
    Assert.True(AiController.KeepsRequestWords(
      "Magicarp evolving fast",
      "A Magikarp evolves fast in a bright flash."));
    Assert.False(AiController.KeepsRequestWords(
      "Magicarp evolving fast",
      "A bright flash and sparkles fill the frame."));
  }
}
