using System.Collections.Concurrent;
using Microsoft.AspNetCore.SignalR;

namespace maxhanna.Server.Hubs
{
  /// <summary>
  /// Relay for Diablo II: Survivors co-op. Every hero standing in the same zone
  /// joins one SignalR group; the hub keeps presence and elects one player per
  /// zone as its host. Monster state is relayed to every hero in the same act.
  ///
  /// The hub holds each zone's monster roster: its host reports what its
  /// simulation sees, and all heroes in the act replay the same reports.
  /// Joining and resyncing returns rosters for every populated zone in the act.
  /// Loot remains scoped to its owning zone.
  ///
  /// Nothing here lets a player damage another player: the only target of the
  /// <see cref="DamageMonster"/> forward is a monster id, and there is no
  /// player-vs-player message at all.
  /// </summary>
  public sealed class D2SurvivorsCoopHub : Hub
  {
    /// <summary>One hero in a zone, as the other players see them.</summary>
    public sealed record CoopPlayerState(
      string ConnectionId,
      string Name,
      string ClassId,
      int Level,
      double X,
      double Y,
      double FacingX,
      double FacingY,
      double HpFraction,
      string Animation,
      long SentAt,
      /// <summary>Worn gear as compact JSON, so others can dress the model.</summary>
      string? Look = null,
      /// <summary>This hero's living servants, so neighbours can draw them.</summary>
      CoopSummonState[]? Summons = null,
      /// <summary>Energy Shield is up, so neighbours draw the mana ball over this hero.</summary>
      bool EnergyShield = false,
      /// <summary>The timed shield this hero is showing (Bone Armor, Cyclone Armor or a cold armour).</summary>
      string? ArmorAura = null,
      /// <summary>Blows the shield has absorbed: a rise makes neighbours flash theirs.</summary>
      int EnergyShieldHits = 0,
      /// <summary>Facing row of the last absorbed blow, clockwise from the hero's right.</summary>
      int EnergyShieldHitDirection = 0,
      /// <summary>
      /// The paladin's Holy Shield is up: neighbours light the same glow on the
      /// shield of that hero's model, on its own timer.
      /// </summary>
      bool HolyShield = false,
      /// <summary>
      /// The area this hero stands in. Presence is shared across an act, so a
      /// hero in town and one on the Blood Moor see each other over the seam,
      /// while the monster roster and loot stay with the area's own zone.
      /// </summary>
      string? Zone = null,
      /// <summary>
      /// Duriel's respawn deadline, in epoch milliseconds, while he is down:
      /// the chamber's own clock has no monster to read, so the hero who felled
      /// him carries it for every hero in the act, including one who walks in
      /// after the fight and should see the bar rather than a second Duriel.
      /// </summary>
      long? DurielDownUntil = null,
      /// <summary>
      /// The Act II quest pieces this hero has finished at the current
      /// difficulty (cube, staff, amulet). The party's host reads them when it
      /// hands quest items out, so a hero who already did the quest is skipped.
      /// </summary>
      string[]? Quests = null,
      /// <summary>
      /// The resistance auras this hero is running, so a partner standing in
      /// the radius adds them to its own hero. Damage stays on the client that
      /// owns the hero, so this only carries the aura's name and rank.
      /// </summary>
      CoopAuraState[]? Auras = null,
      /// <summary>
      /// The shrine gift this hero is under, and the seconds it has left, so
      /// every neighbour floats the same icon over that hero's head.
      /// </summary>
      string? ShrineBuff = null,
      double ShrineBuffRemaining = 0,
      /// <summary>
      /// The shrines this hero has spent, so a partner sees the same stones go
      /// dark and cannot take a gift that is already gone.
      /// </summary>
      CoopShrineUse[]? ShrineUses = null,
      /// <summary>
      /// The moment this hero took the current area's gift, as an epoch time,
      /// and the seconds its floor pool has left. A partner then plays the
      /// same burst of light and the same pool at the stone.
      /// </summary>
      long? ShrineFlareAt = null,
      double ShrinePoolRemaining = 0,
      /// <summary>
      /// Stable identity for this hero across refreshes. A join with the same
      /// key removes older connections of that hero so no copy stays behind.
      /// </summary>
      string? PlayerKey = null);

    /// <summary>One spent shrine: its area's slug and the seconds left on it.</summary>
    public sealed record CoopShrineUse(string Slug, double Remaining);

    /// <summary>One aura a hero runs, with the rank that sets its resistance and radius.</summary>
    public sealed record CoopAuraState(string Skill, int Rank);

