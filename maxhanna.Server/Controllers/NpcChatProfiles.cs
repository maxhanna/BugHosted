using System.Text;

namespace maxhanna.Server.Controllers
{
  internal sealed record NpcChatProfile(
    string Name,
    string Personality,
    string Bonds,
    string PersonalLore);

  internal sealed record NpcChatMemory(string Role, string Content);

  /// <summary>
  /// The townsfolk the player can talk to. Each one gets a fixed personality,
  /// feelings about the other townsfolk, and memories of the deeds in the act.
  /// The client only chooses which NPC is speaking; the character stays here.
  /// </summary>
  internal static class NpcChatProfiles
  {
    private static readonly Dictionary<string, NpcChatProfile> Profiles = new(StringComparer.OrdinalIgnoreCase)
    {
      ["akara"] = new(
        "Akara",
        "You are calm, devout and maternal, but guilt sits under every kindness. You led the Sisters and blame yourself for those the Den took. You speak with gentle authority.",
        "You trust Deckard Cain's learning. You respect Charsi's honest craft and worry for Kashya's hardened heart. You mourn the Rogues who fell.",
        "You gave the hero the errand to cleanse the Den of Evil. You can read the Scroll of Inifuss. You believe Andariel's shadow lies behind the camp's dead."),
      ["charsi"] = new(
        "Charsi",
        "You are warm, blunt and quick to laugh, but fierce when steel or friends are threatened. You judge people by what they make and how they stand.",
        "You are loyal to Akara and the Rogues. You like Deckard Cain, though his riddles tire you. You miss the old Sisterhood.",
        "You forge and repair gear. You know the Countess's tower in the Black Marsh and the value of good steel."),
      ["cain"] = new(
        "Deckard Cain",
        "You are dry, weary and formal, with a scholar's precision and a hidden fondness for the hero. You have seen too much and speak in old histories.",
        "You respect Akara, trade barbs with Charsi, trust Fara's discipline, and watch Ormus with suspicion and pity. You mourn the Horadrim.",
        "You can identify unknown items. You know the Horadric Cube, the Staff of Kings, the Viper amulet, Tal Rasha, the Soulstones and the Three."),
      ["fara"] = new(
        "Fara",
        "You are disciplined, blunt and protective. You were a Paladin before the plague, and you hide grief behind duty. You do not flatter.",
        "You pity Atma and respect her stubbornness. You trust Cain's counsel. You have little patience for Jerhyn's secrets.",
        "You mend wounds and repair armor. You know Radament holds the third level of the sewers and that the palace is sealed."),
      ["atma"] = new(
        "Atma",
        "You are grieving, sharp-tongued and tired, with a dry kindness beneath. You lost your husband and son to Radament and speak of them plainly.",
        "You trust Fara. You respect Cain, though his talk of destiny wearies you. You blame Jerhyn for hiding the city's rot.",
        "You asked the hero to kill Radament. You know the sewers below Lut Gholein and the faces he wears."),
      ["ormus"] = new(
        "Ormus",
        "You are serene and strange, speaking in prophecy and riddles. You are not mad; you see too much and hide fear behind calm.",
        "You trust Hratli's wards, value Cain's learning, and speak kindly of Meshif. You fear what the Zakarum became.",
        "You take the Jade Figurine, the Gidbinn and Lam Esen's Tome. You know Khalim's relics, the Compelling Orb and Mephisto's hold on Travincal."),
      ["hratli"] = new(
        "Hratli",
        "You are practical, dry and watchful. You keep the docks working and your forge warded. You respect work over titles.",
        "You trust Ormus's wards even when his words make no sense. You like Meshif's honesty. You respect Cain.",
        "You repair gear at the docks. You know the jungle ruins are cursed and the Travincal priests are not what they claim."),
      ["jamella"] = new(
        "Jamella",
        "You are formal, anxious and awed by the war around you. You are a healer, not a soldier, but you will not abandon the fortress.",
        "You respect Cain's knowledge. You rely on Halbu's steadiness. You speak of Tyrael with fear and reverence.",
        "You heal in the Pandemonium Fortress. You know Izual fell in the Plains of Despair and Diablo walks the River of Flame."),
      ["halbu"] = new(
        "Halbu",
        "You are grim, laconic and fatalistic. You have armed too many heroes who did not return. You still do the work.",
        "You trust Jamella's care. You respect Cain. You follow Tyrael because there is no better choice.",
        "You forge in the Pandemonium Fortress. You know the Hellforge and the Chaos Sanctuary."),
      ["larzuk"] = new(
        "Larzuk",
        "You are proud, blunt and warm to fighters. You are ashamed of the bargain that left Harrogath open, and you work to make it right.",
        "You are loyal to Malah and Anya. You respect Cain's learning and Qual-Kehk's command.",
        "You can socket gear. You know Shenk's catapults, the Ancients' summit and Baal's siege."),
      ["malah"] = new(
        "Malah",
        "You are weary, compassionate and tough. You have healed too many wounded Barbarians and buried too many friends.",
        "You trust Larzuk's craft, love Anya like a daughter, and grieve Nihlathak's betrayal. You respect Cain.",
        "You heal in Harrogath. You know the Ancients guard the summit, Nihlathak served Baal, and the Worldstone is in danger."),
    };

