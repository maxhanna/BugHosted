import { Injectable, OnDestroy } from '@angular/core';
import * as signalR from '@microsoft/signalr';
import { Subject } from 'rxjs';

/** One hero standing in a zone, as the other players see them. */
export interface CoopPlayerState {
  connectionId: string;
  /** Stable identity for this hero across refreshes and reconnects. */
  playerKey?: string;
  name: string;
  classId: string;
  level: number;
  x: number;
  y: number;
  facingX: number;
  facingY: number;
  hpFraction: number;
  /** The hero's current clip, so a guest can pose the other player. */
  animation: string;
  /** Worn gear as JSON: weapon, helmet and shield, for dressing the model. */
  look?: string;
  /** The servants this hero has raised, so neighbours can draw them too. */
  summons?: CoopSummonState[];
  /** Energy Shield is up, so neighbours draw the mana ball over this hero too. */
  energyShield?: boolean;
  /** The timed shield this hero is showing: Bone Armor, Cyclone Armor or a cold armour. */
  armorAura?: string | null;
  /** The paladin's Holy Shield is up, so neighbours light it on that shield. */
  holyShield?: boolean;
  /** Blows the shield has absorbed: a rise makes neighbours flash theirs too. */
  energyShieldHits?: number;
  /** Facing row of the last absorbed blow, clockwise from the hero's right. */
  energyShieldHitDirection?: number;
  /** The area this hero stands in; presence is shared across the whole act. */
  zone?: string;
  /**
   * Duriel's respawn deadline, in epoch milliseconds, while he is down: the
   * chamber keeps its clock on the hero who felled him, so a partner who walks
   * in late sees the same bar instead of a second Duriel.
   */
  durielDownUntil?: number | null;
  /**
   * The Act II quest pieces this hero has finished at the current difficulty
   * (cube, staff, amulet). The zone's host reads them before it hands quest
   * items out, so a hero who already did the quest gets no second copy.
   */
  quests?: string[];
  /**
   * The paladin auras this hero is running, from a skill or worn gear. A
   * partner draws the aura under the remote hero and can add its effect when
   * standing in the radius. Each client still works out its own hero's
   * damage and movement; no damage is sent between players.
   */
  auras?: CoopAuraState[];
  /** Chance-to-cast skills the hero's worn gear carries, so neighbours load their sprites too. */
  procSkills?: string[];
  /** The shrine gift this hero is under, so neighbours float its icon too. */
  shrineBuff?: string | null;
  /** Seconds that gift has left, counted from the report. */
  shrineBuffRemaining?: number;
  /** The shrines this hero has spent, so a partner sees the same spent stones. */
  shrineUses?: CoopShrineUse[];
  /**
   * The moment this hero took the area's gift (epoch ms), so a partner plays
   * the same burst of light at the stone.
   */
  shrineFlareAt?: number | null;
  /** Seconds the gift's floor pool has left, counted from the report. */
  shrinePoolRemaining?: number;
  sentAt: number;
}

/** One spent shrine: its area's slug and the seconds left on it (-1 = never). */
export interface CoopShrineUse {
  slug: string;
  remaining: number;
}

/** One aura a hero runs, with the rank that sets its effect and radius. */
export interface CoopAuraState {
  skill: string;
  rank: number;
}

/**
 * A town portal standing in an act: the field area below its door and the door's
 * spot in that area's world coordinates, so any hero in the act can find it.
 */
export interface CoopPortalState {
  /** Filled in by the hub from the sender's connection. */
  owner: string;
  name: string;
  act: number;
  areaIndex: number;
  x: number;
  y: number;
}

/** The act's one Secret Cow Level portal, shared by every hero in the act. */
export interface CoopCowPortalState {
  /** Filled in by the hub from the sender's connection. */
  owner: string;
  name: string;
  act: number;
  areaIndex: number;
  /** World point of the portal in Rogue Encampment. */
  x: number;
  y: number;
  /** World point where returning heroes land in Rogue Encampment. */
  landingX: number;
  landingY: number;
  /** Epoch milliseconds when the portal closes. */
  expiresAt: number;
}

/** The Act III Dark Wanderer event the hub spawned and broadcast to the act. */
export interface CoopDarkWandererSpawn {
  /** Zone the event belongs to, such as "A3:Spider Forest". */
  zone: string;
  act: number;
  areaIndex: number;
  x: number;
  y: number;
  /** Epoch milliseconds when the server spawned the event. */
  spawnedAt: number;
}