    /// <summary>One servant of one hero, at the moment of the report.</summary>
    public sealed record CoopSummonState(
      int Key,
      string Species,
      string? Skill,
      string? Element,
      string? Name,
      double X,
      double Y,
      double Hp,
      double MaxHp,
      double R,
      double FacingX,
      double FacingY,
      string Animation,
      double Attack);

    /// <summary>A cast's missile as a flyable picture, with no damage in it.</summary>
    public sealed record CoopCastShot(
      double X,
      double Y,
      double StartX,
      double StartY,
      double TargetX,
      double TargetY,
      string? MissileId,
      string? Skill,
      string Kind,
      string Color,
      double Speed,
      double Life,
      double Age,
      double Radius,
      double? ArtScale,
      bool SourceOnlyArt,
      bool Cold,
      string? DamageType,
      double? ImpactRadius,
      double? ImpactX,
      double? ImpactY,
      double? ImpactDuration);

    /// <summary>A cast's rock shower as a picture, with no damage in it.</summary>
    public sealed record CoopCastShower(
      string Kind,
      double X,
      double Y,
      double Radius,
      int Count,
      double Duration,
      double Seed,
      double Age = 0);

    /// <summary>One non-missile spell picture, replayed with no damage in it.</summary>
    public sealed record CoopCastEffect(
      string Name,
      string Kind,
      double X,
      double Y,
      double TargetX,
      double TargetY,
      double FacingX,
      double FacingY,
      double Age,
      double Duration,
      string Color,
      double Seed,
      string? MissileId = null,
      bool TargetEnemy = false,
      bool Stationary = false,
      double? FieldRadius = null,
      bool BloodBoil = false,
      double? BloodBoilBodyHeight = null,
      bool CleaveArc = false,
      double? ArcDegrees = null,
      bool EchoingStrike = false,
      int? EchoingCount = null,
      bool MirroredBlades = false,
      int? MirroredCount = null,
      bool FistOfTheHeavensStrike = false,
      bool FistOfTheHeavensBoltImpact = false,
      bool LightningRail = false,
      bool CouncilBlizzshock = false,
      bool CouncilHeal = false,
      bool PoisonNova = false,
      bool DeathSentryBlast = false,
      bool CorpseExplosionBlast = false,
      bool PoisonExplosion = false,
      bool FrostNova = false,
      bool FireEnchantCast = false,
      bool TelekinesisAura = false,
      bool LightningNova = false,
      bool StaticField = false,
      bool BoneFetishDeath = false,
      bool SummonRise = false,
      bool CurseField = false);

    /// <summary>A monster standing in a zone, as the host first placed it.</summary>
    public sealed record CoopMonsterSpawn(
      int Id,
      string Kind,
      string Species,
      string? ChampionType,
      int Level,
      double X,
      double Y,
      double Hp,
      double MaxHp,
      string Name,
      bool Elite,
      string? Zone = null,
      string? SpawnKey = null);

    /// <summary>
    /// The zone's authoritative picture of one monster: where it stands, how
    /// hurt it is, which way it faces and how far into a swing it is.
    /// </summary>
    public sealed record CoopMonsterPose(
      int Id,
      double X,
      double Y,
      double Hp,
      double MaxHp,
      string Animation,
      double FacingX,
      double FacingY,
      /// <summary>Seconds left in the monster's current attack swing.</summary>
      double Attack,
      string? Zone = null);

    /// <summary>An item lying on the zone floor, shared by everyone.</summary>
    public sealed record CoopLootAdd(string ItemId, string ItemJson, double X, double Y);

    /// <summary>
    /// A town portal raised in this act: the hero it belongs to, the field area
    /// below its door and the door's spot in that area's world coordinates. A
    /// portal links a field area to the act's town, so heroes standing in either
    /// place must see it; the hub shares portals per act for that reason.
    /// </summary>
    public sealed record CoopPortalState(
      string Owner,
      string Name,
      int Act,
      int AreaIndex,
      double X,
      double Y);

    /// <summary>
    /// The one Secret Cow Level portal in an act. It belongs to the act, not to
    /// one hero: the first opener sets its expiry, every hero in the act sees
    /// it, and a second opener is told about the one already standing.
    /// </summary>
    public sealed record CoopCowPortalState(
      string Owner,
      string Name,
      int Act,
      int AreaIndex,
      double X,
      double Y,
      double LandingX,
      double LandingY,
      double ExpiresAt);

