import { Injectable } from '@angular/core';
import { HttpClient, HttpEvent, HttpHeaders, HttpRequest } from '@angular/common/http';
import { Observable } from 'rxjs/internal/Observable';
import { User } from './datacontracts/user/user';
import { FileEntry } from './datacontracts/file/file-entry';
import { Topic } from './datacontracts/topics/topic';
import { FileAccessLog } from './datacontracts/file/file-access-log';
import { FileNote } from './datacontracts/file/file-note';
import { Core, CoreDescriptor, System, SystemCandidate } from '../app/emulator/emulator-types';
import { DirectoryResults } from './datacontracts/file/directory-results';

// One suggestion row returned by /search/suggest for the nav search popup.
export interface SearchSuggestionFile {
  id: number;
  name: string;
  description: string;
  folderPath: string;
  fileType: string;
  isPublic: boolean;
  userId: number;
}
export interface SearchSuggestionPost {
  id: number;
  text: string;
  date: string | null;
  city: string;
  country: string;
  username: string;
}
export interface SearchSuggestionComment {
  id: number;
  text: string;
  date: string | null;
  userId: number;
  fileId: number | null;
  storyId: number | null;
  username: string;
}
export interface SearchSuggestionNews {
  id: number;
  title: string;
  description: string;
  url: string;
  imageUrl: string;
  publishedAt: string | null;
}
export interface SearchSuggestionFavourite {
  id: number;
  name: string;
  url: string;
  imageUrl: string;
  createdBy: number | null;
}
export interface SearchSuggestions {
  files: SearchSuggestionFile[];
  posts: SearchSuggestionPost[];
  comments: SearchSuggestionComment[];
  news: SearchSuggestionNews[];
  favourites: SearchSuggestionFavourite[];
}

@Injectable({
  providedIn: 'root'
})
export class FileService {
  private directoryPromises: { [key: string]: Promise<DirectoryResults | null> | undefined } = {};
  /** In-flight detail requests are separate from completed entries. Completed
   * entries survive component destruction so revisiting a directory does not
   * refetch every visible file. */
  private fileEntryPromises: { [key: string]: Promise<FileEntry> | undefined } = {};
  private fileEntryCache = new Map<string, FileEntry>();
  constructor(private http: HttpClient) { }

  videoFileExtensions = [
    "mp4", "mov", "avi", "wmv", "webm", "flv", "mkv", "m4v", "mpg", "mpeg", "3gp", "3g2", "asf", "rm",
    "rmvb", "swf", "vob", "ts", "mts", "m2ts", "mxf", "ogv", "divx", "xvid", "dv", "drc", "f4v", "f4p",
    "f4a", "f4b", "mjp", "mjpg", "ogm", "nut", "bik", "roq", "viv", "vp6", "vp7"
  ];

  audioFileExtensions = [
    "mp3", "wav", "ogg", "flac", "aac", "aiff", "alac", "amr", "ape", "au", "dss", "gsm", "m4a", "m4b",
    "m4p", "mid", "midi", "mpa", "mpc", "oga", "opus", "ra", "sln", "tta", "voc", "vox", "wma", "wv",
    "kar", "sid", "spx", "txw", "asx", "cda", "mod", "it", "s3m", "xm", "uax"
  ];

  imageFileExtensions = [
    "jpg", "jpeg", "png", "gif", "bmp", "tiff", "svg", "webp", "heif", "heic", "ico", "psd", "raw",
    "cr2", "nef", "orf", "sr2", "arw", "dng", "rw2", "pef", "raf", "3fr", "ari", "bay", "cap", "dcr",
    "drf", "eip", "erf", "fff", "iiq", "k25", "kdc", "mdc", "mos", "mrw", "nrw", "obm", "ptx", "r3d",
    "rwl", "srf", "srw", "x3f", "avif", "jxr", "hdp", "wdp", "cur", "jp2", "jpx", "j2k", "jpf", "ras",
    "emf", "wmf", "dib"
  ];

  romFileExtensions = [
    "32x", "adf", "atr", "bin", "cas", "ccd", "cdi", "chd", "ciso", "crt",
    "cue", "d64", "d81", "d82", "dsk", "fds", "fig", "gba", "gb", "gbc",
    "gcm", "gen", "gg", "g64", "img", "ipf", "iso", "md", "mdf", "n64",
    "nds", "nes", "nib", "pbp", "prg", "pzx", "rvz", "sap", "sfc", "sgx",
    "sms", "smc", "smd", "snes", "st", "tap", "t64", "tzx", "vb", "v64",
    "ws", "wsc", "xfd", "z64", "zip", "zx", "ndd", 'cia', '3ds'
  ];

  n64FileExtensions = ["z64", "n64", "v64", "ndd"];
  ps1FileExtensions = ["bin", "cue", "iso", "chd", "pbp"];
  ps2FileExtensions: string[] = ['iso', 'bin', 'img', 'chd', 'cso', 'zso', 'gz', 'elf'];
  genesisFileExtensions: string[] = ["smd", "gen", "smc", "32x", "gg", "sms", "md"];
  segaMegaDriveFileExtensions: string[] = ["bin", "smd"];
  segaMasterSystemFileExtensions: string[] = ["sms"];
  segaFileExtensions: string[] = ["smd", "gen", "smc", "32x", "gg", "sms", "md"];
  nesFileExtensions: string[] = ["nes", "fds"];
  gbaFileExtensions: string[] = ['gba'];
  ndsFileExtensions: string[] = ['nds', '3ds', 'cia'];
  pspFileExtensions: string[] = ['psp', 'iso', 'cso', 'pbp'];
  snesFileExtensions: string[] = ['snes', 'sfc', 'smc', 'fig', 'swc', 'bs', 'st'];
  saturnFileExtensions: string[] = ['cue', 'chd', 'iso', 'bin'];
  gamecubeFileExtensions: string[] = ['rvz', 'gcm', 'iso', 'ciso'];
  ambiguousRomExtensions: string[] = ['zip', '7z', 'bin', 'cue', 'iso', 'chd', 'img', 'ccd', 'mdf', 'mds', 'nrg', 'gdi', 'cdi', 'pdp'];

  // System-specific title keywords to help disambiguate ambiguous file extensions
  private n64TitleKeywords: string[] = [
    'ocarina of time', 'majora', 'majoras mask', 'goldeneye', 'super mario 64', 'mario 64', 'banjo kazooie', 'conker', 'paper mario', 'donkey kong 64', 'perfect dark'
  ];

  private ps1TitleKeywords: string[] = [
    'final fantasy vii', 'metal gear solid', 'gran turismo', 'silent hill', 'tekken', 'crash bandicoot', 'spyro', 'spyro - year of the dragon', 'vagrant story'
  ];

  private pspTitleKeywords: string[] = [
    'liberty city stories', 'vice city stories', 'crisis core', 'dissidia',
    'birth by sleep', 'kingdom hearts bbs', 'patapon', 'loco roco', 'locoroco',
    'god eater', 'phantasy star portable', "jeanne d'arc", 'daxter',
    'chains of olympus', 'ghost of sparta', 'peace walker', 'portable ops',
    'lumines', 'wipeout pure', 'wipeout pulse', 'fat princess', 'tactics ogre',
    'valkyria chronicles ii', 'valkyria chronicles 2', 'persona 3 portable',
    'ys seven', 'ys vs', 'trails in the sky', 'the 3rd birthday',
    'monster hunter freedom', 'monster hunter portable'
  ];