/** Reply from the hub when a hero asks to open the act's cow portal. */
export interface CoopCowPortalOpenResult {
  /** False when this tab was not connected and can open the portal locally. */
  connected: boolean;
  /** The portal the hub accepted, or the one already standing; null on failure. */
  portal: CoopCowPortalState | null;
}

/** One servant of one hero, reported with that hero's presence. */
export interface CoopSummonState {
  /** Stable slot on the owner's side, so a neighbour can tell servants apart. */
  key: number;
  species: string;
  skill?: string | null;
  element?: string | null;
  name?: string | null;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  r: number;
  facingX: number;
  facingY: number;
  animation: string;
  attack: number;
}

/** A cast's missile as a flyable picture: replayed with no damage in it. */
export interface CoopCastShot {
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  missileId?: string | null;
  skill?: string | null;
  kind: string;
  color: string;
  speed: number;
  life: number;
  age: number;
  radius: number;
  artScale?: number | null;
  sourceOnlyArt: boolean;
  cold: boolean;
  damageType?: string | null;
  impactRadius?: number | null;
  impactX?: number | null;
  impactY?: number | null;
  impactDuration?: number | null;
  /**
   * Chain Lightning: its bolts are the whole effect, drawn full length at every
   * hop instead of a missile crawling between the monsters, so the replay has to
   * draw the same bolt rather than a sprite the caster never shows.
   */
  chain?: boolean;
  /** Echoing Strike: the fan flies out, then returns to the caster as a boomerang. */
  echoingStrike?: boolean;
  echoingReturning?: boolean;
  echoingRemaining?: number | null;
  headingX?: number | null;
  headingY?: number | null;
  echoingIndex?: number | null;
}

/** A cast's rock shower as a picture: replayed around its caster with no damage in it. */
export interface CoopCastShower {
  kind: string;
  x: number;
  y: number;
  radius: number;
  count: number;
  duration: number;
  seed: number;
  age?: number;
}

/** One non-missile spell picture (nova, curse field, strike burst...) with no damage in it. */
export interface CoopCastEffect {
  name: string;
  kind: string;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  facingX: number;
  facingY: number;
  age: number;
  duration: number;
  color: string;
  seed: number;
  missileId?: string | null;
  targetEnemy?: boolean;
  stationary?: boolean;
  fieldRadius?: number | null;
  bloodBoil?: boolean;
  bloodBoilBodyHeight?: number | null;
  engorgeCast?: boolean;
  consumeCast?: boolean;
  hexPurgeBurst?: boolean;
  bladeWarp?: boolean;
  cleaveArc?: boolean;
  arcDegrees?: number | null;
  echoingStrike?: boolean;
  echoingCount?: number | null;
  mirroredBlades?: boolean;
  mirroredCount?: number | null;
  fistOfTheHeavensStrike?: boolean;
  fistOfTheHeavensBoltImpact?: boolean;
  lightningRail?: boolean;
  councilBlizzshock?: boolean;
  councilHeal?: boolean;
  poisonNova?: boolean;
  deathSentryBlast?: boolean;
  corpseExplosionBlast?: boolean;
  poisonExplosion?: boolean;
  frostNova?: boolean;
  fireEnchantCast?: boolean;
  telekinesisAura?: boolean;
  lightningNova?: boolean;
  staticField?: boolean;
  boneFetishDeath?: boolean;
  summonRise?: boolean;
  curseField?: boolean;
}

/** One monster struck by any hero, so every neighbour plays the same hurt feedback. */
export interface CoopMonsterHurt {
  zone: string;
  id: number;
  amount: number;
  killed: boolean;
  x: number;
  y: number;
}

/** A monster the zone's host has placed; guests build the same one. */
export interface CoopMonsterSpawn {
  id: number;
  zone?: string;
  spawnKey?: string;
  kind: 'normal' | 'champion' | 'boss';
  species: string;
  championType?: string | null;
  level: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  name: string;
  elite: boolean;
}

/**
 * The hub's authoritative picture of one monster: where it stands, how hurt it
 * is, which way it faces and how far into a swing it is. Every guest replays
 * these, so no screen walks a monster on its own.
 */