    /// <summary>
    /// The Act III Dark Wanderer event: the zone it stands in, where it was
    /// spawned and when the hub accepted it. Every hero in the act receives it,
    /// including one whose own character already triggered it before.
    /// </summary>
    public sealed record CoopDarkWandererSpawn(
      string Zone,
      int Act,
      int AreaIndex,
      double X,
      double Y,
      long SpawnedAt);

    public sealed record CoopZoneSnapshot(
      string Zone,
      string HostConnectionId,
      string ConnectionId,
      CoopPlayerState[] Players,
      /// <summary>The monsters in every populated area of the act.</summary>
      CoopMonsterSpawn[] Monsters,
      CoopMonsterPose[] Poses);

    private sealed class ZoneState
    {
      public string? HostConnectionId { get; set; }
      public ConcurrentDictionary<string, CoopPlayerState> Players { get; } = new();
      /// <summary>The roster as first placed: species, rank and level.</summary>
      public ConcurrentDictionary<int, CoopMonsterSpawn> Monsters { get; } = new();
      /// <summary>Each of those monsters' latest authoritative pose.</summary>
      public ConcurrentDictionary<int, CoopMonsterPose> Poses { get; } = new();
    }

    private static readonly ConcurrentDictionary<string, ZoneState> Zones = new();
    private static readonly ConcurrentDictionary<string, string> ConnectionZones = new();
    /// <summary>The portals standing in each act, keyed by their owner's connection.</summary>
    private static readonly ConcurrentDictionary<int, ConcurrentDictionary<string, CoopPortalState>> ActPortals = new();
    /// <summary>The act whose portal channel each connection is listening to.</summary>
    private static readonly ConcurrentDictionary<string, int> ConnectionPortalActs = new();
    /// <summary>The single cow portal per act, and the gate that serialises its opens.</summary>
    private static readonly Dictionary<int, CoopCowPortalState> ActCowPortals = new();
    private static readonly object CowPortalGate = new();
    /// <summary>The latest Dark Wanderer event spawned in each act.</summary>
    private static readonly ConcurrentDictionary<string, CoopDarkWandererSpawn> ActDarkWandererSpawns = new();

    private static string GroupName(string zone) => $"d2_coop:{zone}";
    private static string PortalGroup(int act) => $"d2_coop_portals:{act}";
    private static string ActGroup(string act) => $"d2_coop_act:{act}";
    private static string ZoneAct(string zone) => zone.Split(':', 2)[0];

    /// <summary>A monotonically increasing stamp, so a client can order reports.</summary>
    private static long NowMs() => Environment.TickCount64;
    private static double NowEpochMs() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    public async Task<CoopZoneSnapshot> JoinZone(string zone, CoopPlayerState me)
    {
      var act = ZoneAct(zone);
      var changingAct = ConnectionZones.TryGetValue(Context.ConnectionId, out var previousZone)
        && ZoneAct(previousZone) != act;
      // A hero walking from town onto the moor changes zone inside one act. Do
      // not announce a leave/rejoin to the act: neighbours stay in the same
      // presence group and keep drawing this hero straight through the seam.
      await LeaveZone(announce: changingAct);
      // A refresh opens a new connection while the old one may still be alive.
      // Drop every older copy of this hero in every zone before announcing it.
      await RemovePlayerCopiesAsync(me.PlayerKey);

      var state = Zones.GetOrAdd(zone, _ => new ZoneState());
      me = me with { ConnectionId = Context.ConnectionId, Zone = zone };
      state.Players[Context.ConnectionId] = me;
      string host;
      lock (state)
      {
        // Two heroes can walk into the same area on the same tick. `??=` is a
        // read followed by a write, so without this lock both could see an
        // empty host and elect themselves: each would then simulate its own
        // monsters and refuse the other's roster, which is exactly how two
        // screens end up showing different monsters in different places.
        //
        // A host who is no longer standing here cannot own the roster either. A
        // tab that dropped, or a zone kept alive by a join racing its cleanup,
        // would leave every hero told somebody else runs the simulation, so no
        // screen placed the monsters at all and each walked its own world.
        if (string.IsNullOrEmpty(state.HostConnectionId) || !state.Players.ContainsKey(state.HostConnectionId))
          state.HostConnectionId = Context.ConnectionId;
        host = state.HostConnectionId;
      }
      ConnectionZones[Context.ConnectionId] = zone;

      await Groups.AddToGroupAsync(Context.ConnectionId, GroupName(zone));
      await Groups.AddToGroupAsync(Context.ConnectionId, ActGroup(act));
      await Clients.OthersInGroup(ActGroup(act)).SendAsync("PlayerJoined", me);
      if (host == Context.ConnectionId)
      {
        // The heroes already standing here adopt the same authority, including
        // one that elected itself a moment earlier and must now stand down.
        // The caller learns its own role from the snapshot below, once its
        // service has the connection id to compare against.
        await Clients.OthersInGroup(GroupName(zone)).SendAsync("HostChanged", host);
      }

      // A joining hero draws monsters already standing in any area of this act.
      var neighbours = Zones
        .Where(entry => ZoneAct(entry.Key) == act)
        .SelectMany(entry => entry.Value.Players.Values)
        .ToArray();
      var actZones = Zones.Where(entry => ZoneAct(entry.Key) == act).ToArray();
      var monsters = actZones
        .SelectMany(entry => entry.Value.Monsters.Values.Select(monster => monster with { Zone = entry.Key }))
        .ToArray();
      var poses = actZones
        .SelectMany(entry => entry.Value.Poses.Values.Select(pose => pose with { Zone = entry.Key }))
        .ToArray();
      return new CoopZoneSnapshot(
        zone,
        host,
        Context.ConnectionId,
        neighbours,
        monsters,
        poses);
    }