  private ps2TitleKeywords: string[] = [
    'god of war', 'shadow of the colossus', 'gran turismo 3', 'gran turismo 4', 'metal gear solid 2', 'metal gear solid 3',
    'final fantasy x', 'final fantasy xii', 'kingdom hearts', 'devil may cry', 'grand theft auto iii', 'grand theft auto: vice city',
    'grand theft auto: san andreas', 'ratchet & clank', 'jak and daxter', 'ico', 'silent hill 2', 'silent hill 3', 'tekken tag',
    'persona 3', 'persona 4', 'dragon quest viii', 'star ocean', 'xenosaga', 'shadow hearts', 'katamari damacy', 'sly cooper',
    'crash bandicoot: the wrath of cortex', 'burnout 3', 'black', 'okami', 'zone of the enders', 'armored core', 'suikoden',
    'wild arms', 'disgaea', 'monster hunter', 'resident evil 4', 'need for speed', 'midnight club', 'ssx', 'tony hawk'
  ];

  private saturnTitleKeywords: string[] = [
    'sonic jam', 'panzer dragoon', 'panzer dragoon saga', 'panzer dragoon zwei', 'burning rangers', 'guardian heroes', 'dragon force', 'shining force iii', 'shining force 3', 'saturn bomberman', 'enemy zero', 'nights into dreams', 'radiant silvergun'
  ];

  private snesTitleKeywords: string[] = [
    'chrono trigger', 'secret of mana', 'super mario world', 'donkey kong country', 'earthbound', 'legend of zelda a link to the past', 'zelda a link to the past'
  ];

  private nesTitleKeywords: string[] = [
    'super mario bros', 'the legend of zelda', 'zelda ii', 'metroid', 'castlevania', 'mega man'
  ];

  private gbaTitleKeywords: string[] = [
    'pokemon ruby', 'pokemon sapphire', 'pokemon emerald', 'pokemon fire red', 'pokemon leaf green', 'metroid fusion', 'advance wars', 'mario kart advance'
  ];

  private genesisTitleKeywords: string[] = [
    'sonic the hedgehog', 'streets of rage', 'shining in the darkness', 'golden axe', 'mortal kombat'
  ];

  private ndsTitleKeywords: string[] = [
    'new super mario bros', 'pokemon diamond', 'pokemon pearl', 'pokemon platinum', 'professor layton'
  ];

  private dreamcastTitleKeywords: string[] = [
    'shenmue', 'sonic adventure', 'crazy taxi', 'jet set radio', 'powerstone'
  ];

  getRomFileExtensions(): string[] {
    const all = [
      this.romFileExtensions,
      this.n64FileExtensions,
      this.ps1FileExtensions,
      this.ps2FileExtensions,
      this.segaMasterSystemFileExtensions,
      this.segaMegaDriveFileExtensions,
      this.genesisFileExtensions,
      this.segaFileExtensions,
      this.nesFileExtensions,
      this.gbaFileExtensions,
      this.ndsFileExtensions,
      this.pspFileExtensions,
      this.snesFileExtensions,
      this.saturnFileExtensions,
      this.gamecubeFileExtensions,
      this.ambiguousRomExtensions
    ];
    return Array.from(new Set(all.flat()));
  }
  /** Return Genesis/MegaDrive related extensions present in romFileExtensions */
  getGenesisFileExtensions(): string[] {
    return Array.from(this.genesisFileExtensions);
  }

  getSegaMegadriveAndGenesisFileExtensions(): string[] {
    return Array.from(this.segaMegaDriveFileExtensions).concat(this.segaFileExtensions);
  }

  /** Return Sega-related extensions (alias for Genesis/MegaDrive) present in romFileExtensions */
  getSegaFileExtensions(): string[] {
    return Array.from(this.segaFileExtensions);
  }

  getPspFileExtensions(): string[] {
    return Array.from(this.pspFileExtensions);
  }

  /** Return Saturn-related extensions (commonly ambiguous: cue, chd, iso, bin) */
  getSaturnFileExtensions(): string[] {
    return Array.from(this.saturnFileExtensions);
  }

  /** Return NES (and Famicom) related extensions present in romFileExtensions */
  getNesFileExtensions(): string[] {
    return Array.from(this.nesFileExtensions);
  }

  /** Return GBA extensions (usually just 'gba') */
  getGbaFileExtensions(): string[] {
    return Array.from(this.gbaFileExtensions);
  }

  /** Return NDS extensions (usually just 'nds') */
  getNdsFileExtensions(): string[] {
    return Array.from(this.ndsFileExtensions);
  }

  /** Return SNES related extensions present in romFileExtensions */
  getSnesFileExtensions(): string[] {
    return Array.from(this.snesFileExtensions);
  }

  /** Return N64 extensions (delegates to the explicit array) */
  getN64FileExtensions(): string[] {
    return Array.from(this.n64FileExtensions);
  }

  /** Return PlayStation 1 extensions (delegates to explicit array) */
  getPs1FileExtensions(): string[] {
    return Array.from(this.ps1FileExtensions);
  }

  /** Return PlayStation 2 extensions. TabStationToo supports ISO, BIN, IMG, CHD, CSO, ZSO and GZ disc images, plus ELF executables. */
  getPs2FileExtensions(): string[] {
    return Array.from(this.ps2FileExtensions);
  }

  /** Return Gamecube extensions (delegates to explicit array) */
  getGamecubeFileExtensions(): string[] {
    return Array.from(this.gamecubeFileExtensions);
  }

  /** Return Ambiguous rom extensions (delegates to explicit array) */
  getAmbiguousRomExtensions(): string[] {
    return Array.from(this.ambiguousRomExtensions);
  }

  getN64TitleKeywords(): string[] { return Array.from(this.n64TitleKeywords); }
  getPs1TitleKeywords(): string[] { return Array.from(this.ps1TitleKeywords); }
  getPs2TitleKeywords(): string[] { return Array.from(this.ps2TitleKeywords); }
  getPspTitleKeywords(): string[] { return Array.from(this.pspTitleKeywords); }
  getSaturnTitleKeywords(): string[] { return Array.from(this.saturnTitleKeywords); }
  getSnesTitleKeywords(): string[] { return Array.from(this.snesTitleKeywords); }
  getNesTitleKeywords(): string[] { return Array.from(this.nesTitleKeywords); }
  getGbaTitleKeywords(): string[] { return Array.from(this.gbaTitleKeywords); }
  getGenesisTitleKeywords(): string[] { return Array.from(this.genesisTitleKeywords); }
  getNdsTitleKeywords(): string[] { return Array.from(this.ndsTitleKeywords); }
  getDreamcastTitleKeywords(): string[] { return Array.from(this.dreamcastTitleKeywords); }
  
