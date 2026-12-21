import { Injectable } from '@angular/core';

export interface WeaverProject {
  name: string;
  path: string;
  description?: string;
}

export interface WeaverCard {
  id: string;
  text?: string;
  title?: string;
  Text?: string;
  filePath?: string;
  FilePath?: string;
  priority?: string;
  createdAt?: string;
  ready?: boolean;
  autoPr?: boolean;
  prStatus?: { status: string; branch?: string; prUrl?: string; originalBranch?: string; error?: string };
  attached?: string[];
  agentAnalysis?: any;
  agentLog?: any[];
  agentRunning?: boolean;
  agentPhase?: string;
  agentThinking?: string;
  agentSummary?: string;
  _plan?: { summary?: string; items?: { file: string; change: string; done: boolean }[] };
  _fromSuggestion?: boolean;
  _suggestionSourceCardId?: string;
  _suggestions?: any[];
  _suggestionsRequested?: boolean;
  _suggestionsGenerating?: boolean;
  _suggestionsError?: string;
}

export interface WeaverHeartbeatStatus {
  clientId: string;
  status: string;
  lastHeartbeat: string;
  kanbanData?: string;
  settingsData?: string;
  settingsUpdatedAt?: string;
  weaverAddress?: string;
  remoteIp?: string;
  fileRequests?: any[];
}

export interface WeaverRanking {
  rank: number;
  userId: number;
  username: string;
  rankTitle: string;
  score: number;
  sharesRank?: boolean;
  lastHeartbeat: string;
  status: string;
}

export interface WeaverRemoteCommand {
  id: number;
  command: string;
  status?: string;
  params?: any;
  parameters?: string;
  createdAt: string;
}

export interface AddCommandResult {
  id: number;
  status: string;
}

export interface IdeFileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
}

export interface IdeTab {
  path: string;
  content: string;
  originalContent: string;
  dirty: boolean;
  loading: boolean;
}

export interface BenchmarkEntry {
  id: number;
  userId: number;
  date: string;
  benchmark: string;
  steps: number;
  score: number;
  status: string;
  duration: string;
  model: string;
  os: string;
  cpu: string;
  ram: string;
  gpu: string;
}

export interface EditorState {
  currentFile: string | null;
  openFiles: string[];
  content: string;
  dirty: boolean;
}

export interface KanbanPayload {
  projects: WeaverProject[];
  state: { todo: WeaverCard[]; doing: WeaverCard[]; done: WeaverCard[]; archived: WeaverCard[] };
  agentActive: boolean;
  agentPhase: string;
  agentThinking: string;
  agentSummary: string;
  activeCardId: string | null;
  activeCardText: string;
}

@Injectable({ providedIn: 'root' })
export class WeaverService {
  clientId = '';

  async autoLogin(): Promise<string | null> {
    try {
      const res = await fetch('/weaver/auto-login', { method: 'POST' });
      if (!res.ok) return null;
      const data = await res.json();
      return data.token;
    } catch { return null; }
  }