    /// <summary>
    /// Removes older connections of the same hero from every zone. Used when a
    /// refreshed tab joins again before the old connection times out.
    /// </summary>
    private async Task RemovePlayerCopiesAsync(string? playerKey)
    {
      if (string.IsNullOrWhiteSpace(playerKey)) return;
      foreach (var entry in Zones.ToArray())
      {
        var zone = entry.Key;
        var state = entry.Value;
        var copies = state.Players.Values
          .Where(player => player.ConnectionId != Context.ConnectionId
            && string.Equals(player.PlayerKey, playerKey, StringComparison.Ordinal))
          .ToArray();
        if (copies.Length == 0) continue;
        var act = ZoneAct(zone);
        var removedHost = false;
        foreach (var copy in copies)
        {
          state.Players.TryRemove(copy.ConnectionId, out _);
          if (ConnectionZones.TryGetValue(copy.ConnectionId, out var mapped) && mapped == zone)
          {
            ConnectionZones.TryRemove(copy.ConnectionId, out _);
            await Groups.RemoveFromGroupAsync(copy.ConnectionId, GroupName(zone));
            await Groups.RemoveFromGroupAsync(copy.ConnectionId, ActGroup(act));
          }
          if (state.HostConnectionId == copy.ConnectionId) removedHost = true;
          await Clients.OthersInGroup(ActGroup(act)).SendAsync("PlayerLeft", copy.ConnectionId);
        }
        if (!removedHost) continue;
        string? next;
        lock (state)
        {
          next = state.Players.Values.Select(player => player.ConnectionId).FirstOrDefault();
          state.HostConnectionId = next;
        }
        var removedIds = state.Monsters.Keys.ToArray();
        state.Monsters.Clear();
        state.Poses.Clear();
        if (next is not null)
        {
          await Clients.Group(GroupName(zone)).SendAsync("HostChanged", next);
          if (removedIds.Length > 0)
            await Clients.OthersInGroup(ActGroup(act)).SendAsync("MonstersRemoved", zone, removedIds);
        }
        else
        {
          if (removedIds.Length > 0)
            await Clients.OthersInGroup(ActGroup(act)).SendAsync("MonstersRemoved", zone, removedIds);
          if (state.Players.IsEmpty) Zones.TryRemove(zone, out _);
        }
      }
    }

    public async Task LeaveZone(bool announce = true)
    {
      if (!ConnectionZones.TryRemove(Context.ConnectionId, out var zone)) return;
      if (!Zones.TryGetValue(zone, out var state)) return;
      var act = ZoneAct(zone);

      await Groups.RemoveFromGroupAsync(Context.ConnectionId, GroupName(zone));
      await Groups.RemoveFromGroupAsync(Context.ConnectionId, ActGroup(act));
      state.Players.TryRemove(Context.ConnectionId, out _);
      if (announce)
        await Clients.OthersInGroup(ActGroup(act)).SendAsync("PlayerLeft", Context.ConnectionId);

      string? next;
      lock (state)
      {
        // The zone needs a new authority: the first player still standing there.
        next = state.HostConnectionId == Context.ConnectionId
          ? state.Players.Values.Select(player => player.ConnectionId).FirstOrDefault()
          : null;
        if (next is not null) state.HostConnectionId = next;
        // Nobody is left standing here: the zone must not keep a hero who has
        // gone as its authority if a join keeps it from being dropped.
        else if (state.HostConnectionId == Context.ConnectionId) state.HostConnectionId = null;
      }
      if (next is not null)
      {
        // The new host's simulation becomes the roster's source, so the old
        // host's monsters are forgotten rather than left behind as ghosts a
        // resync would hand back to everyone.
        var removedIds = state.Monsters.Keys.ToArray();
        state.Monsters.Clear();
        state.Poses.Clear();
        await Clients.Group(GroupName(zone)).SendAsync("HostChanged", next);
        if (removedIds.Length > 0)
          await Clients.OthersInGroup(ActGroup(act)).SendAsync("MonstersRemoved", zone, removedIds);
      }

      // An empty zone takes its monster roster with it: the same area entered
      // again starts a fresh session with fresh monsters.
      if (state.Players.IsEmpty)
      {
        var removedIds = state.Monsters.Keys.ToArray();
        if (removedIds.Length > 0)
          await Clients.OthersInGroup(ActGroup(act)).SendAsync("MonstersRemoved", zone, removedIds);
        Zones.TryRemove(zone, out _);
      }
    }