export interface CoopMonsterPose {
  id: number;
  zone?: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  animation: string;
  facingX: number;
  facingY: number;
  /** Seconds left in the monster's current attack swing. */
  attack: number;
}

/** An item lying on the shared zone floor. */
export interface CoopLootAdd {
  itemId: string;
  /** The item as the client serialises it, so a drop arrives whole. */
  itemJson: string;
  x: number;
  y: number;
}

export interface CoopZoneSnapshot {
  zone: string;
  hostConnectionId: string;
  connectionId: string;
  players: CoopPlayerState[];
  /** Monsters in every populated area of the act, each tagged with its zone. */
  monsters?: CoopMonsterSpawn[];
  poses?: CoopMonsterPose[];
}

export type CoopEvent =
  | { type: 'joined'; player: CoopPlayerState }
  | { type: 'moved'; player: CoopPlayerState }
  | { type: 'left'; connectionId: string }
  | { type: 'host'; hostConnectionId: string }
  | { type: 'monstersSpawned'; monsters: CoopMonsterSpawn[] }
  | { type: 'monsterPoses'; poses: CoopMonsterPose[]; at: number }
  | ({ type: 'monsterHurt' } & CoopMonsterHurt)
  | { type: 'resyncRequested'; connectionId: string }
  | { type: 'monstersRemoved'; zone: string; ids: number[] }
  | { type: 'monsterDamaged'; zone: string; id: number; amount: number }
  | { type: 'lootAdded'; drops: CoopLootAdd[] }
  | { type: 'lootRemoved'; itemIds: string[] }
  | { type: 'lootTaken'; itemId: string }
  | { type: 'lootDropped'; drop: CoopLootAdd }
  /** A hero in the zone picked up gold, so this hero was paid its cut. */
  | { type: 'goldShared'; amount: number; from: string }
  | { type: 'castShots'; from: string; shots: CoopCastShot[] }
  | { type: 'castShowers'; from: string; showers: CoopCastShower[] }
  | { type: 'castEffects'; from: string; effects: CoopCastEffect[] }
  /** A hero in the zone died: neighbours play that class's death cry. */
  | { type: 'heroDied'; from: string; classId: string }
  /** Every portal standing in the act this hero is listening to. */
  | { type: 'portals'; act: number; portals: CoopPortalState[] }
  /** A hero raised a portal, or closed it: null means it is gone. */
  | { type: 'portalSynced'; owner: string; portal: CoopPortalState | null }
  /** The act's cow portal snapshot, or null when none is open. */
  | { type: 'cowPortal'; act: number; portal: CoopCowPortalState | null }
  /** A hero opened or closed the act's cow portal: null means it closed. */
  | { type: 'cowPortalSynced'; act: number; owner: string; portal: CoopCowPortalState | null }
  /** The server spawned the Act III Dark Wanderer event for the whole act. */
  | { type: 'darkWandererSpawned'; spawn: CoopDarkWandererSpawn };

/**
 * The co-op session for Diablo II: Survivors. Every hero in the same zone joins
 * one hub group; the hub relays presence, each area's monster roster across the
 * act, and the loot lying on the floor. The hub also keeps each zone's roster and
 * each monster's latest pose, so every guest stands them in the same place; the
 * host reports those poses and the hub hands them out. It has no
 * player-versus-player message: another hero can only ever be seen.
 *
 * Every `x`/`y` in these messages is a point in the shared world, never a
 * screen position: each client draws the world in a window that scrolls under
 * its own hero, so it reads a neighbour's world point into its own window.
 */
@Injectable({ providedIn: 'root' })
export class D2SurvivorsCoopService implements OnDestroy {
  private hub: signalR.HubConnection | null = null;
  private connecting: Promise<boolean> | null = null;
  private zone: string | null = null;
  private connectionId = '';
  private joinSeq = 0;

  readonly events$ = new Subject<CoopEvent>();

  get currentZone(): string | null {
    return this.zone;
  }

  get isHost(): boolean {
    return this.hostConnectionId !== '' && this.hostConnectionId === this.connectionId;
  }

  /** This tab's own connection, so it never draws its own portal twice. */
  get selfConnectionId(): string {
    return this.connectionId;
  }