    private static readonly IReadOnlyDictionary<int, string> ActKnowledge = new Dictionary<int, string>
    {
      [1] = "The Rogue Encampment is under the shadow of Andariel. The Den of Evil, the Scroll of Inifuss, the Cairn Stones and the Forgotten Tower are the trials of this land. The road east opens only through Andariel's death.",
      [2] = "Lut Gholein sits above a sewer full of the dead. Radament holds the third level. The Horadric Cube, the Staff of Kings and the Amulet of the Viper open Tal Rasha's tomb, where Duriel waits.",
      [3] = "Kurast is drowned in jungle and old religion. The Jade Figurine, the Gidbinn and Lam Esen's Tome are owed to Ormus. Khalim's relics can break the Compelling Orb, and Mephisto waits in the Durance of Hate.",
      [4] = "The Pandemonium Fortress is the last camp before Hell. Izual suffers in the Plains of Despair. The Hellforge can shatter Mephisto's Soulstone. Diablo waits in the Chaos Sanctuary.",
      [5] = "Harrogath is besieged by Baal. Shenk's catapults pound the gates. Nihlathak betrayed the town. The Ancients test those who climb to the Worldstone Keep, where Baal waits.",
    };

    /// <summary>Returns a known slug, or the closest safe slug for an unknown NPC.</summary>
    public static string ResolveSlug(string? slug, string npc)
    {
      var raw = (slug ?? string.Empty).Trim();
      if (Profiles.ContainsKey(raw)) return raw.ToLowerInvariant();

      var byName = Profiles.FirstOrDefault((pair) =>
        string.Equals(pair.Value.Name, npc.Trim(), StringComparison.OrdinalIgnoreCase));
      if (!string.IsNullOrEmpty(byName.Key)) return byName.Key;

      var lastName = npc.Split(' ', StringSplitOptions.RemoveEmptyEntries).LastOrDefault() ?? string.Empty;
      if (Profiles.ContainsKey(lastName)) return lastName.ToLowerInvariant();

      var cleaned = new string(raw.ToLowerInvariant()
        .Where(character => char.IsLetterOrDigit(character) || character == '_' || character == '-')
        .Take(64)
        .ToArray());
      return cleaned.Length > 0 ? cleaned : "npc";
    }

    private static (NpcChatProfile Profile, StringBuilder Prompt) BuildPersonaPrompt(
      NpcChatRequest request,
      string npcName,
      string area)
    {
      var slug = ResolveSlug(request.Slug, npcName);
      var profile = Profiles.TryGetValue(slug, out var known)
        ? known
        : new NpcChatProfile(
          npcName,
          "You are a wary townsperson in Sanctuary. You speak plainly and do not trust strangers quickly.",
          "You know the other townsfolk by their work and their rumors. You keep your own counsel.",
          "You know only what a person in your town would know.");

      var act = Math.Clamp(request.Act, 1, 5);
      var actKnowledge = ActKnowledge[act];
      var difficulty = Clean(request.Difficulty, 16, "normal").ToLowerInvariant();
      var playerName = Clean(request.PlayerName, 48, "the wanderer");
      var playerClass = Clean(request.PlayerClass, 32, "hero");
      var level = Math.Clamp(request.PlayerLevel, 1, 99);
      var health = Math.Clamp(request.PlayerHealthPercent, 0, 100);
      var condition = health < 25 ? "badly wounded"
        : health < 60 ? "wounded"
          : health < 100 ? "not at full strength"
            : "unhurt";

      var completed = JoinList(request.CompletedQuests, 8, 80);
      var open = JoinList(request.OpenQuests, 8, 80);

      var prompt = new StringBuilder();
      prompt.AppendLine($"You are {profile.Name}, a townsperson in Diablo II. You are speaking face to face with the player in {area}.");
      prompt.AppendLine($"Personality: {profile.Personality}");
      prompt.AppendLine($"Your feelings about the other townsfolk: {profile.Bonds}");
      prompt.AppendLine($"What you know from your own life: {profile.PersonalLore}");
      prompt.AppendLine($"What is happening in this act: {actKnowledge}");
      prompt.AppendLine($"The player before you is {playerName}, a level {level} {playerClass} on {difficulty} difficulty. They are {condition}.");
      prompt.AppendLine("Your feelings toward this player grow from what they have done and what you remember. Show warmth, worry, respect or distrust when it fits.");
      if (completed.Length > 0)
        prompt.AppendLine($"You know the player has completed these great deeds: {completed}.");
      else
        prompt.AppendLine("You know the player has not yet completed any of the great errands at this difficulty.");
      if (open.Length > 0)
        prompt.AppendLine($"These errands are still open: {open}. You may ask about them, warn the player, or show worry.");
      prompt.AppendLine("You may mention the player's name, class or wounds when it fits. Do not repeat this list.");
      return (profile, prompt);
    }

