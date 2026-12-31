import { Component, ElementRef, EventEmitter, Input, OnDestroy, OnInit, OnChanges, SimpleChanges, Output, ViewChild, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { ChildComponent } from '../child.component';
import { FileService } from '../../services/file.service';
import { AppComponent } from '../app.component';
import { FileEntry } from '../../services/datacontracts/file/file-entry';
import { User } from '../../services/datacontracts/user/user';
import { FileComment } from '../../services/datacontracts/file/file-comment';
import { Topic } from '../../services/datacontracts/topics/topic';
import { Todo } from '../../services/datacontracts/todo';
import { TodoService } from '../../services/todo.service';
import { TopicsComponent } from '../topics/topics.component';
import { FileAccessLog } from '../../services/datacontracts/file/file-access-log';

@Component({
  selector: 'app-media-viewer',
  templateUrl: './media-viewer.component.html',
  styleUrl: './media-viewer.component.css',
  standalone: false
})
export class MediaViewerComponent extends ChildComponent implements OnInit, OnDestroy, OnChanges {
  @Input() debug = false;
  @Input() displayExpander: boolean = true;
  @Input() displayExtraInfo: boolean = true;
  @Input() displayLoading: boolean = false;
  @Input() blockExpand: boolean = false;
  @Input() autoplay: boolean = true;
  @Input() autoplayAudio: boolean = false;
  @Input() autoload: boolean = true;
  @Input() displayControls: boolean = true;
  @Input() loop: boolean = true;
  @Input() muted: boolean = true;
  @Input() forceInviewLoad: boolean = false;
  /** Reserve a 200x200 square until the media displays; used by social-post
   *  attachments so long lists stay stable and lazy loading can cancel safely. */
  @Input() reserveSquare: boolean = false;
  @Input() showTopics: boolean = true;
  @Input() showCommentSection: boolean = true;
  @Input() showCommentSectionHeader: boolean = true;
  @Input() showCommentSectionOnLoad: boolean = true;
  @Input() canScroll: boolean = false;
  @Input() file?: FileEntry;
  @Input() fileId?: number;
  @Input() fileSrc?: string;
  @Input() title?: string;
  @Input() currentDirectory?: string = '';
  @Input() inputtedParentRef?: AppComponent;
  @Input() isLoadedFromURL = false;
  @Input() showMediaInformation = false;
  @Input() showMediaLoading = false;
  /** When true (default), shows a loading spinner from the moment a src is set
   *  until the media element actually displays — the image's load event, or
   *  the video/audio's canplay. Covers the render phase after the fetch, so
   *  slow decodes still give feedback. */
  @Input() showImageLoadingFetch = true;
  @Input() commentId?: number;

  @Output() emittedNotification = new EventEmitter<string>();
  @Output() commentHeaderClickedEvent = new EventEmitter<boolean>();
  @Output() expandClickedEvent = new EventEmitter<FileEntry>();
  @Output() topicClickedEvent = new EventEmitter<Topic[]>();
  @Output() mediaEndedEvent = new EventEmitter<void>();
  @Output() finishedLoadingEvent = new EventEmitter<void>();
  @Output() fileEntryFoundEvent = new EventEmitter<FileEntry>();
  @Output() videoMetadataEvent = new EventEmitter<{ fileId: number; duration: number }>();
  /** Fired when the visible media element actually renders — image load,
   *  video/audio canplay, or any of them erroring — carrying the file id and
   *  the media's natural dimensions when available, so parent components can
   *  run layout work (e.g. sizing grids) once the media is really on screen. */
  @Output() mediaRenderedEvent = new EventEmitter<{ fileId?: number; width?: number; height?: number }>();

  @ViewChild('mediaContainer', { static: false }) mediaContainer?: ElementRef;
  @ViewChild('fullscreenOverlay', { static: false }) fullscreenOverlay?: ElementRef;
  @ViewChild('fullscreenImage', { static: false }) fullscreenImage?: ElementRef;
  @ViewChild('fullscreenVideo', { static: false }) fullscreenVideo?: ElementRef;
  @ViewChild('fullscreenAudio', { static: false }) fullscreenAudio?: ElementRef;
  @ViewChild('editFileNameInput', { static: false }) editFileNameInput?: ElementRef;
  @ViewChild('mediaRoot', { static: true }) mediaRoot?: ElementRef<HTMLElement>;
  @ViewChild(TopicsComponent) topicComponent!: TopicsComponent;

  // Other properties
  constructor(private fileService: FileService, private todoService: TodoService, private cdr: ChangeDetectorRef) {
    super();
  }
  fileViewers?: FileAccessLog[] | undefined;
  fileFavouriters?: User[] | undefined;
  selectedFileExtension?: string = undefined;
  private _selectedFileSrc?: string = undefined;
  /** Set once the actual media element displays: image load/error, or
   *  video/audio canplay/error. Drives the showImageLoadingFetch spinner so it
   *  covers the render phase (after the src is set), not just the fetch. */
  mediaDisplayed = false;
  get selectedFileSrc(): string | undefined {
    return this._selectedFileSrc;
  }
  set selectedFileSrc(v: string | undefined) {
    if (!v && this.isLoading) {
      // An aborted off-screen fetch clears isLoading so a later in-view pass
      // can try again.
      this.isLoading = false;
    }
    if (this._selectedFileSrc !== v) {
      this._selectedFileSrc = v;
      // A new src means a fresh media render — keep the spinner up until the
      // element actually displays (or errors).
      this.mediaDisplayed = false;
    }
  }
  selectedFile?: FileEntry;
  loadedTopics?: Topic[];
  private topicsLoadedForFileId?: number;
  private topicsRequestId = 0;
  get displayedTopics(): Topic[] | undefined {
    if (this.file?.topics?.length) return this.file.topics;
    if (this.selectedFile?.topics?.length) return this.selectedFile.topics;
    return this.loadedTopics;
  }
  fileType = '';
  showThumbnail = false;
  showComments = true;
  showCommentLoadingOverlay = false;
  selectedFileName = '';
  abortFileRequestController: AbortController | null = null;
  fS = '/';
  isFullscreenMode = false;
  isShowingMediaInformation = false;
  isShowingFileViewers = false;
  isShowingFileFavouriters = false;
  isEditingFileName = false;
  editingTopics: number[] = [];
  isVideoBuffering = false;
  isMediaInformationToggled = false;
  private hasTriedInitialCachedLoad = false;
  private _fileEntryFoundEmitted = false;

  async ngOnInit() {
    if (this.inputtedParentRef) {
      this.parentRef = this.inputtedParentRef;
    }
    this.debugLog('ngOnInit start', { isLoadedFromURL: this.isLoadedFromURL, autoload: this.autoload, fileId: this.fileId, hasFileObj: !!this.file, fileSrc: this.fileSrc });

    //load this.file
    if (this.file && !this.file.fileName) {
      const tgt: FileEntry | undefined = this.parentRef?.fileCache.filter(x => x.id === this.file?.id)[0];
      if (tgt) {
        console.log("found file in cache for file.id=" + this.file.id, tgt);
        this.selectedFile = tgt;
        if (!this._fileEntryFoundEmitted) {
          this._fileEntryFoundEmitted = true;
          this.fileEntryFoundEvent.emit(tgt);
        }
      } else {
        if (!this.selectedFile?.fileName && this.file?.id) {
          console.log("fetching file entry by id for file.id=" + this.file.id);
          const res = await this.fileService.getFileEntryById(this.file.id, this.parentRef?.user?.id ?? 0, this.parentRef?.fileCache);
          if (res) {
            console.log("fetched file entry by id for file.id=" + this.file.id, res);
            this.selectedFile = res;
            if (!this._fileEntryFoundEmitted) {
              this._fileEntryFoundEmitted = true;
              this.fileEntryFoundEvent.emit(res);
            }
          }
        } else if (this.file?.id) {
          console.log("using existing file for file.id=" + this.file.id, this.file);
          this.selectedFile = this.file;
          this.parentRef?.fileCache.push(this.file);
          if (!this._fileEntryFoundEmitted) {
            this._fileEntryFoundEmitted = true;
            this.fileEntryFoundEvent.emit(this.file);
          }
        }
      }
    }

    this.changeBackgroundIfLoadedFromURL();

    if (this.forceInviewLoad) {
      this.debugLog("forcing load");
      await this.fetchFileSrc().then(() => this.applyPageTitleIfNeeded());
    } else {
      this.tryLoadFromCacheFastPath();
    }

    if (this.showCommentSection) {
      this.ensureCommentsLoaded();
    }
    if (this.showTopics) {
      this.ensureTopicsLoaded();
    }
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['fileId'] || changes['file'] || changes['fileSrc']) {
      this.debugLog('ngOnChanges detected media-relevant input change', {
        fileId: this.fileId,
        hasFileObj: !!this.file,
        fileSrc: this.fileSrc,
        alreadyLoaded: !!this.selectedFileSrc
      });
 
      const idChanged = changes['fileId'] && !changes['fileId'].firstChange
        && changes['fileId'].previousValue !== changes['fileId'].currentValue;
      const fileChanged = changes['file'] && !changes['file'].firstChange
        && changes['file'].previousValue !== changes['file'].currentValue;
      const srcChanged = changes['fileSrc'] && !changes['fileSrc'].firstChange
        && changes['fileSrc'].previousValue !== changes['fileSrc'].currentValue;

      if (idChanged || fileChanged || srcChanged) {
        this.hasTriedInitialCachedLoad = false;
        this.reloadMedia(true).catch(() => { });
      } else {
        this.tryLoadFromCacheFastPath();
      }
      if (this.showCommentSection) {
        this.ensureCommentsLoaded();
      }
      if (this.showTopics) {
        this.ensureTopicsLoaded();
      }
    }
  }


  private changeBackgroundIfLoadedFromURL() {
    if (this.isLoadedFromURL) {
      const componentContainers = document.getElementsByClassName("componentContainer");
      for (let i = 0; i < componentContainers.length; i++) {
        (componentContainers[i] as HTMLDivElement).style.backgroundColor = "var(--component-background-color)";
      }
      this.showMediaInformation = true;
    }
  }

  private async ensureCommentsLoaded(): Promise<void> {
    const target = this.selectedFile ?? this.file;
    if (!target || target.fileComments?.length) return;
    const fid = this.fileId ?? target.id;
    if (!fid) return;
    try {
      const comments = await this.fileService.getComments(fid);
      if (comments && comments.length > 0) {
        target.fileComments = comments;
      }
    } catch { }
  }

  private async ensureTopicsLoaded(): Promise<void> {
    const fid = this.fileId ?? this.selectedFile?.id ?? this.file?.id;
    if (!fid) return;
    const existing = this.selectedFile?.topics?.length ? this.selectedFile.topics : this.file?.topics;
    if (existing?.length) {
      this.loadedTopics = existing;
      this.topicsLoadedForFileId = fid;
      return;
    }
    if (this.topicsLoadedForFileId === fid && this.loadedTopics !== undefined) return;
    if (this.topicsLoadedForFileId !== fid) {
      this.loadedTopics = undefined;
    }
    const requestId = ++this.topicsRequestId;
    this.topicsLoadedForFileId = fid;
    try {
      const topics = await this.fileService.getTopics(fid);
      const currentFid = this.fileId ?? this.selectedFile?.id ?? this.file?.id;
      if (requestId !== this.topicsRequestId || currentFid !== fid) return;
      this.loadedTopics = topics ?? [];
      const target = this.selectedFile ?? this.file;
      if (target && topics && topics.length > 0) {
        target.topics = topics;
      }
    } catch {
      if (requestId === this.topicsRequestId) {
        this.loadedTopics = [];
      }
    }
  }

  ngOnDestroy() {
    try { this.stopAllMedia(); } catch { }
    try {
      if (this.abortFileRequestController) {
        this.abortFileRequestController.abort("Component is destroyed");
      }
    } catch (e) { }
    window.removeEventListener('popstate', this.handleBackButton);
    window.removeEventListener('keydown', this.handleEscapeKey);
  }

  onInView(isInView: boolean) {
    this.debugLog('onInView event', { isInView });
    if (!isInView) {
      if (this.abortFileRequestController) {
        this.debugLog('onInView aborting pending fetch (not visible)');
        this.abortFileRequestController.abort();
      }
      return;
    }
    if (this.selectedFileSrc) return;
    this.fetchFileSrc().then(() => this.applyPageTitleIfNeeded());
  }

  private applyPageTitleIfNeeded() {
    const urlContainsMedia = window.location.href.includes('/Media');
    const file = this.file ?? this.selectedFile;
    if (urlContainsMedia && (file?.fileName || file?.givenFileName)) {
      this.selectedFileName = file.givenFileName ?? file.fileName ?? 'MediaViewer';
      if (file) {
        this.parentRef?.replacePageTitleAndDescription(this.selectedFileName, this.selectedFileName);
      }
    }
  }

  async fetchFileSrc() {
    this.debugLog('fetchFileSrc invoked', { fileId: this.fileId, hasFileObj: !!this.file, fileSrcInput: this.fileSrc, alreadySelectedSrc: !!this.selectedFileSrc });
    if (this.selectedFileSrc) return; // already set
    if (!this.autoload) return;

    this.isLoading = true;
    this.cdr.detectChanges();
    await this.waitForPaint();

    // Direct fileSrc always overrides gating
    if (this.fileSrc) {
      this.selectedFileSrc = this.fileSrc;
      this.debugLog('fetchFileSrc used direct fileSrc input');
      this.isLoading = false;
      return;
    }
    if (this.fileId) {
      // Preserve existing file data if available, otherwise create minimal entry
      if (!this.selectedFile || this.selectedFile.id !== this.fileId) {
        this.selectedFile = this.file ?? { id: this.fileId } as FileEntry;
      }

      if (this.parentRef && this.parentRef.pictureSrcs[this.fileId] && this.parentRef.pictureSrcs[this.fileId].value) {
        this.debugLog('fetchFileSrc found cached parentRef pictureSrcs entry (indexed)');
        this.setFileSrcByParentRefValue(this.fileId);
        this.isLoading = false;
        return;
      } else {
        this.debugLog('fetchFileSrc no cached value (indexed array access), proceeding to setFileSrcById');
        // setFileSrcById manages isLoading itself (true during fetch + decode,
        // false once the src is ready) — clearing it here would hide the
        // spinner for the entire network fetch.
        this.setFileSrcById(this.selectedFile.id);
        return;
      }
    }
    else if (this.file) {
      const fileObject = Array.isArray(this.file) && this.file.length > 0 ? this.file[0] : this.file;
      const fileId = fileObject.id;
      // Set selectedFile BEFORE calling setFileSrcById so it has the full file data
      this.selectedFile = fileObject;

      if (this.parentRef?.pictureSrcs[fileId]?.value) {
        this.debugLog('fetchFileSrc found cached parentRef pictureSrcs entry (object style)');
        this.setFileSrcByParentRefValue(fileId);
        this.isLoading = false;
        return;
      } else {
        this.debugLog('fetchFileSrc no cached value for file object; calling setFileSrcById');
        // setFileSrcById owns isLoading — do not clear it here (see above).
        this.setFileSrcById(fileId);
        return;
      }
    }
  }
  private setFileSrcByParentRefValue(id: number) {
    this.muteOtherVideos();
    try {
      this.selectedFileSrc = this.parentRef?.pictureSrcs[id].value;
      this.debugLog('setFileSrcByParentRefValue succeeded', { id });
    } catch (ex) {
      this.debugLog('setFileSrcByParentRefValue failed (likely sparse array access)', { id, error: ex });
    }
  }

  private async waitForPaint() {
    await new Promise(requestAnimationFrame);
  }

  resetSelectedFile() {
    this.stopAllMedia();
    if (this.abortFileRequestController) {
      this.abortFileRequestController.abort("Component is destroyed");
    }
    this.selectedFile = undefined;
    this.selectedFileSrc = "";
    this.selectedFileName = "";
    this.selectedFileExtension = undefined;
  }

  private handleBackButton = (event: PopStateEvent) => {
    if (this.isFullscreenMode) {
      event.preventDefault();
      this.shrink();
      window.history.pushState(null, '', window.location.href);
    }
  };

  private handleEscapeKey = (event: KeyboardEvent) => {
    if (this.isFullscreenMode && event.key === 'Escape') {
      this.shrink();
    }
  };

  private setupBackButtonListener() {
    window.history.pushState(null, '', window.location.href);
    window.addEventListener('popstate', this.handleBackButton);
  }

  private setupEscapeKeyListener() {
    console.log("set up escape listener");
    window.addEventListener('keydown', this.handleEscapeKey);
  }
  /**
 * Reloads the media in the component by resetting and fetching the file source again
 * @param forceReload If true, will reload even if the src hasn't changed
 */
  async reloadMedia(forceReload: boolean = false) {
    // Reset current state
    this.resetSelectedFile();

    // Check which input property has changed and needs to be used for reloading
    if (this.fileSrc && (forceReload || this.fileSrc !== this.selectedFileSrc)) {
      // Directly use the provided src
      this.selectedFileSrc = this.fileSrc;
      this.showThumbnail = true;
      this.muteOtherVideos();
    }
    else if (this.fileId && (forceReload || !this.selectedFile || this.fileId !== this.selectedFile.id)) {
      // Fetch by file ID (will respect visibility/cache gating inside fetchFileSrc)
      this.selectedFile = { id: this.fileId } as FileEntry;
      await this.fetchFileSrc();
    }
    else if (this.file && (forceReload || !this.selectedFile || this.file !== this.selectedFile)) {
      // Use the provided file object
      const fileObject = Array.isArray(this.file) && this.file.length > 0 ? this.file[0] : this.file;
      if (fileObject.id) {
        await this.fetchFileSrc();
      } else if (fileObject.filePath) {
        // Handle case where file has a direct path but no ID
        this.selectedFileSrc = fileObject.filePath;
        this.showThumbnail = true;
        this.muteOtherVideos();
      }
      this.selectedFile = fileObject;
    }

    // If we have a media container, reload the media element
    if (this.mediaContainer && this.mediaContainer.nativeElement) {
      const mediaElement = this.mediaContainer.nativeElement;

      if (!this.selectedFileSrc) {
        console.error("No file src to set!");
        return;
      }

      // For video/audio elements, we need to load() after changing src
      if (mediaElement instanceof HTMLVideoElement || mediaElement instanceof HTMLAudioElement) {
        mediaElement.src = this.selectedFileSrc;
        mediaElement.load();


        // Reapply autoplay settings if needed
        if (this.autoplay && mediaElement instanceof HTMLVideoElement) {
          mediaElement.play().catch(e => console.log('Autoplay prevented:', e));
        }
        if (this.autoplayAudio && mediaElement instanceof HTMLAudioElement) {
          mediaElement.play().catch(e => console.log('Autoplay prevented:', e));
        }
      }
      // For images, just setting src is enough
      else if (mediaElement instanceof HTMLImageElement) {
        mediaElement.src = this.selectedFileSrc;
      }
    }
  }
  forceLoad() {
    this.autoload = true;
    this.fetchFileSrc();
  }
  getFileLink(fileEntry?: FileEntry): string {
    const file = fileEntry ?? this.file ?? this.selectedFile;
    return `${file?.directory?.includes("Meme") ? 'Memes' : 'File'}/${file?.id}`;
  }
  createUserProfileComponent(user?: User) {
    if (!user) { return alert("you must select a user!"); }
    setTimeout(() => { this.parentRef?.createComponent("User", { "user": user }); }, 1);
  }

  // Parse comma-separated user ids from selectedFile.sharedWith into an array of numbers
  get sharedWithIds(): number[] {
    if (!this.selectedFile || !this.selectedFile.sharedWith) return [];
    try {
      return (this.selectedFile.sharedWith as string)
        .split(',')
        .map(s => s.trim())
        .filter(s => s.length > 0 && !isNaN(Number(s)))
        .map(s => Number(s));
    } catch (e) {
      return [];
    }
  }

  async setFileSrcById(fileId: number) {
    if (this.selectedFileSrc) {
      this.debugLog('setFileSrcById early exit (already have selectedFileSrc)');
      return;
    }
    this.isLoading = true;
    this.cdr.detectChanges();
    this.fileId = fileId;
    const parent = this.parentRef;
    if (parent && parent.pictureSrcs && parent.pictureSrcs.find(x => x.key == fileId + '')) {
      this.showThumbnail = true;
      this.selectedFileSrc = parent.pictureSrcs.find(x => x.key == fileId + '')!.value;
      this.fileType = parent.pictureSrcs.find(x => x.key == fileId + '')!.type;
      this.selectedFileExtension = parent.pictureSrcs.find(x => x.key == fileId + '')!.extension;
      this.finishedLoadingEvent.emit();
      this.cdr.detectChanges();
      this.isLoading = false;
      return;
    }

    if (!this.selectedFile?.givenFileName && !this.selectedFile?.fileName) {
      this.debugLog('setFileSrcById no givenFileName/fileName, fetching file entry metadata');
      const requesterId = parent?.user?.id;
      await this.fileService.getFileEntryById(fileId, requesterId, this.parentRef?.fileCache).then(res => {
        if (res) {
          this.selectedFile = res;
          this.cdr.detectChanges();
        }
      });
    }
    if (this.abortFileRequestController) {
      this.abortFileRequestController.abort();
      console.log("Aborting previous file request");
    }
    this.abortFileRequestController = new AbortController();
    try {
      const user = parent?.user;
      const sessionToken = await parent?.getSessionToken();
      await this.fileService.getFileById(fileId, sessionToken ?? "", {
        signal: this.abortFileRequestController.signal
      }, user?.id).then(response => {
        if (!response || response == null) {
          this.isLoading = false;
          return;
        }
        const contentDisposition = response.headers["content-disposition"];
        this.selectedFileExtension = this.fileService.getFileExtensionFromContentDisposition(contentDisposition);
        const type = this.fileService.videoFileExtensions.includes(this.selectedFileExtension)
          ? `video/${this.selectedFileExtension}`
          : this.fileService.audioFileExtensions.includes(this.selectedFileExtension)
            ? `audio/${this.selectedFileExtension}`
            : `image/${this.selectedFileExtension}`;
        this.fileType = type;

        const blob = new Blob([response.blob], { type });
        const reader = new FileReader();
        reader.onloadend = () => {
          this.showThumbnail = true;
          this.selectedFileSrc = (reader.result as string);
          this.debugLog('FileReader onloadend set selectedFileSrc', { length: this.selectedFileSrc.length });
          if (parent && !parent.pictureSrcs.find(x => x.key == fileId + '')) {
            parent.pictureSrcs.push({ key: fileId + '', value: this.selectedFileSrc, type: type, extension: this.selectedFileExtension ?? "" });
          }
          this.finishedLoadingEvent.emit();
          this.isLoading = false;
          // Push the src + hidden-fetch-spinner state immediately so the
          // render-phase spinner (showImageLoadingFetch) paints while the
          // image/video decodes.
          this.cdr.detectChanges();
        };

        reader.readAsDataURL(blob);
      });
    } catch (error) {
      if ((error as Error).name !== 'AbortError') {
        console.error(error);
        this.emittedNotification.emit((error as Error).message);
        this.isLoading = false;
      } else {
        // Aborted (scrolled out of view / reloading) — don't leave the
        // spinner stuck, but a fresh load will re-arm isLoading.
        this.isLoading = false;
      }
    } finally {
      // isLoading is deliberately NOT cleared here: the fetch + FileReader
      // decode is still in flight at this point (this block runs as soon as
      // the blob read starts), and clearing it would hide the spinner before
      // the media src is ready. It's cleared at each real completion point
      // above (response null / decode done / error).
      if (this.canScroll) {
        console.log("scrolling to fileIdName" + fileId);
        setTimeout(() => { document.getElementById('fileIdName' + fileId)?.scrollIntoView(); }, 100);
      }
    }
  }

  editFileName(file: FileEntry) {
    this.isEditingFileName = true;
  }

  async saveFileName(file: FileEntry) {
    const fileName = this.editFileNameInput?.nativeElement.value.trim();
    if (!fileName || fileName.length === 0) {
      this.emittedNotification.emit("File name cannot be empty!");
      return;
    }
    if (fileName === file.fileName) {
      this.isEditingFileName = false;
      return;
    }
    this.startLoading();
    const res = await this.fileService.updateFileData(
      (this.currentUser.id ?? 0),
      {
        FileId: file.id,
        GivenFileName: fileName,
        Description: '',
        LastUpdatedBy: this.currentUser
      }
    );
    if (res) {
      this.parentRef?.showNotification(res);
      file.givenFileName = fileName;
      this.isEditingFileName = false;
    }
    this.stopLoading();
  }
  async removeTopicFromFile(topic: Topic, file: FileEntry) {
    const user = this.parentRef?.user;
    if (user) {
      file.topics = file.topics?.filter(x => x.id != topic.id);
      await this.fileService.editTopics(user, file, file.topics ?? []);
    }
  }
  get currentUser(): User {
    return this.parentRef?.user ?? new User(0, "Anonymous");
  }
  editFileTopic(file: FileEntry) {
    if (this.editingTopics.includes(file.id)) {
      this.editingTopics = this.editingTopics.filter(x => x != file.id);
    } else {
      this.editingTopics.push(file.id);
      setTimeout(() => {
        this.topicComponent.focusInput();
      }, 10);
    }
  }
  async editFileTopicInDB(topics: Topic[], file: FileEntry) {
    const user = this.parentRef?.user;
    if (user) {
      await this.fileService.editTopics(user, file, topics);
      this.editingTopics = this.editingTopics.filter(x => x != file.id);
      file.topics = topics;
    }
  }
  expandFile(file: any) {
    if (this.selectedFile) { this.expandClickedEvent.emit(this.selectedFile); }
    if (this.blockExpand) return;

    this.isFullscreenMode = true;
    (this.mediaContainer?.nativeElement as HTMLMediaElement).src = '';
    const overlay = this.fullscreenOverlay?.nativeElement;
    const image = this.fullscreenImage?.nativeElement;
    const video = this.fullscreenVideo?.nativeElement;
    const audio = this.fullscreenAudio?.nativeElement;
    if (!overlay || !image || !video || !audio) {
      console.error("Fullscreen elements not found");
      return;
    }
    if (this.fileService.videoFileExtensions.includes(file.extension)) {
      video.src = this.selectedFileSrc;
      video.style.display = 'block';
      image.style.display = 'none';
      audio.style.display = 'none';
    } else if (this.fileService.audioFileExtensions.includes(file.extension)) {
      audio.src = this.selectedFileSrc;
      audio.style.display = 'block';
      image.style.display = 'none';
      video.style.display = 'none';
    } else {
      image.src = this.selectedFileSrc;
      image.style.display = 'block';
      video.style.display = 'none';
      audio.style.display = 'none';
    }

    overlay.style.display = 'block';

    const parent = this.parentRef;
    if (parent) {
      parent.hideBodyOverflow();
    }

    this.setupBackButtonListener();
    this.setupEscapeKeyListener();
  }

  shrink() {
    // Stop overlay media first
    this.clearOverlaySrcs();

    // Restore the inline media only if you want it to resume later
    const container = this.mediaContainer?.nativeElement as HTMLMediaElement | undefined;
    if (container && this.selectedFileSrc) {
      container.src = this.selectedFileSrc;
      container.load();
    }
  }

  async download(file: FileEntry, force: boolean) {
    if (!confirm(`Download ${file.givenFileName ?? file.fileName}?`)) {
      return;
    }
    const parent = this.parentRef;
    if (!parent) return;

    try {
      this.startLoading();
      this.cdr.detectChanges();
      this.emittedNotification.emit(`Downloading ${file.fileName}`);

      this.abortFileRequestController = new AbortController();

      // Download by file id: the server resolves the authoritative path from the
      // database, exactly like the inline preview does. Reconstructing a path from
      // currentDirectory breaks when the viewer is embedded (comments, social posts,
      // chats) or after a directory change — those paths silently 404 and the
      // download came back "empty".
      const sessionToken = await parent.getSessionToken?.();
      const response = await this.fileService.getFileById(file.id, sessionToken ?? "", { signal: this.abortFileRequestController.signal }, parent.user?.id);
      // response.blob is already a Blob with the server's content type — re-wrapping it
      // would stringify it to "[object Blob]" and corrupt the download.
      const blob = response?.blob;
      if (!blob) throw new Error('No file data received');
      if (blob.size === 0) throw new Error('Empty file content');

      const a = document.createElement('a');
      a.href = window.URL.createObjectURL(blob);
      a.download = file.fileName ?? "";
      a.id = (Math.random() * 100) + "";
      a.click();

      // Cleanup
      window.URL.revokeObjectURL(a.href);
      document.getElementById(a.id)?.remove();
      this.stopLoading();
    } catch (ex) {
      console.error(ex);
      this.stopLoading();
      // Surface the failure to the user instead of leaking a raw error (or nothing at
      // all) — the notification bubble renders wherever this component is embedded.
      this.emittedNotification.emit(
        ex instanceof Error && ex.message === 'No file data received'
          ? `Download failed: no data received for ${file.fileName}.`
          : ex instanceof Error && ex.message === 'Empty file content'
            ? `Download failed: the server returned empty content for ${file.fileName}.`
            : `Download failed for ${file.fileName}. Please try again.`);
    }
  }
  togglePlay(currentVideo: HTMLVideoElement | HTMLAudioElement) {
    this.muteOtherVideos(currentVideo);
  }

  muteOtherVideos(excludeMedia?: HTMLMediaElement) {
    const mediaElements = document.querySelectorAll<HTMLMediaElement>('video, audio');

    mediaElements.forEach((media) => {
      if (media !== excludeMedia) {
        media.muted = true;
      }
    });
  }
  videoFileExtensionsIncludes(ext?: string) {
    if (!ext) {
      return false;
    }
    return this.fileService.videoFileExtensions.includes(ext);
  }
  audioFileExtensionsIncludes(ext?: string) {
    if (!ext) {
      return false;
    }
    return this.fileService.audioFileExtensions.includes(ext);
  }
  imageFileExtensionsIncludes(ext?: string) {
    if (!ext) {
      return false;
    }
    if (ext.includes("image")) return true;
    return this.fileService.imageFileExtensions.includes(ext);
  }
  otherFileExtensionsIncludes(ext?: string) {
    if (!ext) {
      return false;
    } else if (ext.includes("zip")) {
      return true;
    }
    return !this.videoFileExtensionsIncludes(ext) && !this.audioFileExtensionsIncludes(ext) && !this.imageFileExtensionsIncludes(ext);
  }
  commentAddedEvent(comment: FileComment) {
    const addCommentToFile = (file: { fileComments?: FileComment[] }) => {
      if (file) {
        if (!file.fileComments) {
          file.fileComments = [];
        }
        file.fileComments.push(comment);
      }
    };
    if (this.file) {
      addCommentToFile(this.file);
    }
    else if (this.selectedFile) {
      addCommentToFile(this.selectedFile);
    }
  }
  topicClicked(event?: Topic[]) {
    if (event) {
      this.topicClickedEvent.emit(event);
    }
  }
  formatFileSize(bytes: number, decimalPoint: number = 2): string {
    return this.fileService.formatFileSize(bytes, decimalPoint);
  }
  getDirectoryName(file: FileEntry): string {
    const parent = this.parentRef;
    if (parent) {
      return parent?.getDirectoryName(file);
    } else return '.';
  }
  shortenFilename(filename: string, maxLength: number = 20): string {
    if (!filename || filename.length <= maxLength) {
      return filename;
    }

    // Split filename into base name and extension
    const lastDotIndex = filename.lastIndexOf('.');
    let baseName = filename;
    let extension = '';

    if (lastDotIndex !== -1 && lastDotIndex < filename.length - 1) {
      baseName = filename.substring(0, lastDotIndex);
      extension = filename.substring(lastDotIndex); // Includes the dot
    }

    // If the extension is too long, prioritize it but truncate base name more
    if (extension.length >= maxLength - 3) {
      return extension.substring(0, maxLength - 3) + '...';
    }

    // Calculate lengths for base name parts
    const availableLength = maxLength - extension.length - 3; // Room for "..."
    const firstPartLength = Math.ceil(availableLength / 2);
    const lastPartLength = availableLength - firstPartLength;

    // Ensure we don't exceed the base name length
    const truncatedBaseName = baseName.length <= availableLength
      ? baseName
      : baseName.substring(0, firstPartLength) + '...' + baseName.slice(-lastPartLength);

    return truncatedBaseName + extension;
  }
  showMediaInformationButtonClicked() {
    this.isShowingMediaInformation = !this.isShowingMediaInformation;
    this.isMediaInformationToggled = this.isShowingMediaInformation;
    const parent = this.parentRef;
    if (this.isShowingMediaInformation) {
      parent?.showOverlay();
    } else {
      parent?.closeOverlay();
    }
  }
  closeMediaInformationButtonClicked() {
    const parent = this.parentRef;
    if (this.isShowingMediaInformation) {
      parent?.closeOverlay();
    }
    setTimeout(() => {
      this.isShowingMediaInformation = false;
      this.isMediaInformationToggled = this.isShowingMediaInformation;
    }, 50);
  }
  getFileViewers(fileId: number) {
    const parent = this.parentRef;
    parent?.closeOverlay();
    this.fileService.getFileViewers(fileId).then(res => {
      parent?.showOverlay();
      this.fileViewers = res;
      this.isShowingFileViewers = true;
    });
  }
  async getFavouritedBy(fileId: number) {
    const parent = this.parentRef;
    parent?.closeOverlay();
    try {
      const list: any[] = await this.fileService.getFavouritedBy(fileId);
      parent?.showOverlay();
      this.fileFavouriters = list;
      this.isShowingFileFavouriters = true;
    } catch (ex) {
      console.error(ex);
      parent?.showOverlay();
      this.parentRef?.showNotification?.('Failed to get favourited by list');
    }
  }
  closeFileViewers() {
    this.isShowingFileViewers = false;
    const parent = this.parentRef;
    this.fileViewers = undefined;
    parent?.closeOverlay();
  }
  closeFileFavouriters() {
    this.isShowingFileFavouriters = false;
    const parent = this.parentRef;
    this.fileFavouriters = undefined;
    parent?.closeOverlay();
  }
  onMediaEnded() {
    console.log("Media ended");
    this.mediaEndedEvent.emit();
  }
  onVideoWaiting() {
    this.isVideoBuffering = true;
  }

  /** Emits the loaded video's duration (seconds) when its metadata becomes available. */
  onVideoMetadataLoaded(event: Event) {
    const video = event.target as HTMLVideoElement;
    if (!video || !isFinite(video.duration) || video.duration <= 0) return;
    const fileId = this.fileId ?? this.selectedFile?.id ?? 0;
    this.videoMetadataEvent.emit({ fileId, duration: video.duration });
  }

  onVideoCanPlay(event?: Event) {
    this.isVideoBuffering = false;
    this.onMediaDisplayed(event);
  }

  onVideoStalled() {
    this.isVideoBuffering = true;
  }

  /** Called when the visible media element reports it can be shown — image
   *  load/error, video/audio canplay/error. Hides the showImageLoadingFetch
   *  spinner and emits mediaRenderedEvent with the media's natural size so
   *  parents can reflow layouts once the media is actually visible. */
  onMediaDisplayed(event?: Event) {
    this.mediaDisplayed = true;
    let width: number | undefined;
    let height: number | undefined;
    const target = event?.target as (HTMLImageElement | HTMLVideoElement) | null;
    if (target) {
      const w = 'naturalWidth' in target ? target.naturalWidth : (target as HTMLVideoElement).videoWidth;
      const h = 'naturalHeight' in target ? target.naturalHeight : (target as HTMLVideoElement).videoHeight;
      if (w && h && isFinite(w) && isFinite(h)) {
        width = w;
        height = h;
      }
    }
    this.mediaRenderedEvent.emit({ fileId: this.fileId ?? this.selectedFile?.id, width, height });
    this.cdr.detectChanges();
  }

  /** True when the loaded file is actually displayable media (image, video or
   *  audio), so the render spinner never spins forever on PDFs/zips/etc. */
  isDisplayableMediaType(): boolean {
    const ext = (this.selectedFileExtension ?? this.selectedFile?.fileType ?? '').toLowerCase();
    if (!ext) {
      return false;
    }
    if (ext.includes('image') || ext.includes('video') || ext.includes('audio')) {
      return true;
    }
    return this.imageFileExtensionsIncludes(ext) || this.videoFileExtensionsIncludes(ext) || this.audioFileExtensionsIncludes(ext);
  }
  async toggleFavourite(file: FileEntry) {
    const parent = this.parentRef;
    const user = parent?.user;
    if (!user?.id) { return alert('You must be logged in to favourite files.'); }
    try {
      this.startLoading();
      const res: any = await this.fileService.toggleFavourite(user.id, file.id);
      if (res) {
        file.favouriteCount = res.favouriteCount ?? file.favouriteCount ?? 0;
        file.isFavourited = res.isFavourited ?? !file.isFavourited;
        parent?.showNotification?.((file.isFavourited ? 'Added to favourites' : 'Removed from favourites'));
      }
    } catch (ex) {
      console.error(ex);
    } finally {
      this.stopLoading();
    }
  }
  isVideoOrAudio(fileEntry: FileEntry) {
    let fileType = fileEntry.fileType ?? this.fileService.getFileExtension(fileEntry.fileName ?? '');
    fileType = fileType.replace(".", "");
    return this.fileService.videoFileExtensions.includes(fileType) || this.fileService.audioFileExtensions.includes(fileType);
  }

  /** The file the inline 3D viewer should show: the loaded file, or the input file. */
  get modelPreviewFile(): FileEntry | undefined {
    return this.selectedFile ?? this.file;
  }

  /** True for 3D model files the model viewer can load. */
  is3dModelFile(file?: FileEntry): boolean {
    if (!file || file.isFolder) return false;
    const nameExtension = this.fileService.getFileExtension(file.fileName ?? '');
    const extension = (nameExtension || file.fileType || "")
      .replace(".", "")
      .toLowerCase();
    return extension === "glb" || extension === "gltf";
  }

  /** Same-origin URL for the file's 3D model preview. */
  getModelPreviewUrl(file?: FileEntry): string {
    if (!file?.fileName) return "";
    let folder = (file.directory ?? this.getDirectoryName(file)).replace(/\\/g, "/");
    folder = folder.replace(/^\.?\/?/, "").replace(/\/+$/, "");
    const path = folder && folder !== "." ? `${folder}/${file.fileName}` : file.fileName;
    return `/assets/Uploads/${path.split("/").map(encodeURIComponent).join("/")}`;
  }
  async addFileToMusicPlaylist(fileEntry: FileEntry) {
    const parent = this.parentRef;
    const user = parent?.user;
    if (!user?.id || !fileEntry || !fileEntry.id) {
      return alert("Error: Cannot add file to music playlist without logging in or a valid file entry.");
    }

    let tmpTodo = new Todo();
    tmpTodo.type = "music";
    tmpTodo.todo = (fileEntry.givenFileName ?? fileEntry.fileName ?? `Video ID:${fileEntry.id}`).trim();
    tmpTodo.fileId = fileEntry.id;
    tmpTodo.date = new Date();
    const resTodo = await this.todoService.createTodo(user.id, tmpTodo);
    if (resTodo) {
      parent?.showNotification(`Added ${tmpTodo.todo} to music playlist.`);
    }
  }

  stopAllMedia() {
    this.stopMedia(this.mediaContainer?.nativeElement);
    this.stopMedia(this.fullscreenVideo?.nativeElement);
    this.stopMedia(this.fullscreenAudio?.nativeElement);

    const root: Document | HTMLElement = this.mediaRoot?.nativeElement ?? document;
    const mediaNodes = root.querySelectorAll<HTMLMediaElement>('video, audio');

    mediaNodes.forEach(el => this.hardStopMedia(el));
    this.clearOverlaySrcs();
  }

  private hardStopMedia(el: HTMLMediaElement) {
    try {
      el.pause();
      el.muted = true;
      (el as any).volume = 0; // Just in case muted flag flips later

      el.autoplay = false;
      el.loop = false;
      try { el.currentTime = 0; } catch { }

      const pipDoc = document as any;
      if (pipDoc.pictureInPictureElement === el) {
        pipDoc.exitPictureInPicture?.().catch(() => { });
      }

      const prevSrc = el.currentSrc || el.src;
      const isBlobUrl = !!prevSrc && prevSrc.startsWith('blob:');

      el.removeAttribute('src');
      el.querySelectorAll('source').forEach(s => s.remove());
      el.load();

      if (isBlobUrl) {
        setTimeout(() => {
          try { URL.revokeObjectURL(prevSrc); } catch { }
        }, 0);
      }
    } catch (err) {
      this.debugLog('hardStopMedia failed', err);
    }
  }

  private clearOverlaySrcs() {
    const overlay = this.fullscreenOverlay?.nativeElement as HTMLElement | undefined;
    const img = this.fullscreenImage?.nativeElement as HTMLImageElement | undefined;
    const vid = this.fullscreenVideo?.nativeElement as HTMLVideoElement | undefined;
    const aud = this.fullscreenAudio?.nativeElement as HTMLAudioElement | undefined;

    if (img) { img.src = ''; }
    if (vid) { this.hardStopMedia(vid); }
    if (aud) { this.hardStopMedia(aud); }

    if (overlay) {
      overlay.style.display = 'none';
      this.isFullscreenMode = false;
    }

    // Restore body overflow if you hid it
    const parent = this.parentRef;
    parent?.restoreBodyOverflow?.();

    window.removeEventListener('popstate', this.handleBackButton);
    window.removeEventListener('keydown', this.handleEscapeKey);
  }

  stopMedia(media?: HTMLMediaElement): void {
    if (!media || media == null) return;
    try {
      media.pause();           // Pause playback
      media.currentTime = 0;   // Rewind to start 
    } catch (e) {
      this.debugLog('Failed to stop media:', e);
    }
  }

  unmuteAllMedia() {
    // Unmute known ViewChild elements first
    this.unmuteMedia(this.mediaContainer?.nativeElement);
    this.unmuteMedia(this.fullscreenVideo?.nativeElement);
    this.unmuteMedia(this.fullscreenAudio?.nativeElement);

    // Sweep all media elements in this component subtree
    const root: Document | HTMLElement = this.mediaRoot?.nativeElement ?? document;
    const mediaNodes = root.querySelectorAll<HTMLMediaElement>('video, audio');

    mediaNodes.forEach(el => this.unmuteMedia(el));
  }

  /** Pause every media element in this viewer (keeps position, unlike stopAllMedia). */
  pauseAllMedia() {
    // Pause known ViewChild elements first
    this.pauseMedia(this.mediaContainer?.nativeElement);
    this.pauseMedia(this.fullscreenVideo?.nativeElement);
    this.pauseMedia(this.fullscreenAudio?.nativeElement);

    // Sweep all media elements in this component subtree
    const root: Document | HTMLElement = this.mediaRoot?.nativeElement ?? document;
    const mediaNodes = root.querySelectorAll<HTMLMediaElement>('video, audio');

    mediaNodes.forEach(el => this.pauseMedia(el));
  }

  /** Resume playback of media elements paused via pauseAllMedia(). */
  resumeAllMedia() {
    this.resumeMedia(this.mediaContainer?.nativeElement);
    this.resumeMedia(this.fullscreenVideo?.nativeElement);
    this.resumeMedia(this.fullscreenAudio?.nativeElement);

    const root: Document | HTMLElement = this.mediaRoot?.nativeElement ?? document;
    const mediaNodes = root.querySelectorAll<HTMLMediaElement>('video, audio');

    mediaNodes.forEach(el => this.resumeMedia(el));
  }

  private pauseMedia(media?: HTMLMediaElement): void {
    if (!media || media.paused) return;
    try { media.pause(); } catch (e) {
      this.debugLog('Failed to pause media:', e);
    }
  }

  private resumeMedia(media?: HTMLMediaElement): void {
    if (!media || !media.paused || !media.currentSrc) return;
    try { media.play().catch(e => this.debugLog('Failed to resume media:', e)); } catch (e) {
      this.debugLog('Failed to resume media:', e);
    }
  }

  private unmuteMedia(media?: HTMLMediaElement): void {
    if (!media) return;
    try {
      media.muted = false;
      (media as any).volume = 1; // Ensure full volume
      // If autoplay is desired, resume playback
      if (media.paused && this.autoplay) {
        media.play().catch(e => console.log('Autoplay prevented:', e));
      }
    } catch (e) {
      this.debugLog('Failed to unmute media:', e);
    }
  }

  private tryLoadFromCacheFastPath() {
    if (this.hasTriedInitialCachedLoad) return;
    if (!this.autoload) return;
    if (this.fileSrc) {
      this.fetchFileSrc();
      this.hasTriedInitialCachedLoad = true;
      return;
    }
    const targetId = this.fileId || (this.file ? (Array.isArray(this.file) ? this.file[0]?.id : this.file.id) : undefined);
    const parentRef = this.parentRef;
    if (targetId && parentRef && parentRef.pictureSrcs && parentRef.pictureSrcs[targetId] && parentRef.pictureSrcs[targetId].value) {
      this.debugLog('tryLoadFromCacheFastPath found cached value; loading immediately', { targetId });
      this.fetchFileSrc();
      this.hasTriedInitialCachedLoad = true;
    }
  }

  private debugLog(message: string, data?: any) {
    if (this.debug) {
      console.log(`[MediaViewerDebug] ${message}`, data || '', this.file, this.fileId);
    }
  }
}