import { ChangeDetectorRef, Component, ElementRef, EventEmitter, Input, OnDestroy, Output } from '@angular/core';
import { FileService } from '../../services/file.service';
import { FileEntry } from '../../services/datacontracts/file/file-entry';

@Component({
  selector: 'app-file-entry',
  templateUrl: './file-entry.component.html',
  styleUrl: './file-entry.component.css',
  standalone: false,
})
export class FileEntryComponent implements OnDestroy {
  @Input() file!: FileEntry;
  @Input() userId?: number;
  @Input() fileCache?: FileEntry[];
  @Input() includeRomMetadata = false;
  @Input() isRomView = false;
  @Input() displayAsTable = true;
  @Input() showTopics = false;
  @Output('fileHydrated') hydrated = new EventEmitter<FileEntry>();

  isHydrated = false;
  isLoading = false;
  loadFailed = false;
  bookCount: number | null = null;
  private romArtRequested = false;
  /** True while this entry is outside the viewport. Media mounted while set
   *  (e.g. a lazy-loaded video whose src arrives after the user already
   *  scrolled past) renders with autoplay disabled, so off-screen media
   *  never starts playing. */
  isOutOfView = false;
  private static readonly bookCountCache = new Map<string, number>();
  private static ytApiPromise?: Promise<void>;

  /** YouTube video shown in place of the ROM row cover while the title is hovered. */
  hoverVideoId: string | null = null;
  private hoverVideoPlayer: any = null;
  private hoverVideoSeeked = false;
  private hoverVideoToken = 0;
  private hoverVideoSeekTimer: any = null;

  constructor(private fileService: FileService, private host: ElementRef, private cdr: ChangeDetectorRef) {}

  ngOnDestroy(): void {
    this.isOutOfView = true;
    this.stopHoverVideo();
    this.pauseOutOfViewMedia();
  }

  onHoverStart(ev: Event, file: FileEntry): void {
    try { this.c?.handleFileHoverEnter?.(ev, file); } catch { }
    if (!this.isRomView) return;
    const videoId = this.lastVideoId();
    if (!videoId) return;
    this.stopHoverVideo();
    const token = ++this.hoverVideoToken;
    this.hoverVideoId = videoId;
    this.hoverVideoSeeked = false;
    void this.mountHoverVideo(videoId, token);
  }

  onHoverEnd(ev: Event): void {
    try { this.c?.handleFileHoverLeave?.(ev); } catch { }
    this.stopHoverVideo();
  }

  private lastVideoId(): string {
    const md: any = this.file?.romMetadata;
    if (!md) return '';
    let videos = this.parseVideoList(md.videos);
    if (!videos.length) videos = this.parseVideoList(md.videosJson);
    for (let i = videos.length - 1; i >= 0; i -= 1) {
      const id = this.fileService.parseYoutubeId(videos[i]);
      if (id) return id;
    }
    return '';
  }

  private parseVideoList(value: any): string[] {
    try {
      if (!value) return [];
      const parsed = Array.isArray(value) ? value : (typeof value === 'string' ? JSON.parse(value) : []);
      return Array.isArray(parsed) ? parsed.filter((item: any) => typeof item === 'string' && item.trim()) : [];
    } catch {
      return [];
    }
  }

  private ensureYouTubeApi(): Promise<void> {
    const w = window as any;
    if (w.YT?.Player) return Promise.resolve();
    if (FileEntryComponent.ytApiPromise) return FileEntryComponent.ytApiPromise;

    const promise = new Promise<void>((resolve, reject) => {
      const previousReady = w.onYouTubeIframeAPIReady;
      w.onYouTubeIframeAPIReady = () => {
        try { previousReady?.(); } catch { }
        resolve();
      };
      const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
      if (!existing) {
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        tag.async = true;
        tag.onerror = () => reject(new Error('Failed to load YouTube IFrame API'));
        document.head.appendChild(tag);
      }
    });
    FileEntryComponent.ytApiPromise = promise.catch((error) => {
      FileEntryComponent.ytApiPromise = undefined;
      throw error;
    });
    return FileEntryComponent.ytApiPromise;
  }

