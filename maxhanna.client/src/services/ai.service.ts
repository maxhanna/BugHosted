// user.service.ts
import { Injectable } from '@angular/core';
import { User } from './datacontracts/user/user';
import { Observable } from 'rxjs/internal/Observable';
import { HttpClient } from '@angular/common/http';

export type ChatIntent =
  | 'text-to-picture'
  | 'picture-to-picture'
  | 'video-to-picture'
  | 'model3d-to-picture'
  | 'picture-to-video'
  | 'text-to-video'
  | 'video-to-video'
  | 'text-to-model3d'
  | 'model3d-to-model3d'
  | 'text-to-song'
  | 'song-to-song'
  | 'text-to-sound'
  | 'sound-to-sound'
  | 'chat';

export interface AiChatMessage {
  role: string;
  content: string | any[];
}

export interface HostAiStoredChatMessage {
  role: string;
  kind?: string;
  content: string;
  durationMs?: number;
  createdAt?: number;
}

export interface HostAiChatOptions {
  /** A local model name, e.g. gemma4 or gemma3:1b. */
  model?: string;
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  seed?: number;
  /** One instruction the model must keep for the whole talk. */
  system?: string;
}

export interface HostAiImageOptions {
  width?: number;
  height?: number;
  steps?: number;
  cfg?: number;
  guidance?: number;
  /** Picture-to-picture strength: 1 repaints all, 0.05 keeps the base. */
  denoise?: number;
  seed?: number;
  negativePrompt?: string;
  /** False sends the prompt as typed, with no rewriting pass. */
  enhance?: boolean;
  /** The URL of an earlier generated 3D model, for model3d-to-picture. */
  initModelUrl?: string;
}

export interface HostAiVideoOptions {
  /** Clip length in seconds, 1..32. Longer clips are made as 8-second parts. */
  seconds?: number;
  /** Frame width in pixels, 256..1280 in steps of 16. */
  width?: number;
  /** Frame height in pixels, 256..1280 in steps of 16. */
  height?: number;
  /** A reference video as a data URL, for video-to-video (motion guide). */
  initVideo?: string;
  /** A reference picture as a data URL: first frame, or new subject with a video. */
  initImage?: string;
  /** What the video must not show. */
  negativePrompt?: string;
  /** A fixed seed; 0 or empty is random. */
  seed?: number;
  /** Prompt guidance (CFG). */
  guidance?: number;
  /** Sampler steps per part. */
  steps?: number;
  /** fast (default) or quality: how many steps each part uses. */
  quality?: 'fast' | 'quality';
  /** Edit strength for video-to-video: 1 changes all, lower keeps more of the guide. */
  denoise?: number;
  /** True to rewrite the prompt with the text model first; default sends it as typed. */
  enhance?: boolean;
  /** Swap mask PNG (white marks the area to replace) with a video and a picture. */
  mask?: string;
  /** Optional sound prompt: ambience or effects added to the MP4. */
  sound?: string;
}

export interface HostAiStoredChat {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: HostAiStoredChatMessage[];
  memory: string[];
  chat: any[];
}

export interface NpcChatStreamRequest {
  userId: number;
  npc: string;
  slug: string;
  act: number;
  area: string;
  difficulty: string;
  playerName: string;
  playerClass: string;
  playerLevel: number;
  playerHealthPercent: number;
  completedQuests: string[];
  openQuests: string[];
  message: string;
}