    public async Task UpdatePlayer(CoopPlayerState me)
    {
      if (!ConnectionZones.TryGetValue(Context.ConnectionId, out var zone)) return;
      if (!Zones.TryGetValue(zone, out var state) || !state.Players.ContainsKey(Context.ConnectionId)) return;
      me = me with { ConnectionId = Context.ConnectionId };
      me = me with { Zone = zone };
      state.Players[Context.ConnectionId] = me;
      await Clients.OthersInGroup(ActGroup(ZoneAct(zone))).SendAsync("PlayerMoved", me);
    }

    /// <summary>Host only: the monsters that have just appeared in the zone.</summary>
    public async Task MonsterSpawned(string zone, CoopMonsterSpawn[] monsters)
    {
      if (monsters.Length == 0) return;
      if (!Zones.TryGetValue(zone, out var state)) return;
      if (state.HostConnectionId != Context.ConnectionId)
      {
        await TellCallerWhoHosts(state);
        return;
      }
      foreach (var monster in monsters)
      {
        var placed = monster with { Zone = zone };
        if (!string.IsNullOrEmpty(placed.SpawnKey))
        {
          foreach (var old in state.Monsters.Values.Where(existing =>
            existing.Id != placed.Id && existing.SpawnKey == placed.SpawnKey))
          {
            state.Monsters.TryRemove(old.Id, out _);
            state.Poses.TryRemove(old.Id, out _);
          }
        }
        state.Monsters[placed.Id] = placed;
        // A newly placed monster stands where the spawn put it until its first
        // pose arrives, so even a client that missed the next report is right.
        state.Poses[placed.Id] = new CoopMonsterPose(
          placed.Id, placed.X, placed.Y, placed.Hp, placed.MaxHp, "idle", 0, 1, 0, zone);
      }
      var placedMonsters = monsters.Select(monster => monster with { Zone = zone }).ToArray();
      await Clients.OthersInGroup(ActGroup(ZoneAct(zone))).SendAsync("MonstersSpawned", placedMonsters);
    }

    /// <summary>
    /// Host only: the authoritative picture of every monster standing in the
    /// zone. The hub stores it, so this is the one copy every guest replays and
    /// a resync never has to guess.
    /// </summary>
    public async Task MonsterStates(string zone, CoopMonsterPose[] poses)
    {
      if (poses.Length == 0) return;
      if (!Zones.TryGetValue(zone, out var state)) return;
      if (state.HostConnectionId != Context.ConnectionId)
      {
        await TellCallerWhoHosts(state);
        return;
      }
      var placedPoses = poses.Select(pose => pose with { Zone = zone }).ToArray();
      foreach (var pose in placedPoses) state.Poses[pose.Id] = pose;
      await Clients.OthersInGroup(ActGroup(ZoneAct(zone))).SendAsync("MonsterPoses", placedPoses, NowMs());
    }

    /// <summary>
    /// A neighbour's picture has drifted. The hub answers with the roster and
    /// the poses it holds, and asks the host for a fresh report so the copy it
    /// answered with is current.
    /// </summary>
    public async Task RequestResync(string zone)
    {
      if (!ConnectionZones.TryGetValue(Context.ConnectionId, out var myZone) || myZone != zone) return;
      var act = ZoneAct(zone);
      var actZones = Zones.Where(entry => ZoneAct(entry.Key) == act).ToArray();
      var monsters = actZones
        .SelectMany(entry => entry.Value.Monsters.Values.Select(monster => monster with { Zone = entry.Key }))
        .ToArray();
      if (monsters.Length > 0) await Clients.Caller.SendAsync("MonstersSpawned", monsters);
      var poses = actZones
        .SelectMany(entry => entry.Value.Poses.Values.Select(pose => pose with { Zone = entry.Key }))
        .ToArray();
      if (poses.Length > 0) await Clients.Caller.SendAsync("MonsterPoses", poses, NowMs());
      await Clients.OthersInGroup(GroupName(zone)).SendAsync("ResyncRequested", Context.ConnectionId);
    }