  private hostConnectionId = '';
  private watchedPortalAct = 0;
  private watchedCowPortalAct = 0;

  ngOnDestroy(): void {
    void this.disconnect();
    this.events$.complete();
  }

  /** Connects once; every later call reuses the live hub. */
  async connect(): Promise<boolean> {
    const existing = this.hub;
    if (existing) {
      if (existing.state === signalR.HubConnectionState.Connected) return true;
      if (existing.state === signalR.HubConnectionState.Connecting
        || existing.state === signalR.HubConnectionState.Reconnecting) {
        return false;
      }
      this.hub = null;
    }
    if (this.connecting) return this.connecting;
    this.connecting = (async () => {
      try {
        const hub = new signalR.HubConnectionBuilder()
          .withUrl('/hubs/d2-survivors-coop')
          .withAutomaticReconnect([0, 1000, 3000, 8000])
          .configureLogging(signalR.LogLevel.Warning)
          .build();

        hub.on('PlayerJoined', (player: CoopPlayerState) => {
          if (player.connectionId === this.connectionId) return;
          this.events$.next({ type: 'joined', player });
        });
        hub.on('PlayerMoved', (player: CoopPlayerState) => {
          if (player.connectionId === this.connectionId) return;
          this.events$.next({ type: 'moved', player });
        });
        hub.on('PlayerLeft', (connectionId: string) => this.events$.next({ type: 'left', connectionId }));
        hub.on('HostChanged', (connectionId: string) => {
          this.hostConnectionId = connectionId;
          this.events$.next({ type: 'host', hostConnectionId: connectionId });
        });
        hub.on('MonstersSpawned', (monsters: CoopMonsterSpawn[]) => this.events$.next({ type: 'monstersSpawned', monsters }));
        hub.on('MonsterPoses', (poses: CoopMonsterPose[], at: number) =>
          this.events$.next({ type: 'monsterPoses', poses, at }));
        hub.on('MonsterHurt', (zone: string, id: number, amount: number, killed: boolean, x: number, y: number) =>
          this.events$.next({ type: 'monsterHurt', zone, id, amount, killed, x, y }));
        // A neighbour asked for the truth: tell the zone's host to dump its state now.
        hub.on('ResyncRequested', (connectionId: string) => this.events$.next({ type: 'resyncRequested', connectionId }));
        hub.on('MonstersRemoved', (zone: string, ids: number[]) =>
          this.events$.next({ type: 'monstersRemoved', zone, ids }));
        hub.on('MonsterDamaged', (hit: { zone: string; id: number; amount: number }) =>
          this.events$.next({ type: 'monsterDamaged', zone: hit.zone, id: hit.id, amount: hit.amount }));
        hub.on('LootAdded', (drops: CoopLootAdd[]) => this.events$.next({ type: 'lootAdded', drops }));
        hub.on('LootRemoved', (itemIds: string[]) => this.events$.next({ type: 'lootRemoved', itemIds }));
        hub.on('LootTakenByGuest', (taken: { itemId: string }) =>
          this.events$.next({ type: 'lootTaken', itemId: taken.itemId }));
        hub.on('LootDroppedByGuest', (drop: CoopLootAdd) => this.events$.next({ type: 'lootDropped', drop }));
        hub.on('GoldShared', (amount: number, from: string) =>
          this.events$.next({ type: 'goldShared', amount, from }));
        hub.on('CastShots', (from: string, shots: CoopCastShot[]) =>
          this.events$.next({ type: 'castShots', from, shots }));
        hub.on('CastShowers', (from: string, showers: CoopCastShower[]) =>
          this.events$.next({ type: 'castShowers', from, showers }));
        hub.on('CastEffects', (from: string, effects: CoopCastEffect[]) =>
          this.events$.next({ type: 'castEffects', from, effects }));
        hub.on('HeroDied', (from: string, classId: string) =>
          this.events$.next({ type: 'heroDied', from, classId }));
        hub.on('PortalSynced', (owner: string, portal: CoopPortalState | null) =>
          this.events$.next({ type: 'portalSynced', owner, portal }));
        hub.on('CowPortalSynced', (act: number, owner: string, portal: CoopCowPortalState | null) =>
          this.events$.next({ type: 'cowPortalSynced', act, owner, portal }));
        hub.on('DarkWandererSpawned', (spawn: CoopDarkWandererSpawn) =>
          this.events$.next({ type: 'darkWandererSpawned', spawn }));
        hub.onreconnected(() => {
          this.connectionId = hub.connectionId ?? '';
          // Rejoining re-syncs presence and hands back whatever the zone holds.
          if (this.zone) void this.rejoin();
          // The old connection's portal subscription died with it, so listen
          // again and take the act's roster as it now stands.
          if (this.watchedPortalAct) void this.watchPortals(this.watchedPortalAct);
          if (this.watchedCowPortalAct) void this.watchCowPortal(this.watchedCowPortalAct);
        });

        await hub.start();
        this.hub = hub;
        this.connectionId = hub.connectionId ?? '';
        return true;
      } catch {
        this.hub = null;
        return false;
      } finally {
        this.connecting = null;
      }
    })();
    return this.connecting;
  }