@Injectable({
  providedIn: 'root'
})
export class AiService {
  /**
   * Sends a text chat to /ai/chatmessage and returns the assistant's reply.
   * Pass a string for one message, or a full message list to keep history.
   */
  async chatMessage(
    message: string | AiChatMessage[],
    history: AiChatMessage[] = [],
    options: HostAiChatOptions = {},
    onToken?: (token: string) => void,
    signal?: AbortSignal,
  ): Promise<string> {
    const asked: AiChatMessage[] = typeof message === 'string'
      ? [...history, { role: 'user', content: message }]
      : message;
    const messages: AiChatMessage[] = options.system
      ? [{ role: 'system', content: options.system }, ...asked]
      : asked;
    // With onToken the server streams the reply as event: token frames, so the
    // caller can show the answer while the model is still writing it.
    const streaming = typeof onToken === 'function';

    const response = await fetch('/ai/chatmessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages,
        model: options.model,
        temperature: options.temperature,
        topP: options.topP,
        maxTokens: options.maxTokens,
        seed: options.seed,
        stream: streaming,
      }),
      signal,
    });

    if (streaming) {
      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new Error(errorText || `Chat AI returned ${response.status}`);
      }
      const streamed = await this.readEventStream(response, onToken!);
      if (!streamed.trim()) throw new Error('The chat AI returned no reply.');
      return streamed;
    }

    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(data?.error ?? `Chat AI returned ${response.status}`);
    }

    const reply = data?.choices?.[0]?.message?.content;
    if (typeof reply !== 'string' || !reply.trim()) {
      throw new Error('The chat AI returned no reply.');
    }
    return reply;
  }

  async sendMessage(userId: number, skipSave = false, message: string, encryptedUserId: string, maxCount?: number, fileId?: number) {
    try {
      const response = await fetch('/ai/sendmessagetoai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Encrypted-UserId': encryptedUserId,
        },
        body: JSON.stringify({ UserId: userId, Message: message, SkipSave: skipSave, MaxCount: maxCount ?? 0, FileId: fileId }),
      });
      return response.json();
    } catch (error) {
      console.error('Error in AI streaming response:', error);
      throw error;
    }
  }

  /**
   * Streams a text query answer token-by-token over SSE (event: token {text},
   * finishing with event: done {reply}). Mirrors planter.service's
   * identifyPlantStream consumer. Resolves with the full reply text.
   */
  async sendMessageStream(
    userId: number,
    skipSave: boolean,
    message: string,
    encryptedUserId: string,
    onToken: (token: string) => void,
    maxCount?: number,
    fileId?: number,
    signal?: AbortSignal,
    options: HostAiChatOptions = {}
  ): Promise<string | null> {
    try {
      const response = await fetch('/ai/streamchat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Encrypted-UserId': encryptedUserId,
        },
        body: JSON.stringify({
          UserId: userId,
          Message: message,
          SkipSave: skipSave,
          MaxCount: maxCount ?? 0,
          FileId: fileId,
          Model: options.model,
          Temperature: options.temperature,
          TopP: options.topP,
          MaxTokens: options.maxTokens,
          Seed: options.seed,
        }),
        signal,
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(errorText || `HTTP ${response.status}`);
      }

      const reply = await this.readEventStream(response, onToken);
      return reply || null;
    } catch (error: any) {
      if (error?.name === 'AbortError') return null;
      console.error('Error in AI streaming response:', error);
      throw error;
    }
  }

  /**
   * Streams a town NPC's reply from /ai/npcchatstream token-by-token and
   * resolves with the full reply text.
   */
  async npcChatStream(
    request: NpcChatStreamRequest,
    onToken: (token: string) => void,
    sessionToken?: string,
    signal?: AbortSignal,
  ): Promise<string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (sessionToken) headers['Encrypted-UserId'] = sessionToken;
    const response = await fetch('/ai/npcchatstream', {
      method: 'POST',
      headers,
      body: JSON.stringify(request),
      signal,
    });
    if (!response.ok) throw new Error(`NPC chat returned ${response.status}`);
    return this.readEventStream(response, onToken);
  }

  /**
   * Reads the server's event-stream reply (event: token / done / error) and
   * calls onToken for each token. Resolves with the full reply text.
   */
  private async readEventStream(
    response: Response,
    onToken: (token: string) => void,
  ): Promise<string> {
    const reader = response.body?.getReader();
    if (!reader) throw new Error('No response body');

    const decoder = new TextDecoder();
    let buffer = '';
    let fullReply = '';
    let streamError: string | null = null;
    // Keep the current event name across reads. A network chunk can split
    // "event: token" and "data: {...}" into two separate reads.
    let currentEvent = '';

    const handleLine = (rawLine: string) => {
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
      if (line === '') {
        currentEvent = '';
        return;
      }
      if (line.startsWith('event:')) {
        currentEvent = line.substring(6).trim();
      } else if (line.startsWith('data:')) {
        const data = line.substring(5).trimStart();
        try {
          const parsed = JSON.parse(data);
          if (currentEvent === 'token' && parsed.text) {
            fullReply += parsed.text;
            onToken(parsed.text);
          } else if (currentEvent === 'done' && parsed.reply) {
            fullReply = parsed.reply;
          } else if (currentEvent === 'error') {
            streamError = parsed.error || 'Unknown streaming error';
          }
        } catch { /* skip malformed JSON */ }
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) handleLine(line);
    }

    // Flush any final line or pending bytes from the stream.
    buffer += decoder.decode();
    if (buffer) {
      for (const line of buffer.split('\n')) handleLine(line);
    }

    if (streamError) throw new Error(streamError);
    return fullReply;
  }

  /**
   * Draws one picture on the server's image model. Throws with the server's
   * reason. A base image (a data URL) draws from that picture instead.
   */
  async generateImage(
    userId: number,
    message: string,
    initImage?: string | null,
    progressId?: string,
    options: HostAiImageOptions = {},
  ): Promise<{ imageUrl?: string; ImageUrl?: string; prompt?: string; Prompt?: string; ImageToImage?: boolean; durationMs?: number; DurationMs?: number }> {
    const response = await fetch(`/ai/generateimagewithai`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        UserId: userId,
        Message: message,
        InitImage: initImage || null,
        ProgressId: progressId || null,
        Width: options.width,
        Height: options.height,
        Steps: options.steps,
        Cfg: options.cfg,
        Guidance: options.guidance,
        Denoise: options.denoise,
        Seed: options.seed,
        NegativePrompt: options.negativePrompt,
        Enhance: options.enhance,
        InitModelUrl: options.initModelUrl || null,
      }),
    });

    const reply = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(reply?.error ?? `The picture server answered ${response.status}.`);
    }
    return reply ?? {};
  }


  /**
   * Makes one song with words on the server's song model (ACE-Step 1.5). Throws
   * with the server's reason.
   */
  async generateSong(
    userId: number,
    message: string,
    progressId?: string,
    seconds?: number,
  ): Promise<{ songUrl?: string; SongUrl?: string; prompt?: string; Prompt?: string; lyrics?: string; Lyrics?: string; seconds?: number; durationMs?: number; DurationMs?: number }> {
    const response = await fetch('/ai/generatesongwithai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        UserId: userId,
        Message: message,
        ProgressId: progressId || null,
        Seconds: seconds,
      }),
    });
    const reply = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(reply?.error ?? `The music server answered ${response.status}.`);
    }
    return reply ?? {};
  }

  /**
   * Makes one sound effect or piece of ambience on the server's sound model
   * (Stable Audio Open). Throws with the server's reason.
   */
  async generateSound(
    userId: number,
    message: string,
    progressId?: string,
    seconds?: number,
  ): Promise<{ soundUrl?: string; SoundUrl?: string; prompt?: string; Prompt?: string; seconds?: number; durationMs?: number; DurationMs?: number }> {
    const response = await fetch('/ai/generatesoundwithai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        UserId: userId,
        Message: message,
        ProgressId: progressId || null,
        Seconds: seconds,
      }),
    });
    const reply = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(reply?.error ?? `The sound server answered ${response.status}.`);
    }
    return reply ?? {};
  }

  /**
   * Makes one short video on the server's video model (Wan 2.2). Throws with the
   * server's reason.
   */
  async generateVideo(
    userId: number,
    message: string,
    progressId?: string,
    options: HostAiVideoOptions = {},
  ): Promise<{ videoUrl?: string; VideoUrl?: string; prompt?: string; Prompt?: string; seconds?: number; durationMs?: number; DurationMs?: number; imageToVideo?: boolean; ImageToVideo?: boolean; videoToVideo?: boolean; VideoToVideo?: boolean; parts?: number; Parts?: number; promptRewritten?: boolean; PromptRewritten?: boolean; sound?: boolean; Sound?: boolean; parameters?: Record<string, unknown>; Parameters?: Record<string, unknown> }> {
    let response: Response;
    try {
      response = await fetch('/ai/generatevideowithai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          UserId: userId,
          Message: message,
          ProgressId: progressId || null,
          Seconds: options.seconds,
          Width: options.width,
          Height: options.height,
          InitVideo: options.initVideo,
          InitImage: options.initImage,
          NegativePrompt: options.negativePrompt,
          Seed: options.seed,
          Guidance: options.guidance,
          Steps: options.steps,
          Quality: options.quality,
          Denoise: options.denoise,
          Enhance: options.enhance,
          Mask: options.mask,
          Sound: options.sound,
        }),
      });
    } catch {
      throw new Error(
        'The connection closed before the video was ready. The server may still be making it.',
      );
    }
    const reply = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(reply?.error ?? `The video server answered ${response.status}.`);
    }
    return reply ?? {};
  }

  /** Wait before the next video of this length, for the advanced video panel countdown. */
  async getVideoCooldown(
    userId: number,
    seconds: number,
  ): Promise<{ remainingSeconds: number; seconds?: number }> {
    const response = await fetch(
      `/ai/videocooldown?userId=${encodeURIComponent(userId)}&seconds=${encodeURIComponent(seconds)}`,
      { cache: 'no-store' },
    );
    if (!response.ok) throw new Error(`Could not load the video wait time (${response.status}).`);
    const body = await response.json().catch(() => null);
    return {
      remainingSeconds: Number(body?.remainingSeconds ?? body?.RemainingSeconds) || 0,
      seconds: Number(body?.seconds ?? body?.Seconds) || undefined,
    };
  }

  /**
   * Makes one 3D model on the server. With a picture, the server uses that
   * picture as the reference. With an earlier model URL, the server renders
   * that model, edits the render, and builds the next model. With text only,
   * it draws a reference picture first, then runs the TRELLIS.2 / Pixal3D
   * ComfyUI workflow.
   */
  async generate3DModel(
    userId: number,
    message: string,
    progressId?: string,
    initImage?: string | null,
    initModelUrl?: string | null,
  ): Promise<{ modelUrl?: string; ModelUrl?: string; prompt?: string; Prompt?: string; format?: string; Format?: string; fromImage?: boolean; FromImage?: boolean; fromModel?: boolean; FromModel?: boolean; durationMs?: number; DurationMs?: number }> {
    const response = await fetch('/ai/generate3dwithai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        UserId: userId,
        Message: message,
        ProgressId: progressId || null,
        InitImage: initImage || null,
        InitModelUrl: initModelUrl || null,
      }),
    });
    const reply = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(reply?.error ?? `The 3D server answered ${response.status}.`);
    }
    return reply ?? {};
  }

  /** One fast classifier call: what should handle this message? */
  async classifyMessage(
    message: string,
    hasImage: boolean,
    userId: number,
    context: { video?: boolean; model3d?: boolean; song?: boolean; sound?: boolean; attachedImage?: boolean; recentVideo?: boolean; lastVideoPrompt?: string } = {},
  ): Promise<ChatIntent> {
    const response = await fetch('/ai/classifymessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        Message: message,
        HasImage: hasImage,
        HasAttachedImage: context.attachedImage === true,
        HasVideo: context.video === true,
        HasGeneratedVideo: context.recentVideo === true,
        LastVideoPrompt: context.lastVideoPrompt || null,
        HasModel3d: context.model3d === true,
        HasSong: context.song === true,
        HasSound: context.sound === true,
        UserId: userId,
      }),
    });
    if (!response.ok) throw new Error(`The message classifier answered ${response.status}.`);
    const body = await response.json().catch(() => null);
    const intent = typeof body?.intent === 'string' ? body.intent.toLowerCase() : '';
    if (
      intent === 'text-to-picture' || intent === 'picture-to-picture' ||
      intent === 'video-to-picture' || intent === 'model3d-to-picture' || intent === 'picture-to-video' ||
      intent === 'text-to-video' || intent === 'video-to-video' ||
      intent === 'text-to-model3d' || intent === 'model3d-to-model3d' ||
      intent === 'text-to-song' || intent === 'song-to-song' ||
      intent === 'text-to-sound' || intent === 'sound-to-sound' ||
      intent === 'chat'
    ) return intent as ChatIntent;
    throw new Error('The message classifier returned an unknown word.');
  }

  async getImageGenerationEstimate(userId: number, encryptedUserId: string): Promise<{ averageMs: number; sampleCount: number }> {
    const response = await fetch(`/ai/getimagegenerationestimate?userId=${encodeURIComponent(userId)}`, {
      headers: { 'Encrypted-UserId': encryptedUserId },
    });
    if (!response.ok) throw new Error(`Could not load the picture time estimate (${response.status}).`);
    const body = await response.json().catch(() => null);
    return {
      averageMs: Number(body?.averageMs) || 0,
      sampleCount: Number(body?.sampleCount) || 0,
    };
  }

  async getImageProgress(progressId: string): Promise<{ percent: number; stage: string; done: boolean; prompt?: string; parameters?: Record<string, unknown> }> {
    const response = await fetch(`/ai/imageprogress/${encodeURIComponent(progressId)}`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Could not load the picture progress (${response.status}).`);
    const body = await response.json().catch(() => null);
    return {
      percent: Number(body?.percent) || 0,
      stage: String(body?.stage ?? ''),
      done: body?.done === true,
      prompt: typeof body?.prompt === 'string' && body.prompt ? body.prompt : undefined,
      parameters: body?.parameters && typeof body.parameters === 'object' ? body.parameters : undefined,
    };
  }

  /** Ask the server to stop one running generation (picture, video, 3D, song, sound). */
  async cancelGeneration(progressId: string): Promise<boolean> {
    const response = await fetch('/ai/cancelgeneration', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ProgressId: progressId }),
    });
    if (!response.ok) throw new Error(`Could not cancel the generation (${response.status}).`);
    const body = await response.json().catch(() => null);
    return body?.cancelled === true || body?.Cancelled === true;
  }

  async getChats(userId: number, encryptedUserId: string): Promise<HostAiStoredChat[]> {
    const response = await fetch(`/ai/getchats?userId=${encodeURIComponent(userId)}`, {
      headers: { 'Encrypted-UserId': encryptedUserId },
    });
    if (!response.ok) throw new Error(`Could not load chats (${response.status}).`);
    const rows = await response.json();
    return Array.isArray(rows) ? rows : [];
  }

  async syncChats(userId: number, chats: HostAiStoredChat[], encryptedUserId: string): Promise<void> {
    const response = await fetch('/ai/syncchats', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Encrypted-UserId': encryptedUserId,
      },
      body: JSON.stringify({ UserId: userId, Chats: chats }),
    });
    if (!response.ok) throw new Error(`Could not save chats (${response.status}).`);
  }

  async deleteChat(userId: number, chatId: string, encryptedUserId: string): Promise<void> {
    const response = await fetch(
      `/ai/deletechat?userId=${encodeURIComponent(userId)}&chatId=${encodeURIComponent(chatId)}`,
      { method: 'DELETE', headers: { 'Encrypted-UserId': encryptedUserId } },
    );
    if (!response.ok) throw new Error(`Could not delete the chat (${response.status}).`);
  }

  async submitHostAiFeedback(
    userId: number,
    rating: 'up' | 'down',
    comment: string,
    encryptedUserId: string,
    message?: string,
    conversationId?: string,
  ): Promise<boolean> {
    try {
      const response = await fetch('/ai/hostaifeedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Encrypted-UserId': encryptedUserId,
        },
        body: JSON.stringify({
          UserId: userId,
          Rating: rating,
          Comment: comment,
          Message: message,
          ConversationId: conversationId,
        }),
      });
      return response.ok;
    } catch (error) {
      console.error('Error saving HostAI feedback:', error);
      return false;
    }
  }

  async deleteAllChats(userId: number, encryptedUserId: string): Promise<void> {
    const response = await fetch(`/ai/deletechats?userId=${encodeURIComponent(userId)}`, {
      method: 'DELETE',
      headers: { 'Encrypted-UserId': encryptedUserId },
    });
    if (!response.ok) throw new Error(`Could not delete the chats (${response.status}).`);
  }

  async getMarketSentiment(startDate?: string, endDate?: string) {
    try {
      const body = JSON.stringify({ startDate, endDate });

      const response = await fetch('/ai/getmarketsentiment', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body,
      });

      // Check for empty response
      const contentLength = response.headers.get('content-length');
      if (!response.ok || contentLength === '0') {
        return null;
      }
      // Try to parse JSON, handle empty/invalid
      try {
        return await response.json();
      } catch (jsonErr) {
        console.error('Market sentiment: invalid JSON response', jsonErr);
        return null;
      }
    } catch (error) {
      console.error('Failed to get market sentiment:', error);
      return null;
    }
  }

  async analyzeWallet(userId: number, walletAddress: string, currency: string | undefined, encryptedUserId: string, maxCount?: number) {
    try {
      const body = { UserId: userId, WalletAddress: walletAddress, Currency: currency ?? 'btc', MaxCount: maxCount ?? 600, SkipSave: false };
      const response = await fetch('/ai/analyzewallet', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Encrypted-UserId': encryptedUserId,
        },
        body: JSON.stringify(body),
      });
      return await response.json();
    } catch (error) {
      console.error('Error calling AnalyzeWallet:', error);
      throw error;
    }
  }

  async analyzeCoin(userId: number, coin: string, encryptedUserId: string, maxCount?: number) {
    try {
      const body = { UserId: userId, Coin: coin, MaxCount: maxCount ?? 600, SkipSave: false };
      const response = await fetch('/ai/analyzecoin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Encrypted-UserId': encryptedUserId,
        },
        body: JSON.stringify(body),
      });
      return await response.json();
    } catch (error) {
      console.error('Error calling AnalyzeCoin:', error);
      throw error;
    }
  }

  parseMessage(message: string): string {
    if (!message) return '';

    const preBlocks: string[] = [];

    // 1) Code fences: ```lang\n...\n```
    message = message.replace(/```(\w+)?\n([\s\S]*?)```/g, (_, lang = '', code) => {
      const safeCode = this.escapeHTML(code);
      preBlocks.push(`<pre><code class="language-${lang}">${safeCode}</code></pre>`);
      return `<pre-placeholder-${preBlocks.length - 1}>`;
    });

    // =========================================================
    // Superscript / subscript handling (HTML tags + shorthands)
    // =========================================================
    const supBlocks: string[] = [];
    const subBlocks: string[] = [];

    // 1a) REAL <sup>...</sup>
    message = message.replace(/<\s*sup\s*>([\s\S]*?)<\s*\/\s*sup\s*>/gi, (_, inner) => {
      const safeInner = this.escapeHTML(inner);
      supBlocks.push(`<sup>${safeInner}</sup>`);
      return `<sup-placeholder-${supBlocks.length - 1}>`;
    });

    // 1b) REAL <sub>...</sub>
    message = message.replace(/<\s*sub\s*>([\s\S]*?)<\s*\/\s*sub\s*>/gi, (_, inner) => {
      const safeInner = this.escapeHTML(inner);
      subBlocks.push(`<sub>${safeInner}</sub>`);
      return `<sub-placeholder-${subBlocks.length - 1}>`;
    });

    // 1c) ESCAPED &lt;sup&gt;...&lt;/sup&gt;
    message = message.replace(/&lt;\s*sup\s*&gt;([\s\S]*?)&lt;\s*\/\s*sup\s*&gt;/gi, (_, inner) => {
      const safeInner = this.escapeHTML(inner);
      supBlocks.push(`<sup>${safeInner}</sup>`);
      return `<sup-placeholder-${supBlocks.length - 1}>`;
    });

    // 1d) ESCAPED &lt;sub&gt;...&lt;/sub&gt;
    message = message.replace(/&lt;\s*sub\s*&gt;([\s\S]*?)&lt;\s*\/\s*sub\s*&gt;/gi, (_, inner) => {
      const safeInner = this.escapeHTML(inner);
      subBlocks.push(`<sub>${safeInner}</sub>`);
      return `<sub-placeholder-${subBlocks.length - 1}>`;
    });

    // 1e) Shorthands: ^sup^ and ~sub~  (avoid spanning newlines)
    message = message.replace(/\^([^^\n]+)\^/g, (_, inner) => {
      const safeInner = this.escapeHTML(inner);
      supBlocks.push(`<sup>${safeInner}</sup>`);
      return `<sup-placeholder-${supBlocks.length - 1}>`;
    });

    message = message.replace(/~([^~\n]+)~/g, (_, inner) => {
      const safeInner = this.escapeHTML(inner);
      subBlocks.push(`<sub>${safeInner}</sub>`);
      return `<sub-placeholder-${subBlocks.length - 1}>`;
    });

    // 2) Escape everything else (IMPORTANT: placeholders are not escaped)
    message = message
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    // 2b) Markdown tables. This runs before code fences are restored, so a
    // table inside a code block stays code.
    message = this.parseMarkdownTables(message);

    // 3) Restore code fences
    message = message.replace(/&lt;pre-placeholder-(\d+)&gt;/g, (_, index) => {
      return preBlocks[parseInt(index, 10)];
    });

    // 4) Restore <sup>/<sub> placeholders (now as real tags)
    message = message
      .replace(/&lt;sup-placeholder-(\d+)&gt;/g, (_, idx) => supBlocks[parseInt(idx, 10)])
      .replace(/&lt;sub-placeholder-(\d+)&gt;/g, (_, idx) => subBlocks[parseInt(idx, 10)]);

    // 5) Markdown-like formatting (unchanged from your code)
    message = message.replace(/^###### (.*$)/gim, '<h6>$1</h6>')
      .replace(/^##### (.*$)/gim, '<h5>$1</h5>')
      .replace(/^#### (.*$)/gim, '<h4>$1</h4>')
      .replace(/^### (.*$)/gim, '<h3>$1</h3>')
      .replace(/^## (.*$)/gim, '<h2>$1</h2>')
      .replace(/^# (.*$)/gim, '<h1>$1</h1>');

    message = message.replace(/^&gt; (.*$)/gim, '<blockquote>$1</blockquote>');
    message = message.replace(/^\s*[-*] (.*$)/gim, '<li>$1</li>');
    message = message.replace(/(<li>.*<\/li>)/gims, '<ul>$1</ul>');
    message = message.replace(/\*\*(.*?)\*\*/g, '<b>$1</b>');
    message = message.replace(/__(.*?)__/g, '<b>$1</b>');
    message = message.replace(/\*(.*?)\*/g, '<i>$1</i>');
    message = message.replace(/_(.*?)_/g, '<i>$1</i>');
    message = message.replace(/`([^`]+)`/g, '<code>$1</code>');
    message = message.replace(/\[([^\]]+)\]\((https?:\/\/[^\s]+)\)/g, '<a href="$2" target="_blank">$1</a>');
    message = message.replace(/!\[([^\]]*)\]\((https?:\/\/[^\s]+)\)/g, '<img src="$2" alt="$1">');
    message = message.replace(/\n/g, '<br>');

    return message;
  }

  /** Turn GitHub-style markdown tables into real HTML tables. */
  private parseMarkdownTables(message: string): string {
    const lines = message.split('\n');
    const output: string[] = [];
    for (let index = 0; index < lines.length; index += 1) {
      const headerLine = lines[index].trim();
      const separatorLine = lines[index + 1]?.trim() ?? '';
      if (!this.isMarkdownTableRow(headerLine) || !this.isMarkdownTableSeparator(separatorLine)) {
        output.push(lines[index]);
        continue;
      }
      const headers = this.splitMarkdownTableRow(headerLine);
      const separators = this.splitMarkdownTableRow(separatorLine);
      if (headers.length < 2 || separators.length !== headers.length) {
        output.push(lines[index]);
        continue;
      }
      const rows: string[][] = [];
      let rowIndex = index + 2;
      while (rowIndex < lines.length) {
        const rowLine = lines[rowIndex].trim();
        if (!this.isMarkdownTableRow(rowLine) || this.isMarkdownTableSeparator(rowLine)) break;
        const cells = this.splitMarkdownTableRow(rowLine);
        if (cells.length !== headers.length) break;
        rows.push(cells);
        rowIndex += 1;
      }
      const alignments = separators.map((separator) => {
        const left = separator.startsWith(':');
        const right = separator.endsWith(':');
        if (left && right) return 'center';
        if (right) return 'right';
        return 'left';
      });
      const alignAttribute = (column: number) =>
        alignments[column] === 'center'
          ? ' style="text-align:center"'
          : alignments[column] === 'right'
            ? ' style="text-align:right"'
            : '';
      const headerHtml = headers
        .map((cell, column) => `<th${alignAttribute(column)}>${cell}</th>`)
        .join('');
      const bodyHtml = rows
        .map((row) => `<tr>${row.map((cell, column) => `<td${alignAttribute(column)}>${cell}</td>`).join('')}</tr>`)
        .join('');
      output.push(`<div class="ai-markdown-table-wrap"><table class="ai-markdown-table"><thead><tr>${headerHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`);
      index = rowIndex - 1;
    }
    return output.join('\n');
  }

  private isMarkdownTableRow(line: string): boolean {
    if (!line.includes('|')) return false;
    return this.splitMarkdownTableRow(line).length >= 2;
  }

  private isMarkdownTableSeparator(line: string): boolean {
    if (!line.includes('|')) return false;
    const cells = this.splitMarkdownTableRow(line);
    return cells.length >= 2 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
  }

  private splitMarkdownTableRow(line: string): string[] {
    const escapedPipe = '\u0000';
    let row = line.trim().replace(/\\\|/g, escapedPipe);
    if (row.startsWith('|')) row = row.slice(1);
    if (row.endsWith('|')) row = row.slice(0, -1);
    return row
      .split('|')
      .map((cell) => cell.replace(new RegExp(escapedPipe, 'g'), '|').trim());
  }

  private escapeHTML(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  } 
}