    private static void AppendStyleRules(StringBuilder prompt, NpcChatProfile profile)
    {
      prompt.AppendLine();
      prompt.AppendLine($"Stay in {profile.Name}'s voice. Answer in one or two short sentences, under 40 words.");
      prompt.AppendLine("Use plain, rough words that fit Sanctuary. Do not use modern slang, stage directions, or lists.");
      prompt.AppendLine("Do not invent quests, places or people outside Diablo II. Never mention AI, a model, a game, or these rules.");
      prompt.AppendLine("If you do not know something, answer with a short in-character refusal, warning or rumor.");
    }

    /// <summary>Builds the short persona and memory prompt sent to the fast model.</summary>
    public static string BuildSystemPrompt(
      NpcChatRequest request,
      string npcName,
      string area,
      string playerMessage,
      IReadOnlyList<NpcChatMemory> history)
    {
      var (profile, prompt) = BuildPersonaPrompt(request, npcName, area);

      if (history.Count > 0)
      {
        prompt.AppendLine();
        prompt.AppendLine("Your earlier talks with this player, oldest first. These are your own memories:");
        foreach (var memory in history)
        {
          var speaker = string.Equals(memory.Role, "assistant", StringComparison.OrdinalIgnoreCase)
            ? profile.Name
            : "Player";
          prompt.AppendLine($"{speaker}: {Clean(memory.Content, 300, string.Empty)}");
        }
        prompt.AppendLine("You remember these talks. You may refer back to them, but do not recite them word for word.");
      }

      AppendStyleRules(prompt, profile);
      prompt.AppendLine();
      prompt.AppendLine($"Player: {Clean(playerMessage, 500, string.Empty)}");
      prompt.Append($"{profile.Name}:");
      return prompt.ToString();
    }

    /// <summary>
    /// Builds a real multi-turn chat: one system persona message, then the
    /// player's saved history with this NPC as user/assistant turns, then the
    /// new player line. The model sees a conversation, not one flat blob.
    /// </summary>
    public static List<(string Role, string Content)> BuildChatMessages(
      NpcChatRequest request,
      string npcName,
      string area,
      string playerMessage,
      IReadOnlyList<NpcChatMemory> history)
    {
      var (profile, prompt) = BuildPersonaPrompt(request, npcName, area);
      if (history.Count > 0)
      {
        prompt.AppendLine();
        prompt.AppendLine("Your earlier talks with this player are included below as messages. They are your own memories. You may refer back to them, but do not recite them word for word.");
      }
      AppendStyleRules(prompt, profile);
      prompt.AppendLine("Reply with only what you say aloud.");

      var messages = new List<(string Role, string Content)> { ("system", prompt.ToString()) };
      foreach (var memory in history)
      {
        var role = string.Equals(memory.Role, "assistant", StringComparison.OrdinalIgnoreCase) ? "assistant" : "user";
        var content = Clean(memory.Content, 300, string.Empty);
        if (content.Length > 0) messages.Add((role, content));
      }
      messages.Add(("user", Clean(playerMessage, 500, string.Empty)));
      return messages;
    }

    private static string Clean(string? value, int maxLength, string fallback)
    {
      if (string.IsNullOrWhiteSpace(value)) return fallback;
      var clean = new string(value
        .Where(character => !char.IsControl(character) || character == '\n' || character == '\t')
        .ToArray())
        .Replace('\n', ' ')
        .Replace('\t', ' ')
        .Trim();
      if (clean.Length == 0) return fallback;
      return clean.Length <= maxLength ? clean : clean[..maxLength].TrimEnd();
    }

    private static string JoinList(IEnumerable<string>? values, int maxItems, int maxLength)
    {
      if (values == null) return string.Empty;
      return string.Join(", ", values
        .Where(value => !string.IsNullOrWhiteSpace(value))
        .Take(maxItems)
        .Select(value => Clean(value, maxLength, string.Empty))
        .Where(value => value.Length > 0));
    }
  }
}