  private async mountHoverVideo(videoId: string, token: number): Promise<void> {
    try {
      await this.ensureYouTubeApi();
    } catch (error) {
      console.error('[ROM hover] Failed to load YouTube IFrame API', error);
      return;
    }
    if (token !== this.hoverVideoToken || this.hoverVideoId !== videoId) return;
    const YT = (window as any).YT;
    if (!YT?.Player) return;

    try { this.cdr.detectChanges(); } catch { }
    const root = this.host?.nativeElement as HTMLElement | undefined;
    const shell = root?.querySelector('.romHoverVideoShell') as HTMLElement | null;
    if (!shell) return;
    shell.innerHTML = '';
    const target = document.createElement('div');
    shell.appendChild(target);

    let created: any;
    try {
      created = new YT.Player(target, {
        videoId,
        playerVars: {
          autoplay: 1,
          controls: 0,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
          enablejsapi: 1,
          mute: 0,
          iv_load_policy: 3,
          disablekb: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (event: any) => {
            if (token !== this.hoverVideoToken || created !== this.hoverVideoPlayer) return;
            const player = event?.target ?? created;
            try { player.unMute?.(); player.setVolume?.(100); } catch { }
            this.startHoverVideoSeekWatch(player, token);
            this.seekHoverVideoToMiddle();
            try { player.playVideo?.(); } catch { }
            try {
              const iframe = player.getIframe?.() as HTMLIFrameElement | null;
              if (iframe) {
                iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
                iframe.setAttribute('tabindex', '-1');
              }
            } catch { }
          },
          onStateChange: (event: any) => {
            if (token !== this.hoverVideoToken || created !== this.hoverVideoPlayer) return;
            if (event?.data === 1 || event?.data === 3) this.seekHoverVideoToMiddle();
          },
          onError: () => {
            if (token !== this.hoverVideoToken) return;
            this.stopHoverVideo();
          },
        },
      });
      this.hoverVideoPlayer = created;
    } catch (error) {
      console.error('[ROM hover] Failed to create YouTube player', error);
      this.stopHoverVideo();
    }
  }

  private startHoverVideoSeekWatch(player: any, token: number): void {
    if (this.hoverVideoSeekTimer) clearInterval(this.hoverVideoSeekTimer);
    let attempts = 0;
    this.hoverVideoSeekTimer = setInterval(() => {
      if (token !== this.hoverVideoToken || player !== this.hoverVideoPlayer) {
        clearInterval(this.hoverVideoSeekTimer);
        this.hoverVideoSeekTimer = null;
        return;
      }
      attempts += 1;
      this.seekHoverVideoToMiddle();
      if (this.hoverVideoSeeked || attempts >= 40) {
        clearInterval(this.hoverVideoSeekTimer);
        this.hoverVideoSeekTimer = null;
      }
    }, 150);
  }

  private seekHoverVideoToMiddle(): void {
    if (this.hoverVideoSeeked || !this.hoverVideoPlayer) return;
    let duration = 0;
    try { duration = Number(this.hoverVideoPlayer.getDuration?.() ?? 0); } catch { }
    if (!Number.isFinite(duration) || duration <= 0) return;
    this.hoverVideoSeeked = true;
    try { this.hoverVideoPlayer.seekTo(duration / 2, true); } catch { }
    try { this.hoverVideoPlayer.playVideo?.(); } catch { }
  }

  private stopHoverVideo(): void {
    this.hoverVideoToken += 1;
    if (this.hoverVideoSeekTimer) {
      clearInterval(this.hoverVideoSeekTimer);
      this.hoverVideoSeekTimer = null;
    }
    const player = this.hoverVideoPlayer;
    this.hoverVideoPlayer = null;
    this.hoverVideoSeeked = false;
    if (player) {
      try { player.stopVideo?.(); } catch { }
      try { player.destroy?.(); } catch { }
    }
    if (this.hoverVideoId !== null) {
      this.hoverVideoId = null;
      try { this.cdr.detectChanges(); } catch { }
    }
  }

  async onInView(inView: boolean): Promise<void> {
    this.isOutOfView = !inView;
    if (!inView) {
      this.pauseOutOfViewMedia();
      return;
    }
    if (!this.file?.id) return;
    if (this.isHydrated) {
      // A basic entry may already be hydrated before the ROM folder view
      // asks for its artwork. Fetch metadata only now, when the row is seen.
      if (this.wantsRomArtwork && !this.romArtRequested) {
        await this.loadRomArtwork();
      }
      return;
    }
    if (this.isLoading) return;
    this.isLoading = true;
    this.loadFailed = false;
    const includeMetadata = this.wantsRomArtwork;
    const hydratedFile = await this.fileService.getFileEntryById(
      this.file.id, this.userId, this.fileCache, includeMetadata,
    );
    if (hydratedFile) {
      Object.assign(this.file, hydratedFile);
      this.isHydrated = true;
      if (includeMetadata) {
        this.romArtRequested = true;
        this.applyRomArtwork();
      }
      this.hydrated.emit(this.file);
      if (this.isBookFolder) void this.loadBookCount();
    } else {
      this.loadFailed = true;
    }
    this.isLoading = false;
  }

  private get wantsRomArtwork(): boolean {
    return this.isRomView || this.includeRomMetadata;
  }

  /** Fetch ROM metadata for art after the row enters the visible list. */
  private async loadRomArtwork(): Promise<void> {
    if (!this.file?.id || this.file.isFolder || this.romArtRequested) return;
    this.romArtRequested = true;
    if (this.applyRomArtwork()) return;
    try {
      const hydratedFile = await this.fileService.getFileEntryById(
        this.file.id, this.userId, this.fileCache, true,
      );
      if (!hydratedFile) {
        this.romArtRequested = false;
        return;
      }
      Object.assign(this.file, hydratedFile);
      this.applyRomArtwork();
      this.hydrated.emit(this.file);
    } catch {
      this.romArtRequested = false;
    }
  }