    /// <summary>Host only: monsters that died or left the zone.</summary>
    public async Task MonsterRemoved(string zone, int[] ids)
    {
      if (!IsHost(zone) || ids.Length == 0) return;
      if (Zones.TryGetValue(zone, out var state))
      {
        foreach (var id in ids)
        {
          state.Monsters.TryRemove(id, out _);
          state.Poses.TryRemove(id, out _);
        }
      }
      await Clients.OthersInGroup(ActGroup(ZoneAct(zone))).SendAsync("MonstersRemoved", zone, ids);
    }

    /// <summary>
    /// A guest's blow lands on the host, which owns the monster's health. The
    /// host applies it and the next state snapshot carries the new figure; a
    /// player is never a legal target here.
    /// </summary>
    public async Task DamageMonster(string zone, int id, double amount)
    {
      if (!ConnectionZones.TryGetValue(Context.ConnectionId, out var fromZone)
        || ZoneAct(fromZone) != ZoneAct(zone)) return;
      if (!Zones.TryGetValue(zone, out var state) || string.IsNullOrEmpty(state.HostConnectionId)) return;
      if (state.HostConnectionId == Context.ConnectionId) return;
      await Clients.Client(state.HostConnectionId)
        .SendAsync("MonsterDamaged", new { Zone = zone, Id = id, Amount = amount, From = Context.ConnectionId });
    }

    /// <summary>Host only: loot the host has dropped on the floor.</summary>
    public async Task LootAdded(string zone, CoopLootAdd[] drops)
    {
      if (!IsHost(zone) || drops.Length == 0) return;
      await Clients.OthersInGroup(GroupName(zone)).SendAsync("LootAdded", drops);
    }

    /// <summary>Host only: loot that was picked up, expired or dropped elsewhere.</summary>
    public async Task LootRemoved(string zone, string[] itemIds)
    {
      if (!IsHost(zone) || itemIds.Length == 0) return;
      await Clients.OthersInGroup(GroupName(zone)).SendAsync("LootRemoved", itemIds);
    }

    /// <summary>A guest set an item down; the host puts it on the shared floor.</summary>
    public async Task LootDropped(string zone, CoopLootAdd drop)
    {
      if (!Zones.TryGetValue(zone, out var state) || string.IsNullOrEmpty(state.HostConnectionId)) return;
      if (state.HostConnectionId == Context.ConnectionId) return;
      await Clients.Client(state.HostConnectionId).SendAsync("LootDroppedByGuest", drop);
    }

    /// <summary>A guest picked something up; the host takes it off its floor too.</summary>
    public async Task LootTaken(string zone, string itemId)
    {
      if (!Zones.TryGetValue(zone, out var state) || string.IsNullOrEmpty(state.HostConnectionId)) return;
      await Clients.Client(state.HostConnectionId)
        .SendAsync("LootTakenByGuest", new { ItemId = itemId, From = Context.ConnectionId });
    }

    /// <summary>
    /// Any player: a pile of gold was picked up in the zone. The hub forwards the
    /// per-hero share so every hero standing here is paid the same cut.
    /// </summary>
    public async Task GoldShared(string zone, int amount)
    {
      if (amount <= 0) return;
      if (!ConnectionZones.TryGetValue(Context.ConnectionId, out var myZone) || myZone != zone) return;
      await Clients.OthersInGroup(GroupName(zone)).SendAsync("GoldShared", amount, Context.ConnectionId);
    }

    /// <summary>
    /// Any player: the missiles a cast launched, forwarded so the rest of the
    /// zone can watch them fly. They carry no damage; every client only
    /// replays the picture, so a shared cast can never hurt anything twice.
    /// </summary>
    public async Task CastShots(string zone, CoopCastShot[] shots)
    {
      if (shots.Length == 0) return;
      if (!ConnectionZones.TryGetValue(Context.ConnectionId, out var myZone) || myZone != zone) return;
      await Clients.OthersInGroup(GroupName(zone)).SendAsync("CastShots", Context.ConnectionId, shots);
    }