  async getDirectory(
    dir: string,
    visibility: string,
    ownership: string,
    user?: User,
    page?: number,
    pageSize?: number,
    search?: string,
    fileId?: number,
    fileType?: Array<string>,
    showHidden?: boolean,
    sortOption?: string,
    showFavouritesOnly?: boolean,
    forceSameDirectory?: boolean,
    includeRomMetadata?: boolean,
    actualCore?: string[],
    isNSFWAllowed?: boolean,
    signal?: AbortSignal,
    bookFilter?: string,
    includeFolders?: boolean,
  ): Promise<DirectoryResults | null> {
    // The server always returns ids only; callers hydrate rows by id.
    // Create a unique key for this request based on parameters
    const key = `${dir}|${visibility}|${ownership}|${page}|${pageSize}|${search}|${fileId}|${fileType?.join(',')}|${showHidden}|${sortOption}|${showFavouritesOnly}|${forceSameDirectory}|${includeRomMetadata}|${actualCore?.join(',')}|${isNSFWAllowed}|${bookFilter ?? ''}|${includeFolders ? '1' : ''}`;

    // If already loading, return the existing promise
    if (this.directoryPromises[key]) {
      return this.directoryPromises[key];
    }

    // Create a properly typed promise
    const promise = (async () => {
      const params = new URLSearchParams();

      params.append('directory', dir || '');
      params.append('visibility', visibility || '');
      params.append('ownership', ownership || '');
      params.append('page', page ? page.toString() : '1');
      params.append('pageSize', pageSize ? pageSize.toString() : '100');
      params.append('sortOption', sortOption ? sortOption : '');
      params.append('showFavouritesOnly', showFavouritesOnly ? String(showFavouritesOnly) : 'false');
      params.append('forceSameDirectory', forceSameDirectory ? String(forceSameDirectory) : 'false');

      if (search) params.append('search', search);
      if (fileId) params.append('fileId', fileId.toString());
      if (fileType) params.append('fileType', fileType.join(','));
      if (showHidden !== undefined) params.append('showHidden', showHidden.toString());

      // ✅ add this
      if (includeRomMetadata !== undefined) {
        params.append('includeRomMetadata', includeRomMetadata.toString());
      }
      if (actualCore) {
        params.append('actualCore', actualCore.join(','));
      }
      if (isNSFWAllowed) {
        params.append('isNSFWAllowed', String(isNSFWAllowed));
      }
      if (bookFilter) {
        params.append('bookFilter', bookFilter);
      }
      if (includeFolders) {
        params.append('includeFolders', 'true');
      }
      params.append('idsOnly', 'true');

      try {
        const response = await fetch(`/file/getdirectory?${params.toString()}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(user),
          signal: signal,
        });

        if (signal?.aborted) {
          throw new Error('Request aborted');
        }

        if (!response.ok) {
          console.error(`Error fetching directory: ${response.status} ${response.statusText}`);
          return null;
        }
        if (response.status === 204) {
          return null;
        }
        return await response.json();
      } catch (error: any) {
        // If the request was explicitly aborted, rethrow so callers can
        // handle it specially (and avoid showing error UI for expected cancels).
        if (error && (error.name === 'AbortError' || error.message === 'The user aborted a request.')) {
          throw error;
        }
        console.error('Error fetching directory:', error);
        return null;
      }
    })();

    // Store the promise so subsequent calls can reuse it
    this.directoryPromises[key] = promise;

    // Once the promise resolves, remove it from the cache
    promise.finally(() => {
      delete this.directoryPromises[key];
    });

    return promise;
  }

  async checkNames(directory: string, fileNames: string[]): Promise<{ [key: string]: boolean }> {
    const response = await this.http.post<{ [key: string]: boolean }>(`/file/checknames?directory=${encodeURIComponent(directory)}`, fileNames).toPromise();
    return response || {};
  }

  async updateFileData(userId: number, fileData: { FileId: number, GivenFileName: string, Description: string, LastUpdatedBy: User }) {
    try {
      const response = await fetch(`/file/updatefiledata`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ userId, fileData }),
      });

      return await response.text();
    } catch (error) {
      return null;
    }
  }
  async updateFileVisibility(userId: number, isVisible: boolean, fileId: number) {
    try {
      const response = await fetch(`/file/updatefilevisibility`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ UserId: userId, IsVisible: isVisible, FileId: fileId }),
      });

      return await response.text();
    } catch (error) {
      return null;
    }
  }
  async renameFile(userId: number, fileId: number, newName: string, sessionToken?: string): Promise<string | null> {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (sessionToken) headers['Encrypted-UserId'] = sessionToken;
      const response = await fetch('/file/rename', {
        method: 'POST',
        headers,
        body: JSON.stringify({ userId, fileId, newName }),
      });
      if (!response.ok) return null;
      return await response.text();
    } catch (error) {
      console.error('Error renaming file or folder:', error);
      return null;
    }
  }

  async createDirectory(userId: number, directory: string, isPublic: boolean, sessionToken: string) {
    try {
      const response = await fetch(`/file/makedirectory`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Encrypted-UserId': sessionToken,
        },
        body: JSON.stringify({ userId, directory, isPublic }),
      });

      return await response.text();
    } catch (error) {
      return null;
    }
  }
  async getLatestMeme(): Promise<FileEntry | null> {
    try {
      const response = await fetch(`/file/getlatestmeme`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      });

      if (!response.ok) return null;

      const payload = await response.json();
      if (!payload) return null;

      // Expecting an object with an `id` property representing the file id
      const id = payload.id ?? payload.Id;
      if (!id) return null;

      // Populate a FileEntry instance with returned properties
      const entry = Object.assign(new FileEntry(id), payload) as FileEntry;
      return entry;
    } catch (error) {
      return null;
    }
  }

  async getNumberOfFiles(userId: number) {
    try {
      const response = await fetch(`/file/getnumberoffiles?userId=${userId}`, { method: 'GET' });
      if (!response.ok) return 0;
      const txt = await response.text();
      const n = parseInt(txt);
      return isNaN(n) ? 0 : n;
    } catch (e) { return 0; }
  }

  async getNumberOfMemes(userId: number) {
    try {
      const response = await fetch(`/file/getnumberofmemes?userId=${userId}`, { method: 'GET' });
      if (!response.ok) return 0;
      const txt = await response.text();
      const n = parseInt(txt);
      return isNaN(n) ? 0 : n;
    } catch (e) { return 0; }
  }

  async getNumberOfArt(userId?: number, signal?: AbortSignal) {
    try {
      const query = (userId !== undefined && userId !== null) ? `?userId=${encodeURIComponent(userId)}` : '';
      const response = await fetch(`/file/getnumberofart${query}`, { method: 'GET', signal });
      if (!response.ok) return 0;
      const txt = await response.text();
      const n = parseInt(txt);
      return isNaN(n) ? 0 : n;
    } catch (e) { return 0; }
  }

  async getTopics(fileId?: number): Promise<Topic[] | null> {
    try {
      const res = await fetch('/file/getfiletopics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fileId),
      });
      if (res.ok) {
        return await res.json();
      }
    } catch (e) {
      console.error('Failed to load topics', e);
    }
    return null;
  }
  async getFile(file: string, options?: { signal: AbortSignal }, user?: User) {
    try {
      const response = await fetch(`/file/getfile/${encodeURIComponent(file)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'max-age=31536000',
        },
        signal: options?.signal,
        body: JSON.stringify(user?.id)
      });

      // Check if the request was aborted
      if (options?.signal?.aborted) {
        throw new Error('Request aborted');
      }

      // A non-OK status here means the body is an error page/message, not file
      // bytes — surface it as a throw instead of handing back a corrupt blob.
      if (!response.ok) {
        throw new Error(`File request failed: ${response.status} ${response.statusText}`);
      }

      const headers: Record<string, string> = {};
      response.headers.forEach((value: string, name: string) => {
        headers[name] = value;
      });
      const blob = await response.blob();
      return { blob, headers };
    } catch (error: any) {
      if (error.name === 'AbortError') {
        throw error;
      } else {
        return null;
      }
    }
  }

  async getFileById(fileId: number, sessionToken?: string, options?: { signal: AbortSignal }, userId?: number) {
    try {
      const reqHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        'Cache-Control': 'max-age=31536000',
      };
      // A file id is a shared link — anonymous visitors can fetch it, so only
      // attach the session token when one is actually present.
      if (sessionToken) reqHeaders['Encrypted-UserId'] = sessionToken;
      const response = await fetch(`/file/getfilebyid/${encodeURIComponent(fileId)}`, {
        method: 'POST',
        headers: reqHeaders,
        signal: options?.signal,
        body: JSON.stringify(userId)
      });

      if (options?.signal?.aborted) {
        throw new Error('Request aborted');
      }

      const headers: Record<string, string> = {};
      response.headers.forEach((value: string, name: string) => {
        headers[name] = value;
      });
      const blob = await response.blob();
      return { blob, headers };
    } catch (error: any) {
      if (error.name === 'AbortError') {
        throw error;
      } else {
        return null;
      }
    }
  }

