import { Injectable, OnDestroy } from '@angular/core';
import * as signalR from '@microsoft/signalr';
import { Subject } from 'rxjs';

export interface D2LeaderboardEntry {
  id: number;
  userId: number;
  characterName: string;
  classId: string;
  username: string;
  /**
   * The title the hero earned by beating a difficulty ("Slayer", "Champion",
   * "Matriarch"/"Patriarch"), as the roster stores it. Empty for a hero who has
   * not finished one yet.
   */
  title?: string;
  score: number;
  timeSeconds: number;
  kills: number;
  level: number;
  victory: boolean;
  died: boolean;
  /**
   * The class loadout saved with the run, as the client's equipment JSON
   * (`{ weapon, helmet, shield, body, ... }`). "{}" when the player has no
   * saved character profile for that class yet.
   */
  equipped?: string;
  /**
   * The inventory array saved with the character profile, as raw JSON
   * (`[itemOrNull, ...]`). "[]" when there is no saved profile yet.
   */
  inventory?: string;
  createdAt: string;
}

export interface D2LobbyMessage {
  id: number;
  userId: number;
  username: string;
  message: string;
  createdAt: string;
}

export interface D2ApiResult<T> {
  ok: boolean;
  data: T | null;
  /** HTTP status for a failed request (0 when the request could not reach the server). */
  status?: number;
}

export interface D2ProgressData {
  exists: boolean;
  payload?: string | null;
}

/** The account's game options row (d2survivors_options): a small JSON payload. */
export interface D2OptionsData {
  exists: boolean;
  payload?: string | null;
}

@Injectable({
  providedIn: 'root'
})
export class D2SurvivorsService implements OnDestroy {
  private lobbyHub: signalR.HubConnection | null = null;
  private lobbyConnectPromise: Promise<boolean> | null = null;
  private lobbyReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private lobbyRetryDelayMs = 1000;
  // Bumped whenever the lobby connection is intentionally dropped so a start()
  // that was already in flight cannot resurrect it or queue another retry.
  private lobbyGeneration = 0;
  readonly lobbyMessage$ = new Subject<D2LobbyMessage>();
  readonly leaderboardUpdated$ = new Subject<void>();

  connectLobby(): Promise<boolean> {
    if (this.lobbyHub?.state === signalR.HubConnectionState.Connected) return Promise.resolve(true);
    // The menu can request the lobby while ngOnInit's first connection is still
    // negotiating. Reuse that attempt: stopping the hub here would abort its
    // WebSocket handshake ("closed before receiving a handshake response").
    if (this.lobbyConnectPromise) return this.lobbyConnectPromise;
    const attempt = this.startLobbyConnection();
    this.lobbyConnectPromise = attempt;
    const clearAttempt = () => {
      if (this.lobbyConnectPromise === attempt) this.lobbyConnectPromise = null;
    };
    void attempt.then(clearAttempt, clearAttempt);
    return attempt;
  }

  private async startLobbyConnection(): Promise<boolean> {
    this.clearLobbyReconnect();
    const generation = ++this.lobbyGeneration;
    const previous = this.lobbyHub;
    this.lobbyHub = null;
    if (previous) {
      try { await previous.stop(); } catch { }
      if (generation !== this.lobbyGeneration) return false;
    }

    const hub = new signalR.HubConnectionBuilder()
      .withUrl('/hubs/d2-survivors-lobby')
      .withAutomaticReconnect([0, 1000, 2000, 5000, 10000])
      .configureLogging(signalR.LogLevel.Warning)
      .build();
    this.lobbyHub = hub;
    hub.on('OnLobbyMessage', (message: D2LobbyMessage) => this.lobbyMessage$.next(message));
    hub.on('OnLeaderboardUpdated', () => this.leaderboardUpdated$.next());
    hub.onclose(() => {
      // Ignore closes from a hub we replaced or intentionally stopped.
      if (this.lobbyHub !== hub) return;
      this.lobbyHub = null;
      this.scheduleLobbyReconnect();
    });

    try {
      await hub.start();
      if (generation !== this.lobbyGeneration) {
        this.lobbyHub = null;
        try { await hub.stop(); } catch { }
        return false;
      }
      this.lobbyRetryDelayMs = 1000;
      return true;
    } catch (error) {
      console.error('D2 Survivors lobby connection failed', error);
      if (this.lobbyHub === hub) {
        this.lobbyHub = null;
        this.scheduleLobbyReconnect();
      }
      return false;
    }
  }

  private scheduleLobbyReconnect(): void {
    if (this.lobbyReconnectTimer !== null) return;
    const delay = this.lobbyRetryDelayMs;
    this.lobbyRetryDelayMs = Math.min(delay * 2, 30000);
    this.lobbyReconnectTimer = setTimeout(() => {
      this.lobbyReconnectTimer = null;
      void this.connectLobby();
    }, delay);
  }

  private clearLobbyReconnect(): void {
    if (this.lobbyReconnectTimer === null) return;
    clearTimeout(this.lobbyReconnectTimer);
    this.lobbyReconnectTimer = null;
  }

  async disconnectLobby(): Promise<void> {
    this.lobbyGeneration += 1;
    this.clearLobbyReconnect();
    this.lobbyRetryDelayMs = 1000;
    const hub = this.lobbyHub;
    this.lobbyHub = null;
    if (!hub) return;
    try { await hub.stop(); } catch { }
  }

  ngOnDestroy(): void {
    void this.disconnectLobby();
  }

  private async post<T>(url: string, body: unknown, sessionToken?: string, keepalive = false): Promise<D2ApiResult<T>> {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (sessionToken) headers['Encrypted-UserId'] = sessionToken;
      const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), keepalive });
      if (!response.ok) return { ok: false, data: null, status: response.status };
      const text = await response.text();
      return { ok: true, data: text ? (JSON.parse(text) as T) : null };
    } catch (error) {
      console.error(`D2 Survivors request failed: ${url}`, error);
      return { ok: false, data: null, status: 0 };
    }
  }

  /** Whole-character progress for the signed-in account (gold, gear, stash,
   *  per-class profiles and any run in flight). */
  getProgress(userId: number, sessionToken: string) {
    return this.post<D2ProgressData>('/d2survivors/getprogress', { userId }, sessionToken);
  }

  saveProgress(userId: number, payload: string, sessionToken: string, keepalive = false) {
    return this.post<unknown>('/d2survivors/saveprogress', { userId, payload }, sessionToken, keepalive);
  }

  /** Per-account game options (debug flags, sound level, brightness). */
  getOptions(userId: number, sessionToken: string) {
    return this.post<D2OptionsData>('/d2survivors/getoptions', { userId }, sessionToken);
  }

  saveOptions(userId: number, payload: string, sessionToken: string) {
    return this.post<unknown>('/d2survivors/saveoptions', { userId, payload }, sessionToken);
  }

  /** Activity heartbeat so a live run shows in Currently Playing. */
  touchActivity(userId: number, sessionToken: string) {
    return this.post<{ ok: boolean }>('/d2survivors/touch', { userId }, sessionToken);
  }

  getLeaderboard(limit = 12) {
    return this.post<D2LeaderboardEntry[]>('/d2survivors/leaderboard', limit);
  }

  getLobbyHistory(limit = 60) {
    return this.post<D2LobbyMessage[]>('/d2survivors/lobbyhistory', limit);
  }

  sendLobbyMessage(userId: number, message: string, sessionToken: string) {
    return this.post<D2LobbyMessage>('/d2survivors/lobbymessage', { userId, message }, sessionToken);
  }
}
