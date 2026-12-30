import { Injectable } from '@angular/core';
import { FileService } from './file.service';
import { Core, System } from '../app/emulator/emulator-types';


export interface SaveUploadResponse {
  ok: boolean;
  status: number;
  body?: any;
  errorText?: string;
}


@Injectable({
  providedIn: 'root'
})
export class RomService {
  constructor(private fileService: FileService) { }

  /**
   * Download a ROM as a Blob. Uses XHR with responseType="blob" so large ISO
   * files stream straight into browser blob storage instead of being collected
   * into JavaScript arrays (which can exhaust memory on multi-GB PS2 games).
   */
  async getRomFile(
    rom: string,
    userId?: number,
    fileId?: number,
    onProgress?: (loaded: number, total: number) => void
  ): Promise<Blob> {
    return await new Promise<Blob>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/rom/getromfile/${encodeURIComponent(rom)}`, true);
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.responseType = 'blob';

      const statusText = () =>
        `HTTP ${xhr.status || 0}${xhr.statusText ? ` ${xhr.statusText}` : ''}`;

      xhr.onprogress = (event) => {
        if (!onProgress) return;
        const headerSize = Number(xhr.getResponseHeader('X-File-Size') || '0');
        const contentLength = event.lengthComputable ? event.total : 0;
        const total = headerSize || contentLength || event.loaded;
        onProgress(event.loaded, total);
      };

      xhr.onload = async () => {
        if (xhr.status >= 200 && xhr.status < 300 && xhr.response instanceof Blob) {
          resolve(xhr.response);
          return;
        }
        let errorText = '';
        try {
          if (xhr.response instanceof Blob) {
            errorText = (await xhr.response.text()).trim();
          } else if (typeof xhr.response === 'string') {
            errorText = xhr.response.trim();
          }
        } catch { }
        errorText = errorText.replace(/\s+/g, ' ').slice(0, 300);
        reject(new Error(`${statusText()}${errorText ? `: ${errorText}` : ''}`));
      };
      xhr.onerror = () => reject(new Error(`Network error (${statusText()})`));
      xhr.onabort = () => reject(new Error(`Request aborted (${statusText()})`));
      xhr.ontimeout = () => reject(new Error(`Request timed out (${statusText()})`));

      xhr.send(JSON.stringify({ UserId: userId, FileId: fileId }));
    });
  }

  // Returns aggregate emulation stats for a user: { totalSeconds, topGameName, topGamePlays }
  async getUserEmulationStats(userId: number) {
    try {
      const res = await fetch(`/rom/userstats/${userId}`);
      if (!res.ok) return null;
      return await res.json();
    } catch (e) {
      return null;
    }
  }
  // Returns breakdown per ROM: [{ romFileName, totalSeconds, plays }, ...]
  async getUserEmulationBreakdown(userId: number) {
    try {
      const res = await fetch(`/rom/usergamebreakdown/${userId}`);
      if (!res.ok) return null;
      return await res.json();
    } catch (e) {
      return null;
    }
  }

  async getActivePlayers(minutes: number = 2, signal?: AbortSignal) {
    try {
      const response = await fetch('/rom/activeplayers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(minutes),
        signal
      });
      if (!response.ok) return null;
      return await response.json(); // { count }
    } catch { return null; }
  }

  async incrementResetVote(fileId: number): Promise<{ ok: boolean; resetVotes?: number } | null> {
    try {
      const res = await fetch('/rom/incrementresetvote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fileId)
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async setSystemOverride(fileId: number, systemCore: string): Promise<{ ok: boolean } | null> {
    try {
      const res = await fetch('/rom/setsystemoverride', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileId, systemCore })
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async getSystemOverride(fileId: number): Promise<string | null> {
    try {
      const res = await fetch(`/rom/getsystemoverride/${fileId}`);
      if (!res.ok) return null;
      const data = await res.json();
      return data?.systemCore ?? null;
    } catch {
      return null;
    }
  }

  async clearSystemOverride(fileId: number): Promise<boolean | null> {
    try {
      const res = await fetch('/rom/clearsystemoverride', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fileId)
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data?.ok ?? false;
    } catch {
      return null;
    }
  }
 
  /** Normalize input into a tight ArrayBuffer (no offset/extra bytes). */
  private toTightArrayBuffer(input: ArrayBuffer | ArrayBufferView): ArrayBuffer {
    if (input instanceof ArrayBuffer) return input;
    const view = input as ArrayBufferView;
    return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;
  } 

  guessSystemFromFileName(fileName: string): System | undefined {
    if (!fileName) return undefined;
    const name = fileName.toLowerCase();

    // Quick title-based guess: check known title keywords first
    const titleGuess = this.fileService.guessSystemFromTitle(name);
    if (titleGuess) return titleGuess;

    // PS2 indicators (check before PS1 so "PlayStation 2" is not read as PS1)
    if (name.includes('ps2') || name.includes('playstation 2') || name.includes('playstation2')
      || name.includes('pcsx2') || /\(ps2\)|\[ps2\]/i.test(name)
      || /\b(SLUS|SCUS|SLES|SCES|SLPM|SLPS|SCPS|SCAJ|SCED|SCPS)[-_]?\d{5}\b/i.test(name)) {
      return 'ps2';
    }
    // PSP indicators (check before PS1 to avoid false positives on "playstation portable")
    if (name.includes('psp') || name.includes('playstation portable') || name.includes('umd')) {
      return 'psp';
    }
    // PSP serial codes (ULUS/ULES/UCUS/UCES/ULJS/ULJM/NPxx-nnnnn)
    if (/\b(UL[UEJKA]S|UC[UEJKA]S|UL[JA]M|NP[UHEJGA][HGXD])[-_]?\d{5}/i.test(name)) {
      return 'psp';
    }
    // Explicit (PSP) / [PSP] platform tag in filename
    if (/\(psp\)|\[psp\]/i.test(name)) {
      return 'psp';
    }
    // PSP-exclusive file extension
    if (name.endsWith('.pbp')) {
      return 'psp';
    }
    // PS2 disc-image / ELF extensions
    if (name.endsWith('.elf') || name.endsWith('.zso') || name.endsWith('.gz')) {
      return 'ps2';
    }
    // Clear indicators for specific systems
    if (name.includes('playstation') || name.includes('ps1') || name.includes('psx') || name.includes('scph') || name.includes('sony')) {
      return 'ps1';
    }
    if (name.includes('segacd') || name.includes('sega cd') || (name.includes('cd') && name.includes('sega'))) {
      return 'genesis';
    }
    if (name.includes('saturn') || name.includes('[ss]') || name.includes('segasaturn')) {
      return 'saturn';
    }

    // If title-based guess pointed to Saturn it would have returned earlier
    if (name.includes('dreamcast') || name.includes('[dc]') || name.includes('sega-dreamcast') || name.includes('[gdi]') || name.includes('[cdr]')) {
      return 'dreamcast';
    } 
    // If the filename contains common PlayStation cues (CUE for bin/cue pair)
    if (name.endsWith('.cue') || name.includes('.cue') || name.includes('cue')) {
      return 'ps1';
    }
    // If the filename contains common PlayStation cues (CUE for bin/cue pair)
    if (name.endsWith('.sfc') || name.includes('.sfc') || name.includes('sfc')) {
      return 'snes';
    }

    // Default: assume PlayStation (PSX) for generic .bin files
    return 'ps1';
  }
  /** Ensure bytes become a tight, real ArrayBuffer (never SharedArrayBuffer). */
  private toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
    const buf = bytes.buffer;

    if (buf instanceof ArrayBuffer) {
      // Tight slice of the view
      return buf.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    }

    // If SharedArrayBuffer (or other ArrayBufferLike), copy to a new ArrayBuffer
    const copy = Uint8Array.from(bytes);
    return copy.buffer; // ArrayBuffer
  }

  async saveEmulatorJSState(
    romName: string,
    userId: number,
    core: Core | undefined,
    stateData: Uint8Array,
    onProgress?: (loaded: number, total: number) => void
  ): Promise<SaveUploadResponse> {

    const tight = new Uint8Array(this.toTightArrayBuffer(stateData));
    const form = new FormData();
    const ab: ArrayBuffer = this.toArrayBuffer(tight);

    form.append('file', new File([ab], 'savestate.bin', {
      type: 'application/octet-stream'
    }));

    form.append('userId', String(userId));
    form.append('romName', romName);
    if (core) form.append('core', core);
    // If a progress callback was supplied, use XMLHttpRequest which exposes
    // upload progress events.  fetch() does not support upload progress.
    if (onProgress) {
      return this.uploadWithXhr(form, onProgress, ab.byteLength);
    }

    try {
      // keepalive requests are intended for short, small payloads (and
      // many browsers limit the allowed body size). For large save states
      // (several MB) using keepalive can cause the request to hang or be
      // dropped. Only enable keepalive for small uploads.
      const maxKeepalive = 64 * 1024; // 64 KB
      const useKeepalive = ab.byteLength <= maxKeepalive;
      if (!useKeepalive) console.debug('[EJS] large upload detected; disabling keepalive', ab.byteLength);

      const res = await fetch('/rom/saveemulatorjsstate', {
        method: 'POST',
        body: form,
        ...(useKeepalive ? { keepalive: true } : {}),
      });
      const status = res.status;
      const ct = (res.headers.get('content-type') || '').toLowerCase();

      // Read body exactly once based on content-type
      let body: any = null;
      try {
        if (ct.includes('application/json')) {
          body = await res.json(); // consumes body once
        } else {
          body = await res.text(); // consumes body once
        }
      } catch (readErr) {
        // If parsing fails, capture raw text as fallback
        try {
          body = await res.text();
        } catch {
          body = null;
        }
      }

      console.log("returning body:", body, res);

      if (!res.ok) {
        const errorBody = typeof body === 'string' ? body : JSON.stringify(body ?? { error: 'Upload failed' });
        return { ok: false, status, errorText: errorBody };
      }
      return { ok: true, status, body };
    } catch (error: any) {
      return { ok: false, status: 0, errorText: String(error?.message ?? error) };
    }
  }

  /** Upload FormData via XMLHttpRequest so we can track upload progress. */
  private uploadWithXhr(
    form: FormData,
    onProgress: (loaded: number, total: number) => void,
    knownTotal: number = 0
  ): Promise<SaveUploadResponse> {
    return new Promise<SaveUploadResponse>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/rom/saveemulatorjsstate');

      xhr.upload.addEventListener('progress', (e) => {
        const total = e.lengthComputable ? e.total : knownTotal;
        onProgress(e.loaded, total || e.loaded);
      });

      xhr.addEventListener('load', () => {
        const status = xhr.status;
        const ct = (xhr.getResponseHeader('content-type') || '').toLowerCase();
        let body: any = null;
        try {
          body = ct.includes('application/json') ? JSON.parse(xhr.responseText) : xhr.responseText;
        } catch {
          body = xhr.responseText || null;
        }

        if (status >= 200 && status < 300) {
          resolve({ ok: true, status, body });
        } else {
          const errorBody = typeof body === 'string' ? body : JSON.stringify(body ?? { error: 'Upload failed' });
          resolve({ ok: false, status, errorText: errorBody });
        }
      });

      xhr.addEventListener('error', () => {
        resolve({ ok: false, status: 0, errorText: 'Network error during upload' });
      });

      xhr.addEventListener('abort', () => {
        resolve({ ok: false, status: 0, errorText: 'Upload aborted' });
      });

      xhr.send(form);
    });
  }

  async getEmulatorJSSaveState(romName: string, userId: number, core?: Core): Promise<Blob | null> {
    try {
      const response = await fetch(`/rom/getemulatorjssavestate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ UserId: userId, RomName: romName, Core: core }),
      });

      if (!response.ok) return null;


      const blob = await response.blob();
      let u8: Uint8Array = new Uint8Array(await blob.arrayBuffer());

      // Convert to tight ArrayBuffer only at the end
      return new Blob([this.toArrayBuffer(u8)], { type: 'application/octet-stream' });
    } catch {
      return null;
    }
  }
  
  /**
   * Share a ROM with other users.
   * @param userId The user sharing the ROM
   * @param sharedWithUserIds The users to share with
   * @param romId (Optional) The ROM/file being shared
   */
  async shareRom(userId: number, sharedWithUserIds: number[], romId?: number): Promise<{ ok: boolean; message?: string } | null> {
    try {
      const res = await fetch('/rom/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, sharedWithUserIds, romId })
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      return typeof data === 'object' ? data : { ok: true, message: await res.text() };
    } catch {
      return null;
    }
  }
   /**
   * Check if a ROM was shared with a user by any other user.
   * @param userId The user to check for
   * @param romId The ROM/file to check
   * @returns {Promise<{ shared: boolean; sharerIds: number[] } | null>}
   */
  async wasRomSharedWithUser(userId: number, romId: number): Promise<{ shared: boolean; sharerIds: number[] } | null> {
    try {
      const res = await fetch(`/rom/wassharedwithuser/${userId}/${romId}`);
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async deleteShareRequest(sharerUserId: number, targetUserId: number, romFileId: number): Promise<{ ok: boolean } | null> {
    try {
      const res = await fetch('/rom/deletesharerequest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sharerUserId, targetUserId, romFileId })
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async getSharedSaveState(sharerUserId: number, targetUserId: number, romName: string, core?: Core): Promise<Blob | null> {
    try {
      const res = await fetch('/rom/getsharedsavestate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sharerUserId, targetUserId, romName, core })
      });
      if (!res.ok) return null;
      return await res.blob();
    } catch {
      return null;
    }
  }

  async getPendingShares(userId: number): Promise<PendingShare[] | null> {
    try {
      const res = await fetch(`/rom/getpendingshares/${userId}`);
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async setUserPreferredCore(fileId: number, core: string): Promise<{ ok: boolean } | null> {
    try {
      const res = await fetch('/rom/setuserpreferredcore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileId, core })
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async getUserPreferredCore(fileId: number, userId: number): Promise<string | null> {
    try {
      const res = await fetch('/rom/getuserpreferredcore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileId, userId })
      });
      if (!res.ok) return null;
       
      const data = await res.json();
      return data?.core ?? null;
    } catch {
      return null;
    }
  }

}

export interface PendingShare {
  id: number;
  sharerUserId: number;
  sharerUsername: string;
  romFileId: number;
  romFileName: string;
  createdAt: string;
}

export interface UserPreferredCore {
  fileId: number;
  core: string;
}