  async getFileViewers(fileId: number): Promise<FileAccessLog[] | undefined> {
    try {
      const response = await fetch(`/file/getfileviewers`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(fileId),
      });

      if (!response.ok) {
        throw new Error(`Error: ${response.status} - ${response.statusText}`);
      }

      return await response.json() as FileAccessLog[];
    } catch (error) {
      throw error;
    }
  }
  async getComments(fileId: number) {
    try {
      const response = await fetch(`/comment/getcomments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fileId }),
      });

      if (!response.ok) {
        throw new Error(`Error: ${response.status} - ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      throw error;
    }
  }
  async commentFile(fileId: number, comment: string, user?: User) {
    try {
      const response = await fetch(`/file/comment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ user, fileId, comment }),
      });

      if (!response.ok) {
        throw new Error(`Error: ${response.status} - ${response.statusText}`);
      }

      return await response.text();
    } catch (error) {
      throw error;
    }
  }

  async deleteComment(user: User, commentId: number) {
    try {
      const response = await fetch(`/file/deletecomment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ user: user, commentId }),
      });

      return await response.text();
    } catch (error) {
      throw error;
    }
  }
  async hideFile(fileId: number, userId: number) {
    try {
      const response = await fetch(`/file/hide`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ userId, fileId }),
      });

      return await response.text();
    } catch (error) {
      throw error;
    }
  }
  async unhideFile(fileId: number, userId: number) {
    try {
      const response = await fetch(`/file/unhide`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ userId, fileId }),
      });

      return await response.text();
    } catch (error) {
      throw error;
    }
  }
  uploadFileWithProgress(formData: FormData, directory: string | undefined, isPublic: boolean, userId?: number, compress?: boolean, sessionToken?: string): Observable<HttpEvent<any>> {
    formData.append('userId', userId ? userId + "" : "0");
    formData.append('isPublic', isPublic + "");

    let dir = '';
    try {
      dir = directory ? `?folderPath=${encodeURIComponent(directory)}&compress=${compress ?? false}` : '';
    } catch { }
    const url = `/file/upload${dir}`;

    // The server requires a matching session token (encrypted user id) to
    // upload — anonymous users (userId 0/undefined) are rejected server-side.
    let headers = new HttpHeaders();
    if (sessionToken) {
      headers = headers.set('Encrypted-UserId', sessionToken);
    }

    const req = new HttpRequest('POST', url, formData, {
      reportProgress: true,
      responseType: 'text',
      headers: headers
    });

    return this.http.request(req);
  }
  async deleteFile(userId: number, file: FileEntry) {
    try {
      const response = await fetch(`/file/delete`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ userId, file }),
      });

      return await response.text();
    } catch (error) {
      return null;
    }
  }
  async moveFile(fileFrom: string, fileTo: string, userId: number, fileId?: number) {
    try {
      const url = `/file/move`;
      const body = { userId, fileId, inputFile: fileFrom, destinationFolder: fileTo };
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });

      return await response.text();
    } catch (error) {
      return null;
    }
  }
  async shareFile(userId: number, user2Id: number, fileId: number) {
    try {
      const response = await fetch(`/file/share/${fileId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ user1Id: userId, user2Id: user2Id }),
      });

      return await response.json();
    } catch (error) {
      return null;
    }
  }

  async getFileEntryById(fileId: number, userId?: number, fileCache?: FileEntry[], includeRomMetadata?: boolean): Promise<FileEntry | null> {
    // The detail response can contain user-specific fields (favourites and
    // permissions), and ROM metadata is optional, so keep those dimensions in
    // the cache key rather than accidentally sharing the wrong representation.
    const cacheKey = `${fileId}|${userId ?? 0}|${includeRomMetadata ? 'rom' : 'basic'}`;
    const completed = this.fileEntryCache.get(cacheKey);
    if (completed) {
      this.mergeFileEntryIntoCallerCache(completed, fileCache);
      return completed;
    }

    if (this.fileEntryPromises[cacheKey]) {
      const inFlight = await this.fileEntryPromises[cacheKey]!;
      this.mergeFileEntryIntoCallerCache(inFlight, fileCache);
      return inFlight;
    }

    try {
      const query = userId ? `?userId=${encodeURIComponent(userId)}` : '';
      const fetchPromise = fetch(`/file/getfileentrybyid${query}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fileId, includeRomMetadata }),
      });

      this.fileEntryPromises[cacheKey] = fetchPromise.then(async (res) => {
        if (!res.ok) {
          throw new Error(`Error fetching file entry ${fileId}: ${res.statusText}`);
        }
        const data = await res.json() as FileEntry;
        this.fileEntryCache.set(cacheKey, data);
        return data;
      });

      const tmpFileEntry = await this.fileEntryPromises[cacheKey]!;
      this.mergeFileEntryIntoCallerCache(tmpFileEntry, fileCache);
      return tmpFileEntry;
    } catch (error) {
      return null;
    } finally {
      delete this.fileEntryPromises[cacheKey];
    }
  }

  private mergeFileEntryIntoCallerCache(entry: FileEntry, fileCache?: FileEntry[]): void {
    if (!fileCache || !entry) return;
    const cachedIndex = fileCache.findIndex(x => x.id === entry.id);
    if (cachedIndex >= 0) {
      Object.assign(fileCache[cachedIndex], entry);
    } else {
      fileCache.push(entry);
    }
  }

  /** Invalidate one hydrated entry after a mutation so the next view refreshes
   * only that file instead of clearing every cached entry. */
  invalidateFileEntryCache(fileId: number, userId?: number): void {
    const prefix = `${fileId}|${userId ?? 0}|`;
    for (const key of this.fileEntryCache.keys()) {
      if (key.startsWith(prefix)) this.fileEntryCache.delete(key);
    }
  }


  async getFileEntryByNameAndDirectory(filename: string, directory:string, fileCache?: FileEntry[], includeRomMetadata?: boolean, user?: User): Promise<FileEntry | null> { 
    const tmpFile = fileCache?.filter(x => x.fileName === filename)[0];
    if (tmpFile) { return tmpFile; }

    try {
      const res = await this.getDirectory(directory, "all", "all", user, undefined, 1, filename, undefined, undefined, true, undefined, undefined, true, includeRomMetadata);
      const matchId = res?.data?.[0]?.id;
      if (matchId) {
        // getDirectory returns ids only; hydrate the full entry by id.
        const hydrated = await this.getFileEntryById(matchId, user?.id, fileCache, includeRomMetadata);
        if (hydrated) {
          if (fileCache && !fileCache.some(x => x.id === hydrated.id)) {
            fileCache.push(hydrated);
          }
          return hydrated;
        }
      }
    } catch (error) {
      console.log(error);
    }
    return null;
  }

  async notifyFollowersFileUploaded(userId: number, userName: string, fileId: number, fileCount?: number) {
    try {
      const response = await fetch(`/file/notifyfollowersfileuploaded`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ UserId: userId, UserName: userName, FileId: fileId, FileCount: fileCount ?? 1 }),
      });

      return await response.json();
    } catch (error) {
      return null;
    }
  }
  async getFileSrcByFileId(fileId: number, sessionToken: string): Promise<string> {
    const response = await this.getFileById(fileId, sessionToken);
    if (!response || response == null) return '';
    const contentDisposition = response.headers["content-disposition"];
    const selectedFileExtension = this.getFileExtensionFromContentDisposition(contentDisposition);
    const type = this.videoFileExtensions.includes(selectedFileExtension)
      ? `video/${selectedFileExtension}`
      : this.audioFileExtensions.includes(selectedFileExtension)
        ? `audio/${selectedFileExtension}`
        : `image/${selectedFileExtension}`;

    // response.blob is already a Blob with the server's bytes — copying it into a new
    // Blob preserves the data (Blob is a valid BlobPart) and just re-types it for the
    // data-URL reader. Never stringify it.
    const blob = new Blob([response.blob], { type });

    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(blob);
      reader.onloadend = () => {
        resolve(reader.result as string);
      };
      reader.onerror = reject;
    });
  }
  /** Returns the file extension from a given file name without the dot */
  getFileExtension(file: string) {
    if (!file) return '';
    return file.lastIndexOf('.') !== -1 ? file.split('.').pop() ?? '' : '';
  }

  /** Console icon for a ROM file extension (e.g. 'nes' -> /assets/nesicon.png).
   *  Shared by the emulator, file search and nav suggestions so every surface
   *  shows the actual system icon for a game. Returns undefined for non-ROM
   *  extensions. */
  getSystemIconUrl(extension: string): string | undefined {
    if (!extension) return undefined;
    const base = '/assets/';
    const iconMap: { [key: string]: string } = {
      'n64': base + 'n64Icon.png',
      'z64': base + 'n64Icon.png',
      'v64': base + 'n64Icon.png',
      'a78': base + 'atariicon.png',
      '2600': base + 'atariicon.png',
      '5200': base + 'atariicon.png',
      '7800': base + 'atariicon.png',
      'lynx': base + 'atariicon.png',
      'jag': base + 'atariicon.png',
      'smd': base + 'segaicon.png',
      'gen': base + 'segaicon.png',
      '32x': base + 'segaicon.png',
      'gg': base + 'segaicon.png',
      'sms': base + 'segaicon.png',
      'md': base + 'segaicon.png',
      'snes': base + 'snesicon.png',
      'fig': base + 'snesicon.png',
      'smc': base + 'snesicon.png',
      'sfc': base + 'snesicon.png',
      'nds': base + 'ndsicon.png',
      '3ds': base + 'ndsicon.png',
      'nes': base + 'nesicon.png',
      'ps1': base + 'ps1icon.png',
      'ps2': base + 'ps2icon.svg',
      'pcsx2': base + 'ps2icon.svg',
      'lrps2': base + 'ps2icon.svg',
      'img': base + 'ps2icon.svg',
      'zso': base + 'ps2icon.svg',
      'gz': base + 'ps2icon.svg',
      'elf': base + 'ps2icon.svg',
      'psp': base + 'pspicon.png',
      'pbp': base + 'pspicon.png',
      'psx': base + 'ps1icon.png',
      'playstation': base + 'ps1icon.png',
      'saturn': base + 'saturnicon.png',
      'dreamcast': base + 'dreamcasticon.png',
      'genesis': base + 'segaicon.png',
      'gamecube': base + 'gcicon.png',
      'gc': base + 'gcicon.png',
      'sega': base + 'segaicon.png',
      'gb': base + 'gbicon.png',
      'gbc': base + 'gbicon.png',
      'gba': base + 'gbaicon.png',
    };
    return iconMap[extension.toLowerCase()] ?? undefined;
  }

  /** Returns the file name without its extension (without the dot) */
  getFileWithoutExtension(file: string) {
    if (file) {
      const lastPeriodIndex = file.lastIndexOf('.');
      if (lastPeriodIndex !== -1) {
        // Extract the name part before the last period
        const nameWithoutExtension = file.substring(0, lastPeriodIndex);
        return nameWithoutExtension;  // Output: my.file.name.rom.sav
      } else {
        return file;
      }
    } else return '';
  }
  getFileExtensionFromContentDisposition(contentDisposition: string | null): string {
    if (!contentDisposition) return '';

    try {
      // Match the UTF-8 filename* pattern
      const filenameStarMatch = contentDisposition.match(/filename\*=['"]?UTF-8''([^'";\s]+)['"]?/);

      if (filenameStarMatch && filenameStarMatch[1]) {
        const utf8Filename = this.customDecodeURIComponent(filenameStarMatch[1]);
        if (utf8Filename) return utf8Filename.split('.').pop() || '';
      }

      // Fallback: match the regular filename pattern
      const filenameMatch = contentDisposition.match(/filename=['"]?([^'";\s]+)['"]?/);

      if (filenameMatch && filenameMatch[1]) {
        return filenameMatch[1].split('.').pop() || '';
      }

    } catch (error) {
      console.error('Error processing Content-Disposition header:', error);
    }
    // Match the filename pattern

    const filenameMatch = contentDisposition.match(/filename=['"]?([^'";\s]+)['"]?/);
    if (filenameMatch && filenameMatch[1] && filenameMatch[1] != '') {
      const filename = filenameMatch[1];
      return filename.split('.').pop() || '';
    }
    return '';
  }
  async getFileCommentCount(fileId: number): Promise<number> {
    try {
      const res = await fetch(`/file/getcommentcount?fileId=${fileId}`);
      if (!res.ok) return 0;
      const json = await res.json();
      return json?.count ?? 0;
    } catch {
      return 0;
    }
  }

  async editTopics(user: User, file: FileEntry, topics: Topic[]) {
    try {
      const res = await fetch('/file/edit-topics', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ Topics: topics, File: file, UserId: user.id }),
      });

      if (!res.ok) {
        return 'Error editing file';
      }
      return 'File editing successfully';
    } catch (error) {
      console.error('Error editing file:', error);
      return 'Error editing file';
    }
  }
  async toggleFavourite(userId: number, fileId: number) {
    try {
      const res = await fetch('/file/togglefavorite', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ UserId: userId, FileId: fileId }),
      });

      if (!res.ok) {
        return 'Error favouriting file';
      }
      return res.json();
    } catch (error) {
      console.error('Error editing file:', error);
      return 'Error favouriting file';
    }
  }
  async getFavouritedBy(fileId: number) {
    try {
      const res = await fetch('/file/getfavouritedby', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fileId),
      });
      if (!res.ok) throw new Error('Failed to fetch');
      return await res.json();
    } catch (error) {
      console.error(error);
      return [];
    }
  }

  // Record a search query (type optional: 'file' | 'social')
  async recordSearch(query: string, type?: string, userId?: number) {
    try {
      await fetch('/search/record', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ Query: query, Type: type, UserId: userId }),
      });
    } catch (e) {
      console.error('Failed to record search', e);
    }
  }

  // Aggregated type-ahead suggestions for the nav search bar — files, posts,
  // comments, news and favourites all matched against the term at once.
  async suggest(query: string, _userId: number = 0): Promise<SearchSuggestions | null> {
    try {
      // The server uses the session user; the old userId argument is ignored.
      const url = `/search/suggest?query=${encodeURIComponent(query)}`;
      const res = await fetch(url, { method: 'GET' });
      if (!res.ok) return null;
      return await res.json() as SearchSuggestions;
    } catch (e) {
      console.error('Failed to fetch suggestions', e);
      return null;
    }
  }

  async getTrending(type?: string, limit: number = 5) {
    try {
      const url = '/search/trending' + (type ? `?type=${encodeURIComponent(type)}&limit=${limit}` : `?limit=${limit}`);
      const res = await fetch(url, { method: 'GET' });
      if (!res.ok) throw new Error('Failed to fetch trending');
      return await res.json();
    } catch (e) {
      console.error('Failed to fetch trending', e);
      return [];
    }
  }

  async massDelete(userId: number, fileIds: number[]) {
    try {
      const response = await fetch(`/file/massdelete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(
          { UserId: userId, FileIds: fileIds }
        ),
      });
      return await response.text();
    } catch (error) {
      return null;
    }
  }

  formatFileSize(bytes: number, decimalPoint: number = 2): string {
    if (bytes === 0) return '0 Bytes';

    const k = 1024;
    const dm = decimalPoint <= 0 ? 0 : decimalPoint;
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];

    const i = Math.floor(Math.log(bytes) / Math.log(k));

    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
  }
  customDecodeURIComponent(encodedString: string): string {
    return encodedString.replace(/%([0-9a-fA-F]{2})/g, (match, hex) => {
      // Convert hex to a character
      const charCode = parseInt(hex, 16);

      // Handle safe range of characters (excluding control chars, etc.)
      if (charCode > 31 && charCode < 127) {
        return String.fromCharCode(charCode);
      } else {
        // Leave the percent encoding as-is if it's not a valid printable character
        console.warn('Skipping invalid percent-encoded character:', match);
        return match;
      }
    });
  }

  // Convert a stored bios/core identifier or generic system token into a human-friendly name.
  // Examples: 'yabause' -> 'Sega Saturn', 'mednafen_psx_hw' -> 'PlayStation'.
  getSystemFromBios(systemOrBios?: string | null | undefined): string | undefined {
    if (!systemOrBios) return undefined;
    const s = String(systemOrBios).toLowerCase();

    if (s === 'ps2' || s.includes('ps2') || s.includes('pcsx2') || s.includes('lrps2') || s.includes('playstation 2')) return 'PlayStation 2';
    if (s.includes('psx') || s.includes('ps1') || s.includes('mednafen_psx') || s.includes('pcsx') || s.includes('duckstation')) return 'PlayStation';
    if (s === 'psp' || s.includes('ppsspp') || s.includes('psp')) return 'PlayStation Portable (PSP)';
    if (s.includes('mupen64') || s.includes('parallel_n64') || s.includes('n64')) return 'Nintendo 64';
    if (s.includes('snes')) return 'Super Nintendo (SNES)';
    if (s.includes('fceumm') || s.includes('nes') || s === 'nestopia') return 'Nintendo (NES)';
    if (s.includes('mgba') || s.includes('gba')) return 'Game Boy Advance (GBA)';
    if (s.includes('gambatte') || s.includes('gbc') || s === 'gb') return 'Game Boy / GBC';
    if (s.includes('genesis') || s.includes('megadrive') || s.includes('picodrive')) return 'Sega Genesis / Mega Drive';
    if (s.includes('dreamcast') || s.includes('dc') || s.includes('flycast') || s.includes('naomi') || s.includes('reicast')) return 'Sega Dreamcast';
    if (s.includes('smsplus') || s.includes('sega_master_system')) return 'Sega Master System';
    if (s.includes('saturn') || s.includes('yabause') || s.includes('sega_saturn')
      || s.includes('segaSaturn')) return 'Sega Saturn';
    if (s.includes('melonds') || s.includes('nds') || s.includes('desmume')) return 'Nintendo DS';
    if (s.includes('tgcd') || s.includes('pcengine') || s.includes('hu')) return 'TurboGrafx / PC Engine';

    try {
      const cleaned = systemOrBios.replace(/_/g, ' ');
      return cleaned.split(' ').map(p => p.charAt(0).toUpperCase() + p.slice(1)).join(' ');
    } catch {
      return systemOrBios;
    }
  }

  /** Try to guess system by matching known title keywords in filename. */
  guessSystemFromTitle(fileName: string): System | undefined {
    if (!fileName) return undefined;
    const name = fileName.toLowerCase();

    if (this.n64TitleKeywords.some(k => name.includes(k))) return 'n64';
    if (this.ps2TitleKeywords.some(k => name.includes(k))) return 'ps2';
    if (this.pspTitleKeywords.some(k => name.includes(k))) return 'psp';
    if (this.ps1TitleKeywords.some(k => name.includes(k))) return 'ps1';
    if (this.saturnTitleKeywords.some(k => name.includes(k))) return 'saturn';
    if (this.snesTitleKeywords.some(k => name.includes(k))) return 'snes';
    if (this.nesTitleKeywords.some(k => name.includes(k))) return 'nes';
    if (this.gbaTitleKeywords.some(k => name.includes(k))) return 'gba';
    if (this.genesisTitleKeywords.some(k => name.includes(k))) return 'genesis';
    if (this.ndsTitleKeywords.some(k => name.includes(k))) return 'nds';
    if (this.dreamcastTitleKeywords.some(k => name.includes(k))) return 'dreamcast';

    return undefined;
  }

  getSystemCoreFromKey(key: string): Core | undefined {
    const k = key.toLowerCase();
    // --- Sony ---
    if (k === 'psp') return 'psp';
    if (k.includes('ps2') || k.includes('playstation 2') || k === 'playstation2' || k === 'pcsx2' || k === 'lrps2') return 'ps2';
    if (k === 'ps1' || k === 'psx' || k.includes('playstation')) return 'pcsx_rearmed';

    // --- Sega ---
    if (k === 'genesis' || k.includes('megadrive') || k === 'md') return 'genesis_plus_gx';
    if (k === 'sega cd' || k === 'megacd' || k === 'mega-cd') return 'genesis_plus_gx';
    if (k === 'sega master system' || k === 'sega_ms' || k === 'sega_master_system' || k === 'master_system') return 'smsplus';
    if (k === '32x') return 'picodrive';
    if (k === 'saturn') return 'yabause';
    //if (k === 'dreamcast') return 'flycast';
    if (k === 'dreamcast') return 'naomi';
    if (k === 'naomi') return 'naomi';

    // --- 3DO ---
    if (k === '3do') return 'opera';

    // --- Nintendo ---
    if (k === 'n64' || k.includes('nintendo 64')) return 'parallel_n64';
    if (k === 'nds' || k.includes('ds') || k === 'desmume') return 'desmume2015';
    if (k === 'melonds') return 'melonds';
    if (k === 'gamecube' || k === 'gc' || k === 'wii' || k === 'dolphin') return 'dolphin';
    if (k === 'gba' || k.includes('game boy advance')) return 'mgba';
    if (k === 'gb' || k === 'gbc' || k.includes('game boy color')) return 'mgba';
    if (k === 'fceumm' || k === 'nes' || k.includes('famicom')) return 'fceumm';
    if (k === 'snes' || k === 'sfc' || k.includes('super nintendo') || k.includes('super famicom')) return 'snes9x';

    if (k === 'virtual boy' || k === 'vb' || k === 'vboy') return 'mednafen_vb';

    // --- Arcade ---
    if (k === 'mame' || k.includes('arcade')) return 'mame2003_plus';
    if (k === 'fbneo' || k === 'neogeo') return 'fbneo';

    // --- Atari ---
    if (k === 'atari 2600' || k === '2600' || k === 'a26') return 'stella2014';
    if (k === 'atari 7800' || k === '7800' || k === 'a78') return 'prosystem';
    if (k === 'lynx' || k === 'atari lynx' || k === 'lnx') return 'handy';
    if (k === 'jaguar' || k === 'atari jaguar' || k === 'jag') return 'virtualjaguar';

    // --- Coleco / Commodore / Amiga ---
    if (k === 'colecovision' || k === 'coleco' || k === 'col') return 'gearcoleco';
    if (k === 'commodore 64' || k === 'c64' || k === 'd64') return 'vice_x64';
    if (k === 'amiga' || k === 'commodore amiga' || k === 'adf') return 'puae';

    // --- Experimental ---
    if (k === 'flycast') return 'flycast';
    if (k === 'vitaquake3' || k === 'quake iii' || k === 'pk3') return 'vitaquake3';

    return undefined;
  }

  parseYoutubeId(url: string): string {
    if (!url) return '';
    try {
      const u = new URL(url);
      const host = u.hostname.replace('www.', '');

      // youtu.be/<id>
      if (host === 'youtu.be') {
        // path is "/<id>" possibly followed by segments; strip query/fragment
        const id = u.pathname.split('/').filter(Boolean)[0] || '';
        return id.split('?')[0].split('#')[0];
      }

      // youtube.com/watch?v=<id>
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;

      // youtube.com/embed/<id>
      const embed = u.pathname.match(/\/embed\/([a-zA-Z0-9_-]{11})/);
      if (embed) return embed[1];

      // youtube.com/shorts/<id>
      const shorts = u.pathname.match(/\/shorts\/([a-zA-Z0-9_-]{11})/);
      if (shorts) return shorts[1];
    } catch {
      // Fallback regex if URL constructor fails
      const m =
        url.match(/[?&]v=([a-zA-Z0-9_-]{11})/) ||
        url.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/) ||
        url.match(/\/embed\/([a-zA-Z0-9_-]{11})/) ||
        url.match(/\/shorts\/([a-zA-Z0-9_-]{11})/);
      if (m) return m[1];
    }
    return '';
  }

  async getFileNotes(fileId: number): Promise<FileNote[]> {
    try {
      const response = await fetch('/file/getfilenotes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fileId),
      });
      if (!response.ok) throw new Error(`Error: ${response.status}`);
      return await response.json() as FileNote[];
    } catch (error) {
      console.error(error);
      return [];
    }
  }

  async addFileNote(userId: number, fileId: number, note: string): Promise<string | null> {
    try {
      const response = await fetch('/file/addfilenote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, fileId, note }),
      });
      const text = await response.text();
      if (response.ok) this.invalidateFileEntryCache(fileId, userId);
      return text;
    } catch (error) {
      console.error(error);
      return null;
    }
  }

  async deleteFileNote(userId: number, fileId: number, targetUserId: number): Promise<string | null> {
    try {
      const response = await fetch('/file/deletefilenote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, fileId, targetUserId }),
      });
      const text = await response.text();
      if (response.ok) this.invalidateFileEntryCache(fileId, userId);
      return text;
    } catch (error) {
      console.error(error);
      return null;
    }
  }

  /**
   * Sorts system/core candidates by most likely for a given extension.
   */
  sortCandidatesByExt(ext: string, list: CoreDescriptor[] | SystemCandidate[]): CoreDescriptor[] | SystemCandidate[] {
    const orderByExt: Record<string, string[]> = {
      iso: ['psp', 'ps2', 'pcsx_rearmed', 'mednafen_psx_hw', 'yabause', 'genesis_plus_gx', 'opera'],
      cue: ['mednafen_psx_hw', 'pcsx_rearmed', 'genesis_plus_gx', 'yabause', 'mednafen_pce', 'mednafen_pcfx'],
      chd: ['pcsx_rearmed', 'mednafen_psx_hw', 'ps2', 'yabause', 'genesis_plus_gx', 'opera'],
      cso: ['psp', 'ps2'],
      img: ['ps2', 'pcsx_rearmed', 'psp'],
      zso: ['ps2'],
      gz: ['ps2'],
      elf: ['ps2'],
      bin: ['genesis_plus_gx', 'pcsx_rearmed', 'mednafen_psx_hw', 'ps2', 'yabause', 'mednafen_pce'],
      sms: ['snes9x', 'smsplus', 'genesis_plus_gx'],
      smc: ['snes9x', 'smsplus', 'genesis_plus_gx'],
    };

    const preferred = orderByExt[ext] ?? [];
    const rank = (core?: string) => {
      if (!core) return -1; // Auto stays first
      const i = preferred.indexOf(core);
      return i === -1 ? 999 : i;
    };

    return [...list].sort((a, b) => rank(a.core) - rank(b.core));
  }


  buildCoreRegistry(): CoreDescriptor[] {
    const uniq = <T>(arr: T[]) => Array.from(new Set(arr));
    const plus = (a: string[], b: string[]) => uniq([...a, ...b]);
    const exNES = this.getNesFileExtensions();       // ['nes','fds']
    const exSNES = this.getSnesFileExtensions();      // ['snes','sfc','smc','fig']  (+ we'll add a few)
    const exGBA = this.getGbaFileExtensions();       // ['gba']
    const exGBx = ['gb', 'gbc'];                    // (service provides via getters for keywords; extensions are simple)
    const exN64 = this.getN64FileExtensions();       // ['z64','n64','v64']
    const exNDS = this.getNdsFileExtensions();       // ['nds']
    const exPSP = this.getPspFileExtensions();       // ['psp','iso','cso','pbp']
    const exPS1 = this.getPs1FileExtensions();       // ['bin','cue','iso','chd','pbp']
    const exPS2 = this.getPs2FileExtensions();       // ['iso','bin','img','chd','cso','zso','gz','elf']
    const exSAT = this.getSaturnFileExtensions();    // ['cue','chd','iso','bin']
    const exSegaMegaDriveAndGenesis = this.getSegaMegadriveAndGenesisFileExtensions();
    const exGAMECUBE = this.getGamecubeFileExtensions(); // ['iso','gcm','ciso','gdi','chd'] 
    const exSNESExtra = ['swc', 'bs', 'st'];
    // Arcade
    const exArc = ['zip'];          // MAME2003+, FBNeo
    const exArcMaybe = ['7z'];      // often used in FBNeo/MAME sets 
    // Multi-system disc formats to be treated as ambiguous
    const exAmbig = uniq([
      ...exPS1, ...exPSP, ...exSAT,
      ...this.getAmbiguousRomExtensions()
    ]);
    // Dreamcast (Flycast, experimental): common formats
    const exDC = ['cdi', 'gdi', 'chd', 'cue', 'bin', 'elf', 'zip', '7z']; // libretro flycast supports these; WASM core required [5](https://docs.libretro.com/library/flycast/)
    // 3DO (Opera): typical images
    const ex3DO = ['iso', 'chd', 'cue']; // Opera libretro core supports these in common setups
    // Quake III (vitaQuake 3) – loads .pk3
    const exQ3 = ['pk3']; // from vitaquake3 *.info (supported_extensions="pk3") [2](https://sources.debian.org/src/libretro-core-info/1.14.0-1/vitaquake3_libretro.info/)

    return [
      // --- Sony ---
      { core: 'ps2', label: 'PlayStation 2 (TabStationToo)', exts: [], maybeExts: exPS2, hints: [/\bPS2\b/i, /\bPlayStation\s?2\b/i, /\b(SLUS|SCUS|SLES|SCES|SLPM|SLPS|SCPS)[-_]?\d{5}\b/i] },
      { core: 'psp', label: 'PSP', exts: ['pbp'], maybeExts: plus([], exPSP), hints: [/ULUS\d{5}/i, /ULES\d{5}/i, /\bPSP\b/i] },
      { core: 'pcsx_rearmed', label: 'PlayStation (PS1)', exts: uniq(['bin', 'cue', 'chd']), maybeExts: exAmbig, hints: [/SLUS\d{5}/i, /SLES\d{5}/i, /\bPSX\b|\bPS1\b|\bPlayStation\b/i] },

      // --- Sega ---
      { core: 'smsplus', label: 'Sega Master System', exts: ['sms', 'smc'], maybeExts: exAmbig, hints: [/\bMASTERSYSTEM\b|\bSMS\b/i] },
      { core: 'genesis_plus_gx', label: 'Sega Mega Drive / Genesis', exts: exSegaMegaDriveAndGenesis, maybeExts: exAmbig, hints: [/\bGENESIS\b|\bMEGADRIVE\b|\bMD\b/i] },
      { core: 'genesis_plus_gx', label: 'Sega CD / Mega‑CD', exts: [], maybeExts: exAmbig, hints: [/\bSEGA\s?CD\b|\bMEGA\s?CD\b/i] },
      { core: 'picodrive', label: 'Sega 32X', exts: ['32x'], maybeExts: exAmbig, hints: [/\b32X\b/i] },
      { core: 'yabause', label: 'Sega Saturn', exts: [], maybeExts: exAmbig, hints: [/\bSATURN\b/i, /\bT-\d{4}/i, /\bMK-\d{4}/i] },
      // { core: 'beetle_saturn', label: 'Sega Saturn (Beetle)', exts: [], maybeExts: exAmbig, hints: [/\bSATURN\b/i, /\bT-\d{4}/i, /\bMK-\d{4}/i] },
      // { core: 'kronos_saturn', label: 'Sega Saturn (Kronos)', exts: [], maybeExts: exAmbig, hints: [/\bSATURN\b/i, /\bT-\d{4}/i, /\bMK-\d{4}/i] },

      // --- 3DO ---
      { core: 'opera', label: '3DO', exts: [], maybeExts: ex3DO, hints: [/\b3DO\b/i] },

      // --- Nintendo ---
      { core: 'parallel_n64', label: 'Nintendo 64 (parallel_n64)', exts: exN64, maybeExts: exAmbig, hints: [/\bN64\b/i] },
      //    { core: 'mupen64plus_next', label: 'Nintendo 64 (Mupen64Plus)', exts: exN64, maybeExts: exAmbig, hints: [/\bN64\b/i] },
      { core: 'desmume2015', label: 'Nintendo DS (DeSmuME)', exts: exNDS, maybeExts: exAmbig, hints: [/\bNDS\b|\bDS\b/i] },
      { core: 'melonds', label: 'Nintendo DS (melonDS)', exts: exNDS, maybeExts: exAmbig, hints: [/\bNDS\b|\bDS\b/i] },
      { core: 'dolphin', label: 'GameCube / Wii (Dolphin)', exts: exGAMECUBE, maybeExts: exAmbig, hints: [/\bGAMECUBE\b|\bDOLPHIN\b|\bGC\b|\bWII\b/i] },
      { core: 'mgba', label: 'Game Boy Advance', exts: exGBx, maybeExts: [], hints: [/\bGBA\b/i] },
      { core: 'mgba', label: 'Game Boy / Game Boy Color', exts: exGBx, maybeExts: [], hints: [/\bGBC\b|\bGB\b/i] },
      { core: 'fceumm', label: 'NES / Famicom', exts: exNES, maybeExts: [], hints: [/\bNES\b|\bFAMICOM\b/i] },
      { core: 'snes9x', label: 'SNES / Super Famicom', exts: plus(exSNES, exSNESExtra), maybeExts: [], hints: [/\bSNES\b|\bSFC\b/i] },

      { core: 'mednafen_vb', label: 'Virtual Boy', exts: ['vb', 'vboy'], maybeExts: [], hints: [/\bVIRTUAL\s?BOY\b|\bVB\b/i] },

      // --- Arcade ---
      { core: 'mame2003_plus', label: 'Arcade (MAME 2003+)', exts: exArc, maybeExts: exArcMaybe, hints: [/\bMAME\b|\bARCADE\b/i] },
      { core: 'fbneo', label: 'Arcade (FBNeo)', exts: exArc, maybeExts: exArcMaybe, hints: [/\bFBNEO\b|\bNEOGEO\b/i] },

      // --- Atari ---
      { core: 'stella2014', label: 'Atari 2600', exts: ['a26'], maybeExts: exAmbig, hints: [/\b2600\b/i] },
      { core: 'prosystem', label: 'Atari 7800', exts: ['a78'], maybeExts: exAmbig, hints: [/\b7800\b/i] },
      { core: 'handy', label: 'Atari Lynx', exts: ['lnx'], maybeExts: exAmbig, hints: [/\bLYNX\b/i] },
      { core: 'virtualjaguar', label: 'Atari Jaguar', exts: ['jag'], maybeExts: exAmbig, hints: [/\bJAGUAR\b/i] },

      // --- Coleco / Commodore / Amiga ---
      { core: 'gearcoleco', label: 'ColecoVision', exts: ['col'], maybeExts: exAmbig, hints: [/\bCOLECO\b/i] },
      { core: 'vice_x64', label: 'Commodore 64', exts: ['d64'], maybeExts: [], hints: [/\bC64\b/i] },
      { core: 'puae', label: 'Commodore Amiga', exts: ['adf'], maybeExts: [], hints: [/\bAMIGA\b/i] },

      // --- Experimental (available only if you actually ship the WASM core files) ---
      //{ core: 'naomi', label: 'Sega Dreamcast (Naomi)', exts: exDC, maybeExts: exAmbig, hints: [/\bDREAMCAST\b|\bNAOMI\b/i] },  // WASM port required [6](https://github.com/nasomers/flycast-wasm)
      { core: 'flycast', label: 'Sega Dreamcast', exts: exDC, maybeExts: exAmbig, hints: [/\bDREAMCAST\b|\FLYCAST\b/i] },  // WASM port required [6](https://github.com/nasomers/flycast-wasm)
      { core: 'vitaquake3', label: 'Quake III Arena (vitaQuake 3)', exts: exQ3, maybeExts: [], hints: [/pak0\.pk3/i] }, // loads *.pk3 [2](https://sources.debian.org/src/libretro-core-info/1.14.0-1/vitaquake3_libretro.info/)
    ];
  }
}
