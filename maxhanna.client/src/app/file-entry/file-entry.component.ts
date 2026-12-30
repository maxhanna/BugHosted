import { ChangeDetectorRef, Component, ElementRef, EventEmitter, HostListener, Input, OnDestroy, Output } from '@angular/core';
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

  /** YouTube video shown in place of the ROM row cover while the title is hovered. */
  hoverVideoId: string | null = null;
  touchHoverActive = false;
  private hoverVideoToken = 0;
  private hoverVideoSeeked = false;
  private hoverVideoSeekListener?: (event: MessageEvent) => void;
  private static readonly ROM_LONG_PRESS_MS = 450;
  private longPressTimer: ReturnType<typeof setTimeout> | null = null;
  private longPressStartX = 0;
  private longPressStartY = 0;
  private longPressTriggered = false;
  private suppressNextClick = false;
  private suppressClickTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private fileService: FileService, private host: ElementRef, private cdr: ChangeDetectorRef) {}

  ngOnDestroy(): void {
    this.isOutOfView = true;
    this.clearLongPress();
    if (this.suppressClickTimer) clearTimeout(this.suppressClickTimer);
    this.suppressClickTimer = null;
    this.stopHoverVideo();
    this.pauseOutOfViewMedia();
  }

  onHoverStart(ev: Event, file: FileEntry): void {
    try { this.c?.handleFileHoverEnter?.(ev, file); } catch { }
    this.startPreviewVideo();
  }

  @HostListener('rom-preview-start')
  onPreviewStart(): void {
    this.startPreviewVideo();
  }

  @HostListener('rom-preview-stop')
  onPreviewStop(): void {
    this.stopPreviewVideo();
  }

  startPreviewVideo(): void {
    if (!this.isRomView) return;
    const videoId = this.lastVideoId();
    if (!videoId) return;
    this.stopHoverVideo();
    const token = ++this.hoverVideoToken;
    this.hoverVideoSeeked = false;
    this.hoverVideoId = videoId;
    void this.mountHoverVideo(videoId, token);
  }

  stopPreviewVideo(): void {
    this.stopHoverVideo();
  }

  onHoverEnd(ev: Event): void {
    try { this.c?.handleFileHoverLeave?.(ev); } catch { }
    this.stopHoverVideo();
  }

  onRowTouchStart(ev: TouchEvent, file: FileEntry): void {
    if (!this.isRomView || file.isFolder || ev.touches.length !== 1) return;
    if (!this.lastVideoId()) return;
    this.clearLongPress();
    const touch = ev.touches[0];
    this.longPressStartX = touch.clientX;
    this.longPressStartY = touch.clientY;
    this.longPressTriggered = false;
    const timer = setTimeout(() => {
      if (this.longPressTimer !== timer) return;
      this.longPressTimer = null;
      if (!this.isRomView || !this.lastVideoId()) return;
      this.longPressTriggered = true;
      this.touchHoverActive = true;
      this.suppressClick();
      const row = this.rowElement();
      if (row) this.onHoverStart({ currentTarget: row, target: row } as unknown as Event, file);
    }, FileEntryComponent.ROM_LONG_PRESS_MS);
    this.longPressTimer = timer;
  }

  onRowTouchMove(ev: TouchEvent): void {
    if ((!this.longPressTimer && !this.touchHoverActive) || ev.touches.length !== 1) return;
    const touch = ev.touches[0];
    const moved = Math.hypot(touch.clientX - this.longPressStartX, touch.clientY - this.longPressStartY);
    if (this.longPressTimer && moved > 12) {
      this.clearLongPress();
      return;
    }
    if (this.touchHoverActive && moved > 28) {
      this.clearLongPress();
      this.endTouchHover();
    }
  }

  onRowTouchEnd(_ev: TouchEvent): void {
    const wasLongPress = this.longPressTriggered;
    this.clearLongPress();
    this.longPressTriggered = false;
    if (!wasLongPress) return;
    this.suppressClick();
    this.endTouchHover();
  }

  onRowTouchCancel(_ev: TouchEvent): void {
    this.clearLongPress();
    this.longPressTriggered = false;
    this.endTouchHover();
  }

  onRowContextMenu(ev: Event): void {
    if (!this.isRomView || this.file?.isFolder || !this.lastVideoId()) return;
    ev.preventDefault();
  }

  onFileSelectClick(ev: Event, file: FileEntry): void {
    if (this.consumeSuppressedClick(ev)) return;
    if (!this.c?.disabled) this.c?.selectFile?.(file);
  }

  onArtworkClick(ev: Event, file: FileEntry): void {
    if (this.consumeSuppressedClick(ev)) return;
    ev.stopPropagation();
    if (this.isRomView) this.c?.showRomArtworkPanel?.(file);
  }

  private rowElement(): HTMLElement | null {
    const root = this.host?.nativeElement as HTMLElement | undefined;
    return root?.querySelector('.fileNameDiv') as HTMLElement | null;
  }

  private clearLongPress(): void {
    if (this.longPressTimer) clearTimeout(this.longPressTimer);
    this.longPressTimer = null;
  }

  private endTouchHover(): void {
    if (!this.touchHoverActive) return;
    this.touchHoverActive = false;
    const row = this.rowElement();
    this.onHoverEnd({ currentTarget: row, target: row } as unknown as Event);
  }

  private suppressClick(): void {
    this.suppressNextClick = true;
    if (this.suppressClickTimer) clearTimeout(this.suppressClickTimer);
    this.suppressClickTimer = setTimeout(() => {
      this.suppressNextClick = false;
      this.suppressClickTimer = null;
    }, 900);
  }

  private consumeSuppressedClick(ev: Event): boolean {
    if (!this.suppressNextClick) return false;
    this.suppressNextClick = false;
    if (this.suppressClickTimer) clearTimeout(this.suppressClickTimer);
    this.suppressClickTimer = null;
    ev.preventDefault();
    ev.stopPropagation();
    return true;
  }

  private lastVideoId(): string {
    const md: any = this.file?.romMetadata;
    if (!md) return '';
    let videos = this.parseVideoList(md.videos);
    if (!videos.length) videos = this.parseVideoList(md.videosJson);
    for (const video of videos) {
      const id = this.fileService.parseYoutubeId(video);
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

  private async mountHoverVideo(videoId: string, token: number): Promise<void> {
    // Let Angular render the hover shell before adding the iframe.
    await Promise.resolve();
    if (token !== this.hoverVideoToken || this.hoverVideoId !== videoId) return;
    try { this.cdr.detectChanges(); } catch { }
    const root = this.host?.nativeElement as HTMLElement | undefined;
    const shell = root?.querySelector('.romHoverVideoShell') as HTMLElement | null;
    if (!shell) return;
    shell.innerHTML = '';
    // Dynamic iframes do not receive Angular's scoped style attribute, so set
    // the fill size inline instead of relying on the component CSS selector.
    shell.style.width = '100%';
    shell.style.height = '100%';
    shell.style.overflow = 'hidden';
    shell.style.background = '#000';
    const iframe = document.createElement('iframe');
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.border = '0';
    iframe.style.display = 'block';
    // The emulator page sends COEP: credentialless for SharedArrayBuffer. A
    // cross-origin YouTube frame then needs the credentialless attribute, or
    // Chromium blocks it and shows "www.youtube.com refused to connect."
    iframe.setAttribute('credentialless', '');
    iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
    iframe.setAttribute('allowfullscreen', 'true');
    iframe.setAttribute('tabindex', '-1');
    iframe.setAttribute('title', 'Game preview video');
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.id = `romHoverVideoPlayer-${token}`;
    const params = new URLSearchParams({
      autoplay: '1',
      mute: '0',
      controls: '0',
      modestbranding: '1',
      rel: '0',
      playsinline: '1',
      iv_load_policy: '3',
      disablekb: '1',
      loop: '1',
      playlist: videoId,
      enablejsapi: '1',
      origin: window.location.origin,
    });
    iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?${params.toString()}`;
    shell.appendChild(iframe);
    this.listenForHoverVideoDuration(iframe, token);
  }

  /**
   * Start the preview halfway through the video so slow intros are skipped.
   * The embed does not know its duration from the URL alone, so listen to the
   * player's postMessage status and seek once the duration arrives.
   */
  private listenForHoverVideoDuration(iframe: HTMLIFrameElement, token: number): void {
    this.detachHoverVideoSeekListener();
    const post = (payload: Record<string, unknown>): void => {
      iframe.contentWindow?.postMessage(JSON.stringify(payload), '*');
    };
    const requestStatus = (): void => {
      if (this.hoverVideoToken !== token) return;
      post({ event: 'listening', id: iframe.id, channel: 'widget' });
    };
    const command = (func: string, args: unknown[] = []): void => {
      post({ event: 'command', func, args, id: iframe.id });
    };
    iframe.addEventListener('load', requestStatus);
    const listener = (event: MessageEvent): void => {
      if (token !== this.hoverVideoToken || this.hoverVideoSeeked) return;
      if (!event.origin || !/^https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com$/.test(event.origin)) return;
      let data: any;
      try {
        data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      if (!data || typeof data !== 'object') return;
      const info = data.info ?? data;
      const duration = Number(info?.duration);
      if (!Number.isFinite(duration) || duration <= 0) return;
      this.hoverVideoSeeked = true;
      command('seekTo', [duration / 2, true]);
      command('playVideo');
      this.detachHoverVideoSeekListener();
    };
    this.hoverVideoSeekListener = listener;
    window.addEventListener('message', listener);
    requestStatus();
  }

  private detachHoverVideoSeekListener(): void {
    if (!this.hoverVideoSeekListener) return;
    window.removeEventListener('message', this.hoverVideoSeekListener);
    this.hoverVideoSeekListener = undefined;
  }

  private stopHoverVideo(): void {
    this.hoverVideoToken += 1;
    this.hoverVideoSeeked = false;
    this.detachHoverVideoSeekListener();
    const root = this.host?.nativeElement as HTMLElement | undefined;
    const shell = root?.querySelector('.romHoverVideoShell') as HTMLElement | null;
    if (shell) shell.innerHTML = '';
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
