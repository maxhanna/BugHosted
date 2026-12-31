import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, Input, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AppModule } from '../app.module';
import { ChildComponent } from '../child.component';
import { FileEntry } from '../../services/datacontracts/file/file-entry';
import { RomService, PendingShare } from '../../services/rom.service';
import { LocalRomService, LocalRomEntry, OfflineFileInfo } from '../../services/local-rom.service';
import { FileService } from '../../services/file.service';
import { UserService } from '../../services/user.service';
import { FileSearchComponent } from '../file-search/file-search.component';
import { AppComponent } from '../app.component';
import {
  VPadItem, System, BuildOpts, SystemCandidate, CoreDescriptor,
  MIN_STATE_SIZE, FAQ_ITEMS, GENESIS_6BUTTON, GENESIS_FORCE_THREE,
  PSP_DEFAULT_OPTIONS, PSP_ROM_COMPAT, Core, UiGamepadRouter, UiAction,
  GamepadInfoStore
} from './emulator-types';
import { User } from '../../services/datacontracts/user/user';
import { EmulatorBootAnimationComponent } from './emulator-boot-animation.component';

@Component({
  selector: 'app-emulator',
  templateUrl: './emulator.component.html',
  styleUrls: ['./emulator.component.css'],
  standalone: true,
  imports: [AppModule, CommonModule, FormsModule, EmulatorBootAnimationComponent]
})
export class EmulatorComponent extends ChildComponent implements OnInit, OnDestroy, AfterViewInit {
  @ViewChild(FileSearchComponent) fileSearchComponent?: FileSearchComponent;
  @ViewChild('ps2RemapHost') ps2RemapHost?: ElementRef<HTMLDivElement>;

  @Input() presetRomName?: string;
  @Input() presetRomId?: number | undefined;
  @Input() presetForcedCore?: Core | null | undefined;
  @Input() skipSaveFileRequested = false;
  @Input() inputtedParentRef?: AppComponent;

  isSavePromptVisible = false;
  isSaveButtonLoading = false;
  isSaveConfirmPanelOpen = false;
  saveConfirmType: 'saveAndExit' | 'saveAndReset' | 'save' | undefined;
  saveConfirmMessage?: string;
  saveConfirmCallback?: () => void;
  /** 0–100 while the exit prompt is saving; null when no save is running there. */
  saveProgressPct: number | null = null;
  saveProgressLabel = '';
  /** 0–100 while a ROM download / save upload reports bytes; null when unknown. */
  progressPct: number | null = null;
  /** Smooth download rate in bytes per second, shown in the boot status. */
  private downloadSpeedBps = 0;
  private downloadSpeedSample?: { loaded: number; time: number };
  isShowingLoginPanel = false;
  isMenuPanelOpen = false;
  isFullScreen = false;
  romName?: string;
  /** System whose hardware the boot animation shows (known before the ROM lands). */
  bootSystem?: System;
  /** ROM name printed on the disc/cart label while it boots. */
  bootGameName = '';
  /** Cover art printed on that label when the ROM's FileEntry has one. */
  bootCoverUrl: string | null = null;
  selectedROMFile?: FileEntry;
  showGamepadDetails = false; 
  system?: System;
  isFileUploaderExpanded = false;
  isFaqOpen = false;
  isResetModalOpen = false;
  skipLoadingSave = false; // checked by default: load saved state after reset
  isSystemSelectPanelOpen = false;
  wasMenuOpenBeforeLoggingIn = false;
  faqItems = FAQ_ITEMS;
  isSearchVisible = false;
  autosave = true;
  manualSaveOnly = false; // PSP/PS1: never autosave in the background; save on request/exit
  autosaveIntervalTime: number = 180000; // 3 minutes 
  showControls = true;     // show/hide on-screen controls
  useJoystick = false;     // D-pad (false) vs analog "zone" (true)
  leftHandedMode = false;  // mirror movement/action clusters for left-handed play
  segaShowLR = true;       // show L/R pills on Genesis when desired
  status: string = 'Idle';
  preferSixButtonGenesis: boolean = true;
  loadWithoutSave = false;
  systemCandidates: Array<{ label: string; core?: Core }> = [];
  selectedSystemCore?: Core | null = null;
  displayAsTable = true;
  connectedGamepads =  GamepadInfoStore;
  // Opt-in offline ROM storage — the preference lives in user_settings; the
  // actual copies live on this device (chosen folder or browser storage).
  localRomStorageEnabled = false;
  fsAccessSupported = false;
  localRomFolderName?: string;
  localRomFolderNeedsReconnect = false;
  localRomFolderReconnectDenied = false;
  // Browser-stored copies waiting to be promoted to the folder once access
  // is restored (e.g. writes that fell back while permission was lost).
  pendingFolderWrites = 0;
  localRoms: LocalRomEntry[] = [];
  localOfflineFiles: OfflineFileInfo[] = [];
  localStorageTotalBytes = 0;
  isLocalRomsPanelOpen = false;
  pendingShares: PendingShare[] = [];
  isSharedRomPromptVisible = false;
  selectedPendingShare: PendingShare | null = null;
  shareUsersSelected: User[] = [];
  private _bootingFromGamepad = false;
  private _gamepadUsedForSelection = false;
  private gamepadRouter = new UiGamepadRouter();
  private _lastCanvasBufW = 0;
  private _lastCanvasBufH = 0;
  private _pspCanvasFitLogged = false;
  private autosaveInterval: any;
  private romObjectUrl?: string;
  private emulatorInstance?: any;
  private _forcedCore?: Core;
  private _pendingFileToLoad?: { fileName: string; fileId?: number; directory?: string } | null = null;
  private _destroyed = false;
  private _pendingSaveResolve?: (v?: any) => void;
  private _pendingSaveTimer?: any;
  private _captureSaveResolve?: (u8: Uint8Array | null) => void;
  private CORE_REGISTRY: CoreDescriptor[] = [];
  private _saveFn?: () => Promise<void>;
  private _lastSaveTime: number = 0;
  private _lastRomLoadTime: number = 0;
  private _warnedLowQuota = false;
  private _saveInProgress: boolean = false;
  private _inFlightSavePromise?: Promise<boolean>;
  /** Set while the exit prompt owns the save, so the upload does not navigate first. */
  private _deferExitNavigation = false;
  private _exiting = false;
  private exitSaving = false;
  private stopEmuSaving = false;
  private isExitingAndReturningToEmulator = false;
  private _ejsReady = false;
  isPs2Runtime = false;
  ps2RemapOpen = false;
  private readonly onFullscreenChange = () => this.syncPs2Fullscreen();
  private ps2RemapRoot?: ShadowRoot;
  private ps2RemapScope?: HTMLDivElement;
  private ps2Iframe?: HTMLIFrameElement;
  private ps2Library?: any;
  private ps2ElfUrl?: string;
  private ps2CurrentFile?: File;
  private ps2CurrentFileName?: string;
  private ps2TouchControls?: HTMLElement;
  private ps2TouchCleanup?: () => void;
  private lastGoodSaveSize = new Map<string, number>();
  private gameLoadDate?: Date | undefined;
  private readonly SYS_PICK_KEY = 'emu:preferredCoreByExt';
  private readonly heavyCores = new Set<Core>([
    'mednafen_psx_hw', 'pcsx_rearmed', 'duckstation', 'mednafen_psx',
    'mupen64plus_next', 'parallel_n64', 'nds', 'melonDS', 'melonds', 'desmume', 'desmume2015',
    'psp', 'ppsspp', 'dolphin', 'flycast', 'naomi', 'ps2', 'pcsx2', 'lrps2'
  ]);
  private lastSaveMd5 = new Map<string, string>();

  constructor(
    private romService: RomService,
    private localRomService: LocalRomService,
    private fileService: FileService,
    private userService: UserService,
    private cdr: ChangeDetectorRef
  ) {
    super();
    this.CORE_REGISTRY = this.buildCoreRegistry(this.fileService);
  }

  ngOnInit(): void {
    if (this.inputtedParentRef) {
      this.parentRef = this.inputtedParentRef;
    }
    if (!this.parentRef?.user?.id) {
      this.autosave = false;
    }
    this.fsAccessSupported = this.localRomService.supportsFileSystemAccess();
    // Device-level fallback so the mirror sticks even when logged out; the
    // server value (user_settings) wins and is applied on load.
    try {
      const saved = localStorage.getItem('emulatorLeftHanded');
      if (saved !== null) this.leftHandedMode = saved === '1';
    } catch { /* localStorage unavailable */ }
    this.loadLocalStoragePreference();
    this.ensureLoadedViaRoute();
    if (this.parentRef) {
      this.parentRef.preventShowSecurityPopup = true;
      this.parentRef.navigationComponent?.stopNotifications();
    }
    // The emulator forces a full page navigation to /Emulator (COOP/COEP headers
    // are required for SharedArrayBuffer). That reload resets the app, and the
    // boot-time theme fetch is skipped because creating this component stops
    // notifications (preventFetchNotifs stays true for ~5s). Force the user's
    // theme to be re-applied so it isn't lost on entry.
    if (this.parentRef?.user?.id && this.parentRef.navigationComponent) {
      this.parentRef.navigationComponent.getThemeInfo(this.parentRef.user.id).catch(() => { });
    }
    this.isSearchVisible = true;
    document.addEventListener('fullscreenchange', this.onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', this.onFullscreenChange);
  }

  async ngAfterViewInit(): Promise<void> {
    this.status = 'Ready - Select a ROM';
    this.cdr.detectChanges();

    // Check for pending share requests before loading any ROM
    if (this.parentRef?.user?.id) {
      const shares = await this.romService.getPendingShares(this.parentRef.user.id);
      if (shares && shares.length > 0) {
        this.pendingShares = shares;
        this.isSharedRomPromptVisible = true;
        this.cdr.detectChanges();
        return;
      }
    }

    if (this.presetRomName && this.presetRomId) {
      if (this.presetForcedCore) {
        this._forcedCore = this.presetForcedCore;
      }
      await this.loadRomThroughService(this.presetRomName, this.presetRomId, this.presetForcedCore);
    } else {
      this.enterFileBrowserMode();
    }
  }

  ngOnDestroy(): void {
    this.status = 'Destroying emulator...';
    this._destroyed = true;
    this._ejsReady = false;
    this.clearAutosave();
    document.removeEventListener('fullscreenchange', this.onFullscreenChange);
    document.removeEventListener('webkitfullscreenchange', this.onFullscreenChange);
    this.stopPs2Runtime();
    this.gamepadRouter.disable();

    if (this.parentRef) {
      this.parentRef.preventShowSecurityPopup = false;
    }

    this.remove_me('EmulatorComponent');
  }

  async safeExit(): Promise<void> {
    if (this.isSaveButtonLoading) {
        this.isSavePromptVisible = true;
        return;
    }
    this.clearAutosave();
    if (!this.romName || !this.parentRef?.user?.id) {
      if (this.stopEmuSaving || this.isExitingAndReturningToEmulator) {
        return this.fullReloadToEmulator();
      } else {
        return this.navigateHome();
      }
    }

    // Skip save confirm if last save was < 10s ago or no save has ever been made.
    const now = Date.now();
    if (!this._saveInProgress && now - this._lastSaveTime < 10000) {
      if (this.stopEmuSaving || this.isExitingAndReturningToEmulator) {
        return this.fullReloadToEmulator();
      } else {
        return this.navigateHome();
      }
    }
    // A fresh boot has little to save, so the prompt is skipped to avoid nagging.
    // Manual-save-only cores are the exception: nothing has been written to the
    // server yet, so leaving without asking would silently drop the session.
    if (!this.manualSaveOnly && this._lastRomLoadTime && (now - this._lastRomLoadTime < 20000)) {
      if (this.stopEmuSaving || this.isExitingAndReturningToEmulator) {
        return this.fullReloadToEmulator();
      } else {
        return this.navigateHome();
      }
    }

    // Wrapped in arrows on purpose: these are prototype methods, and a bare
    // reference invoked later as `callback()` loses `this`, so
    // fullReloadToEmulator threw on this.getEmuUrl() and Stop did nothing.
    let callback: () => void;
    if (this.stopEmuSaving || this.isExitingAndReturningToEmulator) {
      callback = () => this.fullReloadToEmulator();
    } else {
      callback = () => this.navigateHome();
    }
    const saveMessage = this.manualSaveOnly
      ? 'This game only saves when you ask. Save your state before closing?'
      : 'Save state before closing?';
    this.openSaveConfirm('saveAndExit', saveMessage, callback);
  }

  private navigateHome() {
    setTimeout(() => window.location.replace('/'), 0);
  }

  ensureLoadedViaRoute(): void {
    // SharedArrayBuffer (needed by EJS_threads) requires cross-origin isolation.
    // If the page wasn't served with COOP/COEP headers (e.g. the user opened the
    // emulator via the in-app navigation instead of a direct /Emulator URL), force
    // a full page navigation so Express can apply the required headers.
    //
    // Safari iOS doesn't support Cross-Origin-Embedder-Policy: credentialless, so
    // crossOriginIsolated is always false there. Avoid redirecting when already on
    // the /Emulator route (the server already sent the headers — no point retrying).
    if (typeof window !== 'undefined' && !(window as any).crossOriginIsolated) {
      const currentPath = window.location.pathname.replace(/\/+$/, '').toLowerCase();
      if (currentPath === '/emulator' || currentPath.endsWith('/emulator')) {
        return;
      }
      const params = new URLSearchParams();
      if (this.presetRomName) params.set('rom', this.presetRomName);
      if (this.presetRomId != null) params.set('romId', String(this.presetRomId));
      if (this.skipSaveFileRequested) params.set('skipSaveFile', 'true');
      if (this.presetForcedCore || this._forcedCore) params.set('forcedCore', (this.presetForcedCore || this._forcedCore)!);
      const qs = params.toString();
      window.location.replace('/Emulator' + (qs ? '?' + qs : ''));
      return;
    }
    return;
  }

  async onRomSelected(file: FileEntry) {
    if (!file.id || !file.fileName) {
      this.status = 'Invalid file selection';
      this.parentRef?.showNotification('Selected file is missing information.');
      this.cdr.detectChanges();
      return;
    }
    this.presetRomId = file.id;
    this.presetRomName = file.fileName;
    this.selectedROMFile = file;

    this._gamepadUsedForSelection = this._bootingFromGamepad;
    this.gamepadRouter.disable();

    // Always build candidate list for this file. If there are multiple real
    // candidates (beyond the 'Auto-detect' entry) prompt the user to choose.
    this.systemCandidates = this.getSystemCandidatesForFile(file.fileName);
    this.selectedSystemCore = undefined;
    this._forcedCore = undefined;

    // 1) Check DB-persisted system override (from rom_system_overrides via romMetadata.actualSystem)
    const actualSystem = file.romMetadata?.actualSystem;
    if (actualSystem) {
      this.selectedSystemCore = actualSystem;
      this._forcedCore = actualSystem;
    }

    // 2) Check user's preferred core for this file (if a user is logged in)
    if (this.parentRef?.user?.id && file.id) {
      try {
        const userPreferred = await this.romService.getUserPreferredCore(file.id, this.parentRef.user.id);
        if (userPreferred && !this.selectedSystemCore) {
          // Check if the user preferred core is a valid candidate for this file
          if (this.systemCandidates.some(candidate => candidate.core === userPreferred)) {
            this.selectedSystemCore = userPreferred as Core;
            this._forcedCore = userPreferred as Core;
          }
        }
      } catch (e) {
        console.warn('Failed to get user preferred core', e);
      }
    }

    // If there are multiple candidate choices (excluding the Auto-detect option),
    // prompt the user to pick a system. The candidate list always includes the
    // 'Auto-detect' entry at index 0, so more than 2 entries means multiple
    // concrete choices.
    const ext = this.fileService.getFileExtension(file.fileName);
    const multipleChoices = (this.systemCandidates.length > 2);

    if (multipleChoices && !this.selectedSystemCore) {
      this.selectedSystemCore = this.systemCandidates.find((candidate) => candidate.core)?.core ?? null;
      this._pendingFileToLoad = { fileName: file.fileName, fileId: file.id, directory: file.directory };
      this.isSystemSelectPanelOpen = true;
      this.parentRef?.showOverlay();
      this.cdr.detectChanges();
      return;
    }

    // per-extension preference (e.g., user saved choice in localStorage).
    if (!this.selectedSystemCore) {
      const preferred = this.loadPreferredCore(ext);
      if (preferred) {
        this.selectedSystemCore = preferred;
        this._forcedCore = preferred;
      }
    }

    if (!this.selectedSystemCore && this.fileService.getAmbiguousRomExtensions().includes(ext)) {
      this.selectedSystemCore = this.systemCandidates.find((candidate) => candidate.core)?.core ?? null;
      this._pendingFileToLoad = { fileName: file.fileName, fileId: file.id, directory: file.directory };
      this.isSystemSelectPanelOpen = true;
      this.parentRef?.showOverlay();
      this.cdr.detectChanges();
      return;
    }

    this.presetForcedCore = this.selectedSystemCore;
    if (this.selectedSystemCore && this.selectedROMFile.id && !this.selectedROMFile.romMetadata?.actualSystem) {
      this.romService.setSystemOverride(this.selectedROMFile.id, this.selectedSystemCore).catch(() => {
        console.error('Failed to persist system override');
      });
    }

    try {
      await this.loadRomThroughService(file.fileName, file.id, this.selectedSystemCore ?? undefined);
      this.status = 'Running';
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.status = `Error loading emulator${message ? `: ${message}` : ''}`;
      console.error(err);
    } finally {
      this.cdr.detectChanges();
    }
  }
 // Called when user accepts a pending share — load that ROM with the sharer's save
  async onAcceptPendingShare(share: PendingShare): Promise<void> {
    this.selectedPendingShare = share;
    this.isSharedRomPromptVisible = false;
    this.cdr.detectChanges();
    await this.loadRomThroughService(share.romFileName, share.romFileId);
  }

  // Called when user declines all pending shares — delete them and proceed normally
  async onDeclinePendingShares(): Promise<void> {
    this.isSharedRomPromptVisible = false;
    const userId = this.parentRef?.user?.id;
    if (userId) {
      for (const share of this.pendingShares) {
        await this.romService.deleteShareRequest(share.sharerUserId, userId, share.romFileId);
      }
    }
    this.pendingShares = [];
    this.selectedPendingShare = null;

    if (this.presetRomName && this.presetRomId) {
      if (this.presetForcedCore) {
        this._forcedCore = this.presetForcedCore;
      }
      await this.loadRomThroughService(this.presetRomName, this.presetRomId, this.presetForcedCore);
    } else {
      this.enterFileBrowserMode();
    }
  }
  onSystemSelectChange(ev: Event) {
    const val = (ev.target as HTMLSelectElement).value as Core;
    this.selectedSystemCore = val || null;
  }

  private async loadRomThroughService(fileName: string, fileId?: number, forcedCore?: Core | null | undefined) {
    // Use the instance-level forced core as a fallback
    const effectiveForcedCore = forcedCore ?? this._forcedCore;
    if (effectiveForcedCore) {
      this._forcedCore = effectiveForcedCore;
    }
    if (fileId != null && effectiveForcedCore) {
      (async () => {
        try {
          const db = await this.romService.getSystemOverride(fileId);
          if (!db) {
            await this.romService.setSystemOverride(fileId, effectiveForcedCore);
          }
        } catch (e) {
          console.error('Failed to persist system override', e);
        }
      })();
    }

    if (window.__ejsLoaderInjected) {
      const reloadParams: Record<string, string> = {};
      if (fileName) reloadParams['romname'] = fileName;
      if (fileId != null) reloadParams['romId'] = String(fileId);
      if (effectiveForcedCore) reloadParams['forcedCore'] = effectiveForcedCore;
      this.fullReloadToEmulator(Object.keys(reloadParams).length ? reloadParams : undefined);
      return;
    }

    // Resolve the core before the first paint so the boot animation opens on the
    // right hardware instead of swapping the disc for a cartridge a frame later.
    const bootCore = this.detectCoreEnhanced(fileName, effectiveForcedCore);
    this.bootSystem = this.systemFromCore(bootCore);
    this.bootGameName = this.fileService.getFileWithoutExtension(fileName);
    this.bootCoverUrl = this.coverForFile(this.selectedROMFile);
    // Preset/URL loads arrive without a FileEntry, so fetch the cover in the
    // background and let it land on the label if it beats the disc into the slot.
    if (!this.bootCoverUrl && fileId != null) {
      const forFile = fileName;
      void this.fileService.getFileEntryById(fileId, this.parentRef?.user?.id, undefined, true)
        .then(async (entry) => {
          const cover = this.coverForFile(entry);
          if (!cover || !this.isLoading) return;
          if (this.bootGameName !== this.fileService.getFileWithoutExtension(forFile)) return;
          this.bootCoverUrl = cover;
          this.cdr.detectChanges();
        })
        .catch(() => { /* no cover: the label keeps the title */ });
    }

    this.startLoading();
    this.progressPct = null; // no stale bar from the previous load
    this.downloadSpeedBps = 0;
    this.downloadSpeedSample = { loaded: 0, time: performance.now() };
    this.gameLoadDate = new Date();
    this.isSearchVisible = false;
    this.status = "Loading Rom - " + this.fileService.getFileWithoutExtension(fileName);
    this._lastRomLoadTime = new Date().getTime();
    this._warnedLowQuota = false;
    this.cdr.detectChanges();

    const userId = this.parentRef?.user?.id;

    // 1) If a copy of this ROM is already on this device, load it from there
    // instead of the server — instant, works offline, and independent of the
    // opt-in flag (the flag only controls whether NEW downloads are saved).
    let usedLocalRom = false;
    let localRomBlob: Blob | null = null;
    try {
      localRomBlob = await this.localRomService.getRomBlob(fileName);
      usedLocalRom = localRomBlob != null;
    } catch { /* fall through to the server */ }

    // 2) Fetch ROM via your existing API (unless loaded from disk) AND fetch
    // save state in parallel
    let romDownloadError = '';
    const romPromise = usedLocalRom
      ? Promise.resolve(localRomBlob)
      : this.romService.getRomFile(
        fileName, userId, fileId,
        (loaded, total) => {
          this.displayRomUploadOrDownloadProgress(total, loaded, false, fileName);
          this.cdr.detectChanges();
          // Warn once, as soon as the ROM's size is known, when the copy would
          // land in browser storage and the device looks too full to hold it.
          // Folder copies bypass the web quota entirely, so no warning there.
          if (this.localRomStorageEnabled && !this.localRomFolderName && total > 0 && !this._warnedLowQuota) {
            this._warnedLowQuota = true;
            this.localRomService.getStorageEstimate().then(est => {
              if (est && est.quota - est.usage < total) {
                this.parentRef?.showNotification('⚠️ This device is nearly out of storage — the local copy may not be saved.');
              }
            });
          }
        }
      ).catch((err) => {
        romDownloadError = err instanceof Error ? err.message : String(err);
        return null;
      });

    // bootCore was resolved above: a save state written by a different core (or
    // by an older build of the same core) cannot be restored and traps the
    // emulator, so the request is qualified with this core and the server will
    // not substitute another.

    let saveStatePromise: Promise<Blob | null> = Promise.resolve(null);
    if (this.selectedPendingShare && userId) {
      const share = this.selectedPendingShare;
      saveStatePromise = this.romService.getSharedSaveState(
        share.sharerUserId,
        userId,
        fileName
      ).then(async (blob) => {
        await this.romService.deleteShareRequest(
          share.sharerUserId,
          userId,
          share.romFileId
        );
        this.selectedPendingShare = null;
        return blob;
      });
    } else if (!this.skipSaveFileRequested && !this.loadWithoutSave) {
      const stateCore = this.isPlayStation2Core(bootCore) ? 'ps2' : bootCore;
      saveStatePromise = this.loadSaveStateFromDB(fileName, stateCore);
    }

    const [romBlobOrArray, saveStateBlob] = await Promise.all([romPromise, saveStatePromise]);

    // 2) Normalize to Blob
    let romBlob: Blob;
    if (romBlobOrArray instanceof Blob) {
      romBlob = romBlobOrArray;
    } else {
      // Server fetch failed (offline / file missing) — as a last resort boot
      // from a local copy so offline play works end to end.
      const rescue = await this.localRomService.getRomBlob(fileName).catch(() => null);
      if (rescue) {
        romBlob = rescue;
        usedLocalRom = true;
      } else {
        this.stopLoading();
        const detail = romDownloadError ? ` (${romDownloadError})` : '';
        this.setTmpStatus(`Could not retrieve the ROM file${detail}`);
        throw new Error(`getRomFile errored${detail || ': expected Blob response'}`);
      }
    }

    // 2b) If the user opted in, keep a copy on this device for next time so
    // subsequent loads come from disk instead of the server.
    if (this.localRomStorageEnabled && !usedLocalRom) {
      this.localRomService.saveRom(fileName, romBlob).then(where => {
        if (where) this.refreshLocalRoms();
      });
    }

    // 3) Create a blob: URL and remember it for cleanup
    if (this.romObjectUrl) {
      URL.revokeObjectURL(this.romObjectUrl);
    }
    this.romObjectUrl = URL.createObjectURL(romBlob);
    this.romName = fileName;

    // 5) Configure EmulatorJS globals BEFORE adding loader.js
    const core = bootCore;
    if (!effectiveForcedCore && core && fileId) {
      await this.romService.setSystemOverride(fileId, core);
    }
    (this as any).currentCore = core;
    console.log(`%c[EMU] Detected core "${core}" for file "${fileName}" (ext: "${this.fileService.getFileExtension(fileName)}") forcedCore=${effectiveForcedCore ?? 'none'}`, 'color:#4af');
    if (this.isPlayStation2Core(core)) {
      try {
        await this.loadPlayStation2Runtime(romBlob, fileName, core, saveStateBlob);
        return;
      } catch (err) {
        this.isPs2Runtime = false;
        this.stopPs2Runtime();
        this.stopLoading();
        this.romName = undefined;
        this.isSearchVisible = !!this.parentRef;
        this.status = 'PlayStation 2 emulator failed to start';
        this.parentRef?.showNotification('The PlayStation 2 emulator could not start. Use a recent Chrome, Edge or Firefox with WebGL2 and cross-origin isolation enabled.');
        this.cdr.detectChanges();
        throw err;
      }
    }
    await this.resolveEjsDataBase(core);
    const renderClamp = this.getRenderClampForCore(core);
    (window as any).EJS_renderClamp = renderClamp;
    // EmulatorJS wants the system name ("psp"); the core ("ppsspp") is chosen
    // from that system's core list.
    window.EJS_core = (String(core).toLowerCase() === 'ppsspp' ? 'psp' : core) as typeof core;
    window.EJS_controlScheme = this.ejsControlSchemeForCore(core);
    this.system = this.systemFromCore(core);

    const romDisplayName = this.fileService.getFileWithoutExtension(fileName); // e.g., "Ultimate MK3 (USA)"
    this.applyGamepadControlSettings(romDisplayName, core, this.system);

    this.manualSaveOnly = this.isManualSaveOnlyCore(core) || this.system === 'psp' || this.system === 'ps1' || this.system === 'ps2';
    if (this.manualSaveOnly) {
      // See isManualSaveOnlyCore(): no periodic background saves for these cores.
      this.autosave = false;
      this.clearAutosave();
    }
    if (this.heavyCores.has(core)) {
      this.autosaveIntervalTime = 10 * 60 * 1000; // 10 minutes
      //console.log(`[EMU] Detected core "${core}", setting autosave interval to 10 minutes to reduce upload frequency for large save files.`);
    } else {
      this.autosaveIntervalTime = 3 * 60 * 1000; // default 3 minutes
    }

    // Optional callbacks (ok to keep)
    window.EJS_onSaveState = (state: Uint8Array) => this.onSaveState(state);
    window.EJS_onLoadState = async () => {
      try {
        if (!this.parentRef?.user?.id || !this.romName) return;
        // Reuse your existing service to fetch latest server state
        const blob = await this.loadSaveStateFromDB(this.romName);
        if (!blob) { console.warn('[EMU] No cloud save found to load'); return; }

        const u8 = new Uint8Array(await blob.arrayBuffer());
        const { useEjs, useMgr } = await this.waitForLoadApis(4000);
        if (useEjs) return useEjs(u8);
        if (useMgr) return useMgr(u8);
        console.warn('[EMU] No load API available on load button press');
      } catch (e) {
        console.warn('[EMU] onLoadState fetch/apply failed', e);
      }
    };
    this.applyEjsRunOptions(this.system, core);
    // If the build calls back with the instance, capture it early

    window.EJS_ready = (api: any) => {
      try {
        (window as any).EJS_DEBUG_XX = false;
        (window as any).EJS_EXPERIMENTAL_NETPLAY = true;
        this._ejsReady = true;
        this.scanAndTagVpadControls();
        this.emulatorInstance = api || window.EJS || window.EJS_emulator || this.emulatorInstance;

       // this.applyPSPPerformanceTweak();

        // Moment you captured save function originally
        if (this.emulatorInstance?.saveState) {
          this._saveFn = async () => {
            try { await (this.emulatorInstance as any).saveState(); } catch { }
          };
        }

        this.ensureSaveStatePolyfill();

        // If the user selected the ROM with a gamepad, the GamepadHandler inside
        // EmulatorJS detected the pad during construction — before gamepadLabels
        // existed — so the 'connected' handler silently returned.  Clear the
        // internal gamepads array so GamepadHandler re-detects on its next poll
        // cycle, at which point the UI is ready to auto-assign it.
        if (this._gamepadUsedForSelection) {
          try {
            const emu = window.EJS_emulator;
            if (emu?.gamepad?.gamepads) {
              emu.gamepad.gamepads = [];
            }
          } catch { /* best-effort */ }
        }
      } catch {
        console.warn('[EMU] EJS_ready callback failed');
      }

      try { this.onEmulatorReadyForSizing(); } catch { console.warn('[EMU] onEmulatorReadyForSizing failed'); }
    };

    // Ensure menu is closed when the emulator starts
    this.isMenuPanelOpen = false;
    this.parentRef?.closeOverlay();

    // Stage the Dreamcast BIOS where Flycast looks for it, and make sure the
    // runtime asks for the WebGL2 archive this server hosts.
    if (['flycast', 'naomi', 'dreamcast'].includes(String(core))) {
      this.installDreamcastBiosBridge();
    }

    // 7) Clear existing game container
    const gameContainer = document.getElementById('game');
    if (gameContainer) {
      gameContainer.innerHTML = '';
    }
    this.installRuntimeTrackers();
    this.hideEJSMenu();

    // 8) Inject loader.js (it will initialize EmulatorJS)
    if (!window.__ejsLoaderInjected) {
      await new Promise<void>((resolve, reject) => {
        const inject = (src: string, isRetry: boolean) => {
          const s = document.createElement('script');
          s.src = src;
          s.async = false;
          s.defer = false;
          s.setAttribute('data-ejs-loader', '1');
          s.onload = () => {
            try { (window as any).__ejsLoaderInjected = true; } catch { }
            requestAnimationFrame(() => {
              this.setGameScreenHeight();
              requestAnimationFrame(async () => {
                await this.waitForEmulatorAndFocus();
                await this.probeForSaveApi();
                this.tryBindSaveFromUI();
                this.scanAndTagVpadControls();

                await this.applySaveStateIfAvailable(saveStateBlob);
                // Pin the host size only once the core is actually running.
                // Restoring a state used to delay this by seconds by accident;
                // on a clean boot (no state) it ran while PPSSPP was still
                // initialising and took the core down with it. Both paths wait
                // on the same signal now.
                await this.waitForEmulatorReady(30000);
                this.lockGameHostHeight();
              });
            });
            resolve();
          };
          s.onerror = (ev) => {
            console.error(`Failed to load ${src}`, ev);
            if (!isRetry) {
              // The server copy is missing or incomplete — run from the CDN instead.
              this._ejsDataBase = this.ejsCdnBase;
              console.warn('[EMU] Local EmulatorJS runtime failed to load; retrying from the nightly CDN');
              inject(this.ejsCdnBase + 'loader.js', true);
              return;
            }
            reject(new Error('Failed to load EmulatorJS loader.js'));
          };
          document.body.appendChild(s);
        };
        inject(this.getEjsDataBase() + 'loader.js', false);
      });
    } else {
      this.stopLoading();
      this.fullReloadToEmulator();
      return;
    }

    // Start autosave loop and upload any pending saves (best-effort)
    try { this.setupAutosave(); } catch { console.error('Failed to set up autosave'); }
    try { this.uploadPendingSavesOnStartup(); } catch { console.error('Failed to upload pending saves on startup'); }

    this.status = 'Running';
    this.stopLoading();
    this.cdr.detectChanges();
  }

  private isPlayStation2Core(core?: string | null): boolean {
    const c = (core ?? '').toLowerCase();
    return c === 'ps2' || c === 'pcsx2' || c === 'lrps2';
  }

  private stopPs2Runtime(): void {
    this.closePs2Remap();
    this.ps2TouchCleanup?.();
    this.ps2TouchCleanup = undefined;
    this.ps2TouchControls?.remove();
    this.ps2TouchControls = undefined;
    try { this.ps2Iframe?.remove(); } catch { }
    this.ps2Iframe = undefined;
    this.ps2Library = undefined;
    if (this.ps2ElfUrl) {
      try { URL.revokeObjectURL(this.ps2ElfUrl); } catch { }
      this.ps2ElfUrl = undefined;
    }
  }

  /**
   * Run a PS2 game with TabStationToo (PCSX2 compiled to WebAssembly). EmulatorJS
   * does not ship a PS2 core. TabStationToo runs in a same-origin iframe and loads
   * SCPH70008.bin from this asset folder automatically.
   */
  private async loadPlayStation2Runtime(romBlob: Blob, fileName: string, core: Core, saveStateBlob?: Blob | null): Promise<void> {
    this.isPs2Runtime = true;
    this.system = 'ps2';
    this.manualSaveOnly = true;
    this.autosave = false;
    this.clearAutosave();
    this.stopPs2Runtime();

    const gameContainer = document.getElementById('game');
    if (!gameContainer) throw new Error('Emulator container not found');
    gameContainer.innerHTML = '';
    const file = romBlob instanceof File
      ? romBlob
      : new File([romBlob], fileName, { type: romBlob.type || 'application/octet-stream' });
    this.ps2CurrentFile = file;
    this.ps2CurrentFileName = fileName;

    this.status = 'Starting PlayStation 2 emulator…';
    this.cdr.detectChanges();
    await this.bootPs2File(fileName, file);
    try { this.ps2Iframe?.focus(); } catch { }
    try { this.ps2Library?.focusScreen?.(); } catch { }
    this.status = 'Running';
    this.stopLoading();
    this.cdr.detectChanges();
    if (saveStateBlob) {
      void this.applyPs2SaveState(saveStateBlob);
    }
  }

  private async bootPs2File(fileName: string, file: File): Promise<void> {
    const gameContainer = document.getElementById('game');
    if (!gameContainer) throw new Error('Emulator container not found');
    this.stopPs2Runtime();
    gameContainer.innerHTML = '';

    const ps2Base = new URL('/assets/emulatorjs/data/ps2/', window.location.href).href;
    const ext = (this.fileService.getFileExtension(fileName) || '').toLowerCase();
    const isElf = ext === 'elf';
    const params = ['bios=' + encodeURIComponent('SCPH70008.bin'), 'embed=1'];
    if (isElf) {
      this.ps2ElfUrl = URL.createObjectURL(file);
      params.push('elf=' + encodeURIComponent(this.ps2ElfUrl));
    }

    const iframe = document.createElement('iframe');
    iframe.className = 'ps2-frame';
    iframe.title = 'PlayStation 2 game display';
    iframe.setAttribute('allow', 'gamepad; autoplay; fullscreen');
    iframe.setAttribute('allowfullscreen', 'true');
    // Inline styles make the iframe fill its container; Angular's scoped CSS
    // does not reach elements created in TypeScript.
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.border = '0';
    iframe.style.display = 'block';
    iframe.style.background = '#000';
    const loaded = new Promise<void>((resolve, reject) => {
      iframe.addEventListener('load', () => resolve(), { once: true });
      iframe.addEventListener('error', () => reject(new Error('The PlayStation 2 emulator page could not be loaded.')), { once: true });
    });
    iframe.src = `${ps2Base}index.html?${params.join('&')}`;
    this.ps2Iframe = iframe;
    gameContainer.appendChild(iframe);
    await loaded;
    if (this.ps2Iframe !== iframe) return;

    const win = iframe.contentWindow as any;
    if (!win) throw new Error('The PlayStation 2 emulator frame is not available.');
    if (!win.crossOriginIsolated || typeof win.SharedArrayBuffer === 'undefined') {
      throw new Error('PlayStation 2 emulation needs cross-origin isolation and SharedArrayBuffer.');
    }

    let library = win.PCSX2WebLibrary;
    for (let i = 0; !library && i < 100 && this.ps2Iframe === iframe; i++) {
      await new Promise(r => setTimeout(r, 50));
      library = win.PCSX2WebLibrary;
    }
    if (this.ps2Iframe !== iframe) return;
    if (!library) throw new Error('The PlayStation 2 emulator did not start.');
    this.ps2Library = library;
    this.syncPs2Fullscreen();
    const controls = win.PCSX2WebControls;
    controls?.onStateSaved?.((bytes: any) => { void this.onPs2StateSaved(bytes); });
    if (this.onMobile()) this.mountPs2MobileControls();

    if (!isElf) {
      const blocked = library.blocked?.() ?? '';
      if (blocked) throw new Error(blocked);
      library.insert(file, null, false);
    }

    const startedAt = Date.now();
    for (;;) {
      if (this.ps2Iframe !== iframe) return;
      const status = library.status?.() ?? {};
      const view = status.view || '';
      if (view === 'starting' || view === 'running') return;
      if (view === 'dead' || view === 'unsupported' || view === 'failed' || view === 'nobios') {
        throw new Error(status.error || 'The PlayStation 2 emulator could not start the game.');
      }
      if (status.error && view !== 'queued' && view !== 'starting') {
        throw new Error(status.error);
      }
      if (Date.now() - startedAt > 60000) {
        throw new Error(status.error || 'The PlayStation 2 emulator took too long to start.');
      }
      await new Promise(r => setTimeout(r, 100));
    }
  }

  /** On-screen PS2 controls: left stick (also presses the D-pad), shoulders, Start/Select and face buttons. */
  private mountPs2MobileControls(): void {
    const game = document.getElementById('game');
    if (!game || this.ps2TouchControls || !this.onMobile()) return;

    const root = document.createElement('div');
    root.className = 'ps2MobileControls';
    root.classList.toggle('left-handed', this.leftHandedMode);
    root.innerHTML = `
      <div class="ps2McTop">
        <div class="ps2McShoulders">
          <button type="button" class="ps2McBtn ps2McShoulder" data-ps2-input="L2" aria-label="L2">L2</button>
          <button type="button" class="ps2McBtn ps2McShoulder" data-ps2-input="L1" aria-label="L1">L1</button>
        </div>
        <div class="ps2McSystem">
          <button type="button" class="ps2McBtn ps2McSmall" data-ps2-input="Select" aria-label="Select">SELECT</button>
          <button type="button" class="ps2McBtn ps2McSmall" data-ps2-input="Start" aria-label="Start">START</button>
        </div>
        <div class="ps2McShoulders">
          <button type="button" class="ps2McBtn ps2McShoulder" data-ps2-input="R1" aria-label="R1">R1</button>
          <button type="button" class="ps2McBtn ps2McShoulder" data-ps2-input="R2" aria-label="R2">R2</button>
        </div>
      </div>
      <div class="ps2McStick" role="button" aria-label="Left stick and D-pad">
        <div class="ps2McNub"></div>
      </div>
      <div class="ps2McFace">
        <button type="button" class="ps2McBtn ps2McRound ps2McTriangle" data-ps2-input="Triangle" aria-label="Triangle">△</button>
        <button type="button" class="ps2McBtn ps2McRound ps2McSquare" data-ps2-input="Square" aria-label="Square">□</button>
        <button type="button" class="ps2McBtn ps2McRound ps2McCircle" data-ps2-input="Circle" aria-label="Circle">○</button>
        <button type="button" class="ps2McBtn ps2McRound ps2McCross" data-ps2-input="Cross" aria-label="Cross">✕</button>
      </div>
    `;

    const padState: Record<string, number> = {};
    const activeButtons = new Map<number, string>();
    const movementInputs = ['LUp', 'LDown', 'LLeft', 'LRight', 'Up', 'Down', 'Left', 'Right'];
    const stick = root.querySelector<HTMLElement>('.ps2McStick')!;
    const nub = root.querySelector<HTMLElement>('.ps2McNub')!;
    let stickPointer: number | null = null;

    const push = () => {
      try {
        (this.ps2Iframe?.contentWindow as any)?.PCSX2WebControls?.setPadInputs?.(padState);
      } catch { }
    };

    const clearMovement = () => {
      for (const input of movementInputs) delete padState[input];
    };

    const resetStick = () => {
      clearMovement();
      nub.style.transform = 'translate(-50%, -50%)';
      stick.classList.remove('active');
    };

    const releaseAll = () => {
      activeButtons.clear();
      for (const key of Object.keys(padState)) delete padState[key];
      stickPointer = null;
      resetStick();
      root.querySelectorAll('.ps2McBtn.active').forEach(b => b.classList.remove('active'));
      push();
    };

    root.addEventListener('contextmenu', (e) => e.preventDefault());

    root.querySelectorAll<HTMLButtonElement>('[data-ps2-input]').forEach((btn) => {
      const inputName = btn.dataset['ps2Input']!;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try { btn.setPointerCapture(e.pointerId); } catch { }
        activeButtons.set(e.pointerId, inputName);
        padState[inputName] = 1;
        btn.classList.add('active');
        push();
      });
      const release = (e: PointerEvent) => {
        if (activeButtons.get(e.pointerId) !== inputName) return;
        activeButtons.delete(e.pointerId);
        if (![...activeButtons.values()].includes(inputName)) delete padState[inputName];
        btn.classList.remove('active');
        push();
      };
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('lostpointercapture', release);
    });