    /// <summary>
    /// Any player: a rock shower a cast opened, forwarded so the rest of the
    /// zone can watch the rocks fall around the caster. It carries no damage;
    /// every client only replays the picture.
    /// </summary>
    public async Task CastShowers(string zone, CoopCastShower[] showers)
    {
      if (showers.Length == 0) return;
      if (!ConnectionZones.TryGetValue(Context.ConnectionId, out var myZone) || myZone != zone) return;
      await Clients.OthersInGroup(GroupName(zone)).SendAsync("CastShowers", Context.ConnectionId, showers);
    }

    /// <summary>
    /// Any player: a non-missile spell picture (nova, curse field, strike burst),
    /// forwarded so the rest of the zone can watch it. It carries no damage.
    /// </summary>
    public async Task CastEffects(string zone, CoopCastEffect[] effects)
    {
      if (effects.Length == 0) return;
      if (!ConnectionZones.TryGetValue(Context.ConnectionId, out var myZone) || myZone != zone) return;
      await Clients.OthersInGroup(GroupName(zone)).SendAsync("CastEffects", Context.ConnectionId, effects);
    }

    /// <summary>
    /// Any player: this hero died in the zone. The hub relays the class so every
    /// other hero standing in the same area plays that class's death cry.
    /// </summary>
    public async Task HeroDied(string zone, string classId)
    {
      if (!ConnectionZones.TryGetValue(Context.ConnectionId, out var myZone) || myZone != zone) return;
      await Clients.OthersInGroup(GroupName(zone)).SendAsync("HeroDied", Context.ConnectionId, classId);
    }

    /// <summary>
    /// Host only: a monster was just struck. Every other hero in the act plays
    /// the same hurt feedback (hit cry, blood and, on a kill, the corpse).
    /// </summary>
    public async Task MonsterHurt(string zone, int id, double amount, bool killed, double x, double y)
    {
      if (!IsHost(zone)) return;
      await Clients.OthersInGroup(ActGroup(ZoneAct(zone)))
        .SendAsync("MonsterHurt", zone, id, amount, killed, x, y);
    }

    /// <summary>
    /// Any Act III player: spawns the Dark Wanderer event on the server and
    /// broadcasts it to every hero in the act, including the caller. The hub
    /// owns the spawn so a hero whose own flag is already true still receives
    /// the event from a partner who triggers it for the first time.
    /// </summary>
    public async Task<CoopDarkWandererSpawn?> TriggerDarkWanderer(
      string zone, int areaIndex, double x, double y)
    {
      if (ZoneAct(zone) != "A3" || !double.IsFinite(x) || !double.IsFinite(y)) return null;
      if (!ConnectionZones.TryGetValue(Context.ConnectionId, out var callerZone)
        || ZoneAct(callerZone) != "A3") return null;
      var spawn = new CoopDarkWandererSpawn(zone, 3, areaIndex, x, y, (long)NowEpochMs());
      ActDarkWandererSpawns[zone] = spawn;
      await Clients.Group(ActGroup("A3")).SendAsync("DarkWandererSpawned", spawn);
      return spawn;
    }

    /// <summary>
    /// Enters an act's portal channel and hands back every portal standing in it.
    /// Portals outlive the hero standing in one area: a door raised in the field
    /// stays while its owner shops in town, so it cannot ride on zone presence.
    /// </summary>
    public async Task<CoopPortalState[]> WatchPortals(int act)
    {
      await JoinPortalChannel(act);
      return ActPortals.TryGetValue(act, out var portals) ? portals.Values.ToArray() : Array.Empty<CoopPortalState>();
    }

    private async Task JoinPortalChannel(int act)
    {
      if (ConnectionPortalActs.TryGetValue(Context.ConnectionId, out var previous) && previous != act)
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, PortalGroup(previous));
      ConnectionPortalActs[Context.ConnectionId] = act;
      await Groups.AddToGroupAsync(Context.ConnectionId, PortalGroup(act));
    }

    /// <summary>
    /// Enters an act's portal channel and returns the cow portal standing there,
    /// if it is still open. An expired portal is dropped before it is answered.
    /// </summary>
    public async Task<CoopCowPortalState?> WatchCowPortal(int act)
    {
      await JoinPortalChannel(act);
      lock (CowPortalGate)
      {
        if (ActCowPortals.TryGetValue(act, out var cow) && cow.ExpiresAt <= NowEpochMs())
          ActCowPortals.Remove(act);
        return ActCowPortals.TryGetValue(act, out var live) ? live : null;
      }
    }