  /** Normalize metadata URLs and derive the inline thumbnails this row uses. */
  private applyRomArtwork(): boolean {
    const file = this.file;
    const md: any = file?.romMetadata;
    if (!file || !md) return false;
    try {
      const toSameOrigin = (value: string): string => {
        if (!value || !/^https?:\/\/(?:[^/]+\.)?bughosted\.com(?=[/?#]|$)/i.test(value)) return value;
        try {
          const parsed = new URL(value);
          return parsed.pathname + parsed.search + parsed.hash;
        } catch {
          return value;
        }
      };
      const parseList = (value: any): string[] => {
        try {
          if (!value) return [];
          const parsed = Array.isArray(value) ? value : (typeof value === 'string' ? JSON.parse(value) : []);
          return Array.isArray(parsed)
            ? parsed.filter((x: any) => typeof x === 'string').map((x: string) => toSameOrigin(x))
            : [];
        } catch {
          return [];
        }
      };
      md.coverUrl = md.coverUrl ? toSameOrigin(md.coverUrl) : undefined;
      md.screenshots = parseList(md.screenshotsJson);
      md.artworks = parseList(md.artworksJson);
      md.videos = parseList(md.videosJson);
      md.platforms = parseList(md.platformsJson);
      md.genres = parseList(md.genresJson);

      const thumbs: string[] = [];
      if (md.coverUrl) thumbs.push(md.coverUrl);
      if (thumbs.length < 2 && md.screenshots.length) thumbs.push(md.screenshots[0]);
      if (thumbs.length < 2 && md.artworks.length) thumbs.push(md.artworks[0]);
      file.romInlineThumbs = thumbs.slice(0, 2);
      return true;
    } catch {
      return false;
    }
  }

  retry(): void { void this.onInView(true); }

  /** Pause any inline video/audio inside this entry. Called when the entry
   *  scrolls out of view (e.g. a file-list inside meme.component) and on
   *  destroy, so off-screen media never keeps playing. Fullscreen overlay
   *  media is excluded — an active fullscreen session is intentional.
   *  Autoplay is NOT touched here: mutating a bound property from outside
   *  Angular fights the [autoplay] binding and can trigger extra change
   *  detection; autoplay of media that mounts while off-screen is prevented
   *  by the [autoplay] binding in the template instead. */
  private pauseOutOfViewMedia(): void {
    this.stopHoverVideo();
    try {
      const root: HTMLElement | undefined = this.host?.nativeElement;
      if (!root || !root.querySelectorAll) return;
      root.querySelectorAll<HTMLMediaElement>('video, audio').forEach((m) => this.pauseMediaElement(m));
    } catch { /* host unavailable (e.g. during teardown) */ }
  }

  private pauseMediaElement(m: HTMLMediaElement): void {
    try {
      if (m.closest?.('.fullscreen-overlay')) return;
      if (!m.paused) m.pause();
    } catch { /* per-element failure must not break the sweep */ }
  }

  @Input() context: any;

  get c(): any { return this.context; }

  get isBookFolder(): boolean {
    return !!this.file?.isFolder && !!this.c?.isBookView;
  }

  private async loadBookCount(): Promise<void> {
    if (!this.file?.id || !this.c?.isBookView) return;
    const base = (this.file.directory ?? this.c.currentDirectory ?? '')
      .replace(/\\/g, '/').replace(/\/+$/g, '');
    const name = (this.file.fileName ?? '').replace(/^\/+|\/+$/g, '');
    if (!name) return;
    const directory = `${base}/${name}/`.replace(/^\/+/, '');
    const cacheKey = `${directory}|${(this.c.allowedFileTypes ?? []).join(',')}`;
    const cached = FileEntryComponent.bookCountCache.get(cacheKey);
    if (cached !== undefined) {
      this.bookCount = cached;
      return;
    }

    try {
      const result = await this.fileService.getDirectory(
        directory,
        'all',
        'all',
        this.c.currentUser,
        1,
        1,
        '',
        undefined,
        this.c.allowedFileTypes?.length ? this.c.allowedFileTypes : undefined,
        false,
        '',
        false,
        true,
        false,
        undefined,
        this.c.isDisplayingNSFW,
        undefined,
        undefined,
        false,
        true,
      );
      const count = result?.totalCount ?? 0;
      FileEntryComponent.bookCountCache.set(cacheKey, count);
      this.bookCount = count;
    } catch {
      this.bookCount = 0;
    }
  }

  notesCount(): number {
    return this.c?.getFileNotesCount?.(this.file) ?? this.file.notesCount ?? this.file.notes?.length ?? 0;
  }

  commentsCount(): number {
    return this.file.commentsCount ?? this.c?.getTotalCommentCount?.(this.file.fileComments) ?? 0;
  }

  get displayName(): string {
    return this.file.givenFileName ?? this.c?.getFileWithoutExtension?.(this.file.fileName ?? '') ?? this.file.fileName ?? '';
  }

}