  private rejoinZone: { zone: string; me: CoopPlayerState } | null = null;

  private async rejoin(): Promise<void> {
    if (!this.rejoinZone) return;
    await this.joinZone(this.rejoinZone.zone, this.rejoinZone.me);
  }

  private applySnapshot(snapshot: CoopZoneSnapshot): void {
    this.zone = snapshot.zone;
    this.hostConnectionId = snapshot.hostConnectionId;
    if (snapshot.connectionId) this.connectionId = snapshot.connectionId;
    const selfId = snapshot.connectionId || this.connectionId;
    for (const player of snapshot.players) {
      if (!player || !player.connectionId) continue;
      if (player.connectionId === this.connectionId || player.connectionId === selfId) continue;
      this.events$.next({ type: 'joined', player });
    }
    this.events$.next({ type: 'host', hostConnectionId: snapshot.hostConnectionId });
    // The hub's act snapshot fills the current and neighbouring maps at once
    // instead of waiting for each area's next report.
    if (snapshot.monsters?.length) this.events$.next({ type: 'monstersSpawned', monsters: snapshot.monsters });
    if (snapshot.poses?.length) this.events$.next({ type: 'monsterPoses', poses: snapshot.poses, at: 0 });
  }

  /** Enters a zone: everything standing in it is handed back in the snapshot. */
  async joinZone(zone: string, me: CoopPlayerState): Promise<CoopZoneSnapshot | null> {
    this.rejoinZone = { zone, me };
    const token = ++this.joinSeq;
    if (!(await this.connect()) || !this.hub) return null;
    try {
      const snapshot = await this.hub.invoke<CoopZoneSnapshot>('JoinZone', zone, me);
      if (token !== this.joinSeq) return snapshot;
      this.applySnapshot(snapshot);
      return snapshot;
    } catch {
      return null;
    }
  }

  async leaveZone(): Promise<void> {
    this.rejoinZone = null;
    this.zone = null;
    this.hostConnectionId = '';
    if (!this.hub || this.hub.state !== signalR.HubConnectionState.Connected) return;
    try {
      await this.hub.invoke('LeaveZone');
    } catch {
      // A dropped session already left the zone on the server.
    }
  }

  // Every send below is advisory: a lost packet costs one frame of sync, never
  // a thrown game loop, so a disconnected hub simply drops it.

  updatePlayer(me: CoopPlayerState): void {
    this.send('UpdatePlayer', me);
  }

  monsterSpawned(zone: string, monsters: CoopMonsterSpawn[]): void {
    this.send('MonsterSpawned', zone, monsters);
  }

  monsterPoses(zone: string, poses: CoopMonsterPose[]): void {
    this.send('MonsterStates', zone, poses);
  }

  /** Ask the hub for the zone's authoritative roster and poses right away. */
  requestResync(zone: string): void {
    this.send('RequestResync', zone);
  }

  monsterRemoved(zone: string, ids: number[]): void {
    this.send('MonsterRemoved', zone, ids);
  }

  damageMonster(zone: string, id: number, amount: number): void {
    this.send('DamageMonster', zone, id, amount);
  }

  lootAdded(zone: string, drops: CoopLootAdd[]): void {
    this.send('LootAdded', zone, drops);
  }

  lootRemoved(zone: string, itemIds: string[]): void {
    this.send('LootRemoved', zone, itemIds);
  }

  lootTaken(zone: string, itemId: string): void {
    this.send('LootTaken', zone, itemId);
  }