    /// <summary>
    /// Opens or closes the act's one cow portal. A second hero cannot replace a
    /// live portal with another: they get the standing portal back instead, and
    /// only its owner can close it.
    /// </summary>
    public async Task<CoopCowPortalState?> SyncCowPortal(int act, CoopCowPortalState? portal)
    {
      if (portal is not null && (portal.Act != act || portal.ExpiresAt <= NowEpochMs())) return null;
      CoopCowPortalState? existing = null;
      CoopCowPortalState? accepted = null;
      var removed = false;
      lock (CowPortalGate)
      {
        if (ActCowPortals.TryGetValue(act, out var current) && current.ExpiresAt <= NowEpochMs())
        {
          ActCowPortals.Remove(act);
          current = null;
        }
        if (portal is null)
        {
          if (current is not null && current.Owner == Context.ConnectionId)
          {
            ActCowPortals.Remove(act);
            removed = true;
          }
        }
        else if (current is null || current.Owner == Context.ConnectionId)
        {
          accepted = portal with { Owner = Context.ConnectionId };
          ActCowPortals[act] = accepted;
        }
        else
        {
          existing = current;
        }
      }
      if (removed)
      {
        await Clients.OthersInGroup(PortalGroup(act))
          .SendAsync("CowPortalSynced", act, Context.ConnectionId, (CoopCowPortalState?)null);
        return null;
      }
      if (accepted is not null)
      {
        await Clients.OthersInGroup(PortalGroup(act))
          .SendAsync("CowPortalSynced", act, Context.ConnectionId, accepted);
        return accepted;
      }
      if (existing is not null)
      {
        // The caller raced another opener: return the portal that won so the
        // caller can keep its ingredients and show the shared portal instead.
        await Clients.Caller.SendAsync("CowPortalSynced", act, existing.Owner, existing);
        return existing;
      }
      return null;
    }

    /// <summary>
    /// A hero raised or closed their portal. One portal per hero, so the latest
    /// report wins, and everyone else in the act is told whose portal it is.
    /// </summary>
    public async Task SyncPortal(int act, CoopPortalState? portal)
    {
      if (portal is not null && portal.Act != act) return;
      var portals = ActPortals.GetOrAdd(act, _ => new ConcurrentDictionary<string, CoopPortalState>());
      if (portal is null)
      {
        portals.TryRemove(Context.ConnectionId, out _);
        if (portals.IsEmpty) ActPortals.TryRemove(act, out _);
        await Clients.OthersInGroup(PortalGroup(act))
          .SendAsync("PortalSynced", Context.ConnectionId, (CoopPortalState?)null);
        return;
      }
      var stamped = portal with { Owner = Context.ConnectionId };
      portals[Context.ConnectionId] = stamped;
      await Clients.OthersInGroup(PortalGroup(act)).SendAsync("PortalSynced", Context.ConnectionId, stamped);
    }

    private bool IsHost(string zone) =>
      Zones.TryGetValue(zone, out var state) && state.HostConnectionId == Context.ConnectionId;

    /// <summary>
    /// A hero is reporting monsters as if it owned the zone's simulation but the
    /// hub elected someone else. Answer with the real authority: the client
    /// stands its own garrison down and takes the shared roster instead, so both
    /// screens show the same monsters without either hero reconnecting.
    /// </summary>
    private async Task TellCallerWhoHosts(ZoneState state)
    {
      var host = state.HostConnectionId;
      if (string.IsNullOrEmpty(host) || host == Context.ConnectionId) return;
      await Clients.Caller.SendAsync("HostChanged", host);
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
      if (ConnectionPortalActs.TryRemove(Context.ConnectionId, out var act))
      {
        if (ActPortals.TryGetValue(act, out var portals))
        {
          portals.TryRemove(Context.ConnectionId, out _);
          if (portals.IsEmpty) ActPortals.TryRemove(act, out _);
        }
        await Clients.OthersInGroup(PortalGroup(act))
          .SendAsync("PortalSynced", Context.ConnectionId, (CoopPortalState?)null);
      }
      int? cowAct = null;
      lock (CowPortalGate)
      {
        foreach (var entry in ActCowPortals.ToArray())
        {
          if (entry.Value.Owner != Context.ConnectionId) continue;
          ActCowPortals.Remove(entry.Key);
          cowAct = entry.Key;
          break;
        }
      }
      if (cowAct is int closingAct)
      {
        await Clients.OthersInGroup(PortalGroup(closingAct))
          .SendAsync("CowPortalSynced", closingAct, Context.ConnectionId, (CoopCowPortalState?)null);
      }
      await LeaveZone();
      await base.OnDisconnectedAsync(exception);
    }
  }
}