    const updateStick = (e: PointerEvent) => {
      const rect = stick.getBoundingClientRect();
      const maxR = rect.width * 0.32;
      if (maxR <= 0) return;
      let dx = e.clientX - (rect.left + rect.width / 2);
      let dy = e.clientY - (rect.top + rect.height / 2);
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = dx * maxR / dist;
        dy = dy * maxR / dist;
      }
      nub.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      const nx = dx / maxR;
      const ny = dy / maxR;
      clearMovement();
      if (Math.abs(nx) > 0.08) padState[nx > 0 ? 'LRight' : 'LLeft'] = Math.min(1, Math.abs(nx));
      if (Math.abs(ny) > 0.08) padState[ny > 0 ? 'LDown' : 'LUp'] = Math.min(1, Math.abs(ny));
      if (Math.abs(nx) > 0.35) padState[nx > 0 ? 'Right' : 'Left'] = 1;
      if (Math.abs(ny) > 0.35) padState[ny > 0 ? 'Down' : 'Up'] = 1;
      push();
    };

    stick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (stickPointer !== null) return;
      stickPointer = e.pointerId;
      try { stick.setPointerCapture(e.pointerId); } catch { }
      stick.classList.add('active');
      updateStick(e);
    });
    stick.addEventListener('pointermove', (e) => {
      if (e.pointerId !== stickPointer) return;
      e.preventDefault();
      updateStick(e);
    });
    const releaseStick = (e: PointerEvent) => {
      if (e.pointerId !== stickPointer) return;
      stickPointer = null;
      resetStick();
      push();
    };
    stick.addEventListener('pointerup', releaseStick);
    stick.addEventListener('pointercancel', releaseStick);
    stick.addEventListener('lostpointercapture', releaseStick);

    const onBlur = () => releaseAll();
    const onVisibility = () => { if (document.hidden) releaseAll(); };
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    this.ps2TouchCleanup = () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      releaseAll();
    };

    game.appendChild(root);
    this.ps2TouchControls = root;
  }

  private applyGamepadControlSettings(romDisplayName: string, core: string, system: System | undefined) {
    // Enable six-button layout for Genesis and Saturn on mobile
    const genesisSix = this.shouldUseGenesisSixButtons(romDisplayName, system);

    const vpad = this.buildTouchLayout((system ?? ('gba' as System)), {
      useJoystick: this.useJoystick,
      showControls: this.showControls,
      twoButtonMode: (system === 'nes' || system === 'gb' || system === 'gbc'),
      segaShowLR: false, // keep false to avoid L/R "pills"
      genesisSix: genesisSix, // ⟵ pass the decision in
    });

    const speedButtons: VPadItem[] = [
      {
        type: 'button',
        id: 'speed_fast',
        text: 'Fast',
        location: 'left',
        left: 0, // px from the left edge of the left column
        top: 200, // push down; increase if you need them lower on tall screens
        fontSize: 13, // smaller text
        block: false, // pill-less small button
        input_value: 27
      },
      {
        type: 'button',
        id: 'speed_slow',
        text: 'Slow',
        location: 'left',
        left: 42, // sits next to Fast (≈ 50–60px spacing)
        top: 200,
        fontSize: 13,
        block: false,
        input_value: 29
      },
    ];

    window.EJS_VirtualGamepadSettings = vpad.concat(speedButtons);

    // Safety assert (keeps you from silently falling back)
    for (const it of window.EJS_VirtualGamepadSettings) {
      if (it.type === 'button') {
        if (!('id' in it)) throw new Error(`Missing id on button "${it.text}"`);
        if (typeof (it as any).input_value === 'undefined') throw new Error(`Missing input_value on button "${it.text}"`);
      } else if ((it.type === 'dpad' || it.type === 'zone') && !it.inputValues) {
        throw new Error(`${it.type} missing inputValues`);
      }
    }
    console.log('%c[EMU] assigning custom VirtualGamepadSettings ✔', 'color:#4f4', window.EJS_VirtualGamepadSettings,);
  }

  private hideEJSMenu() {
    (window as any).EJS_Buttons = {
      playPause: true,
      restart: false,
      mute: true,
      settings: true,
      fullscreen: false,
      saveState: false,
      loadState: false,
      screenRecord: false,
      gamepad: !this.onMobile(),
      cheat: true,
      volume: false,
      quickSave: true,
      quickLoad: true,
      screenshot: true,
      netplay: true,
    };
  }

  private async waitForGameManager(maxMs = 5000) {
    const start = performance.now();
    while (performance.now() - start < maxMs) {
      const gm =
        this.emulatorInstance?.gameManager
        || ((window as any).EJS_emulator || (window as any).EJS)?.gameManager
        || (window as any).EJS_GameManager;
      if (gm) return gm;
      await new Promise(r => setTimeout(r, 100));
    }
    return null;
  }

  private getBiosUrlForCore(core: Core): string | undefined {
    // PlayStation 2 uses the separate TabStationToo runtime below; it loads
    // SCPH70008.bin from the ps2 asset folder.
    switch (core) {
      // PlayStation 1
      case 'mednafen_psx_hw':
      case 'pcsx_rearmed':
      case 'duckstation':
      case 'mednafen_psx':
        return '/assets/emulatorjs/data/cores/PSX.zip';

      //Nintendo 64
      case 'parallel_n64':
        return '/assets/emulatorjs/data/cores/PARALLEL64.zip';
      case 'mupen64plus_next':
        return '/assets/emulatorjs/data/cores/MUPEN64PLUSNEXT.zip';

      // Nintendo DS firmware
      case 'melonds':
      case 'nds':
        return '/assets/emulatorjs/data/cores/dsbios.zip';

      case 'desmume':
      case 'desmume2015':
        return '/assets/emulatorjs/data/cores/DESMUME.zip';

      // SNES (Snes9x)
      case 'snes9x':
        return '/assets/emulatorjs/data/cores/Snes9x.zip';

      // Dreamcast (Flycast)
      case 'flycast':
      case 'dreamcast':
        return "/assets/emulatorjs/data/cores/FLYCAST.zip";
        //return '/assets/emulatorjs/data/cores/NAOMI.zip';
      

      // Dreamcast (Naomi)
      case 'naomi':
        return "/assets/emulatorjs/data/cores/FLYCAST.zip";
        //return '/assets/emulatorjs/data/cores/NAOMI.zip';

      // Atari 7800 (ProSystem)
      case 'prosystem':
        return '/assets/emulatorjs/data/cores/PROSYSTEM.zip';

      // 3DO (Opera core)
      case 'opera':
      case '3do':
        return '/assets/emulatorjs/data/cores/3DO.zip';

      // Sega Mega Drive / Genesis (BlastEm pack)
      case 'genesis_plus_gx':
      case 'genesis':
      case 'megadrive':
      case 'blastem':
        return '/assets/emulatorjs/data/cores/BLASTEM.zip';

      case 'segaMS':
      case 'smsplus':
        return '/assets/emulatorjs/data/cores/SMSPLUS.zip';

      // PlayStation 2 is handled by TabStationToo; it loads its own BIOS.
      case 'pcsx2':
      case 'ps2':
      case 'lrps2':
        return undefined;

      // GameCube / Wii (Dolphin)
      case 'dolphin':
      case 'gamecube':
      case 'gc':
      case 'wii':
        return '/assets/emulatorjs/data/cores/DOLPHIN.zip';

      // Game Boy Advance (mGBA)
      case 'mgba':
      case 'gba':
      case 'gbc':
      case 'gbx':
      case 'gb':
        return '/assets/emulatorjs/data/cores/MGBA.zip';

      // Sony PSP
      // case 'psp':
      // case 'ppsspp':
      //   return '/assets/emulatorjs/data/cores/PPSSPP.zip';

      case 'yabause':
      case 'segaSaturn':
      case 'sega_saturn':
        // Point to the BIOS you added in step 1
        return '/assets/emulatorjs/data/cores/SATURNYABAUSE.zip';
      case 'beetle_saturn':
        return '/assets/emulatorjs/data/cores/SATURNBEETLE.zip';
      case 'kronos_saturn':
        return '/assets/emulatorjs/data/cores/SATURNKRONOS.zip';

      // NeoGeo / arcade BIOS packs (only for specific ROM sets)
      case 'fbneo':
      case 'mame2003_plus':
        return undefined;

      case 'dosbox':
        return '/assets/emulatorjs/data/cores/DOSBOX.zip';

      // By default, do not supply a BIOS URL — caller will treat undefined as "no BIOS".
      default:
        return undefined;
    }
  }


  private applyEjsRunOptions(system: System, core: Core): void {

    window.EJS_player = "#game";

    // ❗ BIOS: set ONLY if required by the selected core; otherwise blank
    window.EJS_biosUrl = this.getBiosUrlForCore(core) ?? "";
    if (window.EJS_biosUrl) {
      console.log(`%c[EMU] Core "${core}" requires BIOS, setting EJS_biosUrl to "${window.EJS_biosUrl}"`, 'color:#4af');
    } else {
      console.log(`%c[EMU] Core "${core}" does not require a BIOS, leaving EJS_biosUrl blank`, 'color:#4af');
    }
    window.EJS_softLoad = false;
    window.EJS_gameUrl = this.romObjectUrl;
    const _ejs_gameKey = `${core}:${this.fileService.getFileWithoutExtension(this.romName ?? '')}`;
    window.EJS_gameID = this.stableStringToIntId(_ejs_gameKey);
    window.EJS_gameIDKey = _ejs_gameKey; // string key kept for debugging
    window.EJS_gameName = this.fileService.getFileWithoutExtension(this.romName ?? '');
    window.EJS_netplayServer = window.location.origin;
    window.EJS_netplayUrl = window.EJS_netplayServer;
    window.EJS_netplayICEServers = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun.nextcloud.com:3478' },
      { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
      { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' }
    ];

    // Minimal (STUN-only; for dev)
    window.EJS_iceServers = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun.nextcloud.com:3478' },
      { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
      { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' }
    ];

    // Or full config — many builds also honor this:
    window.EJS_webrtcConfig = {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        {
          urls: ['turns:turn.example.com:5349', 'turn:turn.example.com:3478'],
          username: 'netplay-user',
          credential: 'a-very-strong-password'
        },
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' },
        { urls: 'stun:stun.nextcloud.com:3478' },
        { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
        { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' }
      ],
    };

    window.EJS_startOnLoaded = true;
    window.EJS_volume = 0.5;
    window.EJS_lightgun = false;
    window.__EJS_ALIVE__ = true;
    const rootStyle = getComputedStyle(document.documentElement);
    const componentBackgroundColor = (rootStyle.getPropertyValue('--component-background-color') || '#3a3a3a').trim();
    const fileExt = this.fileService.getFileExtension(this.romName ?? '');
    let systemIcon: string | undefined = this.fileSearchComponent?.getSystemIconUrl(fileExt, core) ?? undefined;

    const w = window as any;
    w.EJS_defaultOptionsForce = false;  // force defaults every run  (docs: config system)
    w.EJS_directKeyboardInput = true;   // deliver raw key events to the core
    w.EJS_enableGamepads = true;        // let cores read the gamepad state
    w.EJS_disableAltKey = true;         // avoid Alt being swallowed by browser/UI
    w.EJS_fullscreenOnLoad = false;     // start in-window, let user choose fullscreen (bad option, to delete)
    w.EJS_fullscreenOnLoaded = false;   // start in-window, let user choose fullscreen
    w.EJS_fullscreen = false;           // start in-window, let user choose fullscreen (legacy option)
    const canUseThreads = this.canUseThreads(core, system);
    w.EJS_threads = canUseThreads;
    // Dreamcast content is .cdi/.gdi/.chd: EmulatorJS would wrap a CDI in a
    // generated .cue and the core then fails with "Failed to locate bootfile".
    //w.EJS_disableCue = system === 'dreamcast';
    if (system === 'dreamcast' || core === 'flycast' || (core as string) === 'naomi') {
      // Flycast only ships a WebGL2 build. EmulatorJS asks for
      // flycast-legacy-wasm.data when WebGL2 is considered off, and this server
      // hosts only flycast-wasm.data: the missing archive is what turns a boot
      // into "Failed to start game" (Cannot read properties of undefined
      // (reading 'GLctx')). A saved per-game "WebGL2 disabled" setting would do
      // exactly that, so the default is forced here and any stored "disabled"
      // is dropped before EmulatorJS loads its settings (see
      // installDreamcastBiosBridge); everything else a player saved still applies.
      w.EJS_defaultOptions = Object.assign({}, w.EJS_defaultOptions || {}, { webgl2Enabled: 'enabled' });
    }
    if (system === 'psp' || core === 'psp' || (core as string) === 'ppsspp') {
      // PPSSPP requires threads, which require SharedArrayBuffer, which requires
      // cross-origin isolation. If this logs false, the core cannot run threaded
      // and will either refuse to boot or fall back to a crawl.
      console.log(`%c[EMU] PSP boot: crossOriginIsolated=${(window as any).crossOriginIsolated} SharedArrayBuffer=${typeof (window as any).SharedArrayBuffer} dataBase=${this.getEjsDataBase()}`, 'color:#4af');
      this.applyPspRomCompatibilityOptions(w);
    }               // allow cores to use threads if they want (e.g. for async save state capture); you can disable if you have issues with certain browsers/devices
    w.EJS_color = componentBackgroundColor;        // Sets the main color theme for the emulator
    w.EJS_backgroundColor = componentBackgroundColor; // Sets the background color for the emulator    
    if (systemIcon) {
      w.EJS_backgroundImage = systemIcon;
    }
    // if (core === "psp" || core == "ppsspp") {
    //   this.applyPSPCoreSettings(w); // force our perf defaults over any saved prefs
    // }
    if (core === 'mupen64plus_next' || core === 'parallel_n64' || system === 'n64') {
      this.applyN64CoreSettings(w);
    }
    if (this.onMobile() && (core === 'melonds' || core === 'nds' || core === 'desmume' || core === 'desmume2015')) {
      this.applyNDSCoreSettingsForMobile(w);
    }
    const isDPADCentric = (system && (['nes', 'snes', 'gb', 'gbc', 'gba', 'genesis', 'saturn', 'sega_cd', '3do', 'nds'] as string[]).includes(system))
      || core === 'yabause' || core === 'beetle_saturn' || core === 'kronos_saturn';
    const isN64Selected = (system && ['n64'].includes(system));
    // PSP has a single analog nub, which PPSSPP reads from the core's LEFT stick,
    // while our on-screen joystick zone is wired to the RIGHT stick bindings
    // (control indices 16-19). Invert the two for PSP so the on-screen left
    // joystick drives the nub and the right stick drives what used to be left.
    const isPSPSelected = system === 'psp' || core === 'psp' || (core as string) === 'ppsspp';
    const isLeftAndRightJoystickInverted = isN64Selected || isPSPSelected;
    const rightStickValues = {
      "UP":
        isDPADCentric
          ? 'DPAD_UP'
          : isLeftAndRightJoystickInverted
            ? 'LEFT_STICK_Y:-1'
            : 'RIGHT_STICK_Y:-1',
      "DOWN":
        isDPADCentric
          ? 'DPAD_DOWN'
          : isLeftAndRightJoystickInverted
            ? 'LEFT_STICK_Y:+1'
            : 'RIGHT_STICK_Y:+1',
      "LEFT":
        isDPADCentric
          ? 'DPAD_LEFT'
          : isLeftAndRightJoystickInverted
            ? 'LEFT_STICK_X:-1'
            : 'RIGHT_STICK_X:-1',
      "RIGHT":
        isDPADCentric
          ? 'DPAD_RIGHT'
          : isLeftAndRightJoystickInverted
            ? 'LEFT_STICK_X:+1'
            : 'RIGHT_STICK_X:+1'
    };

    // Controls 4-7 are the retropad's d-pad.  On the PSP they must answer to
    // the controller's *d-pad* (and to the on-screen d-pad, which feeds the same
    // controls): bound to the stick axes they were pressed by the left stick
    // instead, so the console's d-pad could not be reached and both inputs did
    // the same thing.  The nub stays on the axis bindings below.
    const leftStickValues = {
      "UP":
        isDPADCentric || isPSPSelected
          ? 'DPAD_UP'
          : isN64Selected
            ? 'RIGHT_STICK_Y:-1'
            : 'LEFT_STICK_Y:-1',
      "DOWN":
        isDPADCentric || isPSPSelected
          ? 'DPAD_DOWN'
          : isN64Selected
            ? 'RIGHT_STICK_Y:+1'
            : 'LEFT_STICK_Y:+1',
      "LEFT":
        isDPADCentric || isPSPSelected
          ? 'DPAD_LEFT'
          : isN64Selected
            ? 'RIGHT_STICK_X:-1'
            : 'LEFT_STICK_X:-1',
      "RIGHT":
        isDPADCentric || isPSPSelected
          ? 'DPAD_RIGHT'
          : isN64Selected
            ? 'RIGHT_STICK_X:+1'
            : 'LEFT_STICK_X:+1'
    };

    // Controls 20-23 are the analogue stick slots, but they were also holding
    // the d-pad labels.  With the d-pad back on 4-7 those labels would press
    // both, so on the PSP these four take the right stick's axes (the slots'
    // own meaning); everyone else keeps the d-pad for cores that read them.
    const rightStickSlotValues = isPSPSelected
      ? {
        "UP": 'RIGHT_STICK_Y:+1',
        "DOWN": 'RIGHT_STICK_Y:-1',
        "LEFT": 'RIGHT_STICK_X:-1',
        "RIGHT": 'RIGHT_STICK_X:+1'
      }
      : {
        "UP": isN64Selected ? 'DPAD_DOWN' : 'DPAD_UP',
        "DOWN": isN64Selected ? 'DPAD_UP' : 'DPAD_DOWN',
        "LEFT": 'DPAD_LEFT',
        "RIGHT": 'DPAD_RIGHT'
      };

    console.log(`%c[EMU] Configuring controls for system="${system}" core="${core}" isDPADCentric=${isDPADCentric} isPSPSelected=${isPSPSelected} isLeftAndRightJoystickInverted=${isLeftAndRightJoystickInverted}`, 'color: orange; font-weight: bold;', { rightStickValues, leftStickValues, rightStickSlotValues });

    const gpOnly: Record<number, unknown> = {
      0: { value: '', value2: 'BUTTON_1' },
      1: { value: '', value2: 'BUTTON_3' },
      2: { value: '', value2: 'SELECT' },
      3: { value: '', value2: 'START' },
      4: { value: '', value2: leftStickValues["UP"] },
      5: { value: '', value2: leftStickValues["DOWN"] },
      6: { value: '', value2: leftStickValues["LEFT"] },
      7: { value: '', value2: leftStickValues["RIGHT"] },
      8: { value: '', value2: 'BUTTON_2' },
      9: { value: '', value2: 'BUTTON_4' },
      10: { value: '', value2: 'LEFT_TOP_SHOULDER' },
      11: { value: '', value2: 'RIGHT_TOP_SHOULDER' },
      12: { value: '', value2: 'LEFT_BOTTOM_SHOULDER' },
      13: { value: '', value2: 'RIGHT_BOTTOM_SHOULDER' },
      14: { value: '', value2: 'LEFT_STICK' },
      15: { value: '', value2: 'RIGHT_STICK' },
      16: { value: '', value2: rightStickValues["RIGHT"] },
      17: { value: '', value2: rightStickValues["LEFT"] },
      18: { value: '', value2: rightStickValues["DOWN"] },
      19: { value: '', value2: rightStickValues["UP"] },
      20: { value: '', value2: rightStickSlotValues["RIGHT"] },
      21: { value: '', value2: rightStickSlotValues["LEFT"] },
      22: { value: '', value2: rightStickSlotValues["UP"] },
      23: { value: '', value2: rightStickSlotValues["DOWN"] },
      24: {}, 25: {}, 26: {}, 27: {}, 28: {}, 29: {},
    } as Record<number, unknown>;
    w.EJS_defaultControls = {
      0: {
        0: { value: 'x', value2: 'BUTTON_1' },
        1: { value: 's', value2: 'BUTTON_3' },
        2: { value: 'v', value2: 'SELECT' },
        3: { value: 'enter', value2: 'START' },
        4: { value: 'up arrow', value2: leftStickValues["UP"] },
        5: { value: 'down arrow', value2: leftStickValues["DOWN"] },
        6: { value: 'left arrow', value2: leftStickValues["LEFT"] },
        7: { value: 'right arrow', value2: leftStickValues["RIGHT"] },
        8: { value: 'z', value2: 'BUTTON_2' },
        9: { value: 'a', value2: 'BUTTON_4' },
        10: { value: 'q', value2: 'LEFT_TOP_SHOULDER' },
        11: { value: 'e', value2: 'RIGHT_TOP_SHOULDER' },
        12: { value: 'tab', value2: 'LEFT_BOTTOM_SHOULDER' },
        13: { value: 'r', value2: 'RIGHT_BOTTOM_SHOULDER' },
        14: { value: '', value2: 'LEFT_STICK' },
        15: { value: '', value2: 'RIGHT_STICK' },
        16: { value: 'h', value2: rightStickValues["RIGHT"] },
        17: { value: 'f', value2: rightStickValues["LEFT"] },
        18: { value: 'g', value2: rightStickValues["DOWN"] },
        19: { value: 't', value2: rightStickValues["UP"] },
        20: { value: 'l', value2: rightStickSlotValues["RIGHT"] },
        21: { value: 'j', value2: rightStickSlotValues["LEFT"] },
        22: { value: 'k', value2: rightStickSlotValues["UP"] },
        23: { value: 'i', value2: rightStickSlotValues["DOWN"] },
        24: { value: '1' }, 25: { value: '2' }, 26: { value: '3' },
        27: {}, 28: {}, 29: {},
      },
      1: { ...gpOnly },
      2: { ...gpOnly },
      3: { ...gpOnly },
    };
    w.EJS_logCoreInfo = true;          // debug options 
    w.EJS_logVideo = false;             // debug options 
    w.EJS_logAudio = false;             // debug options 
    w.EJS_logInput = false;             // debug options 
    w.EJS_logSaves = false;             // debug options  
    w.EJS_paths = {
      bios: '/assets/emulatorjs/data/cores/',
      system: '/assets/emulatorjs/data/cores/',
    };
    w.EJS_pathtodata = this.getEjsDataBase();

    w.EJS_afterStart = () => {
      try {
        const gameEl = document.getElementById('game');
        const canvas = gameEl?.querySelector('canvas') as HTMLElement | null;
        (canvas ?? gameEl)?.setAttribute?.('tabindex', '0');
        (canvas ?? gameEl)?.focus?.();
      } catch { }
    };
  }

  private async ensureSaveStatePolyfill() {
    const w = window as any;
    if (typeof w.EJS_saveState === 'function') return;

    const gm = await this.waitForGameManager(15000);
    if (!gm) {
      console.warn('[EMU] No gameManager found; cannot polyfill EJS_saveState');
      return;
    }

    const mod = gm.Module;
    if (mod && typeof mod.cwrap === 'function' && typeof mod.EmulatorJSGetState !== 'function') {
      try {
        const saveStateInfoFn = mod.cwrap('save_state_info', 'string', []);
        gm.getState = function () {
          const state = saveStateInfoFn().split('|');
          if (state[2] !== '1') {
            console.error(state[0]);
            throw new Error(state[0]);
          }
          const size = parseInt(state[0]);
          const dataStart = parseInt(state[1]);
          const data = mod.HEAPU8.subarray(dataStart, dataStart + size);
          return new Uint8Array(data);
        };
        // console.log('[EMU] Patched gameManager.getState() → save_state_info cwrap (old-core compat)');
      } catch (e) {
        console.warn('[EMU] Failed to patch getState():', e);
      }
    }

    if (typeof gm.getState === 'function') {
      w.EJS_saveState = async (): Promise<Uint8Array> => {
        const mgr = this.emulatorInstance?.gameManager
          || ((window as any).EJS_emulator || (window as any).EJS)?.gameManager
          || (window as any).EJS_GameManager
          || gm;
        const bytes = await Promise.resolve(mgr.getState());
        return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes as ArrayBufferLike);
      };
      // console.log('[EMU] Polyfilled EJS_saveState via gameManager.getState()');
    } else {
      console.warn('[EMU] No gameManager.getState() found; cannot polyfill EJS_saveState');
    }
  }

  private async loadSaveStateFromDB(romFileName: string, coreOverride?: Core): Promise<Blob | null> {
    // Offline convenience: prefer the save kept on this device (when one
    // exists); the server copy remains the backup.
    try {
      const local = await this.localRomService.getSaveState(romFileName);
      if (local && local.size > 0) return local;
    } catch { /* fall through to server */ }
    if (!this.parentRef?.user?.id) {
      console.log('User not logged in; skipping load state from DB');
      return null;
    }
    try {
      const response = await this.romService.getEmulatorJSSaveState(romFileName, this.parentRef.user.id, coreOverride ?? this.selectedSystemCore ?? undefined);
      if (response instanceof Blob && response.size > 0) {
        // Keep a local copy of the server save so next time it loads from
        // the device (and survives going offline). Best-effort.
        if (this.localRomStorageEnabled) {
          this.localRomService.saveSaveState(romFileName, response).catch(() => { });
        }
        return response;
      }
    } catch (err) {
      console.log('No existing save state found');
    }
    return null;
  }

  private async onSaveState(raw: any) {
    console.debug('[EMU DEBUG] onSaveState called', { raw });
    if (this._exiting) { console.debug('[EMU DEBUG] onSaveState: exiting, abort'); return; }
    const tmpStatus = this.status;
    this.status = 'Saving State. Please wait...';

    if (this._captureSaveResolve) {
      console.debug('[EMU DEBUG] onSaveState: _captureSaveResolve branch');
      try {
        const cap = await this.normalizeSavePayload(raw);
        console.debug('[EMU DEBUG] onSaveState: normalized payload for capture', { cap });
        this._captureSaveResolve(cap || null);
      } catch { try { this._captureSaveResolve(null); } catch { } }
      this._captureSaveResolve = undefined;
      return;
    }
    const now = Date.now();
    // If a save is already in progress, skip duplicate uploads
    if (this._saveInProgress) {
      console.debug('[EMU DEBUG] onSaveState: save already in progress, skipping');
      //console.log('[EMU] onSaveState: save already in progress; skipping');
      if (this._pendingSaveResolve) { try { this._pendingSaveResolve(true); } catch { } this._pendingSaveResolve = undefined; }
      return;
    }
    // Rate-limit saves to once per 10s
    if (!this._destroyed && now - this._lastSaveTime < 10000) {
      console.debug('[EMU DEBUG] onSaveState: recent save detected (<10s), skipping');
      //console.log('[EMU] onSaveState: recent save detected (<10s); skipping upload');
      if (this._pendingSaveResolve) { try { this._pendingSaveResolve(true); } catch { } this._pendingSaveResolve = undefined; }
      return;
    }
    const gameID = (window as any).EJS_gameIDKey || String((window as any).EJS_gameID ?? '');
    const gameName = (window as any).EJS_gameName
      || (this.romName ? this.fileService.getFileWithoutExtension(this.romName) : '');

    if (!this.parentRef?.user?.id || !this.romName) return;

    // 1) Try to normalize whatever the callback passed
    let u8: Uint8Array | null = await this.normalizeSavePayload(raw);
    console.debug('[EMU DEBUG] onSaveState: after normalizeSavePayload', { u8 });
    const core = (window as any).EJS_core || '';
    if (u8 && !this.isValidSaveState(u8, core)) {
      console.debug('[EMU DEBUG] onSaveState: save state invalid, not uploading', { u8, core });
      this.status = 'Save state invalid – not uploading';
      setTimeout(() => {
        this.status = tmpStatus;
        this.cdr.detectChanges();
      }, 4000);
      this.parentRef?.showNotification('Save state data appears invalid; upload skipped.');
      this.cdr.detectChanges();
      return;
    }
    // 2) If callback gave no bytes, try localStorage
    if (!u8 || u8.length === 0) {
      console.debug('[EMU DEBUG] onSaveState: trying localStorage fallback');
      u8 = this.tryReadSaveFromLocalStorage(gameID, gameName);
      console.debug('[EMU DEBUG] onSaveState: after tryReadSaveFromLocalStorage', { u8 });
    }

    // 3) If still nothing, try IndexedDB (localforage/known DBs)
    if (!u8 || u8.length === 0) {
      console.debug('[EMU DEBUG] onSaveState: trying IndexedDB fallback');
      u8 = await this.tryReadSaveFromIndexedDB(gameID, gameName);
      console.debug('[EMU DEBUG] onSaveState: after tryReadSaveFromIndexedDB', { u8 });
    }
    this.status = "State Captured. Uploading files to server. Please wait...";
    this.cdr.detectChanges();
    // 4) If still nothing, bail gracefully (avoid TypeError in romService)
    if (!u8 || u8.length === 0) {
      console.warn('[EMU DEBUG] Save callback had no bytes and no storage fallback found; skipping upload.');
      if (this._pendingSaveResolve) { try { this._pendingSaveResolve(false); } catch { } this._pendingSaveResolve = undefined; }
      this.status = tmpStatus;
      return;
    }

    this._saveInProgress = true;
    try {
      console.debug('[EMU DEBUG] onSaveState: calling uploadSaveBytes', { u8 });
      // capture as "in-flight" but route through uploadSaveBytes to dedupe
      await this.trackInFlight((async () => {
        const ok = await this.uploadSaveBytes(u8);
        console.debug('[EMU DEBUG] onSaveState: uploadSaveBytes result', { ok });
        if (ok) {
          if (this._pendingSaveResolve) { try { this._pendingSaveResolve(true); } catch { } this._pendingSaveResolve = undefined; }
          return true;
        } else {
          if (this._pendingSaveResolve) { try { this._pendingSaveResolve(false); } catch { } this._pendingSaveResolve = undefined; }
          return false;
        }
      })());
    } catch (err) {
      const mb = (u8.length / 1024 / 1024).toFixed(2);
      console.error(`Failed to save state (MB=${mb}):`, err);
      if (this._pendingSaveResolve) { try { this._pendingSaveResolve(false); } catch { } this._pendingSaveResolve = undefined; }
    } finally {
      this._saveInProgress = false;
      this.status = tmpStatus;
    }
  }

  private async postSaveCaptureAndUpload(): Promise<boolean> {
    console.debug('[EMU DEBUG] postSaveCaptureAndUpload called');
    try {
      const w = window as any;

      const gm = await this.waitForGameManager(5000);

      // Prefer EJS_saveState if present (native or polyfilled — it has
      // its own internal retry logic for the "not a function" error).
      if (typeof w.EJS_saveState === 'function') {
        console.debug('[EMU DEBUG] postSaveCaptureAndUpload: using EJS_saveState');
        const u8: Uint8Array = await w.EJS_saveState();
        if (u8 && u8.length > 0) {
          console.debug('[EMU DEBUG] postSaveCaptureAndUpload: got bytes from EJS_saveState', { u8 });
          await this.uploadSaveBytes(u8);
          return true;
        }
        return false;
      }

      // Fallback: try the GameManager directly (with catch for unready core)
      if (gm && typeof gm.getState === 'function') {
        console.debug('[EMU DEBUG] postSaveCaptureAndUpload: using gm.getState');
        try {
          const raw = await Promise.resolve(gm.getState());
          const u8 = raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBufferLike);
          if (u8 && u8.length > 0) {
            console.debug('[EMU DEBUG] postSaveCaptureAndUpload: got bytes from gm.getState', { u8 });
            await this.uploadSaveBytes(u8);
            return true;
          }
        } catch (innerErr: any) {
          console.warn('[EMU] postSaveCaptureAndUpload: getState() not ready:', innerErr?.message || innerErr);
        }
      }
    } catch (e) {
      console.warn('[EMU] postSaveCaptureAndUpload failed', e);
    }
    return false;
  }

  private normalizePs2Bytes(raw: any): Uint8Array | null {
    if (!raw) return null;
    try {
      let view: ArrayBufferView | null = null;
      if (ArrayBuffer.isView(raw)) {
        view = raw as ArrayBufferView;
      } else if (raw instanceof ArrayBuffer || Object.prototype.toString.call(raw) === '[object ArrayBuffer]') {
        view = new Uint8Array(raw);
      } else if (typeof raw.length === 'number') {
        const out = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) out[i] = raw[i];
        return out;
      }
      if (!view) return null;
      const copy = new Uint8Array(view.byteLength);
      copy.set(new Uint8Array(view.buffer as ArrayBuffer, view.byteOffset, view.byteLength));
      return copy;
    } catch {
      return null;
    }
  }

  private async savePs2StateToServer(): Promise<boolean> {
    const api = (this.ps2Iframe?.contentWindow as any)?.PCSX2WebControls;
    if (!api?.saveState) {
      this.parentRef?.showNotification('The PlayStation 2 emulator is not ready to save.');
      return false;
    }
    this.isSaveButtonLoading = true;
    this.cdr.detectChanges();
    try {
      this.status = 'Saving state…';
      this.cdr.detectChanges();
      const raw = await api.saveState();
      const u8 = this.normalizePs2Bytes(raw);
      if (!u8 || !u8.length) {
        this.parentRef?.showNotification('Could not capture the PlayStation 2 save state.');
        return false;
      }
      return await this.uploadSaveBytes(u8);
    } catch (e) {
      console.warn('[PS2] Save failed', e);
      this.parentRef?.showNotification('Error during save; please try again later.');
      return false;
    } finally {
      this.isSaveButtonLoading = false;
      this.cdr.detectChanges();
    }
  }

  private async onPs2StateSaved(raw: any): Promise<void> {
    const u8 = this.normalizePs2Bytes(raw);
    if (!u8 || !u8.length) return;
    this.status = 'Sending PS2 save state to server…';
    this.cdr.detectChanges();
    try {
      await this.uploadSaveBytes(u8);
    } catch (e) {
      console.warn('[PS2] Save upload failed', e);
    }
  }

  private async applyPs2SaveState(saveStateBlob: Blob | null): Promise<boolean> {
    if (!saveStateBlob) return false;
    const iframe = this.ps2Iframe;
    if (!iframe) return false;
    let u8: Uint8Array;
    try {
      u8 = new Uint8Array(await saveStateBlob.arrayBuffer());
    } catch {
      return false;
    }
    if (!u8.length) return false;

    const started = Date.now();
    while (Date.now() - started < 60000) {
      if (this.ps2Iframe !== iframe) return false;
      const status = this.ps2Library?.status?.() ?? {};
      const view = status.view || '';
      if (view === 'running') break;
      if (view === 'dead' || view === 'unsupported' || view === 'failed' || view === 'nobios') return false;
      await new Promise(r => setTimeout(r, 250));
    }
    if (this.ps2Iframe !== iframe) return false;
    const api = (iframe.contentWindow as any)?.PCSX2WebControls;
    if (!api?.loadState) return false;
    try {
      this.status = 'Restoring save state…';
      this.cdr.detectChanges();
      const ok = await api.loadState(u8);
      this.status = 'Running';
      this.cdr.detectChanges();
      if (!ok) {
        this.parentRef?.showNotification('Could not restore the PlayStation 2 save state; the game starts without it.');
      }
      return !!ok;
    } catch (e) {
      console.warn('[PS2] Could not apply save state', e);
      this.status = 'Running';
      this.cdr.detectChanges();
      return false;
    }
  }

  async callEjsSave(): Promise<boolean> {
    console.debug('[EMU DEBUG] callEjsSave called');
    if (this.isPs2Runtime) {
      return this.savePs2StateToServer();
    }
    this.tempHideEjsMenu(5000);
    this.isSaveButtonLoading = true;
    this.cdr.detectChanges();
    try {
      const w = window as any;

      // 1) Best path: bytes immediately via polyfilled EJS_saveState
      if (typeof w.EJS_saveState === 'function') {
        console.debug('[EMU DEBUG] callEjsSave: using EJS_saveState');
        const bytes: Uint8Array = await w.EJS_saveState();
        if (bytes && bytes.length > 0) {
          console.debug('[EMU DEBUG] callEjsSave: got bytes from EJS_saveState', { bytes });
          await this.uploadSaveBytes(bytes);
          return true;
        }
      }

      // 2) Fallbacks: trigger any save the build exposes…
      if (this._saveFn) {
        console.debug('[EMU DEBUG] callEjsSave: using _saveFn');
        await this._saveFn();
        const result = await this.postSaveCaptureAndUpload();
        console.debug('[EMU DEBUG] callEjsSave: postSaveCaptureAndUpload result', { result });
        return result;
      }

      if (this.emulatorInstance?.saveState) {
        console.debug('[EMU DEBUG] callEjsSave: using emulatorInstance.saveState');
        await this.emulatorInstance.saveState();
        const result = await this.postSaveCaptureAndUpload();
        console.debug('[EMU DEBUG] callEjsSave: postSaveCaptureAndUpload result', { result });
        return result;
      }

      const player = w.EJS_player;
      if (player) {
        console.debug('[EMU DEBUG] callEjsSave: using EJS_player.saveState');
        const el = typeof player === 'string' ? document.querySelector(player) : player;
        if (el && typeof (el as any).saveState === 'function') {
          await (el as any).saveState();
          const result = await this.postSaveCaptureAndUpload();
          console.debug('[EMU DEBUG] callEjsSave: postSaveCaptureAndUpload result', { result });
          return result;
        }
      }

      console.warn('[EMU DEBUG] No known save API found for EmulatorJS; save skipped');
      return false;
    } catch (e) {
      console.warn('callEjsSave failed', e);
      this.parentRef?.showNotification('Error during save; please try again later.');
      return false;
    } finally {
      this.isSaveButtonLoading = false;
      this.cdr.detectChanges();
    }
  }

  private calculateMD5(buffer: Uint8Array): string {
    // Simple MD5 implementation using built-in crypto functions
    // For the full implementation, we'll use a simpler approach
    let hash = 0;
    for (let i = 0; i < buffer.length; i++) {
      const char = buffer[i];
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32bit integer
    }
    return hash.toString(16);
  }

  private async uploadSaveBytes(u8: Uint8Array) {
    console.debug('[EMU DEBUG] uploadSaveBytes called', { u8 });
    const core = this.isPs2Runtime ? 'ps2' : ((window as any).EJS_core || '');
    if (!this.isValidSaveState(u8, core)) {
      console.debug('[EMU DEBUG] uploadSaveBytes: invalid save state', { u8, core });
      console.error('[EMU] Refusing to upload invalid save state');
      this.parentRef?.showNotification('Save state data appears invalid; upload skipped.');
      return false;
    }
    if (!u8?.length) {
      console.debug('[EMU DEBUG] uploadSaveBytes: no bytes to upload');
      console.warn('[EMU] uploadSaveBytes: no bytes to upload; skipping');
      this.setTmpStatus("No save data captured; upload skipped.");
      return false;
    }
    if (!this.parentRef?.user?.id) {
      console.debug('[EMU DEBUG] uploadSaveBytes: no user');
      console.warn('[EMU] uploadSaveBytes: no user; skipping upload');
      this.setTmpStatus("User not logged in; upload skipped.");
      this.openLoginPanel();
      return false;
    }
    if (!this.romName) {
      console.debug('[EMU DEBUG] uploadSaveBytes: no romName');
      console.warn('[EMU] uploadSaveBytes: no rom; skipping upload');
      this.setTmpStatus("ROM not identified; upload skipped.");
      return false;
    }

    // Mirror the save on this device FIRST (when opted in) — the local copy
    // must exist even if the server is unreachable or rejects the upload.
    // The server send below is best-effort on top of it. Every save path
    // (EJS_onSaveState, the Save button, autosave) funnels through here, so
    // this single spot covers them all.
    if (this.localRomStorageEnabled) {
      try {
        await this.localRomService.saveSaveState(this.romName, new Blob([u8 as BlobPart], { type: 'application/octet-stream' }));
      } catch (e) {
        console.warn('[EMU] Local save-state mirror failed', e);
      }
    }

    // Calculate MD5 of the save state
    const currentMd5 = this.calculateMD5(u8);
    
    // If we have a previous save for this ROM, compare MD5s
    const lastMd5 = this.lastSaveMd5.get(this.romName);
    if (lastMd5 && lastMd5 === currentMd5) {
      console.debug('[EMU DEBUG] uploadSaveBytes: save state unchanged, skipping upload');
      this.setTmpStatus("Save state unchanged, not uploading.");
      return true; // Treat as success but don't upload
    }

    this.status = 'Sending Data to Server.。。';
    if (this._inFlightSavePromise) {
      console.debug('[EMU DEBUG] uploadSaveBytes: _inFlightSavePromise already exists');
      try { return await this._inFlightSavePromise; } catch { return false; }
    }

    this._inFlightSavePromise = (async () => {
      this._saveInProgress = true;
      let ms = 0;
      let error = undefined;
      try {
        const res = await this.romService.saveEmulatorJSState(
          this.romName!,
          this.parentRef!.user!.id!,
          this.isPs2Runtime ? 'ps2' : (this.selectedSystemCore ?? undefined),
          u8,
          (loaded, total) => {
            this.displayRomUploadOrDownloadProgress(total, loaded, true);
            // Only drive the exit-prompt bar while that prompt is the one saving.
            if (this.saveProgressPct !== null) {
              // Cap at 99 there: 100 is reserved for "the server has it".
              this.saveProgressPct = total > 0
                ? Math.min(99, Math.round((loaded / total) * 100))
                : this.saveProgressPct;
              this.saveProgressLabel = total > 0
                ? `uploading ${(loaded / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB`
                : 'uploading…';
            }
            this.cdr.detectChanges();
          }
        );
        if (res.ok) {
          this._lastSaveTime = Date.now();
          this.lastGoodSaveSize.set(this.romName!, u8.length);
          // Store the MD5 of the successful save
          this.lastSaveMd5.set(this.romName!, currentMd5);
          ms = res.body?.ms;
          try { this.setupAutosave(); } catch { }
          return true;
        } else {
          console.error('[EMU] Save upload failed:', res.errorText);
          this.setTmpStatus("Server rejected save upload; please try again.");
          if (!this.isMenuPanelOpen) {
            this.parentRef?.showNotification('Server rejected save upload; please try again.');
          }
          return false;
        }
      } catch (err) {
        console.error('[EMU] Save upload exception:', err);
        error = err;
        this.setTmpStatus("Error uploading save; please try again.", "Running");
        if (!this.isMenuPanelOpen) {
          this.parentRef?.showNotification('Error uploading save; please try again later.');
        }
        return false;
      } finally {
        this._saveInProgress = false;
        this._inFlightSavePromise = undefined;

        if (this._deferExitNavigation) {
          // The exit prompt is showing this save's progress and navigates once it
          // has finished (see handleSaveConfirm).
        } else if (this.stopEmuSaving || this.isExitingAndReturningToEmulator) {
          this.fullReloadToEmulator();
        } else if (this.exitSaving) {
          this.navigateHome();
        } else if (!error) {
          this.setTmpStatus(`Save Complete! (took ${ms ? ms / 1000 + 's' : 'a moment'})`, "Running");
        }
      }
    })();

    return await this._inFlightSavePromise;
  }
    
  setTmpStatus(msg: string, resetString?: string) {
    const tmpStatus = this.status;
    this.status = msg;
    this.cdr.detectChanges();
    setTimeout(() => {
      this.status = resetString ?? tmpStatus;
      this.cdr.detectChanges();
    }, 4000);
  }

  /**
   * PSP and PlayStation save states run to tens of megabytes, so uploading them
   * on a timer makes the DB write the bottleneck for minutes at a time. For
   * these cores the state is only written when the player asks for it: from the
   * menu's Save button, or by accepting the prompt shown when leaving the game.
   */
  private isManualSaveOnlyCore(core: string): boolean {
    const c = (core || '').toLowerCase();
    return c === 'psp' || c.includes('ppsspp')
      || c === 'mednafen_psx' || c === 'mednafen_psx_hw'
      || c === 'pcsx_rearmed' || c === 'duckstation'
      || c === 'ps2' || c === 'pcsx2' || c === 'lrps2';
  }

  setupAutosave() {
    try { this.clearAutosave(); } catch { }
    if (this.manualSaveOnly) return; // PSP/PS1: save on request or on exit only
    if (!this.autosave || !this.romName || !this.parentRef?.user?.id) return;

    const core = (window as any).EJS_core || '';
    const bootDelayMs = (core === 'melonds') ? 10_000 : 0;
    this.autosaveInterval = setInterval(() => {
      try {
        if (this._saveInProgress) return;
        const needed = Math.max(this.autosaveIntervalTime, 180000) + bootDelayMs;
        if (this.gameLoadDate && Date.now() - this.gameLoadDate.getTime() < needed) return;
        this.callEjsSave();
      } catch { }
    }, this.autosaveIntervalTime);
  }

  clearAutosave() {
    if (this.autosaveInterval) { clearInterval(this.autosaveInterval); this.autosaveInterval = undefined; }
    if (this._pendingSaveTimer) { clearTimeout(this._pendingSaveTimer); this._pendingSaveTimer = undefined; }
  }

  getAllowedFileTypes(): string[] {
    const set = new Set<string>();

    // Base ROM list from FileService
    try {
      (this.fileService.romFileExtensions || []).forEach(e => set.add((e || '').toString().trim().toLowerCase()));

      // Add system-specific groups (use getters where available)
      (this.fileService.getSegaFileExtensions() || []).forEach(e => set.add((e || '').toString().trim().toLowerCase()));
      (this.fileService.getGenesisFileExtensions ? this.fileService.getGenesisFileExtensions() : []).forEach(e => set.add((e || '').toString().trim().toLowerCase()));
      (this.fileService.getPs1FileExtensions ? this.fileService.getPs1FileExtensions() : []).forEach(e => set.add((e || '').toString().trim().toLowerCase()));
      (this.fileService.getPs2FileExtensions ? this.fileService.getPs2FileExtensions() : []).forEach(e => set.add((e || '').toString().trim().toLowerCase()));
      (this.fileService.getPspFileExtensions ? this.fileService.getPspFileExtensions() : []).forEach(e => set.add((e || '').toString().trim().toLowerCase()));
      (this.fileService.getSaturnFileExtensions ? this.fileService.getSaturnFileExtensions() : []).forEach(e => set.add((e || '').toString().trim().toLowerCase()));
      (this.fileService.getNesFileExtensions ? this.fileService.getNesFileExtensions() : []).forEach(e => set.add((e || '').toString().trim().toLowerCase()));
      (this.fileService.getGbaFileExtensions ? this.fileService.getGbaFileExtensions() : []).forEach(e => set.add((e || '').toString().trim().toLowerCase()));
      (this.fileService.getNdsFileExtensions ? this.fileService.getNdsFileExtensions() : []).forEach(e => set.add((e || '').toString().trim().toLowerCase()));
      (this.fileService.getSnesFileExtensions ? this.fileService.getSnesFileExtensions() : []).forEach(e => set.add((e || '').toString().trim().toLowerCase()));
      (this.fileService.getN64FileExtensions ? this.fileService.getN64FileExtensions() : []).forEach(e => set.add((e || '').toString().trim().toLowerCase()));
      (this.fileService.getSegaMegadriveAndGenesisFileExtensions ? this.fileService.getSegaMegadriveAndGenesisFileExtensions() : []).forEach(e => set.add((e || '').toString().trim().toLowerCase()));
      (this.fileService.getRomFileExtensions ? this.fileService.getRomFileExtensions() : []).forEach(e => set.add((e || '').toString().trim().toLowerCase()));

      // Include a few common ambiguous/aux extensions that are useful for the emulator UI
      this.fileService.getAmbiguousRomExtensions().forEach(e => set.add(e));
    } catch (err) {
      console.error('Error building allowed file types list; falling back to hardcoded list', err);
      return [
        'gba', 'gbc', 'gb', 'nes', 'snes', 'sfc', 'n64', 'z64', 'v64', 'nds',
        'smd', 'gen', 'bin', '32x', 'gg', 'sms', 'md',
        'cue', 'iso', 'chd', 'pbp',
        'pce', 'ngp', 'ngc', 'ws', 'wsc', 'lnx',
        'col', 'a26', 'a78', 'jag',
        'adf', 'd64', 'exe', 'com', 'bat',
        'zip', '7z',
        'wad', 'ccd'
      ];
    }

    return Array.from(set.values());
  }

  getAllowedRomFileTypesString(): string {
    return this.getAllowedFileTypes().map(e => '.' + e.trim().toLowerCase()).join(',');
  }

  private getViewportHeightMinusHeader(pxHeader = 60): string {
    const vv = (window as any).visualViewport;
    const h = Math.round((vv?.height ?? window.innerHeight) - pxHeader);
    return `${h}px`;
  }


  /** Install wrappers so we can close audio & terminate workers on destroy. Idempotent. */
  private installRuntimeTrackers() {
    const w = window as any;

    // Track AudioContexts created by the emulator
    if (!w.__ejsTrackedAudio) {
      w.__ejsTrackedAudio = new Set<BaseAudioContext>();

      const AC = (w.AudioContext || w.webkitAudioContext);
      const OAC = w.OfflineAudioContext;

      if (AC && !w.__ejsPatchedAC) {
        const ACWrapped = function (...args: any[]) {
          const ctx = new (AC as any)(...args);
          try { w.__ejsTrackedAudio.add(ctx); } catch { /* ignore */ }
          return ctx;
        };
        ACWrapped.prototype = AC.prototype;
        w.AudioContext = ACWrapped;
        if (w.webkitAudioContext) w.webkitAudioContext = ACWrapped;
        w.__ejsPatchedAC = true;
      }

      if (OAC && !w.__ejsPatchedOAC) {
        const OACWrapped = function (...args: any[]) {
          const ctx = new (OAC as any)(...args);
          try { w.__ejsTrackedAudio.add(ctx); } catch { /* ignore */ }
          return ctx;
        };
        OACWrapped.prototype = OAC.prototype;
        w.OfflineAudioContext = OACWrapped;
        w.__ejsPatchedOAC = true;
      }
    }

    // Track Workers created by the emulator (main worker & pthreads)
    if (!w.__ejsTrackedWorkers) {
      w.__ejsTrackedWorkers = new Set<Worker | SharedWorker>();

      const OrigWorker = w.Worker;
      const OrigSharedWorker = w.SharedWorker;

      if (OrigWorker && !w.__ejsPatchedWorker) {
        w.Worker = function (...args: any[]) {
          const worker = new OrigWorker(...args);
          try { w.__ejsTrackedWorkers.add(worker); } catch { /* ignore */ }
          return worker;
        };
        w.Worker.prototype = OrigWorker.prototype;
        w.__ejsPatchedWorker = true;
      }

      if (OrigSharedWorker && !w.__ejsPatchedSharedWorker) {
        w.SharedWorker = function (...args: any[]) {
          const sworker = new OrigSharedWorker(...args);
          try { w.__ejsTrackedWorkers.add(sworker); } catch { /* ignore */ }
          return sworker;
        };
        w.SharedWorker.prototype = OrigSharedWorker.prototype;
        w.__ejsPatchedSharedWorker = true;
      }
    }
  }

  /** Resolves once EJS reports ready, or when the timeout elapses. */
  private async waitForEmulatorReady(maxMs = 30000): Promise<void> {
    const start = Date.now();
    while (!this._destroyed && !this._ejsReady && Date.now() - start < maxMs) {
      await new Promise(r => setTimeout(r, 100));
    }
  }

  /** Try to focus the emulator's interactive element (canvas/iframe/container). */
  private async waitForEmulatorAndFocus(maxAttempts = 8, delayMs = 200): Promise<boolean> {
    for (let i = 0; i < maxAttempts; i++) {
      if (this._destroyed) {
        return false;
      }
      await new Promise(r => setTimeout(r, delayMs));
      const gameEl = document.getElementById('game');
      if (!gameEl) {
        continue;
      }
      // Prefer canvas, then iframe, then any focusable child
      const canvas = gameEl.querySelector('canvas') as HTMLElement | null;
      const iframe = gameEl.querySelector('iframe') as HTMLElement | null;
      const focusTarget = canvas || iframe || gameEl;
      if (focusTarget) {
        try {
          focusTarget.setAttribute('tabindex', '0');
          (focusTarget as HTMLElement).focus();
          // small user gesture simulation to reduce lost-focus issues
          focusTarget.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
          focusTarget.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        } catch (e) {
          // ignore
        }
        return true;
      }
    }
    return false;
  }


  private setGameScreenHeight(): void {
    const gameEl = document.getElementById('game');
    if (!gameEl) return;
    gameEl.style.removeProperty('aspect-ratio');
    gameEl.style.height = this.getViewportHeightMinusHeader(60);
    gameEl.style.maxHeight = this.getViewportHeightMinusHeader(60);
    gameEl.style.width = '100%';
  }

  private lockGameHostHeight(): void {
    const game = document.getElementById('game');
    if (!game) return;

    const apply = () => {
      const h = this.getViewportHeightMinusHeader(60);
      game.style.setProperty('height', h, 'important');
      game.style.setProperty('min-height', h, 'important');
      game.style.setProperty('width', '100%', 'important');
      game.style.setProperty('max-width', '100vw', 'important');
      game.style.setProperty('margin', '0 auto', 'important');
    };

    apply();
  }

  private syncPs2Fullscreen(): void {
    const gameEl = document.getElementById('game');
    const fsEl = document.fullscreenElement || (document as any).webkitFullscreenElement || null;
    const on = this.isPs2Runtime && !!gameEl && fsEl === gameEl;
    try { (this.ps2Iframe?.contentWindow as any)?.PCSX2WebControls?.setFullscreen?.(on); } catch { }
    if (on) {
      try {
        this.ps2Iframe?.focus();
        this.ps2Library?.focusScreen?.();
      } catch { }
    }
  }

  async toggleFullScreen(): Promise<void> {
    const gameEl = document.getElementById('game');
    if (!gameEl) return;
    if (this.isPs2Runtime) {
      const fsEl = document.fullscreenElement || (document as any).webkitFullscreenElement || null;
      if (fsEl) {
        const exit = document.exitFullscreen || (document as any).webkitExitFullscreen;
        try { await exit?.call(document); } catch { }
      } else {
        this.closeMenuPanel();
        const req = (gameEl as any).requestFullscreen || (gameEl as any).webkitRequestFullscreen;
        try { await req?.call(gameEl); } catch { }
      }
      this.syncPs2Fullscreen();
      return;
    }

    const fsButton = (Array.from(document.querySelectorAll('.ejs_menu_button')) as HTMLButtonElement[])
      .find(btn => btn?.textContent?.includes('Enter Fullscreen'));

    if (fsButton) {
      fsButton.click();
    }
  }

  getRomName(): string {
    if (this.selectedROMFile) {
      return this.fileService.getFileWithoutExtension(this.selectedROMFile.givenFileName ?? this.selectedROMFile.fileName ?? '');
    }
    if (this.romName) {
      return this.fileService.getFileWithoutExtension(this.romName);
    }
    return 'Emulator';
  }

  /** Cover art for the boot label: inline thumbs first, then the raw IGDB cover. */
  private coverForFile(file?: FileEntry | null): string | null {
    const raw = file?.romInlineThumbs?.[0] ?? file?.romMetadata?.coverUrl;
    return raw ? this.toSameOriginAssetUrl(raw) : null;
  }

  /** Older rows stored absolute bughosted.com URLs, which the browser treats as
   *  cross-origin; the path alone reaches the same file same-origin. */
  private toSameOriginAssetUrl(value: string): string {
    if (!/^https?:\/\/(?:[^/]+\.)?bughosted\.com(?=[/?#]|$)/i.test(value)) return value;
    try {
      const parsed = new URL(value);
      return parsed.pathname + parsed.search + parsed.hash;
    } catch {
      return value;
    }
  }

  /** The ROM is on the device once romName is set; after that we are booting. */
  get bootPhase(): 'load' | 'boot' {
    return this.romName ? 'boot' : 'load';
  }


  async stopEmulator() {
    this.status = 'Stopping...';
    this.isExitingAndReturningToEmulator = true;
    this.cdr.detectChanges();

    await this.safeExit();
  }

  private async probeForSaveApi(maxMs = 3000): Promise<void> {
    const start = Date.now();

    const pickSave = (obj: any): boolean => {
      try {
        if (obj && typeof obj.saveState === 'function') {
          this._saveFn = async () => { try { await obj.saveState(); } catch { } };
          console.log('[EMU] save API bound from', obj);
          return true;
        }
      } catch { }
      return false;
    };

    const w = window as any;

    // Try immediately a few well-known spots
    if (pickSave(this.emulatorInstance)) return;
    if (pickSave(w.EJS_emulator)) return;
    if (pickSave(w.EJS)) return;
    if (pickSave(document.querySelector('#game') as any)) return;

    // Poll briefly—some builds attach the instance shortly after loader onload
    while (Date.now() - start < maxMs) {
      if (pickSave(this.emulatorInstance)) return;
      if (pickSave(w.EJS_emulator)) return;
      if (pickSave(w.EJS)) return;

      const player = typeof w.EJS_player === 'string'
        ? document.querySelector(w.EJS_player)
        : (w.EJS_player as any);
      if (pickSave(player)) return;

      await new Promise(r => setTimeout(r, 100));
    }
  }

  /** Try to locate the Quick Save button in the EJS toolbar. */
  private findQuickSaveButton(): HTMLButtonElement | null {
    try {
      const root = document.getElementById('game');
      if (!root) return null;
      let btn = root.querySelector<HTMLButtonElement>('[data-action="quickSave"]');
      if (btn) return btn;
      const candidates = Array.from(root.querySelectorAll<HTMLButtonElement>('button, [role="button"]'));
      for (const el of candidates) {
        const t = (el.getAttribute('title') || el.getAttribute('aria-label') || el.textContent || '').toLowerCase();
        if (t.includes('quick save') || t === 'save' || t.includes('save state')) return el as HTMLButtonElement;
      }
    } catch { }
    return null;
  }

  private tryBindSaveFromUI(): void {
    const btn = this.findQuickSaveButton();
    if (btn) {
      this._saveFn = async () => {
        if (document.body.contains(btn)) {
          btn.click();
        }
      };
    } else {
      console.warn('[EMU] Quick Save button not found; cannot bind UI-based save');
    }
  }

  private isArrayBuffer(v: any): v is ArrayBuffer {
    return v && typeof v === 'object' && typeof (v as ArrayBuffer).byteLength === 'number' && typeof (v as ArrayBuffer).slice === 'function';
  }
  private isTypedArray(v: any): v is Uint8Array {
    return v && typeof v === 'object' && typeof v.byteLength === 'number' && typeof v.BYTES_PER_ELEMENT === 'number';
  }
  private async blobToU8(b: Blob): Promise<Uint8Array> {
    const ab = await b.arrayBuffer();
    return new Uint8Array(ab);
  }
  private base64ToU8(b64: string): Uint8Array {
    const idx = b64.indexOf('base64,');
    const raw = idx >= 0 ? b64.slice(idx + 7) : b64;
    const bin = atob(raw);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  private async normalizeSavePayload(payload: any, depth = 0): Promise<Uint8Array | null> {
    try {
      if (!payload) return null;

      // Direct
      if (this.isTypedArray(payload)) return new Uint8Array(payload);
      if (this.isArrayBuffer(payload)) return new Uint8Array(payload);
      if (typeof Blob !== 'undefined' && payload instanceof Blob) return await this.blobToU8(payload);
      if (typeof payload === 'string' && payload.trim().length) return this.base64ToU8(payload);

      if (typeof payload === 'object' && depth < 3) {
        // Common fields
        const fields = ['buffer', 'data', 'state', 'result', 'save', 'value', 'bytes'];
        for (const f of fields) {
          if (payload[f] != null) {
            const sub = await this.normalizeSavePayload(payload[f], depth + 1);
            if (sub && sub.length) return sub;
          }
        }

        if (Array.isArray(payload.chunks) && payload.chunks.length) {
          const parts: Uint8Array[] = [];
          for (const c of payload.chunks) {
            const p = await this.normalizeSavePayload(c, depth + 1);
            if (p && p.length) parts.push(p);
          }
          if (parts.length) {
            const total = parts.reduce((n, u) => n + u.length, 0);
            const out = new Uint8Array(total);
            let off = 0;
            for (const u of parts) { out.set(u, off); off += u.length; }
            return out;
          }
        }

        if (typeof (payload as any).byteLength === 'number') {
          return new Uint8Array(payload as ArrayLike<number>);
        }
      }
    } catch { }
    return null;
  }

  private tryReadSaveFromLocalStorage(gameID: string, gameName: string): Uint8Array | null {
    try {
      const ls = window.localStorage;
      const keys = Object.keys(ls);
      const candidates = keys
        .filter(k => /ejs|state|save|quick/i.test(k) && (k.includes(gameID) || k.includes(gameName) || /quick/i.test(k)))
        .map(k => ({ k, v: ls.getItem(k) ?? '' }));

      for (const { k, v } of candidates) {
        if (!v) continue;
        if (/^data:.*;base64,/.test(v) || /^[A-Za-z0-9+/=\s]+$/.test(v)) {
          try {
            const u8 = this.base64ToU8(v);
            if (u8.length) {
              return u8;
            }
          } catch { }
        }
      }
      // JSON-wrapped
      for (const { k, v } of candidates) {
        if (!v) continue;
        try {
          const obj = JSON.parse(v);
          if (obj && Array.isArray(obj.data)) {
            const u8 = new Uint8Array(obj.data);
            if (u8.length) {
              //console.log('[EMU] localStorage savestate JSON(data[]) at', k, 'bytes=', u8.length);
              return u8;
            }
          }
          if (obj && typeof obj.buffer === 'string') {
            const u8 = this.base64ToU8(obj.buffer);
            if (u8.length) {
              //console.log('[EMU] localStorage savestate JSON(buffer b64) at', k, 'bytes=', u8.length); 
              return u8;
            }
          }
        } catch { }
      }
    } catch { }
    return null;
  }

  private async tryReadSaveFromLocalForage(gameID: string, gameName: string): Promise<Uint8Array | null> {
    try {
      const lf = (window as any).localforage;
      if (!lf || !lf.keys || !lf.getItem) return null;

      const keys: string[] = await lf.keys();
      const matches = keys.filter(k => /ejs|state|save|quick/i.test(k) && (k.includes(gameID) || k.includes(gameName) || /quick/i.test(k)));

      // Get candidates in parallel (limit to first ~50 for safety)
      const slice = matches.slice(-50);
      const vals = await Promise.all(slice.map(k => lf.getItem(k)));

      let best: Uint8Array | null = null;
      for (const v of vals) {
        let u8: Uint8Array | null = await this.normalizeSavePayload(v);
        if (!u8 || !u8.length) continue;
        if (!best || u8.length > best.length) best = u8; // pick largest
      }
      //if (best) console.log('[EMU] IDB (localforage) savestate bytes=', best.length);
      return best || null;
    } catch { return null; }
  }

  private async tryReadSaveFromIndexedDB(gameID: string, gameName: string): Promise<Uint8Array | null> {
    // First try localforage
    const lfHit = await this.tryReadSaveFromLocalForage(gameID, gameName);
    if (lfHit) return lfHit;

    const dbCandidates = ['localforage', 'EJS', 'emulatorjs', 'emulatorjs-cache', 'emulator', 'kv', 'storage'];
    const storeCandidates = ['keyvaluepairs', 'keyvalue', 'pairs', 'store', 'ejs', 'data', 'kv'];

    try {
      let best: Uint8Array | null = null;

      try {
        const list = (await (indexedDB as any).databases?.()) as { name?: string }[] | undefined;
        if (Array.isArray(list)) {
          for (const d of list) if (d?.name) dbCandidates.push(d.name);
        }
      } catch { }

      const seenDb = new Set<string>();
      for (const dbName of dbCandidates) {
        if (!dbName || seenDb.has(dbName)) continue;
        seenDb.add(dbName);

        const u8 = await this.scanOneIDB(dbName, storeCandidates, (key) =>
          /ejs|state|save|quick/i.test(key) && (key.includes(gameID) || key.includes(gameName) || /quick/i.test(key))
        );
        if (u8 && (!best || u8.length > best.length)) best = u8;
      }

      return best;
    } catch { return null; }
  }

  private async scanOneIDB(
    dbName: string,
    storeCandidates: string[],
    keyFilter: (k: string) => boolean
  ): Promise<Uint8Array | null> {
    const open = indexedDB.open(dbName);
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
      open.onupgradeneeded = () => {
        resolve(open.result);
      };
    });

    try {
      const stores = Array.from(db.objectStoreNames);
      const tryStores = stores.length ? stores : storeCandidates;

      let best: Uint8Array | null = null;

      for (const storeName of tryStores) {
        if (!storeName) continue;
        if (!db.objectStoreNames.contains(storeName)) {
          continue;
        }
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);

        const cursorReq = store.openCursor();
        const hits: Array<Uint8Array> = [];

        await new Promise<void>((resolve) => {
          cursorReq.onsuccess = async () => {
            const cursor = cursorReq.result;
            if (cursor) {
              const k = String(cursor.key);
              if (keyFilter(k)) {
                const val = cursor.value;
                try {
                  const u8 = await this.normalizeSavePayload(val);
                  if (u8 && u8.length) hits.push(u8);
                } catch { }
              }
              cursor.continue();
            } else {
              resolve();
            }
          };
          cursorReq.onerror = () => resolve();
        });

        for (const u8 of hits) {
          if (!best || u8.length > best.length) best = u8;
        }
      }

      db.close();
      return best;
    } catch {
      try { db.close(); } catch { }
      return null;
    }
  }

  private async waitForLoadApis(maxMs = 5000): Promise<{
    useEjs: ((u8: Uint8Array) => any) | null,
    useMgr: ((u8: Uint8Array) => any) | null
  }> {
    const start = Date.now();
    while (Date.now() - start < maxMs) {
      const w = window as any;
      const useEjs = (typeof w.EJS_loadState === 'function') ? (u8: Uint8Array) => w.EJS_loadState(u8) : null;
      const mgr = (this.emulatorInstance || w.EJS_emulator || w.EJS)?.gameManager;
      const useMgr = (mgr && typeof mgr.loadState === 'function') ? (u8: Uint8Array) => mgr.loadState(u8) : null;
      if (useEjs || useMgr) return { useEjs, useMgr };
      await new Promise(r => setTimeout(r, 100));
    }
    return { useEjs: null, useMgr: null };
  }

  private async applySaveStateIfAvailable(saveStateBlob: Blob | null): Promise<boolean> {
    if (!saveStateBlob) {
      console.log('[EMU] No save state blob provided; skipping save state application.');
      return false;
    }
    try {
      const u8 = new Uint8Array(await saveStateBlob.arrayBuffer());
      const core = (window as any).EJS_core || '';
      // Printed before the core ever sees the bytes: if the next report is "the
      // game froze after the logo", this line says which state did it.
      console.log(`[EMU] Restoring save state: ${u8.length} bytes for core "${core}"`);

      const isHeavy = this.heavyCores.has(core);
      if (!this._ejsReady) {
        const readyTimeout = isHeavy ? 120000 : 30000;
        const start = Date.now();
        while (!this._ejsReady && Date.now() - start < readyTimeout) {
          await new Promise(r => setTimeout(r, 200));
        }
        if (!this._ejsReady) {
          console.warn('[EMU] Timed out waiting for EJS_ready; cannot apply save state.');
          return false;
        }
      }

      if (isHeavy) {
        this.status = 'Waiting for core to initialize before restoring save…';
        this.cdr.detectChanges();

        const maxWaitMs = 60000;
        const start = Date.now();
        let coreReady = false;

        while (Date.now() - start < maxWaitMs && !this._destroyed) {
          try {
            const gm = await this.waitForGameManager(2000);
            if (gm?.functions?.supportsStates?.() === 1) {
              coreReady = true;
              break;
            }
          } catch { /* core not ready yet, keep polling */ }
          await new Promise(r => setTimeout(r, 1000));
        }

        if (!coreReady) {
          console.warn('[EMU] Core did not report state support within 60 s — trying load anyway…');
        } else {
          console.log(`[EMU] Core reports supportsStates=1 after ${Date.now() - start} ms`);
        }
        await new Promise(r => setTimeout(r, 2000));
      }

      const maxRetries = isHeavy ? 10 : 5;
      const retryDelayMs = 3000;

      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        if (this._destroyed) return false;

        try {
          const gm = await this.waitForGameManager(2000);
          if (gm && typeof gm.loadState === 'function') {
            gm.loadState(u8);
            this.status = 'Running';
            this.cdr.detectChanges();
            return true;
          }

          const w = window as any;
          if (typeof w.EJS_loadState === 'function') {
            await Promise.resolve(w.EJS_loadState(u8));
            this.status = 'Running';
            this.cdr.detectChanges();
            return true;
          }

          console.warn('[EMU] No load API available; could not apply save state.');
          this.status = 'Running';
          this.cdr.detectChanges();
          return false;
        } catch (e) {
          console.warn(`[EMU] loadState attempt ${attempt}/${maxRetries} failed:`, e);
          if (attempt < maxRetries) {
            this.status = `Save restore failed, retrying… (${attempt}/${maxRetries})`;
            this.cdr.detectChanges();
            await new Promise(r => setTimeout(r, retryDelayMs));
          }
        }
      }

      console.warn('[EMU] All loadState attempts exhausted; save state not loaded.');
      this.parentRef?.showNotification('Could not restore save state; starting game without it.');
      this.status = 'Running';
      this.cdr.detectChanges();
      return false;
    } catch (e) {
      console.warn('[EMU] applySaveStateIfAvailable failed', e);
      this.parentRef?.showNotification('Error applying save state; starting game without it.');
      return false;
    }
  }

  private trackInFlight<T>(p: Promise<T>): Promise<T> {
    const wrapped = p.finally(() => {
      if (this._inFlightSavePromise === wrapped as any) {
        this._inFlightSavePromise = undefined;
      }
    });
    // also expose a boolean-ish promise for the barrier
    this._inFlightSavePromise = wrapped.then(() => true, () => false);
    return wrapped;
  }

  // ---------------- IndexedDB pending-save helpers ----------------
  private async openPendingDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('bughosted_pending_saves', 1);
      req.onupgradeneeded = () => {
        try { (req.result as IDBDatabase).createObjectStore('pendingSaves', { keyPath: 'id', autoIncrement: true }); } catch { }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  private async getAllPendingSaves(): Promise<Array<any>> {
    try {
      const db = await this.openPendingDb();
      const tx = db.transaction('pendingSaves', 'readonly');
      const store = tx.objectStore('pendingSaves');
      const req = store.getAll();
      return await new Promise((resolve) => {
        req.onsuccess = () => { resolve(req.result || []); db.close(); };
        req.onerror = () => { resolve([]); db.close(); };
      });
    } catch { return []; }
  }

  private async removePendingSave(id: number): Promise<void> {
    try {
      const db = await this.openPendingDb();
      const tx = db.transaction('pendingSaves', 'readwrite');
      tx.objectStore('pendingSaves').delete(id);
      await new Promise<void>((res) => { tx.oncomplete = () => { db.close(); res(); }; tx.onerror = () => { db.close(); res(); }; });
    } catch { }
  }

  private async uploadPendingSavesOnStartup(): Promise<void> {
    try {
      const pending = await this.getAllPendingSaves();
      if (!pending?.length) return;
      for (const rec of pending) {
        try {
          const arr = new Uint8Array(await (rec.data as Blob).arrayBuffer());
          const res = await this.romService.saveEmulatorJSState(rec.romName, rec.userId, this.selectedSystemCore ?? undefined, arr);
          if (res.ok) {
            await this.removePendingSave(rec.id); // <-- remove after success
          } else {
            console.warn('[EMU] failed to upload pending save:', res.errorText);
          }
        } catch (e) { console.warn('[EMU] uploadPendingSavesOnStartup error', e); }
      }
    } catch (e) { console.warn('[EMU] uploadPendingSavesOnStartup failed', e); }
  }

  /** Create or reuse a tiny stylesheet inside the vpad root. */
   private ensureVpadStyleSheet(root: HTMLElement): HTMLStyleElement {
     let style = root.querySelector('style[data-vpad-overrides="min"]') as HTMLStyleElement | null;
     if (style) return style;

     style = document.createElement('style');
     style.setAttribute('data-vpad-overrides', 'min');

     // 🔧 Tweak these two knobs if you want slightly bigger/smaller pills later:
     const PILL_W = this.system === 'genesis' ? 76 : 112; // px
     const PILL_H = 76; // px
     const FONT = 30; // px

     const SEGA = 72; // px (Genesis round buttons: A/B/C/X/Y/Z)
     const SEGA_FONT = 20;

     const translateXA = this.system != 'genesis' ? -24 : 34;
     const translateXB = this.system != 'genesis' ? -36 : -6;

     const translateYA = this.system != 'genesis' ? 6 : 34;
     const translateYB = this.system != 'genesis' ? 20 : 0;

     // Mobile-specific adjustment for Sega A button
     const mobileSegaAOffsetX = -5; // pixels left
     const mobileSegaAOffsetY = -5; // pixels up

     // N64 only: shift the whole right control cluster. The injected
     // stylesheet lives inside this system's vpad root, so this rule can
     // never affect any other system's on-screen controls. When the
     // left-handed mirror is on, the clusters swap sides — neutralize the
     // right-edge poke on the mirrored movement cluster so it sits cleanly
     // at the right edge instead of poking off-screen.
     const n64RightRule = this.system === 'n64'
       ? `
     /* N64: shift the right control cluster */
     .ejs_virtualGamepad_right {
       right: -40px !important;
     }
     /* N64 + left-handed: undo the right-edge poke on the mirrored cluster */
     .max-left-handed .ejs_virtualGamepad_right {
       right: 10px !important;
     }`
       : '';

     // GBA/GB/GBC only: hardware-accurate A/B buttons — red A, purple B.
     // The rule lives in this system's vpad stylesheet, so no other
     // system's on-screen controls are affected.
     const gbABRule = (this.system === 'gba' || this.system === 'gb' || this.system === 'gbc')
       ? `
     .max-pill.is-a {
       background-color: #c3564a !important;
       border-color: #8f362c !important;
       color: #fff !important;
       box-shadow: inset 0 -3px 6px rgba(0, 0, 0, 0.35), inset 0 2px 3px rgba(255, 255, 255, 0.25);
     }
     .max-pill.is-a.ejs_virtualGamepad_button_down {
       background-color: #a6443a !important;
     }
     .max-pill.is-b {
       background-color: #8a4da3 !important;
       border-color: #5a3370 !important;
       color: #fff !important;
       box-shadow: inset 0 -3px 6px rgba(0, 0, 0, 0.35), inset 0 2px 3px rgba(255, 255, 255, 0.25);
     }
     .max-pill.is-b.ejs_virtualGamepad_button_down {
       background-color: #733f8a !important;
     }`
       : '';

     style.textContent = ` 
     ${n64RightRule}
     ${gbABRule}
     .ejs_netplay_header input {
     border: var(--main-border) !important;
   }
     .ejs_cheat_heading {
     color: var(--main-font-color) !important;
   }
     .ejs_cheat_parent {
     background-color: var(--component-background-color) !important;
     color: var(--main-font-color) !important;
   }
     .ejs_button,
     .ejs_button_button,
     .ejs_control_set_button {
     background-color: var(--component-background-color) !important;
     color: var(--main-font-color) !important;
   }

     .ejs_cheat_heading {
     color: var(--main-font-color) !important;
   }

     .ejs_cheat_parent {
     background-color: var(--component-background-color) !important;
     color: var(--main-font-color) !important;
   }

     .ejs_button_button {
     border: var(--main-border) !important;
   }
     .max-dpad { 
     transform: scale(1.30) !important; 
     transform-origin: center left !important; 
   }

     /* Big pill A/B — single source of truth for size + text */
     .max-pill {
     width: ${PILL_W}px !important;
     height: ${PILL_H}px !important;
     line-height: ${PILL_H}px !important;
     border-radius: ${PILL_H /2}px !important; 
     font-size: ${FONT}px !important;
     font-weight:700 !important;
     display: inline-flex !important;
     align-items: center !important;
     justify-content: center !important;
   }

     /* Separate nudges so they sit nicely; adjust if you want more spacing */
     .max-pill.is-a { transform: translate(${translateXA}px, ${translateYA}px) !important; } /* A: left & a hair up */
     .max-pill.is-b { transform: translate(${translateXB}px, ${translateYB}px) !important; } /* B: more left & a bit down */

     .max-sega {
     width: ${SEGA}px !important;
     height: ${SEGA}px !important;
     line-height: ${SEGA}px !important;
     border-radius:50% !important;
     font-size: ${SEGA_FONT}px !important;
     font-weight:700 !important;
     display: inline-flex !important;
     align-items: center !important;
     justify-content: center !important;
   }

     /* Speed buttons: small rectangles */
     .max-rect {
     width: auto !important;
     height: auto !important;
     min-width:42px !important;
     min-height:20px !important;
     padding:3px8px !important;
     border-radius:8px !important;
     font-size:10px !important;
     line-height:1.1 !important;
   }

     /* Start/Select: drop slightly */
     .max-nudge-down { transform: translateY(35px) !important; }

     /* If wrapper gets the class, keep first child consistent across skins */
     .max-pill > *, .max-rect > * { all: inherit; }

     /* (Optional) Very narrow screens: make pills a touch smaller, keep nudges balanced */
     @media (max-width:380px) {
     .max-pill {
     width: ${PILL_W -8}px !important;
     height: ${PILL_H -6}px !important;
     line-height: ${PILL_H -6}px !important;
     border-radius: ${(PILL_H -6) /2}px !important;
     font-size: ${FONT -2}px !important;
   }
     .max-pill.is-a { transform: translate(-30px,6px) !important; }
     .max-pill.is-b { transform: translate(-30px,18px) !important; }
   }

     /* Mobile-specific adjustment for Sega A button */
     .max-sega.is-a {
     transform: translate(${mobileSegaAOffsetX}px, ${mobileSegaAOffsetY}px) !important;
   }
     `;
     root.appendChild(style);
     return style;
   }

  /** Find inner clickable node for a wrapper (works across common skins). */
  private findClickableInside(host: Element | null): HTMLElement | null {
    if (!host) return null;
    const inner =
      host.querySelector('.ejs_button, .ejs-button, button, [role="button"]') as HTMLElement | null
      || (host.firstElementChild as HTMLElement | null);
    return (inner as HTMLElement) || (host as HTMLElement);
  }

  /** Fallback search by visible label (A/B/Fast/Slow/Start/Select). */
  private findByLabel(root: HTMLElement, labels: string[]): HTMLElement | null {
    const want = new Set(labels.map(s => s.trim().toUpperCase()));
    const nodes = root.querySelectorAll('.ejs_button, .ejs-button, button, [role="button"], [class*="button"]');
    for (const n of Array.from(nodes)) {
      const el = n as HTMLElement;
      const txt = (el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '')
        .trim().toUpperCase();
      if (txt && want.has(txt)) return el;
    }
    return null;
  }

  /** Minimal: tag D-pad, A/B (non-Sega), or Sega circles; plus Fast/Slow and Start/Select. */
  private scanAndTagVpadControls(): void {
    const root = document.querySelector('.ejs_virtualGamepad_parent, .ejs-virtualGamepad-parent') as HTMLElement | null;
    if (!root) return;

    // ensure our minimal stylesheet is present in the vpad root
    this.ensureVpadStyleSheet(root);

    // Apply (or re-apply) the left-handed mirror — runs every time the vpad
    // (re)appears, so mid-game toggles and reloads both land correctly.
    this.applyLeftHandedVpad();

    // D-pad (all systems)
    const dpad = root.querySelector('.ejs_dpad, .ejs-dpad, [class*="dpad"]') as HTMLElement | null;
    if (dpad) dpad.classList.add('max-dpad');

    // ---------- Sega detection ----------
    const hasGenesis = !!(
      document.getElementById('genA') || document.getElementById('genB') || document.getElementById('genC') ||
      document.getElementById('genX') || document.getElementById('genY') || document.getElementById('genZ')
    );

    if (hasGenesis) {
      // Tag Sega circles and STOP (do not add A/B pills)
      const ids = ['genA', 'genB', 'genC', 'genX', 'genY', 'genZ'];
      for (const id of ids) {
        const host = document.getElementById(id);
        const clickable =
          this.findClickableInside(host) ||
          (id.startsWith('gen') ? this.findByLabel(root, [id.slice(3).toUpperCase()]) : null);

        if (clickable) {
          clickable.classList.remove('max-pill', 'is-a', 'is-b'); // just in case
          clickable.classList.add('max-sega');
        }
      }

      // Speed Fast / Slow
      const fast = this.findClickableInside(document.getElementById('speed_fast')) || this.findByLabel(root, ['FAST']);
      const slow = this.findClickableInside(document.getElementById('speed_slow')) || this.findByLabel(root, ['SLOW']);
      if (fast) fast.classList.add('max-rect');
      if (slow) slow.classList.add('max-rect');

      // Start / Select
      const start = this.findClickableInside(document.getElementById('start')) || this.findByLabel(root, ['START']);
      const select = this.findClickableInside(document.getElementById('select')) || this.findByLabel(root, ['SELECT']);
      if (start) start.classList.add('max-nudge-down');
      if (select) select.classList.add('max-nudge-down');

      return; // <-- IMPORTANT: do not fall through to pill logic
    }

    // ---------- Non-Sega A/B pill logic ----------
    const a = this.findClickableInside(document.getElementById('btnA')) || this.findByLabel(root, ['A']);
    const b = this.findClickableInside(document.getElementById('btnB')) || this.findByLabel(root, ['B']);
    const c = this.findClickableInside(document.getElementById('btnC')) || this.findByLabel(root, ['C']);
    if (a) { a.classList.add('max-pill', 'is-a'); }
    if (b) { b.classList.add('max-pill', 'is-b'); }
    if (c) { c.classList.add('max-pill', 'is-c'); }

    // Speed Fast / Slow
    const fast = this.findClickableInside(document.getElementById('speed_fast')) || this.findByLabel(root, ['FAST']);
    const slow = this.findClickableInside(document.getElementById('speed_slow')) || this.findByLabel(root, ['SLOW']);
    if (fast) fast.classList.add('max-rect');
    if (slow) slow.classList.add('max-rect');

    // Start / Select
    const start = this.findClickableInside(document.getElementById('start')) || this.findByLabel(root, ['START']);
    const select = this.findClickableInside(document.getElementById('select')) || this.findByLabel(root, ['SELECT']);
    if (start) start.classList.add('max-nudge-down');
    if (select) select.classList.add('max-nudge-down');
  }

  leftMovementArea(useJoystick: boolean): VPadItem {
    return useJoystick
      ? {
        type: 'zone',
        location: 'left',
        left: '8%',
        top: '50%',
        joystickInput: true,
        color: 'blue',
        inputValues: [19, 18, 17, 16],
      }
      : {
        type: 'dpad',
        location: 'left',
        left: '8%',
        joystickInput: false,
        inputValues: [4, 5, 6, 7],
      };
  }


  twoButtonRight(stackedA = false): VPadItem[] {
    // Make B a bit left/below; A a bit right/above (classic layout)
    const B: VPadItem = { type: 'button', id: 'btnB', text: 'B', location: 'right', left: 20, top: 75, input_value: 0, bold: true };
    // GBA/GB/GBC stack A directly above B (left: 20, top: 0); all other
    // two-button systems keep the classic offset layout.
    const A: VPadItem = stackedA
      ? { type: 'button', id: 'btnA', text: 'A', location: 'right', left: 20, top: 0, input_value: 8, bold: true }
      : { type: 'button', id: 'btnA', text: 'A', location: 'right', left: 40, top: 10, input_value: 8, bold: true };
    return [B, A];
  }
  genesisThreeRight(): VPadItem[] {
    return [
    { type: 'button', id: 'genC', text: 'C', location: 'right', left: 70, top: 5, input_value: 8, bold: true },
    { type: 'button', id: 'genB', text: 'B', location: 'right', left: 0, top: 35, input_value: 0, bold: true },
    { type: 'button', id: 'genA', text: 'A', location: 'right', left: -110, top: 80, input_value: 1, bold: true },
    ];
  }
  genesisSixRight(): VPadItem[] {
    return [
      // Lower row A/B/C
      { type: 'button', id: 'genC', text: 'C', location: 'right', left: 70, top: 5, input_value: 8, bold: true },
      { type: 'button', id: 'genB', text: 'B', location: 'right', left: 0, top: 35, input_value: 0, bold: true },
      { type: 'button', id: 'genA', text: 'A', location: 'right', left: -110, top: 55, input_value: 1, bold: true },
      // Upper row X/Y/Z (match your build’s scheme)
      { type: 'button', id: 'genX', text: 'X', location: 'right', left: -60, top: -10, input_value: 10, bold: true },
      { type: 'button', id: 'genY', text: 'Y', location: 'right', left: 0, top: -30, input_value: 9, bold: true },
      { type: 'button', id: 'genZ', text: 'Z', location: 'right', left: 60, top: -50, input_value: 11, bold: true },
    ];
  }

  startSelectRow(): VPadItem[] {
    return [
      { type: 'button', id: 'start', text: 'Start', location: 'center', left: 60, top: 0, fontSize: 15, block: true, input_value: 3 },
      { type: 'button', id: 'select', text: 'Select', location: 'center', left: -5, top: 0, fontSize: 15, block: true, input_value: 2 },
    ];
  }

  n64Layout(): VPadItem[] {
    return [
      // D-Pad as individual buttons at top left
      { type: 'button', id: 'n64Du', text: '↑', location: 'left', left: 100, top: -50, input_value: 4, bold: true, fontSize: 12 },
      { type: 'button', id: 'n64Dd', text: '↓', location: 'left', left: 100, top: 45, input_value: 5, bold: true, fontSize: 12 },
      { type: 'button', id: 'n64Dl', text: '←', location: 'left', left: 55, top: 0, input_value: 6, bold: true, fontSize: 12 },
      { type: 'button', id: 'n64Dr', text: '→', location: 'left', left: 140, top: 9, input_value: 7, bold: true, fontSize: 12 },
      // Analog stick below D-Pad (zone = virtual joystick). Centered on the
      // D-pad's column (the left cluster is 125px wide; the D-pad buttons
      // center at x≈122) and lifted slightly so the 100px stick circle
      // doesn't sit flush against the screen bottom.
      // inputValues must stay in EmulatorJS zone order [xRight, xLeft, yUp,
      // yDown] = [16, 17, 18, 19] — a reversed array crosses the axes (stick
      // right fires STICK UP, etc.).
      { type: 'zone', location: 'left', left: '98%', top: '97%', joystickInput: true, color: 'grey', inputValues: [16, 17, 18, 19] },
      // L shoulder at bottom-left
      { type: 'button', id: 'n64L', text: 'L', location: 'left', left: 0, top: -60, input_value: 10, bold: true, block: true },
      // C buttons diamond at top right
      { type: 'button', id: 'n64Cu', text: 'C↑', location: 'right', left: -70, top: -50, input_value: 12, bold: true, fontSize: 13 },
      { type: 'button', id: 'n64Cl', text: 'C←', location: 'right', left: -100, top: 0, input_value: 14, bold: true, fontSize: 13 },
      { type: 'button', id: 'n64Cr', text: 'C→', location: 'right', left: -40, top: 0, input_value: 15, bold: true, fontSize: 13 },
      { type: 'button', id: 'n64Cd', text: 'C↓', location: 'right', left: -70, top: 46, input_value: 13, bold: true, fontSize: 13 },
      // A, B, Z below C buttons
      { type: 'button', id: 'n64A', text: 'A', location: 'right', left: -5, top: 65, input_value: 0, bold: true, fontSize: 16 },
      { type: 'button', id: 'n64B', text: 'B', location: 'right', left: -85, top: 115, input_value: 1, bold: true, fontSize: 16 },
      { type: 'button', id: 'n64Z', text: 'Z', location: 'right', left: 19, top: 165, input_value: 2, bold: true, fontSize: 16 },
      // R shoulder at bottom-right
      { type: 'button', id: 'n64R', text: 'R', location: 'right', right: 0, top: -50, input_value: 11, bold: true, block: true },
      // Start at bottom center
      { type: 'button', id: 'n64Start', text: 'Start', location: 'center', left: 0, top: 93, fontSize: 14, block: true, input_value: 3 },
    ];
  }

  shouldersTop(hasLR2 = false): VPadItem[] {
    const items: VPadItem[] = [
      { type: 'button', id: 'btnL', text: 'L', location: 'top', left: 10, top: 0, input_value: 10, bold: true, block: true },
      { type: 'button', id: 'btnR', text: 'R', location: 'top', right: 10, top: 0, input_value: 11, bold: true, block: true },
    ];
    if (hasLR2) {
      items.push(
        { type: 'button', id: 'btnL2', text: 'L2', location: 'top', left: 90, top: 0, input_value: 12, bold: true, block: true },
        { type: 'button', id: 'btnR2', text: 'R2', location: 'top', right: 90, top: 0, input_value: 13, bold: true, block: true },
      );
    }
    return items;
  }

  diamondRight(forPS = false): VPadItem[] {
    // Accept a playstation flag to use PS symbols
    return forPS ? [
      // PlayStation: △ (triangle), ○ (circle), × (cross), □ (square)
      { type: 'button', id: 'btnTriangle', text: '△', location: 'right', left: -15, top: -20, input_value: 9, bold: true },
      { type: 'button', id: 'btnCircle', text: '○', location: 'right', left: 50, top: 20, input_value: 1, bold: true },
      { type: 'button', id: 'btnCross', text: '×', location: 'right', left: 10, top: 80, input_value: 0, bold: true },
      { type: 'button', id: 'btnSquare', text: '□', location: 'right', left: -50, top: 30, input_value: 8, bold: true },
    ] : [
      // Default: SNES/GBA style
      { type: 'button', id: 'btnX', text: 'X', location: 'right', left: -50, top: 30, input_value: 9, bold: true },
      { type: 'button', id: 'btnY', text: 'Y', location: 'right', left: -20, top: -20, input_value: 1, bold: true },
      { type: 'button', id: 'btnB', text: 'B', location: 'right', left: 10, top: 80, input_value: 0, bold: true },
      { type: 'button', id: 'btnA', text: 'A', location: 'right', left: 50, top: 20, input_value: 8, bold: true },
    ];
  }

  systemFromCore(core: string): System {
    const c = core.toLowerCase();
    if (c.includes('snes')) return 'snes';
    if (c.includes('mgba') || c.includes('gba')) return 'gba';
    if (c.includes('gambatte') || c.includes('gbc') || c === 'gb') return 'gbc';
    if (c.includes('fceumm') || c.includes('nestopia') || c === 'nes') return 'nes';
    if (c.includes('genesis') || c.includes('picodrive') || c.includes('megadrive')) return 'genesis';
    if (c.includes('smsplus')) return 'sega_master_system';
    if (c.includes('melonds') || c.includes('desmume') || c.includes('nds') || c.includes('3ds')) return 'nds';
    if (c === 'psp' || c.includes('ppsspp')) return 'psp';
    if (c.includes('mupen64') || c.includes('parallel_n64')) return 'n64';
    if (c.includes('yabause')) return 'saturn';
    if (c.includes('flycast') || c.includes('naomi')) return 'dreamcast';
    if (c.includes('ps2') || c.includes('pcsx2') || c.includes('lrps2')) return 'ps2';
    if (c.includes('pcsx')) return 'ps1';
    if (c.includes('dolphin')) return 'gamecube';
    if (c.includes('mame') || c.includes('fbplus')) return 'arcade';
    if (c.includes('cps') || c.includes('neogeo')) return 'arcade';
    if (c.includes('dosbox')) return 'dos';
    if (c.includes('wiiu') || c.includes('citra')) return 'wiiu';
    if (c.includes('xbox') || c.includes('xenia')) return 'xbox';
    if (c.includes('nesbox')) return 'nes';
    if (c.includes('arcade')) return 'arcade';
    if (c.includes('atari')) return 'atari';
    if (c.includes('coleco')) return 'coleco';
    if (c.includes('c64') || c.includes('commodore')) return 'c64';
    return 'nes';
  }
  
  shouldShowMenuContent(): boolean {
    return !this.isFaqOpen && !this.showGamepadDetails && !this.ps2RemapOpen;
  }

  private openPs2Remap(): void {
    if (!this.isPs2Runtime) return;
    this.isFaqOpen = false;
    this.ps2RemapOpen = true;
    this.isMenuPanelOpen = true;
    this.parentRef?.showOverlay();
    this.cdr.detectChanges();
    setTimeout(() => this.mountPs2Remap(), 0);
  }

  private mountPs2Remap(): void {
    const hostEl = this.ps2RemapHost?.nativeElement;
    const controls = (this.ps2Iframe?.contentWindow as any)?.PCSX2WebControls;
    if (!hostEl || !controls) return;
    if (!this.ps2RemapRoot) {
      this.ps2RemapRoot = hostEl.shadowRoot || hostEl.attachShadow({ mode: 'open' });
      const scope = document.createElement('div');
      scope.className = 'ps2-remap-scope';
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = new URL('/assets/emulatorjs/data/ps2/style.css', window.location.href).href;
      const barLink = document.createElement('link');
      barLink.rel = 'stylesheet';
      barLink.href = new URL('/assets/emulatorjs/data/ps2/library/console-bar.css', window.location.href).href;
      const style = document.createElement('style');
      style.textContent = `
        .ps2-remap-scope {
          box-sizing: border-box;
          width: 100%;
          max-width: 100%;
          max-height: none;
          overflow: visible;
          padding: 0;
          border: 0;
          border-radius: 0;
          background: transparent;
          color: #ece8e1;
          font-family: "Archivo", ui-sans-serif, sans-serif;
          font-size: 14px;
          line-height: 20px;
          color-scheme: dark;
          --house: #121110;
          --house-down: #000000;
          --slate: #1c1b19;
          --raise: #262421;
          --line: #2e2c29;
          --line-2: #726d65;
          --ink: #ece8e1;
          --ink-2: #aba59c;
          --ink-3: #968f86;
          --amber: #f2b544;
          --amber-hover: #f7c566;
          --amber-pressed: #e0a537;
          --amber-ink: #1a1306;
          --coral: #ee7b62;
          --sand: #d9c08a;
          --band: rgb(0 0 0 / 0.86);
          --sans: "Archivo", ui-sans-serif, sans-serif;
          --mono: "Chivo Mono", ui-monospace, monospace;
          --gutter: 24px;
          --col-w: 100%;
          --screen-w: 100%;
          --hit: 36px;
          --ease-out: cubic-bezier(0.2, 0, 0, 1);
          --ease-in: cubic-bezier(0.4, 0, 1, 1);
          --d-line: 160ms;
          --d-drawer-in: 200ms;
          --d-drawer-out: 120ms;
          --d-sub-in: 140ms;
          --d-sub-out: 320ms;
          --d-cap: 120ms;
        }
        .ps2-remap-scope .drawer {
          width: 100%;
          max-width: 100%;
          border: 0;
          padding: 0;
          animation: none;
        }
        .ps2-remap-scope .drawer-foot { display: none; }
        .ps2-remap-scope .tabs {
          margin: 0 0 12px;
          gap: 6px;
        }
        .ps2-remap-scope .tab {
          min-height: 34px;
          padding: 0 12px;
          font-size: 13px;
        }
        .ps2-remap-scope .port-pick {
          margin: 0 0 10px;
          padding: 8px 10px;
          gap: 6px 10px;
          border: 1px solid var(--line);
          border-radius: 4px;
          background: var(--house);
        }
        .ps2-remap-scope .port-pick > .lbl {
          width: 100%;
          font-size: 11px;
          color: var(--ink-2);
        }
        .ps2-remap-scope .port-pick-list { gap: 6px 8px; }
        .ps2-remap-scope .port-opt {
          min-height: 30px;
          padding: 0 10px;
          font-size: 12px;
        }
        .ps2-remap-scope .port-pick-hint {
          font-size: 12px;
          line-height: 16px;
          color: var(--ink-3);
        }
        .ps2-remap-scope .players {
          margin: 0 0 12px;
          padding: 0 0 10px;
          gap: 0 14px;
          border-bottom: 1px solid var(--line);
        }
        .ps2-remap-scope .players legend {
          padding-right: 10px;
          font-size: 11px;
          color: var(--ink-2);
        }
        .ps2-remap-scope .check {
          min-height: 30px;
          font-size: 12px;
        }
        .ps2-remap-scope .pad {
          gap: 14px 20px;
        }
        .ps2-remap-scope .sticks {
          gap: 10px 18px;
          margin-top: 14px;
          padding-top: 12px;
          border-top: 1px solid var(--line);
        }
        .ps2-remap-scope .stick-side { gap: 14px; }
        .ps2-remap-scope .notes {
          color: var(--ink-2);
          font-size: 12px;
          line-height: 17px;
        }
        .ps2-remap-scope .gp {
          padding: 10px 0;
        }
        .ps2-remap-scope .gp-head {
          gap: 8px 16px;
          margin-bottom: 8px;
        }
        .ps2-remap-scope .gp-map {
          padding: 10px 12px;
          margin-bottom: 10px;
        }
        .ps2-remap-scope .pad kbd[data-input],
        .ps2-remap-scope .sticks kbd[data-input] {
          cursor: pointer;
        }
        .ps2-remap-scope .pad kbd[data-input]:hover,
        .ps2-remap-scope .sticks kbd[data-input]:hover {
          border-color: var(--amber);
          color: var(--ink);
        }
        .ps2-remap-scope .pad kbd[data-input]:focus-visible,
        .ps2-remap-scope .sticks kbd[data-input]:focus-visible {
          outline: 2px solid var(--ink);
          outline-offset: 2px;
        }
        .ps2-remap-scope .pad kbd.listening,
        .ps2-remap-scope .sticks kbd.listening {
          background: var(--amber);
          border-color: var(--amber);
          color: var(--amber-ink);
        }
        @media (max-width: 639px) {
          .ps2-remap-scope .pad {
            grid-template-columns: 1fr 1fr;
            grid-template-areas: "l r" "m m";
            gap: 16px 12px;
          }
          .ps2-remap-scope .pad-l { grid-area: l; }
          .ps2-remap-scope .pad-r { grid-area: r; }
          .ps2-remap-scope .pad-m {
            grid-area: m;
            max-width: none;
            width: 100%;
          }
          .ps2-remap-scope .shoulder { gap: 8px; }
          .ps2-remap-scope .dpad,
          .ps2-remap-scope .face { margin: 0; }
          .ps2-remap-scope .sticks {
            flex-direction: column;
            align-items: stretch;
            gap: 10px;
          }
          .ps2-remap-scope .stick-side {
            justify-content: space-between;
            gap: 8px;
          }
          .ps2-remap-scope .notes { font-size: 11.5px; }
        }
      `;
      scope.append(link, barLink, style);
      this.ps2RemapRoot.append(scope);
      this.ps2RemapScope = scope;
    }
    controls.open?.(this.ps2RemapScope);
  }

  closePs2Remap(): void {
    try { (this.ps2Iframe?.contentWindow as any)?.PCSX2WebControls?.close?.(); } catch { }
    this.ps2RemapRoot = undefined;
    this.ps2RemapScope = undefined;
    if (this.ps2RemapOpen) {
      this.ps2RemapOpen = false;
      this.cdr.detectChanges();
    }
  }

  // ---------- Offline ROM storage (opt-in) ----------

  private async loadLocalStoragePreference() {
    const userId = this.parentRef?.user?.id;
    // Device copies and a chosen ROM folder work without login and without
    // the server, so refresh them first.
    void this.refreshLocalRoms();
    if (userId) {
      try {
        const settings = await this.userService.getUserSettings(userId);
        this.localRomStorageEnabled = !!settings?.emulatorLocalRomStorage;
        this.leftHandedMode = !!settings?.emulatorLeftHanded;
        this.cdr.detectChanges();
      } catch { /* server unreachable — local copies remain usable */ }
    }
    this.localRomFolderName = await this.localRomService.getFolderName() ?? undefined;
    // Folder access is device-side — check and re-arm it even when the
    // server is down so offline boot never needs a manual re-grant.
    await this.refreshFolderPermission();
  }

  /**
   * Check the stored folder handle's permission and proactively re-arm it.
   * On a fresh browser visit (access lost), the re-arm surfaces Chrome's
   * persistent-permission prompt where the user can pick "Allow on every
   * visit" so future boots skip the re-grant entirely.
   */
  private async refreshFolderPermission() {
    this.localRomFolderName = await this.localRomService.getFolderName() ?? undefined;
    this.localRomFolderNeedsReconnect = false;
    this.localRomFolderReconnectDenied = false;
    if (!this.fsAccessSupported || !this.localRomFolderName) {
      this.cdr.detectChanges();
      return;
    }
    const state = this.localRomStorageEnabled
      ? await this.localRomService.ensureFolderPermission('readwrite')
      : await this.localRomService.getFolderPermissionState('read');
    this.localRomFolderNeedsReconnect = state !== 'granted';
    // Access just came back (fresh visit re-grant) — promote any copies that
    // silently fell back to browser storage while it was lost.
    if (state === 'granted') {
      if (this.localRomStorageEnabled) {
        const migrated = await this.localRomService.flushPendingFolderWrites();
        this.pendingFolderWrites = await this.localRomService.getPendingFolderWriteCount();
        if (migrated > 0) {
          this.parentRef?.showNotification(`${migrated} ${migrated === 1 ? 'copy' : 'copies'} moved to real files.`);
        }
      }
      await this.refreshLocalRoms();
    }
    this.cdr.detectChanges();
  }

  /** Flip the opt-in preference and persist it to the user_settings table. */
  async toggleLocalRomStorage() {
    const userId = this.parentRef?.user?.id;
    if (!userId) {
      this.parentRef?.showNotification('You must be logged in to save this preference.');
      return;
    }
    this.localRomStorageEnabled = !this.localRomStorageEnabled;
    const res = await this.userService.updateUserSettings(userId, [
      { settingName: 'emulator_local_rom_storage', value: this.localRomStorageEnabled }
    ]);
    if (res !== 'Error') {
      if (this.localRomStorageEnabled) {
        this.localRomFolderName = await this.localRomService.getFolderName() ?? undefined;
        this.refreshLocalRoms();
        // Enabling is a natural moment to (re)arm folder access while the
        // user's attention is on this setting.
        void this.refreshFolderPermission();
        this.parentRef?.showNotification('ROMs will now be saved on this device.');
      } else {
        this.parentRef?.showNotification('Local ROM storage disabled — saves still always go to the server.');
      }
    } else {
      this.localRomStorageEnabled = !this.localRomStorageEnabled; // revert
      this.parentRef?.showNotification('Could not save that preference.');
    }
    this.cdr.detectChanges();
  }

  /**
   * Flip the left-handed mirror and persist it. Mirrors the on-screen control
   * clusters (movement on the right, action buttons on the left). Persisted to
   * user_settings when logged in, and to localStorage as a device fallback.
   */
  async toggleLeftHanded() {
    this.leftHandedMode = !this.leftHandedMode;
    try { localStorage.setItem('emulatorLeftHanded', this.leftHandedMode ? '1' : '0'); } catch { /* ignore */ }
    this.applyLeftHandedVpad();
    this.ps2TouchControls?.classList.toggle('left-handed', this.leftHandedMode);

    const userId = this.parentRef?.user?.id;
    if (userId) {
      const res = await this.userService.updateUserSettings(userId, [
        { settingName: 'emulator_left_handed', value: this.leftHandedMode }
      ]);
      if (res !== 'Error') {
        this.parentRef?.showNotification(this.leftHandedMode
          ? 'Left-handed layout enabled — controls mirrored.'
          : 'Left-handed layout disabled.');
      }
      // If the save failed, keep the local mirror anyway (device preference).
    } else if (this.leftHandedMode) {
      this.parentRef?.showNotification('Left-handed layout enabled — log in to save this preference across devices.');
    }
    this.cdr.detectChanges();
  }

  /**
   * Mirror the on-screen control clusters by swapping their container classes
   * (the same swap EmulatorJS's own left-handed toggle performs), and toggle a
   * root class that lets the per-system stylesheet adjust mirrored offsets.
   * Safe to call before the vpad exists (no-op) and any time after.
   */
  private applyLeftHandedVpad(): void {
    const root = document.querySelector('.ejs_virtualGamepad_parent, .ejs-virtualGamepad-parent') as HTMLElement | null;
    if (!root) return;
    const left = root.querySelector('.ejs_virtualGamepad_left') as HTMLElement | null;
    const right = root.querySelector('.ejs_virtualGamepad_right') as HTMLElement | null;
    if (left && right) {
      left.classList.toggle('ejs_virtualGamepad_left', !this.leftHandedMode);
      left.classList.toggle('ejs_virtualGamepad_right', this.leftHandedMode);
      right.classList.toggle('ejs_virtualGamepad_right', !this.leftHandedMode);
      right.classList.toggle('ejs_virtualGamepad_left', this.leftHandedMode);
    }
    root.classList.toggle('max-left-handed', this.leftHandedMode);
  }

  /** Let the user pick (or change) the folder ROM copies are written to. */
  async chooseLocalRomFolder() {
    if (!this.fsAccessSupported) {
      this.parentRef?.showNotification('This browser can\u2019t access a real folder — copies are kept in browser storage instead.');
      return;
    }
    try {
      const writeAccess = this.localRomStorageEnabled && !!this.parentRef?.user?.id;
      const handle = await this.localRomService.chooseFolder(writeAccess ? 'readwrite' : 'read');
      if (!handle) return; // user cancelled
      this.localRomFolderName = handle.name;
      this.localRomFolderNeedsReconnect = false; // picker just granted access
      this.localRomFolderReconnectDenied = false;
      // Access is back — promote every browser-stored copy into the folder
      // when save-to-folder is enabled.
      if (writeAccess) {
        const migrated = await this.localRomService.promoteAllBrowserCopies();
        if (migrated > 0) {
          this.parentRef?.showNotification(`${migrated} ${migrated === 1 ? 'copy' : 'copies'} moved to real files.`);
        }
      }
      this.refreshLocalRoms();
      this.parentRef?.showNotification(writeAccess
        ? `ROMs will be saved to \u201C${handle.name}\u201D.`
        : `Playing ROMs directly from \u201C${handle.name}\u201D.`);
    } catch {
      this.parentRef?.showNotification('Could not access that folder.');
    }
    this.cdr.detectChanges();
  }

  /** Re-grant access to the folder after the browser dropped it. */
  async reconnectLocalRomFolder() {
    const mode = this.localRomStorageEnabled && !!this.parentRef?.user?.id ? 'readwrite' : 'read';
    const { granted, migrated } = await this.localRomService.reconnectFolder(mode);
    this.localRomFolderNeedsReconnect = !granted;
    if (granted) {
      this.localRomFolderReconnectDenied = false;
      this.localRomFolderName = await this.localRomService.getFolderName() ?? undefined;
      this.refreshLocalRoms();
      this.parentRef?.showNotification(
        migrated > 0
          ? `Folder reconnected — ${migrated} ${migrated === 1 ? 'copy' : 'copies'} moved to real files.`
          : 'Folder reconnected — copies go back to real files.'
      );
    } else {
      // The permission prompt was refused or unavailable — offer the folder
      // picker directly so the user can re-select the same folder in one
      // step instead of fighting the permission prompt again.
      this.localRomFolderReconnectDenied = true;
      this.parentRef?.showNotification('Could not reconnect the folder — pick it again with the button below.');
    }
    this.cdr.detectChanges();
  }

  /** Stop using the chosen folder; copies fall back to browser storage. */
  async clearLocalRomFolder() {
    await this.localRomService.clearFolder();
    this.localRomFolderName = undefined;
    this.localRomFolderNeedsReconnect = false;
    this.localRomFolderReconnectDenied = false;
    this.refreshLocalRoms();
    this.parentRef?.showNotification('Folder unlinked — new copies go to browser storage.');
    this.cdr.detectChanges();
  }

  async refreshLocalRoms() {
    this.localRoms = await this.localRomService.listRoms();
    this.localOfflineFiles = this.localRoms.map(r => ({ name: r.name, source: r.source }));
    this.localStorageTotalBytes = this.localRoms.reduce((sum, r) => sum + (r.size || 0), 0);
    this.pendingFolderWrites = await this.localRomService.getPendingFolderWriteCount();
    this.cdr.detectChanges();
  }

  /** True when the panel holds both real files and browser-stored copies. */
  hasMixedSourceRoms(): boolean {
    return this.localRoms.some(r => r.source === 'folder') && this.localRoms.some(r => r.source === 'browser');
  }

  /** Boot a ROM straight from its local copy (works with the server down). */
  async playLocalRom(name: string) {
    if (this.isLoading) return;
    this.closeMenuPanel();
    const ext = (this.fileService.getFileExtension(name) || '').toLowerCase();
    this.systemCandidates = this.getSystemCandidatesForFile(name);
    this.selectedSystemCore = undefined;
    this._forcedCore = undefined;
    this.selectedROMFile = new FileEntry(0, name, 'Local', 'Public', undefined, undefined, false, undefined, new Date(), undefined, ext);
    const preferred = this.loadPreferredCore(ext);
    if (preferred && this.systemCandidates.some(c => c.core === preferred)) {
      this.selectedSystemCore = preferred;
      this._forcedCore = preferred;
    } else if (this.systemCandidates.length > 2) {
      this.selectedSystemCore = this.systemCandidates.find(c => c.core)?.core ?? null;
      this._pendingFileToLoad = { fileName: name };
      this.isSystemSelectPanelOpen = true;
      this.parentRef?.showOverlay();
      this.cdr.detectChanges();
      return;
    }
    const core = this.selectedSystemCore ?? this.systemCandidates.find(c => c.core)?.core;
    try {
      await this.loadRomThroughService(name, undefined, core);
      this.status = 'Running';
    } catch (e) {
      this.status = 'Error loading emulator';
      console.error(e);
    }
    this.cdr.detectChanges();
  }

  async deleteLocalRom(name: string) {
    await this.localRomService.deleteRom(name);
    await this.refreshLocalRoms();
  }

  /** True when any local copy lives in browser storage (moveable to folder). */
  hasBrowserStoredRoms(): boolean {
    return this.localRoms.some(r => r.source === 'browser');
  }

  /** Migrate one browser-stored copy into the chosen folder. */
  async moveLocalRomToFolder(name: string) {
    const ok = await this.localRomService.moveToFolder(name);
    if (ok) {
      await this.refreshLocalRoms();
      this.parentRef?.showNotification(`Moved \u201C${name}\u201D into the folder.`);
    } else {
      this.parentRef?.showNotification('Could not move this copy to the folder.');
    }
  }

  async clearLocalRoms() {
    if (!confirm('Delete ALL locally saved ROM copies? This does not remove them from the server.')) return;
    await this.localRomService.clearRoms();
    await this.refreshLocalRoms();
    this.parentRef?.showNotification('Local ROM copies deleted.');
  }

  formatLocalSize(bytes: number): string {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  private buildTouchLayout(
    system: System,
    opts: BuildOpts & { segaShowLR?: boolean; genesisSix?: boolean } // ⟵ add genesisSix
  ): VPadItem[] {
    const { useJoystick, showControls = true, twoButtonMode, segaShowLR = true, genesisSix = false } = opts;
    if (!showControls) return [];

    const items: VPadItem[] = [];
    if (system !== 'n64') {
      items.push(this.leftMovementArea(useJoystick));
    }

    switch (system) {
      case 'n64':
        items.push(...this.n64Layout());
        break;
      case 'snes':
        items.push(...this.diamondRight());
        items.push(...this.shouldersTop(false));
        items.push(...this.startSelectRow());
        break;

      case 'nds':
        items.push(...this.diamondRight());
        items.push(...this.shouldersTop(false));
        items.push(...this.startSelectRow());
        break;

      case 'gba':
        items.push(...this.twoButtonRight(true));
        items.push(...this.shouldersTop(false));
        items.push(...this.startSelectRow());
        break;

      case 'nes':
        items.push(...this.twoButtonRight());
        items.push(...this.startSelectRow());
        break;

      case 'gb':
      case 'gbc':
        items.push(...this.twoButtonRight(true));
        items.push(...this.startSelectRow());
        break;

      case 'genesis':
      case 'saturn':
        if (genesisSix) {
          items.push(...this.genesisSixRight());
        } else {
          items.push(...this.genesisThreeRight());
        }
        if (segaShowLR) {
          items.push(...this.shouldersTop(false));
        }
        items.push(...this.startSelectRow());
        break;

      case 'ps1':
      case 'ps2':
        items.push(...this.diamondRight(true));
        items.push(...this.shouldersTop(true)); // L1/R1 + L2/R2 for PlayStation
        items.push(...this.startSelectRow());
        break;

      case 'psp':
        items.push(...this.diamondRight(true));
        items.push(...this.shouldersTop(false));
        items.push(...this.startSelectRow());
        break;

      default:
        items.push(...this.twoButtonRight());
        items.push(...this.startSelectRow());
        break;
    }

    return items;
  }

  /** Nightly build published by EmulatorJS (what emulatorjs.org itself runs). */
  private readonly ejsCdnBase = 'https://cdn.emulatorjs.org/nightly/data/';
  /** Runtime + cores served by our own server; see scripts/sync-emulatorjs.mjs. */
  private readonly ejsLocalBase = '/assets/emulatorjs/data/';
  /** Our core ids that differ from the core name EmulatorJS names its files after. */
  private readonly coreFileAliases: Record<string, string> = {
    psp: 'ppsspp',
    kronos_saturn: 'kronos',
    beetle_saturn: 'mednafen_saturn',
  };
  private _ejsDataBase = '/assets/emulatorjs/data/';

  /** Where EmulatorJS is loading from for this boot (server copy, or the CDN fallback). */
  private getEjsDataBase(): string {
    return this._ejsDataBase;
  }

  /**
   * Decide whether this boot uses the server-hosted EmulatorJS build or the CDN.
   *
   * Server-first: the local copy is used when both the runtime and the wasm data
   * file for this core are present. Otherwise (a deploy without `cores/`, a core
   * we never synced) the whole payload comes from the nightly CDN, because a
   * local runtime whose cores 404 cannot recover on its own — EmulatorJS's own
   * failsafe builds a version-based URL (`.../<version>/data/cores/...`) that
   * does not exist for a `-pre` nightly build.
   */
  private async resolveEjsDataBase(core: Core): Promise<void> {
    try {
      const flag = new URLSearchParams(window.location.search).get('ejsCdn');
      if (flag === '1' || flag === 'true') {
        this._ejsDataBase = this.ejsCdnBase;
        console.log(`%c[EMU] EmulatorJS: forced CDN (${this.ejsCdnBase})`, 'color:#fa4');
        return;
      }
    } catch { }

    const runtime = await this.assetExists(this.ejsLocalBase + 'emulator.min.js');
    const coreFile = runtime ? await this.findLocalCoreFile(core) : null;
    if (runtime && coreFile) {
      this._ejsDataBase = this.ejsLocalBase;
      console.log(`%c[EMU] EmulatorJS: server-hosted runtime + core (${coreFile})`, 'color:#4f4');
      return;
    }
    this._ejsDataBase = this.ejsCdnBase;
    console.warn(`[EMU] EmulatorJS: falling back to the CDN (local runtime present: ${runtime}, local core: ${coreFile ?? 'missing'})`);
  }

  /**
   * True only when the URL really serves a file.
   *
   * `res.ok` on its own is not enough: our Express servers answer unknown paths
   * with the SPA's index.html and a 200, so a missing core/runtime file used to
   * look present and the boot carried on with HTML bytes as the core archive.
   */
  private async assetExists(url: string): Promise<boolean> {
    try {
      const res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
      if (!res.ok) return false;
      const type = (res.headers.get('content-type') ?? '').toLowerCase();
      if (type.includes('text/html')) return false;
      const length = res.headers.get('content-length');
      return length === null || Number(length) !== 0;
    } catch {
      return false;
    }
  }

  /**
   * EmulatorJS unpacks `EJS_biosUrl` into the wasm filesystem root, but Flycast
   * asks RetroArch for `system/dc/` and finds the BIOS there (that folder also
   * holds its VMU and NVRAM files). Staging dc_boot.bin and dc_flash.bin into
   * /dc just before the core starts is what gets a Dreamcast booting at all.
   */
  private installDreamcastBiosBridge(): void {
    const w = window as any;
    if (w.__flycastBiosBridge) return;
    w.__flycastBiosBridge = true;
    // Belt and braces for the archive name: whatever makes the runtime ask for
    // the legacy file (a stored setting, a core report with WebGL2 off, the
    // probe described below), hand it the WebGL2 archive this server hosts
    // instead of a path that 404s into the SPA's index.html.
    w.EJS_paths = {
      ...(w.EJS_paths || {}),
      'flycast-legacy-wasm.data': `${this.getEjsDataBase()}cores/flycast-wasm.data`,
    };
    const bridge = (emu: any) => {
      if (!emu || typeof emu.startGame !== 'function' || emu.__flycastBiosBridged) return;
      emu.__flycastBiosBridged = true;
      // Stored settings are read inside startGame, after the globals above, and a
      // saved "WebGL2 disabled" would make EmulatorJS request the legacy archive
      // this server does not host. Drop just that setting, then force the build.
      try {
        const key = emu.getLocalStorageKey();
        const raw = window.localStorage?.getItem(key);
        if (raw) {
          const saved = JSON.parse(raw);
          if (saved?.settings && 'webgl2Enabled' in saved.settings) {
            delete saved.settings.webgl2Enabled;
            window.localStorage.setItem(key, JSON.stringify(saved));
          }
        }
      } catch { /* a broken saved blob must not stop the boot */ }
      // EmulatorJS picks the core archive with a one-off `getContext('webgl2')`
      // probe of a throwaway canvas and falls back to
      // `flycast-legacy-wasm.data` when that probe says no. The probe is not a
      // dependable answer: a page that has already spent its WebGL context
      // budget is refused new ones even though the context Flycast creates for
      // itself works, and the legacy name is an archive this server does not
      // host, so the request came back as the SPA's index.html and the core was
      // booted from HTML. Only the WebGL2 build ships here, so choose it
      // outright rather than letting the probe pick a file that does not exist.
      const probeSupport = !!emu.supportsWebgl2;
      emu.supportsWebgl2 = true;
      emu.webgl2Enabled = true;
      console.log(`%c[EMU] flycast: loading flycast-wasm.data (WebGL2 probe reported ${probeSupport})`, 'color:#4af');
      const startGame = emu.startGame.bind(emu);
      emu.startGame = async () => {
        try {
          const FS = emu.gameManager?.FS;
          if (FS) {
            if (!FS.analyzePath('/dc').exists) FS.mkdir('/dc');
            for (const file of ['dc_boot.bin', 'dc_flash.bin']) {
              if (FS.analyzePath('/' + file).exists && !FS.analyzePath('/dc/' + file).exists) {
                FS.writeFile('/dc/' + file, FS.readFile('/' + file));
              }
            }
            if (!FS.analyzePath('/dc/dc_boot.bin').exists) {
              console.warn('%c[EMU] flycast: the BIOS pack had no dc_boot.bin', 'color:#fa4');
            }
          }
        } catch (error) {
          console.warn('[EMU] flycast: could not stage the Dreamcast BIOS', error);
        }
        return startGame();
      };
    };
    // loader.js assigns window.EJS_emulator the moment the runtime is up, which
    // can be a single frame before startGame() when the core is already cached,
    // so hook the assignment instead of polling for it.
    let current = w.EJS_emulator;
    try {
      Object.defineProperty(w, 'EJS_emulator', {
        configurable: true,
        get: () => current,
        set: (value: any) => { current = value; bridge(value); },
      });
    } catch {
      window.setTimeout(() => bridge(w.EJS_emulator), 1000);
    }
    bridge(current);
  }

  /** Cores whose only hosted build is the WebGL2 one, whatever their report says. */
  private readonly webgl2OnlyCores = ['ppsspp', 'azahar', 'flycast'];

  /**
   * The core archive EmulatorJS will request for this core, or null when this
   * server does not have it.
   *
   * EmulatorJS builds the name itself: `<core>[-thread][-legacy]-wasm.data`.
   * Threads are used when EJS_threads is set and SharedArrayBuffer exists (we
   * always set EJS_threads), and `-legacy` is used unless the core report enables
   * WebGL2. Probing a different variant would boot the local runtime and then
   * 404 on the file the runtime actually asks for, so the exact name is checked.
   */
  private async findLocalCoreFile(core: Core): Promise<string | null> {
    const id = String(core).toLowerCase();
    const name = this.coreFileAliases[id] ?? id;
    const threads = typeof (window as any).SharedArrayBuffer === 'function'
      && !this.singleThreadedCores.includes(id as Core);
    const webgl2 = this.browserSupportsWebgl2() && await this.coreUsesWebgl2(name);
    const variant = `${name}${threads ? '-thread' : ''}${webgl2 ? '' : '-legacy'}-wasm.data`;
    return (await this.assetExists(`${this.ejsLocalBase}cores/${variant}`)) ? variant : null;
  }

  private browserSupportsWebgl2(): boolean {
    try {
      return !!document.createElement('canvas').getContext('webgl2');
    } catch {
      return false;
    }
  }

  /** Mirrors EmulatorJS: the core report's defaultWebGL2 picks the -legacy build. */
  private async coreUsesWebgl2(name: string): Promise<boolean> {
    if (this.webgl2OnlyCores.includes(name)) return true;
    try {
      const res = await fetch(`${this.ejsLocalBase}cores/reports/${name}.json`, { cache: 'no-store' });
      if (!res.ok) return false;
      const text = await res.text();
      if (!text.trimStart().startsWith('{')) return false; // HTML from the SPA fallback
      const report = JSON.parse(text) as { options?: { defaultWebGL2?: boolean } };
      return report?.options?.defaultWebGL2 === true;
    } catch {
      return false;
    }
  }

  /** Return a soft clamp for render buffer size based on core. */
  private getRenderClampForCore(core: Core) {
    if (core === "psp" || core === "ppsspp") {
      return { maxW: 640, maxH: 360, maxDPR: 1.0 };
    }

    if (this.onMobile() && (core === 'melonds' || core === 'nds' || core === 'desmume' || core === 'desmume2015')) {
      return { maxW: 256, maxH: 384, maxDPR: 1.0 };
    }

    if (this.heavyCores.has(core)) return { maxW: 1280, maxH: 720, maxDPR: 1.5 };
    // Light cores can go higher
    return { maxW: 1920, maxH: 1080, maxDPR: 2.0 };
  }

  /** Resize the canvas drawing buffer (not just CSS) with DPR clamping and per-core clamps. */
  private resizeCanvasBuffer() {
    try {
      const gameEl = document.getElementById('game');
      if (!gameEl) return;
      const canvas = gameEl.querySelector('canvas') as HTMLCanvasElement | null;
      if (!canvas) return;

      // Determine clamp from detected core (fallback to defaults)

      const coreRaw =
        (this as any).currentCore ||
        (window as any).EJS_core ||
        (this.emulatorInstance?.core) ||
        '';

      const core = String(coreRaw).toLowerCase() as Core;
      const isPsp = core.includes('psp') || core.includes('ppsspp');

      if (isPsp) {
        // PPSSPP owns a live WebGL drawing buffer. Assigning canvas.width/
        // canvas.height here reallocates that buffer underneath the core:
        // Emscripten/PPSSPP keep presenting into their previous framebuffer
        // size, so the picture freezes on whatever frame was on screen when it
        // happened — typically the splash logo — with nothing logged. Loading a
        // save state afterwards rebuilds PPSSPP's framebuffers, which is why
        // the freeze only showed up on a boot with no state to restore. Fit the
        // canvas with CSS only and leave the buffer to the core.
        const PSP_ASPECT = 480 / 272;
        const rect = gameEl.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;

        let fitW = rect.width;
        let fitH = rect.width / PSP_ASPECT;
        if (fitH > rect.height) {
          fitH = rect.height;
          fitW = rect.height * PSP_ASPECT;
        }

        if (!this._pspCanvasFitLogged) {
          this._pspCanvasFitLogged = true;
          console.log('[EMU] PSP: canvas drawing buffer left to the core (CSS fit only)');
        }

        canvas.style.width = `${Math.round(fitW)}px`;
        canvas.style.height = `${Math.round(fitH)}px`;
        canvas.style.maxWidth = '100%';
        canvas.style.maxHeight = '100%';
        canvas.style.imageRendering = 'pixelated';
        return;
      }

      const clamp = this.getRenderClampForCore(core);

      // Host size in CSS pixels
      const rect = gameEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      // Cap devicePixelRatio to avoid huge buffers on retina displays
      const rawDpr = window.devicePixelRatio || 1;
      const dpr = Math.min(rawDpr, clamp.maxDPR);

      const targetW = Math.min(Math.round(rect.width * dpr), clamp.maxW);
      const targetH = Math.min(Math.round(rect.height * dpr), clamp.maxH);

      if (targetW === this._lastCanvasBufW && targetH === this._lastCanvasBufH) {
        return;
      }
      this._lastCanvasBufW = targetW;
      this._lastCanvasBufH = targetH;

      // Only update when different to avoid thrashing
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;

        // If WebGL, update viewport
        const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
        if (gl && typeof gl.viewport === 'function') gl.viewport(0, 0, targetW, targetH);

        // If emulator exposes a resize hook, call it
        try {
          if (typeof (this.emulatorInstance?.onResize) === 'function') {
            this.emulatorInstance.onResize(targetW, targetH);
          } else if (typeof (this.emulatorInstance?.gameManager?.onResize) === 'function') {
            this.emulatorInstance.gameManager.onResize(targetW, targetH);
          }
        } catch (e) { /* swallow errors from unknown instances */ }
      }
    } catch (e) {
      console.warn('[EMU] resizeCanvasBuffer failed', e);
    }
  }

  private async waitForCanvas(maxMs = 1500) {
    const start = Date.now();
    while (Date.now() - start < maxMs) {
      const canvas = document.querySelector('#game canvas') as HTMLCanvasElement | null;
      if (canvas) return canvas;
      await new Promise(r => setTimeout(r, 50));
    }
    return null;
  }

  private async onEmulatorReadyForSizing() {
    const canvas = await this.waitForCanvas();
    if (canvas) {
      this.resizeCanvasBuffer();
      setTimeout(() => {
        this.forceCanvasRelayout();
      }, 5000);
    }
    // this.bindResizeBuffer();
  }


  private slugifyName(name: string): string {
    return (name || '')
      .toLowerCase()
      .replace(/\.(zip|7z|md|smd|gen|bin|cue|iso|chd)$/g, '') // drop ext if present
      .replace(/['’]/g, '')                 // remove apostrophes/quotes
      .replace(/[^a-z0-9]+/g, '-')          // non-alnum -> hyphen
      .replace(/-+/g, '-')                  // collapse hyphens
      .replace(/^-|-$/g, '');               // trim hyphens
  }

  /** Map some common abbreviations/aliases to canonical slugs in our sets. */
  private canonicalizeGenesisSlug(slug: string): string {
    // A few helpful aliases
    const aliasMap: Record<string, string> = {
      // MK3 naming variations
      "mk3": "mortal-kombat-3",
      "ultimate-mortal-kombat-3": "ultimate-mk3",
      // Street Fighter II variations
      "street-fighter-ii-special-champion-edition": "street-fighter-2-special-champion-edition",
      "ssf2": "super-street-fighter-2",
      // Golden Axe 2
      "golden-axe-2": "golden-axe-ii",
    };
    return aliasMap[slug] ?? slug;
  }

  private shouldUseGenesisSixButtons(romDisplayName: string, system?: System): boolean {
    if (system === 'genesis') {
      const slug = this.canonicalizeGenesisSlug(this.slugifyName(romDisplayName));
      if (GENESIS_FORCE_THREE.has(slug)) return false;
      if (this.preferSixButtonGenesis) return true;
      return GENESIS_6BUTTON.has(slug);
    } else if (system === 'saturn') {
      return true;
    }
    return false;
  }

  toggleLoadWithoutSave() {
    this.loadWithoutSave = !this.loadWithoutSave;
  }

  private isValidSaveState(u8: Uint8Array, core: string): boolean {
    if (!u8) return false;
    const length = u8.length;
    if (length === 0) {
      console.warn('[EMU] Save state is empty → skipping upload');
      this.parentRef?.showNotification('Save state is empty; upload skipped');
      return false;
    }

    // All-zero = definitely corrupt/empty
    if (u8.every(b => b === 0)) {
      console.warn('[EMU] Save state is all zeros → skipping upload');
      this.parentRef?.showNotification('Save state appears to be empty/corrupt (all zeros); upload skipped');
      return false;
    }

    const min = MIN_STATE_SIZE[core] ?? 4 * 1024; // safe default
    if (length < min) {
      console.warn(`[EMU] Save state too small for core ${core} (${length} bytes < ${min}) → skipping`);
      this.parentRef?.showNotification(`Save state is smaller than expected for this game/core; it may be corrupt. Upload skipped.`);
      return false;
    }

    if (this.romName && core) {
      const lastSize = this.lastGoodSaveSize.get(this.romName);

      if (lastSize !== undefined) {
        if (length < lastSize * 0.3) {
          console.warn('State size is less than 30% of last good size — skipping');
          this.parentRef?.showNotification('Save state is significantly smaller than last known good state; it may be corrupt. Upload skipped.');
          return false;
        }

        if (length > lastSize * 3) {
          console.warn('State size is greater than 300% of last good size — skipping');
          this.parentRef?.showNotification('Save state is significantly larger than last known good state; it may be corrupt. Upload skipped.');
          return false;
        }
      }
    }

    return true;
  }


  private savePreferredCore(ext: string, core: string) {
    try {
      const raw = localStorage.getItem(this.SYS_PICK_KEY) || '{}';
      const obj = JSON.parse(raw);
      obj[ext] = core;
      localStorage.setItem(this.SYS_PICK_KEY, JSON.stringify(obj));
    } catch { }
  }

  private loadPreferredCore(ext: string): Core | null {
    try {
      const raw = localStorage.getItem(this.SYS_PICK_KEY) || '{}';
      const obj = JSON.parse(raw);
      return obj?.[ext] ?? null;
    } catch { return null; }
  }


  remapControls(): void {
    if (this.isPs2Runtime) {
      this.openPs2Remap();
      return;
    }
    this.closeMenuPanel();
    setTimeout(() => {
      this.tmpShowEjsMenu();
      setTimeout(() => {
        const buttons = document.querySelectorAll<HTMLButtonElement>('button.ejs_menu_button');
        for (const btn of Array.from(buttons)) {
          const label =
            btn.querySelector('.ejs_menu_text')?.textContent?.trim()
            ?? btn.textContent?.trim()
            ?? '';

          if (label.includes('Control Settings')) {
            btn.click();
            return;
          }
        }

        console.warn('Control Settings button not found in menu; cannot remap controls.');
      }, 1000);
    }, 50);
  }

  countZeros(u8: Uint8Array, start: number, end?: number): number {
    let zeros = 0;
    const length = u8.length;
    for (let i = start; i < (end ?? length); i++) {
      if (u8[i] === 0) zeros++;
    }
    return zeros;
  }

  resetGame(): void {
    if (!this.romName) return;
    this.closeMenuPanel();
    setTimeout(() => {
      this.skipLoadingSave = false; // default: load saved state after reset
      this.isResetModalOpen = true;
      this.parentRef?.showOverlay();
    }, 300);
  }

  performReset(): void {
    const skipSave = this.skipLoadingSave;
    this.isResetModalOpen = false;
    this.parentRef?.closeOverlay();

    if (this.isPs2Runtime && this.ps2CurrentFile && this.ps2CurrentFileName) {
      const fileName = this.ps2CurrentFileName;
      const file = this.ps2CurrentFile;
      void (async () => {
        try {
          if (!skipSave) {
            this.status = 'Saving state before reset…';
            this.cdr.detectChanges();
            await this.callEjsSave();
          }
          const blob = skipSave ? null : await this.loadSaveStateFromDB(fileName, 'ps2');
          this.status = 'Resetting…';
          this.cdr.detectChanges();
          await this.bootPs2File(fileName, file);
          try { this.ps2Iframe?.focus(); } catch { }
          try { this.ps2Library?.focusScreen?.(); } catch { }
          this.status = 'Running';
          this.cdr.detectChanges();
          if (blob) await this.applyPs2SaveState(blob);
        } catch (e) {
          this.status = 'Could not reset PlayStation 2';
          console.error(e);
          this.cdr.detectChanges();
        }
      })();
      return;
    }
    const emu = this.emulatorInstance || (window as any).EJS || (window as any).EJS_emulator;
    if (emu?.gameManager?.restart) {
      if (!skipSave) {
        this.status = 'Saving state before reset…';
        this.callEjsSave().then(() => {
          this.status = 'Resetting…';
          emu.gameManager.restart();
          setTimeout(async () => {
            const blob = await this.loadSaveStateFromDB(this.romName ?? '');
            if (blob) {
              this.status = 'Restoring saved state…';
              await this.applySaveStateIfAvailable(blob);
            }
            this.status = 'Running';
          }, 3000);
        });
      } else {
        this.status = 'Resetting…';
        emu.gameManager.restart();
        setTimeout(() => { this.status = 'Running'; }, 1000);
      }
    } else {
      this.fullReloadToEmulator(this.getReloadParamsSkipLoadingSaveFile(skipSave));
    }
  }

  performPowerCycle(): void {
    const skipLoad = this.skipLoadingSave;
    this.isResetModalOpen = false;
    this.parentRef?.closeOverlay();

    const emu = this.emulatorInstance || (window as any).EJS || (window as any).EJS_emulator;
    if (!emu) {
      this.status = 'Power cycling…';
      this.fullReloadToEmulator(this.getReloadParamsSkipLoadingSaveFile(skipLoad));
      return;
    }
    this.status = 'Saving state before power cycle…';
    this.callEjsSave().then(() => {
      this.status = 'Power cycling…';
      this.fullReloadToEmulator(this.getReloadParamsSkipLoadingSaveFile(false));
    }).catch(() => {
      this.status = 'Power cycling (no save to preserve)…';
      this.fullReloadToEmulator(this.getReloadParamsSkipLoadingSaveFile(true));
    });
  }

  cancelReset(): void {
    this.isResetModalOpen = false;
    this.parentRef?.closeOverlay();
  }

  showMenuPanel() {
    this.isMenuPanelOpen = true;
    this.isFaqOpen = false;
    this.parentRef?.showOverlay();
  }

  closeMenuPanel() {
    this.closePs2Remap();
    this.isMenuPanelOpen = false;
    this.isFaqOpen = false;
    this.parentRef?.closeOverlay();
  }

  toggleFaqItem(index: number) {
    const item = this.faqItems[index];
    if (item) item.expanded = !item.expanded;
  }

  // Public accessor for template to show last save time
  public get lastSaveTime(): Date | null {
    return this._lastSaveTime && this._lastSaveTime > 0 ? new Date(this._lastSaveTime) : null;
  }

  get savePromptEmoji(): string {
    if (this.isSaveButtonLoading) {
      return '⚠️';
    }
    return '✅';
  }

  get savePromptMessage(): string { 
    if (this.isSaveButtonLoading) {
      return `Please wait for the current save operation to finish before exiting.` + '\n' + this.status;
    }
    return 'It is now safe to exit. Save complete!';
  } 

  get specialActionButtonLabel(): string {
    if (this.isSaveButtonLoading) {
      return '🚪 Exit Anyway';
    }
    return '🚪 Exit';
  }

  specialActionCallback = () => {
    // User wants to exit even though download/save is in progress
    this.isSavePromptVisible = false;
    this.navigateHome();
  };
  
  private displayRomUploadOrDownloadProgress(total: number, loaded: number, saving?: boolean, fileName?: string): void {
    const pct = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : undefined;
    // Drives the bar under the status text in the loading overlay.
    this.progressPct = pct ?? null;

    if (!saving) {
      const now = performance.now();
      const prev = this.downloadSpeedSample;
      if (prev && loaded > prev.loaded && now > prev.time) {
        const dt = (now - prev.time) / 1000;
        const instant = (loaded - prev.loaded) / dt;
        this.downloadSpeedBps = this.downloadSpeedBps > 0
          ? this.downloadSpeedBps * 0.65 + instant * 0.35
          : instant;
        this.downloadSpeedSample = { loaded, time: now };
      } else if (!prev) {
        this.downloadSpeedSample = { loaded, time: now };
      }
    }

    const loadedMb = (loaded / 1024 / 1024);
    const totalMb = total > 0 ? (total / 1024 / 1024) : undefined;
    const msg = saving ? 'Uploading Save' : 'Downloading ROM ' + (fileName ? `${fileName}` : '');
    const speed = !saving && this.downloadSpeedBps > 0
      ? `, ${this.formatDownloadSpeed(this.downloadSpeedBps)}`
      : '';
    if (totalMb !== undefined && pct !== undefined) {
      this.status = `${msg} - ${loadedMb.toFixed(2)} / ${totalMb.toFixed(2)} MB (${pct}%${speed})`;
    } else {
      this.status = `${msg} - ${loadedMb.toFixed(2)} MB${speed ? ` (${speed.slice(2)})` : ''}`;
    }
  }

  private formatDownloadSpeed(bytesPerSecond: number): string {
    const units = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
    const unit = Math.min(
      Math.floor(Math.log(Math.max(bytesPerSecond, 1)) / Math.log(1024)),
      units.length - 1,
    );
    const value = bytesPerSecond / Math.pow(1024, unit);
    return `${unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
  }

  private getEmuUrl(): string {
    return `${location.protocol}//${location.host}/Emulator`;
  }

  private getReloadParamsSkipLoadingSaveFile(skipSave = true): Record<string, string> {
    const params: Record<string, string> = { skipSaveFile: skipSave ? 'true' : 'false' };
    const name = this.presetRomName ?? this.romName;
    if (name) params['romname'] = name;
    const id = this.presetRomId;
    if (typeof id !== 'undefined' && id !== null) params['romId'] = String(id);
    return params;
  }

  private fullReloadToEmulator(extraParams?: Record<string, string>): void {
    const base = this.getEmuUrl();
    const q = extraParams ? `?${new URLSearchParams(extraParams).toString()}` : '';
    window.location.replace(base + q);
  }

  async finishFileUploading(files?: FileEntry[] | null): Promise<void> {
    console.log('Finished uploading file, refreshing directory in file search component');
    this.fileSearchComponent?.placeNewFilesOnTop(files ?? null);
  }

  openLoginPanel() {
    this.closeMenuPanel();
    this.wasMenuOpenBeforeLoggingIn = true;
    setTimeout(() => {
      this.isShowingLoginPanel = true;
      this.parentRef?.showOverlay();
      this.cdr.detectChanges();
    }, 100);
  }

  closeLoginPanel(event?: any) {
    this.isShowingLoginPanel = false;
    this.parentRef?.closeOverlay();
    this.cdr.detectChanges();
    if (this.wasMenuOpenBeforeLoggingIn) {
      setTimeout(() => {
        this.showMenuPanel();
        this.wasMenuOpenBeforeLoggingIn = false;
      }, 100);
    }
  }

  private async stabilizePspCanvasSize(ms = 2000) {
    const start = performance.now();
    while (performance.now() - start < ms) {
      this.resizeCanvasBuffer();     // your clamp
      await new Promise(r => setTimeout(r, 100));
    }
  }

  // Confirm selection from system-chooser popup and proceed to load
  async confirmSystemSelection() {
    if (!this._pendingFileToLoad) return;
    const pending = this._pendingFileToLoad;

    const forced = this.selectedSystemCore ?? undefined;
    this._forcedCore = forced;
    this._pendingFileToLoad = null;
    this.isSystemSelectPanelOpen = false;
    this.parentRef?.closeOverlay();
    if (forced) {
      const ext = this.fileService.getFileExtension(pending.fileName);
      this.savePreferredCore(ext, forced);
      // Await the write: loading a core can navigate the page, which would
      // cancel a fire-and-forget request before it reaches the database.
      if (pending.fileId) {
        try {
          await this.romService.setSystemOverride(pending.fileId, forced);
        } catch (e) {
          console.error('Failed to persist system override', e);
        }
      }
    }
    try {
      await this.loadRomThroughService(pending.fileName, pending.fileId, forced);
      this.status = 'Running';
    } catch (e) {
      this.status = 'Error loading emulator';
      console.error(e);
    }
    this.cdr.detectChanges();
  }

  openSaveConfirm(type: typeof this.saveConfirmType, message?: string, callback?: any) {
    if (!type) {
      type = 'save';
    }
    this.closeMenuPanel();
    this.saveConfirmType = type;
    this.saveConfirmMessage = message;
    this.saveConfirmCallback = callback;
    this.saveProgressPct = null;
    this.saveProgressLabel = '';
    setTimeout(() => {
      this.isSaveConfirmPanelOpen = true;
      this.parentRef?.showOverlay();
      this.cdr.detectChanges();
    }, 100);
  }

  async handleSaveConfirm(result: 'save' | 'dontSave' | 'cancel') {
    // A save is already running in this panel: ignore clicks so it cannot be
    // started twice or torn down halfway through.
    if (this.saveProgressPct !== null) return;

    if (result === 'cancel') {
      this.closeSaveConfirmPanel();
      this.setTmpStatus('Action cancelled.');
      return;
    }
    if (result === 'dontSave') {
      this.closeSaveConfirmPanel();
      this.runSaveConfirmCallback();
      return;
    }

    // Save, then leave. The panel stays up for the whole save so the player can
    // see the bar: PSP/PS1 states are tens of megabytes and the upload plus the
    // server-side write can take a while.
    this.saveProgressPct = 0;
    this.saveProgressLabel = 'capturing state…';
    this.cdr.detectChanges();

    this._deferExitNavigation = true;
    let ok = false;
    try {
      ok = await this.callEjsSave();
    } catch (e) {
      console.error('[EMU] Exit save failed', e);
    } finally {
      this._deferExitNavigation = false;
    }

    if (ok) {
      this.saveProgressPct = 100;
      this.saveProgressLabel = 'saved';
      this.cdr.detectChanges();
      await new Promise(r => setTimeout(r, 400)); // let the 100% register
      this.closeSaveConfirmPanel();
      this.runSaveConfirmCallback();
      return;
    }

    // Failed: stay in the game and let them retry or choose Don't Save.
    this.saveProgressPct = null;
    this.saveProgressLabel = '';
    this.saveConfirmMessage = "The save did not complete. Try again, or choose Don't Save to leave anyway.";
    this.cdr.detectChanges();
  }

  private closeSaveConfirmPanel(): void {
    this.isSaveConfirmPanelOpen = false;
    this.saveConfirmType = undefined;
    this.saveConfirmMessage = undefined;
    this.saveProgressPct = null;
    this.saveProgressLabel = '';
    this.parentRef?.closeOverlay();
  }

  private runSaveConfirmCallback(): void {
    const callback = this.saveConfirmCallback;
    this.saveConfirmCallback = undefined;
    if (typeof callback === 'function') {
      try {
        callback();
      } catch (e) {
        console.error('Error in save confirm callback:', e);
      }
    }
  }
  
  isSharePromptVisible = false;

  onShareSaveClick(): void {
    this.isMenuPanelOpen = false;
    this.shareUsersSelected = [];
    setTimeout(() => {
      this.isSharePromptVisible = true;
    }, 250);
  }

  async onShareUsersChanged(users: User[]): Promise<void> {
    this.shareUsersSelected = users;
    const sharerId = this.parentRef?.user?.id;
    const romId = this.presetRomId ?? this.selectedROMFile?.id;
    if (!sharerId || !romId || users.length === 0) return;

    // Share with the latest added user
    const latestUser = users[users.length - 1];
    if (!latestUser?.id) return;
    try {
      const result = await this.romService.shareRom(sharerId, [latestUser.id], romId);
      if (result?.ok) {
        this.setTmpStatus(`Shared with ${latestUser.username ?? 'user'}!`);
      } else {
        this.setTmpStatus('Failed to share ROM.');
      }
    } catch (e) {
      this.setTmpStatus('Error sharing ROM.');
      console.error('Error sharing ROM:', e);
    }
  }

  cancelSystemSelection() {
    if (!this._pendingFileToLoad) {
      this.isSystemSelectPanelOpen = false;
      return;
    }
    this.isSystemSelectPanelOpen = false;
    this.parentRef?.closeOverlay();
    this._pendingFileToLoad = null;
    this._forcedCore = undefined;
    this.systemCandidates = [];
    this.selectedSystemCore = undefined;
    this.cdr.detectChanges();
  }

  applyN64CoreSettings(w: any) {
    w.EJS_defaultOptions = Object.assign({}, w.EJS_defaultOptions || {}, {
      'webgl2Enabled': 'enabled'
    });
  }
  applyPSPCoreSettings(w: any) {
    w.EJS_vsync = false;
    w.EJS_disableLocalStorage = true;
    w.EJS_defaultOptions = Object.assign({}, PSP_DEFAULT_OPTIONS);
    w.EJS_defaultOptionsForce = true;
  }

  /**
   * Apply PSP_ROM_COMPAT to the game that is booting, and to nothing else. Core
   * options are read once when the core starts, so they have to be in place
   * before EmulatorJS launches it; a crash during the first loading screen is
   * far too early to fix from the settings menu afterwards.
   */
  private applyPspRomCompatibilityOptions(w: any) {
    const name = this.getRomName() ?? '';
    const compat = PSP_ROM_COMPAT.find((entry) => entry.match.test(name));
    if (!compat) return;
    w.EJS_defaultOptions = Object.assign({}, w.EJS_defaultOptions || {}, compat.options);
    // A saved core setting wins over a default, and a player who already opened
    // the PSP settings menu has all of ours saved. Dropping EmulatorJS's stored
    // settings for this boot is what makes the patch actually take effect; it
    // covers the settings menu only, never save states or in-game saves.
    w.EJS_disableLocalStorage = true;
    const applied = Object.entries(compat.options).map(([key, value]) => `${key}=${value}`).join(', ');
    console.log(`%c[EMU] PSP compat for "${name}" (${compat.reason}): ${applied}`, 'color:#4af');
  }

  applyNDSCoreSettingsForMobile(w: any) {
    w.EJS_GL_Options = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      premultipliedAlpha: false,
      desynchronized: true, // try this; safe to A/B test
      powerPreference: 'high-performance'
    };

    w.EJS_vsync = false;
    w.EJS_disableLocalStorage = true;
    w.EJS_disableDatabases = true;
    w.EJS_backgroundImage = '';
    w.EJS_backgroundBlur = false;
  }

  async applyPSPPerformanceTweak() {
    const core = (window as any).EJS_core;
    if (core !== 'psp' && core !== 'ppsspp') return;
    setTimeout(() => { void this.stabilizePspCanvasSize(2000); }, 500);
    // console.log('%c[PSP] Applying post-boot performance tweaks…', 'color:#4af'); 
    requestAnimationFrame(() => {
      try {
        const canvas = document.querySelector('#game canvas') as HTMLCanvasElement;
        if (!canvas) return;
        canvas.style.imageRendering = 'pixelated';
        canvas.style.maxWidth = '95vw';
        canvas.style.maxHeight = '95vh';
      } catch { }
    });

    (window as any).EJS_renderClamp = { maxW: 640, maxH: 360, maxDPR: 1.0 };


    try {
      const emu = (window as any).EJS_emulator ?? this.emulatorInstance;
      const gm = await this.waitForGameManager(5000);


      if (gm) {
        const opts = PSP_DEFAULT_OPTIONS;
        if (typeof gm.setFastForwardRatio === 'function') {
          try {
            const v = opts['ff-ratio'];
            if (v === 'unlimited') gm.setFastForwardRatio(0);
            else if (!isNaN(Number(v))) gm.setFastForwardRatio(Number(v));
          } catch { }
        }
        if (typeof gm.toggleFastForward === 'function') {
          try {
            if (opts['fastForward'] === 'enabled') gm.toggleFastForward(1);
          } catch { }
          if (emu) emu.isFastForward = true;
        }
        // set vsync
        if (typeof gm.setVSync === 'function') {
          try { gm.setVSync(opts['vsync'] === 'disabled' ? false : true); } catch { }
        }
        if (typeof gm.setVariable === 'function' || typeof gm === 'object') {
          for (const [k, v] of Object.entries(opts)) {
            if (k === 'fastForward' || k === 'ff-ratio' || k === 'vsync') continue;
            try { gm.setVariable(k, String(v)); } catch { }
          }
        }
      }
    } catch { }
    //console.log('%c[PSP] Post-boot tweaks applied ✔', 'color:#4f4');
  }

  toggleDisplayAsTable(display: boolean): void {
    this.displayAsTable = display;
  }
   
private sleep(ms: number) {
  return new Promise<void>(resolve => setTimeout(resolve, ms));
}

private nextFrame() {
  return new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
}

private async waitForGamepadsNeutral(stableMs = 120, timeoutMs = 2000): Promise<void> {
  const start = performance.now();
  let neutralSince = 0;

  while (performance.now() - start < timeoutMs) {
    const pads = Array.from(navigator.getGamepads?.() ?? []);
    const busy = pads.some(p =>
      p &&
      (
        p.buttons.some(b => b.pressed || b.value > 0.2) ||
        p.axes.some(a => Math.abs(a) > 0.25)
      )
    );

    if (!busy) {
      if (!neutralSince) neutralSince = performance.now();
      if (performance.now() - neutralSince >= stableMs) return;
    } else {
      neutralSince = 0;
    }

    await this.sleep(16);
  }
}

  /** For Gamepad Selection */
  private enterFileBrowserMode() {
    this.gamepadRouter.setHandler(this.onUiAction);
    this.gamepadRouter.enable();
  }
  /** For Gamepad Selection */
  
private onUiAction = async (action: UiAction) => {
  switch (action) {
    case 'up':
      if (this.fileSearchComponent && !this.fileSearchComponent.displayAsTable) {
        this.fileSearchComponent.moveGridHover(0, -1);
      } else {
        this.selectPrev();
      }
      break;
    case 'down':
      if (this.fileSearchComponent && !this.fileSearchComponent.displayAsTable) {
        this.fileSearchComponent.moveGridHover(0, 1);
      } else {
        this.selectNext();
      }
      break;
    case 'left':
      if (this.fileSearchComponent && !this.fileSearchComponent.displayAsTable) {
        this.fileSearchComponent.moveGridHover(-1, 0);
      } else {
        this.fileSearchComponent?.previousPage();
      }
      break;
    case 'right':
      if (this.fileSearchComponent && !this.fileSearchComponent.displayAsTable) {
        this.fileSearchComponent.moveGridHover(1, 0);
      } else {
        this.fileSearchComponent?.nextPage();
      }
      break;
    case 'confirm':
      if (this._bootingFromGamepad) return;
      this._bootingFromGamepad = true;
      try {
        this.gamepadRouter.disable();
        await this.nextFrame();
        await this.waitForGamepadsNeutral();
        await this.nextFrame();
        await this.nextFrame();
        window.focus();
        this.launchSelectedRom();
      } finally {
        this._bootingFromGamepad = false;
      }
      break;
    case 'cancel':
      break;
    // Optionally keep these for legacy support
    case 'prevPage':
      this.fileSearchComponent?.previousPage();
      break;
    case 'nextPage':
      this.fileSearchComponent?.nextPage();
      break;
  }
};
  /** For Gamepad Selection */
  private selectPrev() {
    this.fileSearchComponent?.scrollToPrevious();
  }
  /** For Gamepad Selection */
  private selectNext() {
    this.fileSearchComponent?.scrollToNext();
  }
  /** For Gamepad Selection */
  private launchSelectedRom() {
    this.fileSearchComponent?.activateHoveredFile();
  }

  /** Build the registry using FileService, once. */
  private buildCoreRegistry(fs: FileService): CoreDescriptor[] {
    return fs.buildCoreRegistry();
  }

  private getSystemCandidatesForFile(fileName: string): SystemCandidate[] {
    const ext = this.normExt(fileName, n => this.fileService.getFileExtension(n));

    const candidates: SystemCandidate[] = [
      { label: 'Auto-detect (recommended)', core: undefined }
    ];

    // Add registry matches for this ext. If the file is a .zip, offer all possible systems
    // because zip archives can contain many different ROM types.
    let matches = [] as { label: string; core?: Core }[];
    if (ext === 'zip') {
      matches = this.CORE_REGISTRY.map(e => ({ label: e.label, core: e.core }));
    } else {
      matches = this.CORE_REGISTRY
        .filter(e => (e.maybeExts ?? []).includes(ext) || (e.exts ?? []).includes(ext))
        .map(e => ({ label: e.label, core: e.core }));
    }
    // Deduplicate by core id + label
    const seen = new Set<string>();
    for (const m of matches) {
      const key = `${m.core}|${m.label}`;
      if (!seen.has(key)) {
        seen.add(key);
        candidates.push(m);
      }
    }

    // Bubble up best guess (romService guess, then regex hint)
    let guessedCore: Core | null = null;

    try {
      const guessedSystem = this.romService?.guessSystemFromFileName(fileName);
      guessedCore = this.systemToCore(guessedSystem as System);
    } catch { }

    if (!guessedCore) {
      // try hint regexes
      const hintHit = this.CORE_REGISTRY.find(e =>
        (e.maybeExts ?? []).includes(ext) && e.hints?.some(r => r.test(fileName))
      );
      guessedCore = hintHit?.core ?? null;
    }

    if (guessedCore) {
      const idx = candidates.findIndex(c => this.normCore(c.core) === this.normCore(guessedCore));
      if (idx > 1) {
        const [hit] = candidates.splice(idx, 1);
        candidates.splice(1, 0, hit);
      }
    }

    return this.fileService.sortCandidatesByExt(ext, candidates);
  }


  private detectCoreEnhanced(fileName: string, forcedCore?: Core): Core {
    if (forcedCore) return forcedCore;

    const ext = this.normExt(fileName, n => this.fileService.getFileExtension(n));

    // 1) Confident extension mapping (fast path)
    for (const entry of this.CORE_REGISTRY) {
      if (entry.exts?.includes(ext)) return entry.core;
    }

    // 2) Ambiguous extensions: use your existing guesser + registry hints 
    const ambiguousExts = new Set(this.CORE_REGISTRY.flatMap(e => e.maybeExts ?? []));
    for (const s of this.fileService.getAmbiguousRomExtensions()) {
      ambiguousExts.add(s);
    }

    if (ambiguousExts.has(ext)) {
      // 2a) Your service guess (best)
      try {
        const guessed = this.romService?.guessSystemFromFileName(fileName);
        const guessedCore = this.systemToCore(guessed);
        if (guessedCore) return guessedCore;
      } catch { }

      // 2b) Regex hint match (good)
      for (const entry of this.CORE_REGISTRY) {
        if ((entry.maybeExts ?? []).includes(ext) && entry.hints?.some(r => r.test(fileName))) {
          return entry.core;
        }
      }

      // 2c) fallback for ambiguous ext
      // If it's ISO, PSP is common; if cue, PS1 accurate is safe; if bin, Genesis is common but PS1 too
      if (ext === 'cue') return 'mednafen_psx_hw';
      if (ext === 'iso') return 'pcsx_rearmed';
      if (ext === 'bin') return 'genesis_plus_gx';
      if (ext === 'chd') return 'pcsx_rearmed';
      if (ext === 'cso') return 'psp';
      if (ext === 'zso' || ext === 'gz' || ext === 'elf') return 'ps2';
    }

    // 3) Final fallback
    return 'mgba';
  }

  /** Map your romService guess strings to a core id. Expand this as your guesser grows. */
  private systemToCore(guessed?: System): Core | null {
    const g = (guessed ?? "").toLowerCase();
    switch (g) {
      case 'psp': return 'psp';
      case 'ps2': return 'ps2';
      case 'ps1':
      case 'psx': return 'pcsx_rearmed';
      case 'saturn': return 'yabause';
      case 'dreamcast': return 'naomi';
      case 'segaMS': return 'smsplus';
      case 'sega_master_system': return 'smsplus';
      case 'segacd':
      case 'sega_cd': return 'genesis_plus_gx';
      case 'genesis':
      case 'megadrive': return 'genesis_plus_gx';
      case '3do': return 'opera';
      case 'n64': return 'parallel_n64';
      case 'gamecube': return 'dolphin';
      case 'gc': return 'dolphin';
      case 'nds': return 'desmume2015';
      case 'nintendods': return 'desmume2015';
      case 'ndsi': return 'desmume2015';
      case 'snes': return 'snes9x';
      case 'nes': return 'fceumm';
      case 'gba': return 'mgba';
      case 'gb':
      case 'gbc': return 'mgba';
      case 'vb': return 'mednafen_vb';
      case 'dos': return 'dosbox';
      default: return null;
    }
  }

  private normExt(fileName: string, getExt: (n: string) => string): string {
    return (getExt(fileName) || '').toLowerCase().trim().replace(/^\./, '');
  }

  private normCore(core?: string | null): string {
    return String(core || '').toLowerCase().trim();
  }

  private tempHideEjsMenu(durationMs: number = 5000): void {
    try {
      const intervalMs = 100;
      const maxWait = 1000;
      let waited = 0;
      const saved = new Set<HTMLElement>();

      const hideOnce = (): boolean => {
        const els = Array.from(document.querySelectorAll('.ejs_menu_bar:not(.ejs_menu_bar_hidden)')) as HTMLElement[];
        if (!els || els.length === 0) return false;
        els.forEach(el => {
          if (!el.dataset['ejsOriginalStyle']) {
            el.dataset['ejsOriginalStyle'] = el.getAttribute('style') ?? '';
          }
          // apply visual hiding while keeping element in DOM and operable by JS
          el.style.transition = 'transform 0.12s ease, opacity 0.12s ease';
          el.style.transform = 'translateY(-9999px)';
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          saved.add(el);
        });
        return true;
      };

      const attempt = () => {
        if (hideOnce()) {
          // restore after durationMs
          setTimeout(() => {
            saved.forEach(el => {
              try {
                // restore original inline style if present
                const orig = el.dataset['ejsOriginalStyle'] ?? '';
                if (orig) {
                  el.setAttribute('style', orig);
                } else {
                  // clear our temporary properties
                  el.style.transition = '';
                  el.style.transform = '';
                  el.style.opacity = '';
                  el.style.pointerEvents = '';
                }
                delete el.dataset['ejsOriginalStyle'];
              } catch { }
            });
          }, durationMs);
        } else {
          waited += intervalMs;
          if (waited < maxWait) {
            setTimeout(attempt, intervalMs);
          }
        }
      };

      attempt();
    } catch (e) {
      console.warn('tempHideEjsMenu failed', e);
    }
  }

  private tmpShowEjsMenu(durationMs: number = 5000): void {
    try {
      const intervalMs = 100;
      const maxWait = 1000;
      let waited = 0;
      const shown = new Set<HTMLElement>();

      const showOnce = (): boolean => {
        const els = Array.from(document.querySelectorAll('.ejs_menu_bar.ejs_menu_bar_hidden')) as HTMLElement[];
        if (!els || els.length === 0) return false;
        els.forEach(el => {
          try { el.classList.remove('ejs_menu_bar_hidden'); } catch { }
          shown.add(el);
        });
        return true;
      };

      const attemptShow = () => {
        if (showOnce()) {
          // restore hidden class after duration
          setTimeout(() => {
            shown.forEach(el => {
              try { el.classList.add('ejs_menu_bar_hidden'); } catch { }
            });
          }, durationMs);
        } else {
          waited += intervalMs;
          if (waited < maxWait) setTimeout(attemptShow, intervalMs);
        }
      };

      attemptShow();
    } catch (e) {
      console.warn('tmpShowEjsMenu failed', e);
    }
  }

  private stableStringToIntId(s: string): number {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  private ejsControlSchemeForCore(core: string): string | undefined {
    switch (core) {
      case 'genesis_plus_gx': return 'sega_genesis';
      case 'smsplus': return 'sega_master_system';
      case 'picodrive': return 'sega32x';
      case 'yabause': return 'segaSaturn';
      case 'beetle_saturn': return 'segaSaturn';
      case 'kronos_saturn': return 'segaSaturn';
      default: return undefined; // let EmulatorJS derive it
    }
  }

  private forceCanvasRelayout(): void {
    console.log('%c[EMU] Forcing canvas relayout ✔', 'color:#4af');
    window.dispatchEvent(new Event('resize'));
  }

  private canUseThreads(core: Core, system: System): boolean {
    // Flycast's WASM build has no pthreads (no PThread/worker glue in it), so
    // asking EmulatorJS for the threaded archive hands it a non-threaded core
    // under a `-thread-wasm.data` name. The upstream project ships exactly two
    // variants: flycast-wasm.data and flycast-legacy-wasm.data.
    if (this.singleThreadedCores.includes(core)) return false;
    if (system === 'psp' || core === 'psp' || core === 'ppsspp') {
      return true;
    }
    return true;
  }

  /** Cores whose WASM build was linked without pthreads. */
  private readonly singleThreadedCores: Core[] = ['flycast', 'naomi'];
  // Fetch user details by IDs using userService
  async fetchSharerDetails(userIds: number[]): Promise<User[]> {
    if (!userIds || !userIds.length) return [];
    const results: User[] = [];
    for (const id of userIds) {
      const user = await this.userService.getUserById(id, this.parentRef?.userCache);
      if (user) results.push(user);
    }
    return results;
  }
}