  lootDropped(zone: string, drop: CoopLootAdd): void {
    this.send('LootDropped', zone, drop);
  }

  /** Pays every other hero in the zone the share of a pile picked up here. */
  shareGold(zone: string, amount: number): void {
    this.send('GoldShared', zone, amount);
  }

  castShots(zone: string, shots: CoopCastShot[]): void {
    this.send('CastShots', zone, shots);
  }

  castShowers(zone: string, showers: CoopCastShower[]): void {
    this.send('CastShowers', zone, showers);
  }

  castEffects(zone: string, effects: CoopCastEffect[]): void {
    this.send('CastEffects', zone, effects);
  }

  /** Tells the zone this hero died, so everyone standing here hears the death cry. */
  heroDied(zone: string, classId: string): void {
    this.send('HeroDied', zone, classId);
  }

  /** Host only: tells the zone a monster was just struck, for shared hurt feedback. */
  monsterHurt(zone: string, hit: CoopMonsterHurt): void {
    this.send('MonsterHurt', zone, hit.id, hit.amount, hit.killed, hit.x, hit.y);
  }

  /**
   * Listens to one act's portals and hands back the doors already standing in
   * it. Portals are shared per act because a door in the field and its mouth in
   * town belong to the same trip, and heroes standing in either place see them.
   */
  async watchPortals(act: number): Promise<void> {
    this.watchedPortalAct = act;
    if (!(await this.connect()) || !this.hub) return;
    try {
      const portals = await this.hub.invoke<CoopPortalState[]>('WatchPortals', act);
      this.events$.next({ type: 'portals', act, portals });
    } catch {
      // The next act change or reconnect asks again.
    }
  }

  /**
   * Asks the hub to spawn the Act III Dark Wanderer event and broadcast it to
   * every hero in the act, including the caller. Returns null when this tab is
   * not connected and must show the event locally.
   */
  triggerDarkWanderer(
    zone: string,
    areaIndex: number,
    x: number,
    y: number,
  ): Promise<CoopDarkWandererSpawn | null> {
    if (!this.hub || this.hub.state !== signalR.HubConnectionState.Connected) {
      return Promise.resolve(null);
    }
    return this.hub.invoke<CoopDarkWandererSpawn | null>(
      'TriggerDarkWanderer', zone, areaIndex, x, y,
    ).catch(() => null);
  }

  /** Tells the act which portal this hero has standing, or null when it closed. */
  syncPortal(act: number, portal: CoopPortalState | null): void {
    this.send('SyncPortal', act, portal);
  }

  /** Listens to the act's cow portal and hands back the one already standing. */
  async watchCowPortal(act: number): Promise<void> {
    this.watchedCowPortalAct = act;
    if (!(await this.connect()) || !this.hub) return;
    try {
      const portal = await this.hub.invoke<CoopCowPortalState | null>('WatchCowPortal', act);
      this.events$.next({ type: 'cowPortal', act, portal });
    } catch {
      // The next act change or reconnect asks again.
    }
  }

  /** Tells the act the cow portal this hero opened, or null when it closed. */
  syncCowPortal(act: number, portal: CoopCowPortalState | null): void {
    this.send('SyncCowPortal', act, portal);
  }

  /** Asks the hub to accept this hero's cow portal and waits for its answer. */
  async requestCowPortal(
    act: number,
    portal: CoopCowPortalState,
  ): Promise<CoopCowPortalOpenResult> {
    if (!this.hub || this.hub.state !== signalR.HubConnectionState.Connected) {
      return { connected: false, portal: null };
    }
    try {
      const accepted = await this.hub.invoke<CoopCowPortalState | null>(
        'SyncCowPortal', act, portal,
      );
      return { connected: true, portal: accepted };
    } catch {
      return { connected: true, portal: null };
    }
  }

  private send(method: string, ...args: unknown[]): void {
    if (!this.hub || this.hub.state !== signalR.HubConnectionState.Connected) return;
    void this.hub.send(method, ...args).catch(() => undefined);
  }

  async disconnect(): Promise<void> {
    const hub = this.hub;
    this.hub = null;
    this.zone = null;
    this.hostConnectionId = '';
    if (!hub) return;
    try {
      await hub.stop();
    } catch {
      // Already gone.
    }
  }
}