  async login(username: string, password: string): Promise<{ token: string }> {
    const res = await fetch('/weaver/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Username: username, Password: password }),
    });
    if (!res.ok) throw new Error('Login failed');
    return res.json();
  }

  async getHeartbeatStatus(token: string, userId: number): Promise<WeaverHeartbeatStatus> {
    const res = await fetch(`/weaver/heartbeat/status?token=${encodeURIComponent(token)}&userId=${userId}`);
    if (!res.ok) {
      if (res.status === 401) {
        throw new Error('UNAUTHORIZED');
      }
      throw new Error('Failed to fetch heartbeat status');
    }
    return res.json();
  }

  async getRankings(token: string): Promise<WeaverRanking[]> {
    const res = await fetch(`/weaver/rankings?token=${encodeURIComponent(token)}`);
    if (!res.ok) {
      if (res.status === 401) {
        throw new Error('UNAUTHORIZED');
      }
      throw new Error('Failed to fetch rankings');
    }
    return res.json();
  }

  async getCommands(token: string): Promise<WeaverRemoteCommand[]> {
    let url = `/weaver/commands?token=${encodeURIComponent(token)}`;
    if (this.clientId) url += `&clientId=${encodeURIComponent(this.clientId)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Failed to fetch commands');
    return res.json();
  }

  async cancelCommand(token: string, commandId: number): Promise<void> {
    const res = await fetch('/weaver/commands/ack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Token: token, CommandId: commandId, Status: 'cancelled' }),
    });
    if (!res.ok) throw new Error('Failed to cancel command');
  }

  async addCommand(token: string, command: string, params?: any): Promise<AddCommandResult | null> {
    const res = await fetch('/weaver/commands/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Token: token, ClientId: this.clientId || '', Command: command, Params: params ? JSON.stringify(params) : '' }),
    });
    if (!res.ok) return null;
    return res.json();
  }

  async updateCommandParams(token: string, commandId: number, params: any): Promise<boolean> {
    try {
      const res = await fetch('/weaver/commands/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ Token: token, CommandId: commandId, Params: JSON.stringify(params) }),
      });
      return res.ok;
    } catch { return false; }
  }

  async saveSettings(token: string, settingsData: string): Promise<boolean> {
    try {
      const res = await fetch('/weaver/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ Token: token, SettingsData: settingsData }),
      });
      return res.ok;
    } catch { return false; }
  }

  async getSettings(token: string): Promise<{ settingsData?: string; updatedAt?: string } | null> {
    try {
      const res = await fetch(`/weaver/settings?token=${encodeURIComponent(token)}`);
      if (!res.ok) return null;
      return res.json();
    } catch { return null; }
  }

  // ── File request table flow ────────────────────────────────────────────────
  // Creates a file request in the BugHosted database, then polls until the
  // Weaver backend processes and fulfills it. Works through NAT because the
  // Weaver's polling loop picks up pending requests, processes them locally,
  // and stores the result.

  async requestFile(sessionToken: string, clientId: string, type: string, path: string, content?: string): Promise<{ id: number; status: string; result?: string; cached?: boolean } | null> {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (sessionToken) headers['Encrypted-UserId'] = sessionToken;
      const res = await fetch('/bughosted/fs/request', {
        method: 'POST',
        headers,
        body: JSON.stringify({ clientId, type, path, content }),
      });
      if (!res.ok) return null;
      return res.json();
    } catch { return null; }
  }

  async pollFileResult(sessionToken: string, id: number, timeoutMs = 15000): Promise<{ status: string; result?: string } | null> {
    const headers: Record<string, string> = {};
    if (sessionToken) headers['Encrypted-UserId'] = sessionToken;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`/bughosted/fs/requests/result?id=${id}`, { headers });
        if (!res.ok) return null;
        const data = await res.json();
        if (data.status === 'fulfilled') return data;
        if (data.status === 'error') return data;
      } catch { }
      await new Promise(r => setTimeout(r, 500));
    }
    return null;
  }

  // ── File Hints ──────────────────────────────────────────────────────

  async getFileHints(token: string): Promise<any[]> {
    try {
      const res = await fetch(`/weaver/fileHints?token=${encodeURIComponent(token)}`);
      if (!res.ok) return [];
      return res.json();
    } catch { return []; }
  }

  async saveFileHints(token: string, hints: any[]): Promise<boolean> {
    try {
      const res = await fetch('/weaver/fileHints', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ Token: token, Hints: hints }),
      });
      return res.ok;
    } catch { return false; }
  }

  // Project file skeleton: every file path the localhost Weaver has synced to
  // the DB (edits + file requests + directory listings).
  async getFileSkeleton(token: string, project?: string): Promise<string[]> {
    try {
      let url = `/weaver/fileSkeleton?token=${encodeURIComponent(token)}`;
      if (project) url += `&project=${encodeURIComponent(project)}`;
      const res = await fetch(url);
      if (!res.ok) return [];
      return res.json();
    } catch { return []; }
  }

  async getBenchmarks(token: string): Promise<BenchmarkEntry[]> {
    const res = await fetch(`/weaver/benchmarks?token=${encodeURIComponent(token)}`);
    if (!res.ok) throw new Error('Failed to fetch benchmarks');
    return res.json();
  }

  async addBenchmark(token: string, benchmark: any): Promise<{ message: string; userId: number }> {
    const res = await fetch('/weaver/addbenchmark', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Token: token, ...benchmark }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to add benchmark');
    }
    return res.json();
  }
}
