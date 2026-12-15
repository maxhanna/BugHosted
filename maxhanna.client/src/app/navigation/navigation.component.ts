import { Component, ElementRef, Input, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { MiningService } from '../../services/mining.service';
import { CalendarService } from '../../services/calendar.service';
import { WeatherService } from '../../services/weather.service';
import { AppComponent, isAppComponentName } from '../app.component';
import { CoinValueService } from '../../services/coin-value.service';
import { WordlerService } from '../../services/wordler.service';
import { User } from '../../services/datacontracts/user/user';
import { CalendarEntry } from '../../services/datacontracts/calendar/calendar-entry';
import { MiningRig } from '../../services/datacontracts/crypto/mining-rig';
import { NotificationService } from '../../services/notification.service';
import { UserNotification } from '../../services/datacontracts/notification/user-notification';
import { UserService } from '../../services/user.service';
import { FileService, SearchSuggestions } from '../../services/file.service';
import { ExchangeRate } from '../../services/datacontracts/crypto/exchange-rate';
import { MenuItem } from '../../services/datacontracts/user/menu-item';
import { EnderService } from '../../services/ender.service';
import { BonesService } from '../../services/bones.service';
import { NexusService } from '../../services/nexus.service';
import { TodoService } from '../../services/todo.service';
import { MetaService } from '../../services/meta.service';
import { ArrayService } from '../../services/array.service';
import { RomService } from '../../services/rom.service';
import { FriendService } from '../../services/friend.service';
import { SocialService } from '../../services/social.service';
import { CrawlerService } from '../../services/crawler.service';
import { NewsService } from '../../services/news.service';
import { UserTheme } from '../../services/datacontracts/chat/chat-theme';
import { DigcraftService } from '../../services/digcraft.service';
import { GrandtheftService } from '../../services/grandtheft.service';
import { RacingService } from '../../services/racing.service';
import { SpaceEvolvesService } from '../../services/space-evolves.service';
import { UserEventService } from '../../services/user-event.service';
import { UserEvent } from '../../services/datacontracts/user-event/user-event';
@Component({
  selector: 'app-navigation',
  templateUrl: './navigation.component.html',
  styleUrl: './navigation.component.css',
  standalone: false
})
export class NavigationComponent implements OnInit, OnDestroy {
  @ViewChild('navbar') navbar!: ElementRef<HTMLElement>;
  @ViewChild('toggleNavButton') toggleNavButton!: ElementRef<HTMLElement>;
  @ViewChild('navSearchInputEl') navSearchInputEl?: ElementRef<HTMLInputElement>;
  @Input() user?: User;
  enderActivePlayers: number | null = null;
  enderUserRank: { rank?: number | null, score?: number | null, totalPlayers?: number | null } | null = null;
  private enderInterval: any;
  grandtheftActivePlayers: number | null = null;
  racingActivePlayers: number | null = null;
  spaceEvolvesActivePlayers: number | null = null;
  userEventsRecentCount: number | null = null;
  private readonly friendGameEventsSeen = new Set<string>();
  private readonly friendGameEventWindowMs = 5 * 60 * 1000;
  private readonly friendGameEntryEventTitles: { [key: string]: string } = {
    d2survivors_start: "D2Survivors",
    d2survivors_continue: "D2Survivors",
    grandtheft: "GrandTheft",
    racing: "Racing",
    wordler_start: "Wordler",
    digcraft_play: "DigCraft",
    emulator_play: "Emulator",
    space_evolves: "Space: Evolves",
  };
  digcraftActivePlayers: number | null = null;
  private digcraftInterval: any;
  bonesActivePlayers: number | null = null;
  bonesUserRank: { rank?: number | null, level?: number | null, totalPlayers?: number | null } | null = null;
  private bonesInterval: any;
  nexusActivePlayers: number | null = null;
  nexusUserRank: { rank?: number | null, baseCount?: number | null, totalPlayers?: number | null } | null = null;
  private nexusInterval: any;
  metaActivePlayers: number | null = null;
  private grandtheftInterval: any;
  metaUserRank: { rank?: number | null, level?: number | null, totalPlayers?: number | null } | null = null;
  private metaInterval: any;
  musicTodoCount: number | null = null;
  arrayActivePlayers: number | null = null;
  arrayUserRank: { rank?: number | null, level?: number | null, totalPlayers?: number | null } | null = null;
  private arrayInterval: any;
  emulatorActivePlayers: number | null = null;
  socialTotalPosts: number | null = null;
  artTotalSubmissions: number | null = null;
  crawlerIndexCount: number | null = null;
  todoCount: number | null = null;
  private time20Secs = 20 * 1000;
  private time60Secs = 60 * 1000;
  private time20Mins = 20 * 60 * 1000;
  private time60Mins = 60 * 60 * 1000;
  private _abortController = new AbortController();
  private _gamepadPollActive = false;
  private _gamepadLastButtonStates: boolean[][] = [];
  private _gamepadPollingInterval?: any;
  tradeNotifsCount = 0;
  navbarReady = false;
  navbarCollapsed: boolean = false;
  navSearchTerm = '';
  showNavSearch = true;
  navSuggestions: SearchSuggestions | null = null;
  navSuggestionsLoading = false;
  navSuggestionsOpen = false;
  navSuggestIndex = -1;
  navSearchFocused = false;
  navSearchScrolledAway = false;
  private _navLastScrollY = 0;
  private _navScrollHandler: (() => void) | null = null;
  navRecentSearches: string[] = [];
  navTrendingSearches: string[] = [];
  private _navTrendingFetchedAt = 0;
  private _navPointerDownInPopup = false;
  private _navSuggestDebounce: any = null;
  private _navSuggestSeq = 0;
  isBTCRising = true;
  isLoadingNotifications = false;
  isLoadingTheme = false;
  isLoadingCryptoHub = false;
  isLoadingWordlerStreak = false;
  isLoadingCalendar = false;
  isLoadingEnder = false;
  isLoadingBones = false;
  isLoadingGrandTheft = false;
  isLoadingRacing = false;
  isLoadingSpaceEvolves = false;
  isLoadingUserEvents = false;
  isLoadingDigcraft = false;
  isLoadingNexus = false;
  isLoadingEmulator = false;
  isLoadingMeta = false;
  isLoadingArray = false;
  isLoadingMovies = false;
  isLoadingMusic = false;
  isLoadingTodo = false;
  isLoadingNews = false;
  isLoadingSocial = false;
  isLoadingCrawler = false;
  isLoadingArt = false;
  isLoadingWeather = false;
  isThemeApplied = false;
  movieTodoCount: number | null = null;
  numberOfNotifications = 0;
  showAppSelectionHelp = false;
  preventFetchNotifs = false;
  consecutiveNotificationFetchFailures = 0;
  notificationsServerDown = false;
  notificationTimeoutMs = 30 * 1000; // 30 seconds
  private notificationServerCheckInterval: any;
  defaultTheme = {
    backgroundColor: '#0e0e0e',
    componentBackgroundColor: '#202020',
    secondaryComponentBackgroundColor: '#011300',
    fontColor: '#b0c2b1',
    secondaryFontColor: '#ffffff',
    thirdFontColor: 'cornflowerblue',
    mainHighlightColor: '#3a3a3a',
    mainHighlightColorQuarterOpacity: '#a9a9a9',
    linkColor: 'chartreuse',
    fontSize: 16,
    fontFamily: 'Helvetica, Arial',
    backgroundImage: '',
    name: 'default'
  };
  constructor(public _parent: AppComponent,
    private miningService: MiningService,
    private calendarService: CalendarService,
    private weatherService: WeatherService,
    private coinValueService: CoinValueService,
    private wordlerService: WordlerService,
    private userService: UserService,
    private fileService: FileService,
    private notificationService: NotificationService,
    private enderService: EnderService,
    private bonesService: BonesService,
    private nexusService: NexusService,
    private todoService: TodoService,
    private metaService: MetaService,
    private arrayService: ArrayService,
    private romService: RomService,
    private friendService: FriendService,
    private socialService: SocialService,
    private crawlerService: CrawlerService,
    private grandTheftService: GrandtheftService,
    private digcraftService: DigcraftService,
    private racingService: RacingService,
    private spaceEvolvesService: SpaceEvolvesService,
    private newsService: NewsService,
    private userEventService: UserEventService) { }
  async ngOnInit() {
    this.navbarReady = true;
    // Fetch notifications immediately when component initializes
    // this.getNotifications();
    this.displayAppSelectionHelp();
    // Gamepad polling setup
    this._gamepadLastButtonStates = [];
    this.loadNavSearchPreference();
    // Auto-hide/reveal the fixed search bar as the app grid scrolls.
    this._navScrollHandler = () => this.onNavPageScroll();
    window.addEventListener('scroll', this._navScrollHandler, { passive: true });
  }
  // Scroll-up reveals the bar, scroll-down hides it (past a small threshold),
  // matching mobile app-bar behaviour. The bar stays put while the user is
  // typing or has the suggestion popup open.
  private onNavPageScroll() {
    if (this.navbarCollapsed) return;
    const y = window.scrollY;
    const delta = y - this._navLastScrollY;
    this._navLastScrollY = y;
    if (this.navSearchFocused || this.navSuggestionsOpen) {
      this.navSearchScrolledAway = false;
      return;
    }
    if (Math.abs(delta) < 10) return;
    this.navSearchScrolledAway = delta > 0 && y > 80;
  }
  // Restore the user's show/hide preference for the nav search bar from their
  // saved settings (defaults to visible).
  async loadNavSearchPreference() {
    const userId = this.user?.id ?? this._parent?.user?.id;
    if (!userId) return;
    try {
      const settings = await this.userService.getUserSettings(userId);
      if (settings && settings.showNavSearch !== undefined) {
        this.showNavSearch = settings.showNavSearch;
      }
    } catch (e) {
      console.error('Error loading nav search preference:', e);
    }
    // Reopen the nav page with whatever app search term was last used — the
    // user id is guaranteed here, so the per-user key is always correct.
    this.restoreNavSearchTerm();
  }
  toggleNavSearch() {
    this.showNavSearch = !this.showNavSearch;
    this.navSearchScrolledAway = false;
    if (!this.showNavSearch) {
      this.navSearchTerm = '';
      this.persistNavSearchTerm('');
    }
    const userId = this.user?.id ?? this._parent?.user?.id;
    if (userId) {
      this.userService.updateUserSettings(userId, [{ settingName: 'show_nav_search', value: this.showNavSearch }]);
    }
  }
  // True when the item should be shown given the current search term (matched
  // against both the raw title and its pretty display name).
  matchesNavSearch(title: string): boolean {
    const term = this.navSearchTerm.trim().toLowerCase();
    if (!term) return true;
    return title.toLowerCase().includes(term)
      || this.cleanItemTitle(title).toLowerCase().includes(term);
  }
  // Debounced suggestion fetch — fires ~250ms after the user stops typing, and
  // only for terms of 2+ characters. A sequence counter drops stale responses
  // so a slow older request can never overwrite a newer one.
  onNavSearchInput() {
    if (this._navSuggestDebounce) clearTimeout(this._navSuggestDebounce);
    const term = this.navSearchTerm.trim();
    this.persistNavSearchTerm(term);
    this.navSuggestIndex = -1;
    if (term.length < 2) {
      this.navSuggestions = null;
      this.navSuggestionsLoading = false;
      // An empty/too-short term falls back to the recent + trending view while
      // the input still has focus; otherwise the popup just closes.
      this.navSuggestionsOpen = this.navSearchFocused;
      if (term.length === 0 && this.navSearchFocused) {
        this.ensureEmptySuggestions();
      }
      return;
    }
    this.navSuggestionsOpen = true;
    this.navSuggestionsLoading = true;
    const seq = ++this._navSuggestSeq;
    this._navSuggestDebounce = setTimeout(async () => {
      const userId = this.user?.id ?? this._parent?.user?.id ?? 0;
      const result = await this.fileService.suggest(this.navSearchTerm.trim(), userId);
      if (seq !== this._navSuggestSeq) return; // stale response — ignore
      this.navSuggestions = result;
      this.navSuggestionsLoading = false;
      this.navSuggestionsOpen = true;
      this.navSuggestIndex = -1;
    }, 250);
  }
  clearNavSearch() {
    this.navSearchTerm = '';
    this.persistNavSearchTerm('');
    this.navSuggestions = null;
    this.navSuggestionsLoading = false;
    this.navSuggestionsOpen = false;
    this.navSuggestIndex = -1;
  }
  // Apps from the full catalog the user has NOT added to their nav yet — so
  // searching "conversion" surfaces an app like that even before the user pins
  // it. Matched against both the title and the description text, deduped
  // (catalog has a couple of duplicate titles) and capped at 6 rows.
  get navUnaddedApps(): MenuItem[] {
    const term = this.navSearchTerm.trim().toLowerCase();
    if (term.length < 2) return [];
    const added = new Set((this._parent?.userSelectedNavigationItems ?? []).map(x => x.title));
    // Only suggest apps that can actually be added and opened — the catalog is
    // the descriptive help text, the navigable universe is navigationItems.
    const navigable = new Set((this._parent?.navigationItems ?? []).map(x => x.title));
    const catalog = this._parent?.navigationItemDescriptions ?? [];
    const seen = new Set<string>();
    const out: MenuItem[] = [];
    for (const item of catalog) {
      if (!navigable.has(item.title) || added.has(item.title) || seen.has(item.title)) continue;
      const content = (item.content ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      const hay = (item.title + ' ' + content).toLowerCase();
      if (!hay.includes(term)) continue;
      seen.add(item.title);
      out.push({ ...item, content });
      if (out.length >= 6) break;
    }
    return out;
  }
  // Add an unadded app to the user's nav (persisted via the same endpoint the
  // settings' add-menu-items section uses) and open it immediately. Mirrors
  // update-user-settings' selectMenuIcon so both surfaces behave identically.
  openUnaddedApp(item: MenuItem) {
    const parent = this._parent;
    const term = this.navSearchTerm.trim();
    this.recordNavSearch(term);
    if (!parent) {
      this.clearNavSearch();
      return;
    }
    // Guard against double-click / double-add before the popup re-renders.
    const alreadyAdded = parent.userSelectedNavigationItems.some(x => x.title === item.title);
    if (!alreadyAdded) {
      parent.userSelectedNavigationItems.push(new MenuItem(parent.user?.id ?? 0, item.title));
    }
    if (!parent.user || !parent.user.id) {
      // Same parity as the settings' app selection: keep it for this session
      // but tell the user it won't persist until they log in.
      if (!alreadyAdded) {
        parent.showNotification("You must be logged in to persist menu selections.");
      }
    } else if (!alreadyAdded) {
      this.userService.addMenuItem(parent.user.id, [item.title]).then(res => {
        if (res) parent.showNotification(res);
      });
    }
    if (isAppComponentName(item.title)) {
      parent.createComponent(item.title);
    } else {
      parent.showNotification('Invalid component type received. Returned to menu.');
    }
    this.clearNavSearch();
  }
  // '12 of 40 apps' — how many of the currently visible nav items match the
  // active search term (same visibility filter the navLinkDiv *ngIf uses).
  get navSearchMatchLabel(): string {
    const items = this._parent?.navigationItems;
    if (!items || !items.length || !this.navSearchTerm.trim()) return '';
    let total = 0;
    let match = 0;
    for (const item of items) {
      // navbarCollapsed is always false here — the whole search bar is hidden
      // when the nav is collapsed.
      if (!this.menuIconsIncludes(item.title)
        && item.title !== 'User' && item.title !== 'UpdateUserSettings') continue;
      total++;
      if (this.matchesNavSearch(item.title)) match++;
    }
    return `${match} of ${total} apps`;
  }
  // The nav app-search term is remembered per-user in localStorage so reopening
  // the nav page restores what you were searching for.
  private navSearchTermStorageKey(): string {
    return 'bh_nav_search_term_' + this.navUserId();
  }
  private persistNavSearchTerm(term: string) {
    try {
      const t = (term || '').trim();
      if (t) {
        localStorage.setItem(this.navSearchTermStorageKey(), t);
      } else {
        localStorage.removeItem(this.navSearchTermStorageKey());
      }
    } catch { }
  }
  private restoreNavSearchTerm() {
    try {
      const saved = localStorage.getItem(this.navSearchTermStorageKey());
      if (saved) this.navSearchTerm = saved;
    } catch { }
  }
  // The popup opens on focus even with an empty term: load the user's recents
  // (instant, localStorage) and fetch site trending (cached ~5 min).
  onNavSearchFocus() {
    this.navSearchFocused = true;
    if (this.navSearchTerm.trim().length === 0) {
      this.navSuggestionsOpen = true;
      this.navSuggestions = null;
      this.navSuggestionsLoading = false;
      this.ensureEmptySuggestions();
    }
  }
  onNavSearchBlur() {
    this.navSearchFocused = false;
    // Give an in-popup mousedown → click time to land before closing. The
    // pointer flag (set on popup mousedown/mouseup) keeps the popup open while
    // interacting with it without blocking scrollbar drags or text selection.
    setTimeout(() => {
      if (!this.navSearchFocused && !this._navPointerDownInPopup) {
        this.closeNavSuggestions();
      }
    }, 120);
  }
  onNavSuggestPopupPointerDown() {
    this._navPointerDownInPopup = true;
  }
  onNavSuggestPopupPointerUp() {
    this._navPointerDownInPopup = false;
  }
  private ensureEmptySuggestions() {
    this.loadNavRecentSearches();
    this.loadNavTrending();
  }
  private navUserId(): number {
    return this.user?.id ?? this._parent?.user?.id ?? 0;
  }
  private loadNavRecentSearches() {
    try {
      const raw = localStorage.getItem('bh_nav_recent_searches_' + this.navUserId());
      const list = raw ? JSON.parse(raw) : [];
      this.navRecentSearches = Array.isArray(list)
        ? list.filter((s: any) => typeof s === 'string' && s.trim().length > 0)
        : [];
    } catch {
      this.navRecentSearches = [];
    }
  }
  private saveNavRecentSearches() {
    try {
      localStorage.setItem('bh_nav_recent_searches_' + this.navUserId(), JSON.stringify(this.navRecentSearches));
    } catch { }
  }
  private recordNavSearch(term: string) {
    const t = (term || '').trim();
    if (!t) return;
    this.navRecentSearches = [t, ...this.navRecentSearches.filter(x => x.toLowerCase() !== t.toLowerCase())].slice(0, 10);
    this.saveNavRecentSearches();
    this.fileService.recordSearch(t, 'nav', this.navUserId() || undefined);
  }
  clearNavRecentSearches(event?: Event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    this.navRecentSearches = [];
    this.saveNavRecentSearches();
    this.navSearchInputEl?.nativeElement.focus();
  }
  private async loadNavTrending() {
    const now = Date.now();
    if (this._navTrendingFetchedAt && now - this._navTrendingFetchedAt < 5 * 60 * 1000 && this.navTrendingSearches.length) return;
    try {
      const res = await this.fileService.getTrending(undefined, 6);
      this.navTrendingSearches = Array.isArray(res)
        ? res.map((r: any) => r?.query).filter((q: any) => typeof q === 'string' && q.trim().length > 0)
        : [];
      this._navTrendingFetchedAt = Date.now();
    } catch {
      this.navTrendingSearches = [];
    }
  }
  applyNavTerm(term: string) {
    const t = (term || '').trim();
    if (!t) return;
    this.recordNavSearch(t);
    this.navSearchTerm = t;
    this.navSuggestIndex = -1;
    this.onNavSearchInput();
    this.navSearchInputEl?.nativeElement.focus();
  }
  private closeNavSuggestions() {
    this.navSuggestionsOpen = false;
    this.navSuggestIndex = -1;
  }
  // Flat list of the empty-focused suggestions (recents first, then trending)
  // so keyboard navigation can address them with the same single index.
  getNavEmptyFlat(): string[] {
    return [...this.navRecentSearches, ...this.navTrendingSearches];
  }
  // A file suggestion that lives under the roms directory — surfaced as a
  // separate 'emulation' suggestion so it can launch the emulator on that game
  // while the plain file suggestion (MediaViewer) stays available.
  isRomSuggestion(f: any): boolean {
    return !!f && !!f.folderPath && f.folderPath.toLowerCase().includes('roms');
  }
  getEmulationFiles(): any[] {
    return this.navSuggestions?.files?.filter(f => this.isRomSuggestion(f)) ?? [];
  }
  /** Actual console icon for an emulation suggestion (the NES/SNES/GBA badge,
   *  etc.) derived from the ROM's file extension — shared mapping with the
   *  emulator and file search. Falls back to the generic joystick. */
  getEmulationIcon(g: any): string | undefined {
    if (!g) return undefined;
    const name = g.name || g.title || '';
    return this.fileService.getSystemIconUrl(this.fileService.getFileExtension(name));
  }
  // Flat, display-ordered list of every current suggestion so keyboard
  // navigation can address them with a single index across all groups.
  private getNavSuggestFlat(): { type: 'file' | 'post' | 'comment' | 'news' | 'favourite' | 'app' | 'emulation', item: any }[] {
    const out: { type: 'file' | 'post' | 'comment' | 'news' | 'favourite' | 'app' | 'emulation', item: any }[] = [];
    // Apps group sits first in the popup, so it leads the flat keyboard list.
    for (const a of this.navUnaddedApps) out.push({ type: 'app', item: a });
    if (!this.navSuggestions) return out;
    for (const f of this.navSuggestions.files) out.push({ type: 'file', item: f });
    for (const g of this.getEmulationFiles()) out.push({ type: 'emulation', item: g });
    for (const p of this.navSuggestions.posts) out.push({ type: 'post', item: p });
    for (const c of this.navSuggestions.comments) out.push({ type: 'comment', item: c });
    for (const n of this.navSuggestions.news) out.push({ type: 'news', item: n });
    for (const fa of this.navSuggestions.favourites) out.push({ type: 'favourite', item: fa });
    return out;
  }
  // Base index (in the flat list) where the given group starts, so the
  // template can compute each row's global index: offset + row index.
  navSuggestGroupOffset(group: 'files' | 'posts' | 'comments' | 'news' | 'favourites' | 'emulation'): number {
    const apps = this.navUnaddedApps.length;
    const files = this.navSuggestions?.files?.length ?? 0;
    const emulation = this.getEmulationFiles().length;
    switch (group) {
      case 'files': return apps;
      case 'emulation': return apps + files;
      case 'posts': return apps + files + emulation;
      case 'comments': return apps + files + emulation + this.navSuggestions!.posts.length;
      case 'news': return apps + files + emulation + this.navSuggestions!.posts.length + this.navSuggestions!.comments.length;
      case 'favourites': return apps + files + emulation + this.navSuggestions!.posts.length + this.navSuggestions!.comments.length + this.navSuggestions!.news.length;
    }
    return 0;
  }
  onNavSearchKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      if (this.navSuggestionsOpen) {
        event.preventDefault();
        this.closeNavSuggestions();
      }
      return;
    }
    if (!this.navSuggestionsOpen || this.navSuggestionsLoading) return;
    const emptyMode = this.navSearchTerm.trim().length === 0;
    const flat: any[] = emptyMode ? this.getNavEmptyFlat() : this.getNavSuggestFlat();
    if (flat.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.navSuggestIndex = this.navSuggestIndex < flat.length - 1 ? this.navSuggestIndex + 1 : 0;
      this.scrollNavActiveIntoView();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.navSuggestIndex = this.navSuggestIndex > 0 ? this.navSuggestIndex - 1 : flat.length - 1;
      this.scrollNavActiveIntoView();
    } else if (event.key === 'Enter') {
      const entry = flat[this.navSuggestIndex];
      if (entry !== undefined && entry !== null) {
        event.preventDefault();
        if (emptyMode) {
          this.applyNavTerm(entry as string);
        } else {
          this.openSuggestion(entry.type, entry.item);
        }
      } else if (!emptyMode) {
        const t = this.navSearchTerm.trim();
        if (t.length >= 2) {
          event.preventDefault();
          this.recordNavSearch(t);
          this.closeNavSuggestions();
        }
      }
    }
  }
  private scrollNavActiveIntoView() {
    try {
      const el = document.getElementById('navSuggestItem' + this.navSuggestIndex);
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch { }
  }
  openSuggestion(type: 'file' | 'post' | 'comment' | 'news' | 'favourite' | 'app' | 'emulation', item: any) {
    if (type === 'app') {
      this.openUnaddedApp(item as MenuItem);
      return;
    }
    const term = this.navSearchTerm.trim();
    this.recordNavSearch(term);
    if (type === 'file') {
      this._parent.createComponent('MediaViewer', { fileId: item.id, isLoadedFromURL: true });
    } else if (type === 'emulation') {
      this._parent.createComponent('Emulator', { presetRomName: item.name, presetRomId: item.id });
    } else if (type === 'post') {
      this._parent.createComponent('Social', { storyId: item.id });
    } else if (type === 'comment') {
      if (item.storyId) {
        this._parent.createComponent('Social', { storyId: item.storyId });
      } else if (item.fileId) {
        this._parent.createComponent('Files', { fileId: item.fileId });
      }
    } else if (type === 'news') {
      this._parent.createComponent('News', { defaultSearch: term });
    } else if (type === 'favourite') {
      this._parent.createComponent('Favourites', { inputSearchTerm: term });
    }
    this.clearNavSearch();
  }
  ngOnDestroy() {
    console.log("destroying navbar, stopping notifications");
    this.showAppSelectionHelp = false;
    this.stopNotifications();
    this._gamepadPollActive = false;
    cancelAnimationFrame(this._gamepadPollingInterval);
    if (this._navScrollHandler) {
      window.removeEventListener('scroll', this._navScrollHandler);
      this._navScrollHandler = null;
    }
  }
  async refreshCounts() {
    console.log("Refreshing navigation counts immediately");
    this.clearAllNotificationTimers();
    this.isLoadingNotifications = false;
    this.isLoadingTheme = false;
    this.isLoadingCryptoHub = false;
    this.isLoadingWordlerStreak = false;
    this.isLoadingCalendar = false;
    this.isLoadingEnder = false;
    this.isLoadingBones = false;
    this.isLoadingMeta = false;
    this.isLoadingGrandTheft = false;
    this.isLoadingRacing = false;
    this.isLoadingNexus = false;
    this.isLoadingEmulator = false;
    this.isLoadingMusic = false;
    this.isLoadingTodo = false;
    this.isLoadingNews = false;
    this.isLoadingSocial = false;
    this.isLoadingCrawler = false;
    this.isLoadingArt = false;
    this.isLoadingWeather = false;
    this.isLoadingArray = false;
    this.isLoadingMovies = false;
    this.resetLastRunTimestamps();
    await this.getNotifications();
  }
  private resetLastRunTimestamps() {
    const keysToReset = [
      'notificationInfo', 'appealsInfo', 'weatherInfo', 'cryptoHub', 'calendarInfo',
      'wordler', 'ender', 'bones', 'digcraft', 'nexus', 'meta',
      'music', 'todo', 'array', 'emulation', 'social', 'art',
      'crawler', 'newsCount', 'theme', 'grandTheft', 'racing', 'movie', 'friendGameEvents'
    ];
    keysToReset.forEach(key => {
      if (this._parent?.lastRunTimestamps) {
        this._parent.lastRunTimestamps[key] = 0;
      }
    });
  }
  clearNotifications() {
    const itemsToClear = [
      "Crypto-Hub",
      "Notification",
      "Calendar",
      "Chat",
      "Weather",
      "Wordler"
    ];
    itemsToClear.forEach(title => {
      const item = this._parent.navigationItems.find(x => x.title === title);
      if (item) {
        item.content = '';
      }
    });
  }
  async getNotifications() {
    if (this.notificationsServerDown || this.preventFetchNotifs) {
      console.warn('Skipping notification fetch because server is down or fetch is currently prevented');
      return;
    }
    if (!this._parent) {
      console.warn('Skipping notification fetch because user is not logged in');
      return;
    }
    if (this._parent.isUploadingFile) {
      return;
    }
    console.log("fetch notifications");
    this._parent.notificationsActive = true;
    const tasks: Promise<unknown>[] = [
      Promise.resolve(this.getCurrentWeatherInfo()),
      Promise.resolve(this.getCalendarInfo()),
      Promise.resolve(this.getCryptoHubInfo()),
      Promise.resolve(this.getNewsCountInfo()),
      Promise.resolve(this.getNotificationInfo()),
      Promise.resolve(this.getAppealsInfo()),
      Promise.resolve(this.getWordlerStreakInfo()),
      Promise.resolve(this.getEnderPlayerInfo()),
      Promise.resolve(this.getNexusPlayerInfo()),
      Promise.resolve(this.getMetaPlayerInfo()),
      Promise.resolve(this.getMusicInfo()),
      Promise.resolve(this.getTodoInfo()),
      Promise.resolve(this.getArrayPlayerInfo()),
      Promise.resolve(this.getEmulatorPlayerInfo()),
      Promise.resolve(this.getSocialInfo()),
      Promise.resolve(this.getArtInfo()),
      Promise.resolve(this.getCrawlerInfo()),
      Promise.resolve(this.getThemeInfo()),
      Promise.resolve(this.getBonesPlayerInfo()),
      Promise.resolve(this.getGrandTheftPlayerInfo()),
      Promise.resolve(this.getRacingPlayerInfo()),
      Promise.resolve(this.getSpaceEvolvesPlayerInfo()),
      Promise.resolve(this.getUserEventsInfo()),
      Promise.resolve(this.getFriendGameEventsInfo()),
      Promise.resolve(this.getDigcraftPlayerInfo()),
      Promise.resolve(this.getMovieInfo())
    ].map(p =>
      p.catch(err => {
        console.error('Concurrent task failed:', err);
      })
    );
    await Promise.allSettled(tasks);
    if (this._parent.notificationsPausedAt) {
      const pausedDuration = Date.now() - this._parent.notificationsPausedAt;
      try {
        for (const k of Object.keys(this._parent.lastRunTimestamps)) {
          this._parent.lastRunTimestamps[k] = (this._parent.lastRunTimestamps[k] ?? 0) + pausedDuration;
        }
      } catch (e) {
        console.error('Error adjusting lastRunTimestamps after pause', e);
      }
      this._parent.notificationsPausedAt = null;
    }
    if (!this._gamepadPollActive) {
      this._gamepadPollActive = true;
      this._startGamepadPolling();
    }
    this.scheduleRecurring('notificationInfo', () => { if (this._parent.notificationsActive) this.getNotificationInfo(); }, this.time20Secs);
    this.scheduleRecurring('appealsInfo', () => { if (this._parent.notificationsActive) this.getAppealsInfo(); }, this.time20Secs);
    this.scheduleRecurring('weatherInfo', () => { if (this._parent.notificationsActive) this.getCurrentWeatherInfo(); }, this.time20Mins);
    this.scheduleRecurring('cryptoHub', () => { if (this._parent.notificationsActive) this.getCryptoHubInfo(); }, this.time20Mins);
    this.scheduleRecurring('calendarInfo', () => { if (this._parent.notificationsActive) this.getCalendarInfo(); }, this.time20Mins);
    this.scheduleRecurring('wordler', () => { if (this._parent.notificationsActive) this.getWordlerStreakInfo(); }, this.time60Mins);
    this.scheduleRecurring('ender', () => { if (this._parent.notificationsActive) this.getEnderPlayerInfo(); }, this.time60Secs);
    this.scheduleRecurring('bones', () => { if (this._parent.notificationsActive) this.getBonesPlayerInfo(); }, this.time60Secs);
    this.scheduleRecurring('digcraft', () => { if (this._parent.notificationsActive) this.getDigcraftPlayerInfo(); }, this.time60Secs);
    this.scheduleRecurring('grandTheft', () => { if (this._parent.notificationsActive) this.getGrandTheftPlayerInfo(); }, this.time60Secs);
    this.scheduleRecurring('racing', () => { if (this._parent.notificationsActive) this.getRacingPlayerInfo(); }, this.time60Secs);
    this.scheduleRecurring('spaceEvolves', () => { if (this._parent.notificationsActive) this.getSpaceEvolvesPlayerInfo(); }, this.time60Secs);
    this.scheduleRecurring('userEvents', () => { if (this._parent.notificationsActive) this.getUserEventsInfo(); }, this.time60Secs);
    this.scheduleRecurring('friendGameEvents', () => { if (this._parent.notificationsActive) this.getFriendGameEventsInfo(); }, this.time60Secs);
    this.scheduleRecurring('nexus', () => { if (this._parent.notificationsActive) this.getNexusPlayerInfo(); }, this.time60Secs);
    this.scheduleRecurring('meta', () => { if (this._parent.notificationsActive) this.getMetaPlayerInfo(); }, this.time60Secs);
    this.scheduleRecurring('music', () => { if (this._parent.notificationsActive) this.getMusicInfo(); }, this.time60Mins);
    this.scheduleRecurring('todo', () => { if (this._parent.notificationsActive) this.getTodoInfo(); }, this.time60Mins);
    this.scheduleRecurring('array', () => { if (this._parent.notificationsActive) this.getArrayPlayerInfo(); }, this.time60Secs);
    this.scheduleRecurring('emulation', () => { if (this._parent.notificationsActive) this.getEmulatorPlayerInfo(); }, this.time60Secs);
    this.scheduleRecurring('social', () => { if (this._parent.notificationsActive) this.getSocialInfo(); }, this.time60Mins);
    this.scheduleRecurring('art', () => { if (this._parent.notificationsActive) this.getArtInfo(); }, this.time60Mins);
    this.scheduleRecurring('crawler', () => { if (this._parent.notificationsActive) this.getCrawlerInfo(); }, this.time60Mins);
    this.scheduleRecurring('newsCount', () => { if (this._parent.notificationsActive) this.getNewsCountInfo(); }, this.time60Mins);
  }
  stopNotifications() {
    try {
      console.log("stopping notifs")
      this._parent.notificationsActive = false;
      this._parent.notificationsPausedAt = Date.now();
      this.preventFetchNotifs = true;
      setTimeout(() => {
        this.preventFetchNotifs = false;
      }, 5000);
      this._gamepadPollActive = false;
      // clear any active timers/timeouts/intervals
      this.clearAllNotificationTimers();
    } catch (error) {
      console.error('Error stopping notifications:', error);
    }
  }
  private clearAllNotificationTimers() {
    try {
      for (const k of Object.keys(this._parent.notificationTimers)) {
        const t = this._parent.notificationTimers[k];
        if (t.timeout) { clearTimeout(t.timeout); }
        if (t.interval) { clearInterval(t.interval); }
      }
    } catch (e) {
      console.error('Error clearing notification timers', e);
    }
    this._parent.notificationTimers = {};
  }
  // Schedule a recurring task that accounts for elapsed time since the last run.
  // If the task is overdue, it will run immediately and then at normal intervals.
  private scheduleRecurring(key: string, fn: () => void, intervalMs: number) {
    // clear existing timers for key
    const existing = this._parent.notificationTimers[key];
    if (existing) {
      if (existing.timeout) clearTimeout(existing.timeout);
      if (existing.interval) clearInterval(existing.interval);
    }
    const last = this._parent.lastRunTimestamps.hasOwnProperty(key) ? this._parent.lastRunTimestamps[key] : undefined;
    const now = Date.now();
    // If we've never run this task before, schedule first run after a full interval (do not run immediately)
    if (last === undefined || last === 0) {
      const to = setTimeout(() => {
        try { fn(); } catch (e) { console.error(e); }
        this.updateLastRunTimestamp(key);
        const iv = setInterval(() => { try { fn(); } catch (e) { console.error(e); } this.updateLastRunTimestamp(key); }, intervalMs);
        this._parent.notificationTimers[key] = { interval: iv };
      }, intervalMs);
      this._parent.notificationTimers[key] = { timeout: to };
      return;
    }
    const since = now - last;
    const remaining = intervalMs - since;
    if (remaining <= 0) {
      try { fn(); } catch (e) { console.error(e); }
      this.updateLastRunTimestamp(key);
      const iv = setInterval(() => { try { fn(); } catch (e) { console.error(e); } this.updateLastRunTimestamp(key); }, intervalMs);
      this._parent.notificationTimers[key] = { interval: iv };
    } else {
      const to = setTimeout(() => {
        try { fn(); } catch (e) { console.error(e); }
        this.updateLastRunTimestamp(key);
        const iv = setInterval(() => { try { fn(); } catch (e) { console.error(e); } this.updateLastRunTimestamp(key); }, intervalMs);
        this._parent.notificationTimers[key] = { interval: iv };
      }, remaining);
      this._parent.notificationTimers[key] = { timeout: to };
    }
  }
  private debounce<T extends (...args: any[]) => any>(func: T, wait: number): (...args: Parameters<T>) => void {
    let timeout: any;
    return (...args: Parameters<T>) => {
      clearTimeout(timeout);
      timeout = setTimeout(() => func.apply(this, args), wait);
    };
  }
  debouncedRestartNotifications = this.debounce(() => {
    if (this.navbarCollapsed) {
      return;
    }
    this.getNotifications();
  }, 5000);
  restartNotifications() {
    // Reset any notification timers to restart fresh
    this.clearAllNotificationTimers();
    this.stopNotifications();
    // Fetch fresh data immediately to ensure no stale values
    this.refreshCounts();
    // Restart the notification polling
    this.getNotifications();
  }
  setNotificationNumber(notifs?: number, notification?: UserNotification) {
    if (notifs !== undefined) {
      this.numberOfNotifications = notifs;
    }
    if (this._parent?.navigationItems) {
      const notificationNavItem = this._parent.navigationItems.find(x => x.title === "Notifications");
      if (this.hasUserSelectedNavItem("Notifications") && notificationNavItem) {
        notificationNavItem.content = this.numberOfNotifications.toString();
      }
      if (notifs == 0) {
        const chatNavItem = this._parent?.navigationItems?.find(x => x.title === "Chat");
        if (chatNavItem && this.hasUserSelectedNavItem("Chat")) {
          chatNavItem.content = '';
        }
      } else {
        if (notification?.chatId) {
          const notificationItem = this._parent.navigationItems.find(x => x.title === "Chat");
          if (notificationItem && notification.isRead) {
            notificationItem.content = parseInt(notificationItem.content ?? '1') - 1 == 0 ? '' : (parseInt(notificationItem.content ?? '1') - 1 + '');
          } else if (notificationItem && !notification.isRead) {
            notificationItem.content = (parseInt(notificationItem.content?.trim() ?? '0') || 0) + 1 + '';
          }
        }
      }
    }
  }
  async getNotificationInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (!this._parent || !this._parent.user || this._parent.isUploadingFile || this.navbarCollapsed) {
      return;
    }
    if (this._parent.isUploadingFile) {
      return;
    }
    if (this._parent.lastRunTimestamps['notificationInfo']
      && Date.now() - this._parent.lastRunTimestamps['notificationInfo'] < this.time20Secs) {
      return;
    }
    this.isLoadingNotifications = true;
    try {
      // race the notification fetch against a timeout to detect slow or hung server
      const timeoutPromise = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Timeout')), this.notificationTimeoutMs));
      const res = await Promise.race([
        this.notificationService.getNotifications(this._parent.user.id ?? 0, sig) as Promise<UserNotification[]>,
        timeoutPromise
      ]) as UserNotification[];
      // If fetch succeeded after previously being marked server-down, recover
      if (this.notificationsServerDown) {
        this.resetNotificationsServerDown();
      }
      if (res) {
        const currentTradeNotifsCount = res.filter(x => x.text?.includes("Executed Trade") && x.isRead == false).length;
        const latestTradeNotif = res.find(x => x.text?.includes("Executed Trade") && x.isRead == false);
        if (currentTradeNotifsCount > this.tradeNotifsCount) {
          this._parent.showNotification(latestTradeNotif?.text);
        }
        this.tradeNotifsCount = currentTradeNotifsCount;
        const chatItem = this._parent.navigationItems.find(x => x.title === "Chat");
        const chatItemContent = chatItem?.content ?? "0";
        const currentChatNotifCount = parseInt(chatItemContent, 10) || 0;
        this.numberOfNotifications = res.filter(x => x.isRead == false).length;
        this._parent.navigationItems.filter(x => x.title == "Notifications")[0].content = this.numberOfNotifications + "";
        if (this._parent.userSelectedNavigationItems.find(x => x.title == "Chat")) {
          const numberOfChatNotifs = res.filter(x => x.chatId && x.isRead == false).length;
          // Active friends online (last_seen within past 10 minutes to match isUserOnline logic)
          let activeFriends = 0;
          const uid = this._parent.user?.id ?? 0;
          if (uid > 0) {
            try {
              const activeFriendRes: any = await this.friendService.getActiveFriendCount(uid, 10, sig);
              activeFriends = activeFriendRes?.count ?? 0;
            } catch { activeFriends = 0; }
          }
          if (numberOfChatNotifs) {
            if (currentChatNotifCount < numberOfChatNotifs) {
              this._parent.showNotification(`${numberOfChatNotifs - currentChatNotifCount} New chat message${numberOfChatNotifs > 1 ? 's' : ''}.`);
            }
            const suffix = activeFriends > 0 ? ` #${activeFriends}` : '';
            this._parent.navigationItems.filter(x => x.title == "Chat")[0].content = numberOfChatNotifs + suffix;
          } else {
            // If no chat notifications, show only active friends count if > 0
            this._parent.navigationItems.filter(x => x.title == "Chat")[0].content = activeFriends > 0 ? `#${activeFriends}` : '';
          }
        }
      } else {
        this._parent.navigationItems.filter(x => x.title == "Notifications")[0].content = '';
      }
    } catch (error) {
      console.error('Error fetching notifications:', error);
      // treat timeout or repeated errors as server-down for notifications
      this.consecutiveNotificationFetchFailures++;
      if (this.consecutiveNotificationFetchFailures >= 1 && !this.notificationsServerDown) {
        this.announceNotificationsServerDown();
      }
    }
    this.isLoadingNotifications = false;
    this.updateLastRunTimestamp('notificationInfo');
  }
  async getAppealsInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    const user = this._parent?.user;
    if (!user || this._parent.isUploadingFile || this.navbarCollapsed) return;
    // Only admins/moderators have the Moderator panel — skip everyone else.
    if (user.id !== 1 && user.role !== 'moderator') return;
    if (this._parent.lastRunTimestamps['appealsInfo']
      && Date.now() - this._parent.lastRunTimestamps['appealsInfo'] < this.time20Secs) {
      return;
    }
    try {
      const sessionToken = await this._parent.getSessionToken();
      const appeals = await this.userService.getAppeals(user.id ?? 0, sessionToken);
      const moderatorNavItem = this._parent.navigationItems.find(x => x.title === 'Moderator');
      if (moderatorNavItem) {
        const pendingCount = (appeals ?? []).filter((a: any) => !a.resolution).length;
        moderatorNavItem.content = pendingCount > 0 ? pendingCount.toString() : '';
      }
    } catch (error) {
      console.error('Error fetching appeals count:', error);
    }
    this.updateLastRunTimestamp('appealsInfo');
  }
  announceNotificationsServerDown() {
    this.closeNotifications();
    this.clearNotifications();
    this.stopNotifications();
    this.notificationsServerDown = true;
    this.preventFetchNotifs = true;
    // show server down message in UI and as a transient notification
    if (!this._parent.isUploadingFile && !this._parent.preventShowSecurityPopup) {
      this._parent.showNotification('Server down');
    }
    // start periodic check to see when server is back up
    if (this.notificationServerCheckInterval) {
      clearInterval(this.notificationServerCheckInterval);
    }
    this.notificationServerCheckInterval = setInterval(async () => {
      try {
        const up = await this._parent?.isServerUp();
        if (up && up > 0) {
          this.preventFetchNotifs = false;
          this.resetNotificationsServerDown();
          // resume fetching
          this.debouncedRestartNotifications();
        }
      } catch (e) {
        // ignore and keep polling
      }
    }, 10000);
  }
  private resetNotificationsServerDown() {
    const wasDown = !!this.notificationsServerDown;
    this.notificationsServerDown = false;
    this.preventFetchNotifs = false;
    this.consecutiveNotificationFetchFailures = 0;
    if (this.notificationServerCheckInterval) { clearInterval(this.notificationServerCheckInterval); this.notificationServerCheckInterval = null; }
    return wasDown;
  }
  async getThemeInfo(userId?: number) {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (!userId && this._parent.lastRunTimestamps['theme'] && Date.now() - this._parent.lastRunTimestamps['theme'] < this.time20Mins) {
      console.log('Theme info fetched recently, skipping fetch');
      return;
    }
    if (!userId && this.isThemeApplied) {
      console.log('Theme already applied, skipping fetch');
      return;
    }
    if (!this._parent?.user?.id && !userId) {
      this.applyDefaultTheme();
      return;
    }
    this.isLoadingTheme = true;
    try {
      const theme = await this.userService.getTheme(userId ?? this._parent?.user?.id ?? 0, sig);
      if (theme) {
        this.applyThemeToCSS(theme);
      } else {
        this.applyDefaultTheme();
      }
    } catch (error) {
      console.error('Error fetching theme data:', error);
    }
    this.isLoadingTheme = false;
    this.updateLastRunTimestamp('theme');
  }
  private applyDefaultTheme() {
    document.documentElement.style.setProperty('--main-background-image-url', this.defaultTheme.backgroundImage);
    document.body.style.backgroundImage = ``;
    document.documentElement.style.setProperty('--main-bg-color', this.defaultTheme.backgroundColor);
    document.documentElement.style.setProperty('--component-background-color', this.defaultTheme.componentBackgroundColor);
    document.documentElement.style.setProperty('--secondary-component-background-color', this.defaultTheme.secondaryComponentBackgroundColor);
    document.documentElement.style.setProperty('--main-font-color', this.defaultTheme.fontColor);
    document.documentElement.style.setProperty('--secondary-font-color', this.defaultTheme.secondaryFontColor);
    document.documentElement.style.setProperty('--third-font-color', this.defaultTheme.thirdFontColor);
    document.documentElement.style.setProperty('--main-highlight-color', this.defaultTheme.mainHighlightColor);
    document.documentElement.style.setProperty('--main-highlight-color-quarter-opacity', this.defaultTheme.mainHighlightColorQuarterOpacity);
    document.documentElement.style.setProperty('--main-link-color', this.defaultTheme.linkColor);
    document.documentElement.style.setProperty('--main-font-size', `${this.defaultTheme.fontSize}px`);
    document.documentElement.style.setProperty('--main-font-family', this.defaultTheme.fontFamily);
  }
  async getCalendarInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (this._parent.lastRunTimestamps['calendarInfo']
      && Date.now() - this._parent.lastRunTimestamps['calendarInfo'] < this.time20Mins) {
      console.log('Calendar info fetched recently, skipping fetch');
      return;
    }
    if (!this._parent.user?.id) {
      console.log('User not logged in skipping calendar fetch');
      return;
    }
    if (!this.hasUserSelectedNavItem("Calendar")) {
      console.log('User has not selected Calendar nav item, skipping calendar fetch');
      return;
    }
    try {
      this.isLoadingCalendar = true;
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const startDate = new Date(today);
      startDate.setDate(today.getDate() - 1);
      const res = await this.calendarService.getCalendarEntries(this._parent.user?.id, startDate, new Date(today.getTime() + 86400000), sig);
      const notificationCount = res?.filter((entry: CalendarEntry) => entry.date && this.isRelevantEvent(entry, today)).length ?? 0;
      const calNavItem = this._parent.navigationItems.find(x => x.title === "Calendar");
      if (calNavItem) {
        calNavItem.content = notificationCount ? notificationCount.toString() : '';
      }
    } catch (error) {
      console.error('Error fetching calendar data:', error);
    } finally {
      this.isLoadingCalendar = false;
      this.updateLastRunTimestamp('calendarInfo');
    }
  }
  private isRelevantEvent(entry: CalendarEntry, today: Date): boolean {
    if (!entry.date) return false;
    const entryDate = typeof entry.date === 'string' ? new Date(entry.date) : entry.date;
    const type = entry.type?.toLowerCase() ?? '';
    return this.isSameDate(entryDate, today) ||
      this.isWeeklyEvent(type, entryDate, today) ||
      this.isBiWeeklyEvent(type, entryDate, today) ||
      this.isMonthlyEvent(type, entryDate, today) ||
      this.isBiMonthlyEvent(type, entryDate, today) ||
      this.isAnnualEvent(type, entryDate, today)
  }
  // Simplified comparison functions
  private isSameDate = (d1: Date, d2: Date) => d1.toDateString() === d2.toDateString();
  private isWeeklyEvent = (type: string, d1: Date, d2: Date) => type === 'weekly' && d1.getDay() === d2.getDay();
  private isBiWeeklyEvent = (type: string, d1: Date, d2: Date) => {
    if (type !== 'biweekly') return false;
    if (d1.getDay() !== d2.getDay()) return false;
    const diffWeeks = Math.floor((d2.getTime() - d1.getTime()) / (7 * 24 * 60 * 60 * 1000));
    return diffWeeks % 2 === 0;
  }
  private isMonthlyEvent = (type: string, d1: Date, d2: Date) => type === 'monthly' && d1.getDate() === d2.getDate();
  private isBiMonthlyEvent = (type: string, d1: Date, d2: Date) => {
    if (type !== 'bimonthly') return false;
    const sameDay = d1.getDate() === d2.getDate();
    const lastDayFallback = this.isLastDayFallback(d1, d2);
    if (!sameDay && !lastDayFallback) return false;
    const yearsDiff = d2.getFullYear() - d1.getFullYear();
    const monthsDiff = yearsDiff * 12 + (d2.getMonth() - d1.getMonth());
    return monthsDiff % 2 === 0;
  }
  private isAnnualEvent = (type: string, d1: Date, d2: Date) =>
    ['milestone', 'annually', 'birthday', 'newyears', 'anniversary', 'christmas'].includes(type) &&
    d1.getMonth() === d2.getMonth() &&
    d1.getDate() === d2.getDate();
  private isLastDayFallback(original: Date, target: Date): boolean {
    const lastDayTarget = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    return original.getDate() > lastDayTarget && target.getDate() === lastDayTarget;
  }
  async getCurrentWeatherInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (this._parent.lastRunTimestamps['weatherInfo']
      && Date.now() - this._parent.lastRunTimestamps['weatherInfo'] < this.time20Mins) {
      return;
    }
    if (!this._parent.user?.id || !this.hasUserSelectedNavItem("Weather")) {
      return;
    }
    this.isLoadingWeather = true;
    try {
      const res = await this.weatherService.getWeather(this._parent.user.id, sig);
      if (res?.current.condition.icon && res?.current.condition.icon.includes('weatherapi')) {
        const weatherNavItem = this._parent.navigationItems.find(x => x.title === "Weather");
        if (weatherNavItem) {
          weatherNavItem.content = res?.current.temp_c.toString() + "°C";
          weatherNavItem.icon = res.current.condition.icon;
        }
      } else {
        const weatherNavItem = this._parent.navigationItems.find(x => x.title === "Weather");
        if (weatherNavItem) {
          weatherNavItem.content = "?";
        }
      }
    } catch (error) {
      console.error('Error fetching weather data:', error);
    }
    this.isLoadingWeather = false;
    this.updateLastRunTimestamp('weatherInfo');
  }
  async getCryptoHubInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (this._parent.lastRunTimestamps['cryptoHub']
      && (Date.now() - this._parent.lastRunTimestamps['cryptoHub'] < this.time20Mins)) {
      return;
    }
    const nav = this._parent.navigationItems.find(x => x.title === "Crypto-Hub");
    const isCHSelected = this.hasUserSelectedNavItem("Crypto-Hub");
    const userId = this._parent?.user?.id;
    if (!isCHSelected || !nav || !userId) {
      return;
    }
    this.isLoadingCryptoHub = true;
    let tmpLocalProfitability = 0;
    let latestCurrencyPriceRespectToCAD = 1;
    try {
      const res1 = await this.miningService.getMiningRigInfo(userId, sig) as Array<MiningRig>;
      res1?.forEach(x => {
        tmpLocalProfitability += x.localProfitability!;
      });
    } catch (error) {
      console.error('Error fetching mining data:', error);
    }
    try {
      await this.coinValueService.isBTCRising(sig).then(res => {
        this.isBTCRising = (Boolean)(res);
      });
      const userCurrency = await this.coinValueService.getUserCurrency(userId, sig) ?? "CAD";
      const ceRes = await this.coinValueService.getLatestCurrencyValuesByName(userCurrency, sig) as ExchangeRate;
      if (ceRes) {
        latestCurrencyPriceRespectToCAD = ceRes.rate;
      }
    } catch (error) {
      console.error('Error fetching Crypto Hub data:', error);
    }
    try {
      const result = await this.coinValueService.getLatestCoinValuesByName("Bitcoin", sig);
      if (result) {
        const btcToCADRate = result.valueCAD * latestCurrencyPriceRespectToCAD;
        if (nav) {
          const lines: string[] = [];
          if (tmpLocalProfitability > 0) {
            lines.push(this.shortenCount(tmpLocalProfitability * btcToCADRate) + (btcToCADRate != 1 ? '$' : ''));
          }
          lines.push(this.shortenCount(btcToCADRate) + '$');
          nav.content = lines.join('\n');
        }
      }
      this.isLoadingCryptoHub = false;
      this.updateLastRunTimestamp('cryptoHub');
    } catch (error) {
      console.error('Error fetching Bitcoin price:', error);
      this.updateLastRunTimestamp('cryptoHub');
    }
    this.isLoadingCryptoHub = false;
  }
  private async getEnderPlayerInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (this._parent.lastRunTimestamps['ender']
      && Date.now() - this._parent.lastRunTimestamps['ender'] < this.time60Secs) {
      return;
    }
    if (!this._parent.notificationsActive) {
      clearInterval(this.enderInterval);
      return;
    }
    this.isLoadingEnder = true;
    if (this._parent?.navigationItems) {
      const enderNav = this._parent.navigationItems.find(x => x.title === 'Ender');
      if (enderNav && this.hasUserSelectedNavItem('Ender')) {
        try {
          const res: any = await this.enderService.getActivePlayers(2, sig);
          this.enderActivePlayers = res?.count ?? null;
        } catch (e) {
          this.enderActivePlayers = null;
          console.error('Error fetching Ender player data:', e);
        }
        try {
          const userId = this._parent.user?.id ?? 0;
          if (userId) {
            const rankRes: any = await this.enderService.getUserRank(userId, sig);
            if (rankRes && rankRes.hasHero) {
              this.enderUserRank = { rank: rankRes.rank ?? null, score: rankRes.score ?? null, totalPlayers: rankRes.totalPlayers ?? null };
            } else {
              this.enderUserRank = { rank: null, score: null, totalPlayers: rankRes?.totalPlayers ?? null };
            }
          }
        } catch (e) {
          this.enderUserRank = null;
          console.error('Error fetching Ender user rank:', e);
        }
        const parts: string[] = [];
        if (this.enderUserRank?.rank != null) parts.push(`#${this.enderUserRank.rank}`);
        enderNav.content = parts.join('\n');
      }
    }
    this.isLoadingEnder = false;
    this.updateLastRunTimestamp('ender');
  }
  private async getNexusPlayerInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (!this._parent.notificationsActive) {
      clearInterval(this.nexusInterval);
      return;
    }
    if (this._parent.lastRunTimestamps['nexus']
      && Date.now() - this._parent.lastRunTimestamps['nexus'] < this.time60Secs) {
      return;
    }
    this.isLoadingNexus = true;
    if (this._parent?.navigationItems) {
      const nexusNav = this._parent.navigationItems.find(x => x.title === 'Bug-Wars');
      if (nexusNav && this.hasUserSelectedNavItem('Bug-Wars')) {
        try {
          const res: any = await this.nexusService.getActivePlayers(2, sig);
          this.nexusActivePlayers = res?.count ?? null;
        } catch (e) {
          this.nexusActivePlayers = null;
          console.error('Error fetching Nexus player data:', e);
        }
        try {
          const userId = this._parent.user?.id ?? 0;
          if (userId) {
            const rankRes: any = await this.nexusService.getUserRank(userId, sig);
            if (rankRes && rankRes.hasBase) {
              this.nexusUserRank = { rank: rankRes.rank ?? null, baseCount: rankRes.baseCount ?? null, totalPlayers: rankRes.totalPlayers ?? null };
            } else {
              this.nexusUserRank = { rank: null, baseCount: null, totalPlayers: rankRes?.totalPlayers ?? null };
            }
          }
        } catch (e) {
          this.nexusUserRank = null;
          console.error('Error fetching Nexus user rank:', e);
        }
        const parts: string[] = [];
        if (this.nexusActivePlayers != null) parts.push(this.nexusActivePlayers.toString());
        if (this.nexusUserRank?.rank != null) parts.push(`#${this.nexusUserRank.rank}`);
        nexusNav.content = parts.join('\n');
      }
    }
    this.isLoadingNexus = false;
    this.updateLastRunTimestamp('nexus');
  }
  private async getBonesPlayerInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (!this._parent.notificationsActive) {
      clearInterval(this.bonesInterval);
      return;
    }
    if (this._parent.lastRunTimestamps['bones']
      && Date.now() - this._parent.lastRunTimestamps['bones'] < this.time60Secs) {
      return;
    }
    this.isLoadingBones = true;
    if (this._parent?.navigationItems) {
      const bonesNav = this._parent.navigationItems.find(x => x.title === 'Bones');
      if (bonesNav && this.hasUserSelectedNavItem('Bones')) {
        try {
          const res: any = await this.bonesService.getActivePlayers(2, sig);
          this.bonesActivePlayers = res?.count ?? null;
        } catch (e) {
          this.bonesActivePlayers = null;
          console.error('Error fetching Bones player data:', e);
        }
        try {
          const userId = this._parent.user?.id ?? 0;
          if (userId) {
            const rankRes: any = await this.bonesService.getUserRank(userId, sig);
            if (rankRes && rankRes.hasHero) {
              this.bonesUserRank = { rank: rankRes.rank ?? null, level: rankRes.level ?? null, totalPlayers: rankRes.totalPlayers ?? null };
            } else {
              this.bonesUserRank = { rank: null, level: null, totalPlayers: rankRes?.totalPlayers ?? null };
            }
          }
        } catch (e) {
          this.bonesUserRank = null;
          console.error('Error fetching Bones user rank:', e);
        }
        const parts: string[] = [];
        if (this.bonesActivePlayers != null) parts.push(this.bonesActivePlayers.toString());
        if (this.bonesUserRank?.rank != null) parts.push(`#${this.bonesUserRank.rank}`);
        bonesNav.content = parts.join('\n');
      }
    }
    this.isLoadingBones = false;
    this.updateLastRunTimestamp('bones');
  }
  private async getGrandTheftPlayerInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (!this._parent.notificationsActive) {
      clearInterval(this.grandtheftInterval);
      return;
    }
    if (this._parent.lastRunTimestamps['grandTheft']
      && Date.now() - this._parent.lastRunTimestamps['grandTheft'] < this.time60Secs) {
      return;
    }
    this.isLoadingGrandTheft = true;
    if (this._parent?.navigationItems) {
      const grandTheftNav = this._parent.navigationItems.find(x => x.title === 'GrandTheft');
      if (grandTheftNav && this.hasUserSelectedNavItem('GrandTheft')) {
        try {
          const res: any = await this.grandTheftService.getActivePlayers(sig);
          if (res) {
            this.grandtheftActivePlayers = (res as User[]).length;
          }
        } catch (e) {
          this.grandtheftActivePlayers = null;
          console.error('Error fetching Grand Theft player data:', e);
        }
        grandTheftNav.content = (this.grandtheftActivePlayers ?? 0).toString();
      }
    }
    this.isLoadingGrandTheft = false;
    this.updateLastRunTimestamp('grandTheft');
  }
  private async getRacingPlayerInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (!this._parent.notificationsActive) {
      return;
    }
    if (this._parent.lastRunTimestamps['racing']
      && Date.now() - this._parent.lastRunTimestamps['racing'] < this.time60Secs) {
      return;
    }
    this.isLoadingRacing = true;
    if (this._parent?.navigationItems) {
      const racingNav = this._parent.navigationItems.find(x => x.title === 'Racing');
      if (racingNav && this.hasUserSelectedNavItem('Racing')) {
        try {
          const res = await this.racingService.getActivePlayers(sig);
          this.racingActivePlayers = res ?? null;
        } catch (e) {
          this.racingActivePlayers = null;
          console.error('Error fetching Racing player data:', e);
        }
        racingNav.content = (this.racingActivePlayers ?? 0).toString();
      }
    }
    this.isLoadingRacing = false;
    this.updateLastRunTimestamp('racing');
  }
  private async getSpaceEvolvesPlayerInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted || !this._parent.notificationsActive) return;
    if (this._parent.lastRunTimestamps['spaceEvolves'] && Date.now() - this._parent.lastRunTimestamps['spaceEvolves'] < this.time60Secs) return;
    this.isLoadingSpaceEvolves = true;
    const nav = this._parent.navigationItems.find(x => x.title === 'Space: Evolves');
    if (nav && this.hasUserSelectedNavItem('Space: Evolves')) {
      try {
        this.spaceEvolvesActivePlayers = await this.spaceEvolvesService.getActivePlayers(sig);
        nav.content = (this.spaceEvolvesActivePlayers ?? 0).toString();
      } catch {
        this.spaceEvolvesActivePlayers = null;
      }
    }
    this.isLoadingSpaceEvolves = false;
    this.updateLastRunTimestamp('spaceEvolves');
  }
  private async getUserEventsInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted || !this._parent.notificationsActive) return;
    if (this._parent.lastRunTimestamps['userEvents'] && Date.now() - this._parent.lastRunTimestamps['userEvents'] < this.time60Secs) return;
    this.isLoadingUserEvents = true;
    const nav = this._parent.navigationItems.find(x => x.title === 'User-Events');
    if (nav && this.hasUserSelectedNavItem('User-Events')) {
      try {
        this.userEventsRecentCount = await this.userEventService.getRecentEventCount(5);
        nav.content = (this.userEventsRecentCount ?? 0).toString();
      } catch {
        this.userEventsRecentCount = null;
      }
    }
    this.isLoadingUserEvents = false;
    this.updateLastRunTimestamp('userEvents');
  }
  private friendGameTitleForEvent(event: UserEvent): string | null {
    const type = (event.eventType ?? '').toLowerCase();
    const title = this.friendGameEntryEventTitles[type];
    if (!title) return null;
    if (type === 'space_evolves' && !/^started playing/i.test(event.eventText ?? '')) return null;
    return title;
  }
  private friendGameEventTime(event: UserEvent): number {
    const value = event.createdAt as unknown;
    if (!value) return Date.now();
    if (value instanceof Date) return value.getTime();
    if (typeof value === 'number') return value;
    const text = String(value).trim();
    if (!text) return Date.now();
    const normalized = /(?:z|[+-]\d\d:?\d\d)$/i.test(text) ? text : `${text}Z`;
    const parsed = Date.parse(normalized);
    return Number.isFinite(parsed) ? parsed : Date.now();
  }
  private async getFriendGameEventsInfo(): Promise<void> {
    const sig = this._abortController.signal;
    if (sig.aborted || !this._parent.notificationsActive) return;
    if (this._parent.lastRunTimestamps['friendGameEvents']
      && Date.now() - this._parent.lastRunTimestamps['friendGameEvents'] < this.time60Secs) return;
    const userId = Number(this._parent.user?.id ?? 0);
    if (!userId) return;
    try {
      const friends = await this.friendService.getFriends(userId);
      if (sig.aborted) return;
      if (!Array.isArray(friends) || friends.length === 0) return;
      const friendsById = new Map<number, string>();
      for (const friend of friends) {
        const id = Number(friend?.id ?? friend?.user?.id ?? 0);
        if (!id || id === userId) continue;
        const name = String(friend?.username ?? friend?.user?.username ?? 'A friend').trim() || 'A friend';
        friendsById.set(id, name);
      }
      if (!friendsById.size) return;
      const result = await this.userEventService.getUserEvents(
        200, 0, Object.keys(this.friendGameEntryEventTitles),
      );
      if (sig.aborted) return;
      for (const event of result?.events ?? []) {
        const friendName = friendsById.get(Number(event.userId));
        if (!friendName) continue;
        const gameTitle = this.friendGameTitleForEvent(event);
        if (!gameTitle) continue;
        const key = event.id
          ? `id:${event.id}`
          : `${event.userId}:${event.eventType}:${event.createdAt}:${event.eventText}`;
        if (this.friendGameEventsSeen.has(key)) continue;
        this.friendGameEventsSeen.add(key);
        const eventTime = this.friendGameEventTime(event);
        if (Date.now() - eventTime > this.friendGameEventWindowMs) continue;
        const message = `${friendName} entered ${gameTitle}.`;
        this._parent.showNotification(message);
        try {
          void Promise.resolve(this.notificationService.createNotifications?.({
            fromUserId: Number(event.userId),
            toUserIds: [userId],
            message,
          })).catch(() => undefined);
        } catch {
          // Keep scanning other friends if the notification request fails.
        }
      }
    } catch (error) {
      console.error('Error scanning friend game events:', error);
    } finally {
      this.updateLastRunTimestamp('friendGameEvents');
    }
  }
  private async getDigcraftPlayerInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (!this._parent.notificationsActive) {
      clearInterval(this.digcraftInterval);
      return;
    }
    if (this._parent.lastRunTimestamps['digcraft']
      && Date.now() - this._parent.lastRunTimestamps['digcraft'] < this.time60Secs) {
      return;
    }
    this.isLoadingDigcraft = true;
    if (this._parent?.navigationItems) {
      const digcraftNav = this._parent.navigationItems.find(x => x.title === 'DigCraft');
      if (digcraftNav && this.hasUserSelectedNavItem('DigCraft')) {
        try {
          const res: any = await this.digcraftService.getActivePlayers(2, sig);
          this.digcraftActivePlayers = res?.count ?? null;
        } catch (e) {
          this.digcraftActivePlayers = null;
          console.error('Error fetching DigCraft player data:', e);
        }
        const parts: string[] = [];
        if (this.digcraftActivePlayers != null) parts.push(this.digcraftActivePlayers.toString());
        digcraftNav.content = parts.join('\n');
      }
    }
    this.isLoadingDigcraft = false;
    this.updateLastRunTimestamp('digcraft');
  }
  private async getMetaPlayerInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (!this._parent.notificationsActive) {
      clearInterval(this.metaInterval);
      return;
    }
    if (this._parent.lastRunTimestamps['meta']
      && Date.now() - this._parent.lastRunTimestamps['meta'] < this.time60Secs) {
      return;
    }
    this.isLoadingMeta = true;
    if (this._parent?.navigationItems) {
      const metaNav = this._parent.navigationItems.find(x => x.title === 'Meta-Bots');
      if (metaNav && this.hasUserSelectedNavItem('Meta-Bots')) {
        try {
          const res: any = await this.metaService.getActivePlayers(2, sig);
          this.metaActivePlayers = res?.count ?? null;
        } catch (e) {
          this.metaActivePlayers = null;
          console.error('Error fetching Meta-Bots player data:', e);
        }
        try {
          const userId = this._parent.user?.id ?? 0;
          if (userId) {
            const rankRes: any = await this.metaService.getUserRank(userId, sig);
            if (rankRes && rankRes.hasBot) {
              this.metaUserRank = { rank: rankRes.rank ?? null, level: rankRes.level ?? null, totalPlayers: rankRes.totalPlayers ?? null };
            } else {
              this.metaUserRank = { rank: null, level: null, totalPlayers: rankRes?.totalPlayers ?? null };
            }
          }
        } catch (e) {
          this.metaUserRank = null;
          console.error('Error fetching Meta-Bots user rank:', e);
        }
        const parts: string[] = [];
        if (this.metaActivePlayers != null) parts.push(this.metaActivePlayers.toString());
        if (this.metaUserRank?.rank != null) parts.push(`#${this.metaUserRank.rank}`);
        metaNav.content = parts.join('\n');
      }
    }
    this.isLoadingMeta = false;
    this.updateLastRunTimestamp('meta');
  }
  private async getMusicInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (!this._parent.notificationsActive) return;
    if (this._parent.lastRunTimestamps['music']
      && Date.now() - this._parent.lastRunTimestamps['music'] < this.time60Mins) {
      return;
    }
    this.isLoadingMusic = true;
    if (this._parent?.navigationItems) {
      const musicNav = this._parent.navigationItems.find(x => x.title === 'Music');
      if (musicNav && this.hasUserSelectedNavItem('Music')) {
        try {
          const res: any = await this.todoService.getTodoCount(this._parent?.user?.id ?? 0, 'Music', undefined, sig);
          this.musicTodoCount = Number(res?.count ?? 0);
        } catch (error) {
          this.musicTodoCount = null;
          console.error('Error fetching music todo count:', error);
        }
        // Keep the raw count in the menu model. The sidebar applies the shared
        // countShorten pipe, so values such as 1,260 render as 1.26K instead
        // of being truncated to the old one-character icon badge.
        musicNav.content = this.musicTodoCount && this.musicTodoCount > 0 ? String(this.musicTodoCount) : '';
      }
    }
    this.isLoadingMusic = false;
    this.updateLastRunTimestamp('music');
  }
  private async getTodoInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (!this._parent.notificationsActive) {
      console.log('Notifications not active, skipping todo fetch');
      return;
    }
    if (!this._parent?.user?.id) {
      console.log('User not logged in, skipping todo fetch');
      return;
    }
    if (this._parent.lastRunTimestamps['todo']
      && Date.now() - this._parent.lastRunTimestamps['todo'] < this.time60Mins) {
      console.log('Todo info fetched recently, skipping fetch');
      return;
    }
    this.isLoadingTodo = true;
    if (this._parent?.navigationItems) {
      const todoNav = this._parent.navigationItems.find(x => x.title === 'Todo');
      if (todoNav && this.hasUserSelectedNavItem('Todo')) {
        try {
          const res: any = await this.todoService.getTodoCount(this._parent.user.id, 'Todo', undefined, sig);
          this.todoCount = res?.count ?? 0;
        } catch (error) {
          this.todoCount = null;
          console.error('Error fetching todo count:', error);
        }
        todoNav.content = this.todoCount && this.todoCount > 0 ? this.shortenCount(this.todoCount) : '';
      } else {
        console.log('Todo nav item not found or not selected, skipping todo content update');
      }
    }
    this.isLoadingTodo = false;
    this.updateLastRunTimestamp('todo');
  }
  private async getArrayPlayerInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (!this._parent.notificationsActive) {
      clearInterval(this.arrayInterval);
      return;
    }
    if (this._parent.lastRunTimestamps['array']
      && Date.now() - this._parent.lastRunTimestamps['array'] < this.time60Secs) {
      return;
    }
    this.isLoadingArray = true;
    if (this._parent?.navigationItems) {
      const arrayNav = this._parent.navigationItems.find(x => x.title === 'Array');
      if (arrayNav && this.hasUserSelectedNavItem('Array')) {
        try {
          const res: any = await this.arrayService.getActivePlayers(2, sig);
          this.arrayActivePlayers = res?.count ?? null;
        } catch (error) {
          this.arrayActivePlayers = null;
          console.error('Error fetching array player data:', error);
        }
        try {
          const userId = this._parent.user?.id ?? 0;
          if (userId) {
            const rankRes: any = await this.arrayService.getUserRank(userId, sig);
            if (rankRes && rankRes.hasHero) {
              this.arrayUserRank = { rank: rankRes.rank ?? null, level: rankRes.level ?? null, totalPlayers: rankRes.totalPlayers ?? null };
            } else {
              this.arrayUserRank = { rank: null, level: null, totalPlayers: rankRes?.totalPlayers ?? null };
            }
          }
        } catch (error) {
          this.arrayUserRank = null;
          console.error('Error fetching array user rank:', error);
        }
        const parts: string[] = [];
        if (this.arrayActivePlayers != null) parts.push(this.arrayActivePlayers.toString());
        if (this.arrayUserRank?.rank != null) parts.push(`#${this.arrayUserRank.rank}`);
        arrayNav.content = parts.join('\n');
      }
    }
    this.isLoadingArray = false;
    this.updateLastRunTimestamp('array');
  }
  private async getEmulatorPlayerInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (!this._parent.notificationsActive) return;
    if (this._parent.lastRunTimestamps['emulator']
      && Date.now() - this._parent.lastRunTimestamps['emulator'] < this.time60Secs) {
      return;
    }
    this.isLoadingEmulator = true;
    if (this._parent?.navigationItems) {
      const emuNav = this._parent.navigationItems.find(x => x.title === 'Emulator');
      if (emuNav && this.hasUserSelectedNavItem('Emulator')) {
        try {
          const res: any = await this.romService.getActivePlayers(2, sig);
          this.emulatorActivePlayers = res?.count ?? null;
        } catch (error) {
          this.emulatorActivePlayers = null;
          console.error('Error fetching emulator player data:', error);
        }
        emuNav.content = this.emulatorActivePlayers != null ? this.emulatorActivePlayers.toString() : '';
      }
    }
    this.isLoadingEmulator = false;
    this.updateLastRunTimestamp('emulator');
  }
  private async getSocialInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (!this._parent.notificationsActive) return;
    if (this._parent.lastRunTimestamps['social']
      && Date.now() - this._parent.lastRunTimestamps['social'] < this.time60Mins) {
      return;
    }
    this.isLoadingSocial = true;
    if (this._parent?.navigationItems) {
      const socialNav = this._parent.navigationItems.find(x => x.title === 'Social');
      if (socialNav && this.hasUserSelectedNavItem('Social')) {
        try {
          const res: any = await this.socialService.getTotalPosts(sig);
          this.socialTotalPosts = res?.count ?? null;
        } catch (error) {
          this.socialTotalPosts = null;
          console.error('Error fetching social post data:', error);
        }
        socialNav.content = this.socialTotalPosts != null ? this.socialTotalPosts.toString() : '';
      }
    }
    this.isLoadingSocial = false;
    this.updateLastRunTimestamp('social');
  }
  private async getCrawlerInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (!this._parent.notificationsActive) return;
    if (this._parent.lastRunTimestamps['crawler']
      && Date.now() - this._parent.lastRunTimestamps['crawler'] < this.time60Mins) {
      return;
    }
    this.isLoadingCrawler = true;
    if (this._parent?.navigationItems) {
      const crawlerNav = this._parent.navigationItems.find(x => x.title === 'Crawler');
      if (crawlerNav && this.hasUserSelectedNavItem('Crawler')) {
        try {
          const res: any = await this.crawlerService.indexCount(sig);
          const parsed = parseInt(res, 10);
          this.crawlerIndexCount = !isNaN(parsed) ? parsed : null;
        } catch (error) {
          this.crawlerIndexCount = null;
          console.error('Error fetching crawler index count:', error);
        }
        crawlerNav.content = this.crawlerIndexCount != null ? this.crawlerIndexCount.toString() : '';
      }
    }
    this.isLoadingCrawler = false;
    this.updateLastRunTimestamp('crawler');
  }
  private async getArtInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (!this._parent.notificationsActive) return;
    if (this._parent.lastRunTimestamps['art']
      && Date.now() - this._parent.lastRunTimestamps['art'] < this.time60Mins) {
      return;
    }
    this.isLoadingArt = true;
    if (!this.artTotalSubmissions) {
      if (this._parent?.navigationItems) {
        const artNav = this._parent.navigationItems.find(x => x.title === 'Art');
        if (artNav && this.hasUserSelectedNavItem('Art')) {
          try {
            const res: any = await this.fileService.getNumberOfArt(undefined, sig);
            this.artTotalSubmissions = res ?? 0;
          } catch (error) {
            this.artTotalSubmissions = null;
            console.error('Error fetching art submission data:', error);
          }
          artNav.content = this.artTotalSubmissions != null ? this.artTotalSubmissions.toString() : '';
        }
      }
    }
    this.isLoadingArt = false;
    this.updateLastRunTimestamp('art');
  }
  async getWordlerStreakInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (!this._parent.notificationsActive) return;
    if (this._parent.lastRunTimestamps['wordler']
      && Date.now() - this._parent.lastRunTimestamps['wordler'] < this.time60Mins) {
      return;
    }
    if (!this._parent.user?.id || !this.hasUserSelectedNavItem("Wordler")) {
      return;
    }
    this.isLoadingWordlerStreak = true;
    try {
      const res = await this.wordlerService.getTodaysDayStreak(this._parent.user.id, sig);
      if (res && res != "0") {
        const wordlerNav = this._parent.navigationItems.find(x => x.title == "Wordler");
        if (wordlerNav) {
          wordlerNav.content = res;
        }
      }
    } catch (error) {
      console.error('Error fetching Wordler streak data:', error);
    }
    this.isLoadingWordlerStreak = false;
    this.updateLastRunTimestamp('wordler');
  }
  toggleMenu() {
    this.toggleNavButton.nativeElement.style.display = "block";
    this.toggleNavButton.nativeElement.classList.toggle('visible');
    this.navbar.nativeElement.classList.toggle('collapsedNavbar');
    const currText = this.toggleNavButton.nativeElement.innerText;
    if (currText == "📖") {
      this.toggleNavButton.nativeElement.style.display = "none";
    }
    this.toggleNavButton.nativeElement.innerText = currText != "📖" ? "📖" : "📕";
    this.toggleNavButton.nativeElement.title = currText != "📖" ? "Open Navigation" : "Close Navigation";
    window.document.body.style.paddingBottom = currText != "📖" ? "0px" : "50px";
  }
  parseNumber(notifNumbers?: string) {
    if (!notifNumbers || notifNumbers.trim() == "") return 0;
    return parseInt(notifNumbers);
  }
  goTo(title: string, event?: any) {
    if (title.toLowerCase() == "close menu") {
      this.toggleMenu();
    } else if (title == "UpdateUserSettings") {
      this._parent.createComponent(title, { inputtedParentRef: this._parent, areSelectableMenuItemsExplained: true, showOnlySelectableMenuItems: true });
    } else if (title.toLowerCase() != "help") {
      if (isAppComponentName(title)) {
        this._parent.createComponent(title);
      } else {
        this._parent.showNotification('Invalid component type received. Returned to menu.');
      }
    }
    if (title.toLowerCase() == "help") {
      this.showAppSelectionHelp = true;
    } else {
      this.showAppSelectionHelp = false;
    }
    event.stopPropagation();
  }
  menuIconsIncludes(title: string) {
    return this._parent.userSelectedNavigationItems.some(x => x.title == title);
  }
  minimizeNav() {
    this._abortController.abort();
    this._abortController = new AbortController();
    if (this.navbar) {
      this.navbar.nativeElement.classList.add('collapsed');
      this.navbarCollapsed = true;
    }
    this.stopNotifications();
    this._gamepadPollActive = false;
  }
  maximizeNav() {
    console.log('Maximizing nav and restarting notifications if needed');
    setTimeout(() => {
      if (this.navbar) {
        this.navbar.nativeElement.classList.remove('collapsed');
        this.navbarCollapsed = false;
        this._gamepadPollActive = true;
        this._startGamepadPolling();
        if (this.toggleNavButton && this.toggleNavButton.nativeElement.style.display == "block") {
          this.toggleMenu();
        }
        this._parent.currentComponent = '';
      } else {
        console.error('Navbar element not found when trying to maximize nav');
      }
      // Refresh counts when maximizing nav to ensure all data is loaded
      this.refreshCounts();
      this.debouncedRestartNotifications();
    }, 10);
  }
  updateLastRunTimestamp(key: string) {
    this._parent.lastRunTimestamps[key] = Date.now();
  }
  applyThemeToCSS(theme: UserTheme) {
    if (theme.backgroundImage) {
      const requesterId = this._parent?.user?.id;
      this.fileService.getFileEntryById(theme.backgroundImage.id, requesterId, this._parent.fileCache).then(res => {
        if (res) {
          const directLink = `https://bughosted.com/assets/Uploads/${(this._parent.getDirectoryName(res) != '.' ? this._parent.getDirectoryName(res) : '')}${res.fileName}`;
          document.documentElement.style.setProperty('--main-background-image-url', `url(${directLink})`);
          document.body.style.backgroundImage = `url(${directLink})`;
        } else {
          document.documentElement.style.setProperty('--main-background-image-url', `none`);
          document.body.style.backgroundImage = `none`;
        }
      });
    } else {
      document.documentElement.style.setProperty('--main-background-image-url', `none`);
      document.body.style.backgroundImage = `none`;
    }
    if (theme.backgroundColor) {
      document.documentElement.style.setProperty('--main-bg-color', theme.backgroundColor);
    }
    if (theme.fontColor) {
      document.documentElement.style.setProperty('--main-font-color', theme.fontColor);
    }
    if (theme.secondaryFontColor) {
      document.documentElement.style.setProperty('--secondary-font-color', theme.secondaryFontColor);
    }
    if (theme.thirdFontColor) {
      document.documentElement.style.setProperty('--third-font-color', theme.thirdFontColor);
    }
    if (theme.mainHighlightColor) {
      document.documentElement.style.setProperty('--main-highlight-color', theme.mainHighlightColor);
    }
    if (theme.mainHighlightColorQuarterOpacity) {
      const eightDigit = this.hexWithAlpha(theme.mainHighlightColorQuarterOpacity, 0.87);
      document.documentElement.style.setProperty('--main-highlight-color-quarter-opacity', eightDigit);
    }
    if (theme.componentBackgroundColor) {
      document.documentElement.style.setProperty('--component-background-color', theme.componentBackgroundColor);
    }
    if (theme.secondaryComponentBackgroundColor) {
      document.documentElement.style.setProperty('--secondary-component-background-color', theme.secondaryComponentBackgroundColor);
    }
    if (theme.linkColor) {
      document.documentElement.style.setProperty('--main-link-color', theme.linkColor);
    }
    if (theme.fontSize) {
      document.documentElement.style.setProperty('--main-font-size', `${theme.fontSize}px`);
    }
    if (theme.fontFamily) {
      document.documentElement.style.setProperty('--main-font-family', theme.fontFamily);
    }
  }
  displayAppSelectionHelp(force = false) {
    const hasSeenAppSelection = this._parent.getCookie('hasSeenAppSelectionPopup1');
    const user = this._parent.user;
    const now = new Date().getTime();
    const oneDayMs = 24 * 60 * 60 * 1000;
    let showAppSelector = false;
    if (!hasSeenAppSelection) {
      if (force) {
        showAppSelector = true;
      }
      else if (!user || !user.id || user.id === 0) {
        showAppSelector = true;
      }
      else if (user.created) {
        const createdAt = new Date(user.created).getTime();
        if ((now - createdAt) < oneDayMs) {
          showAppSelector = true;
        }
      }
      if (showAppSelector) {
        this.showAppSelectionHelp = true; // auto-trigger the UI section
        this._parent.setCookie('hasSeenAppSelectionPopup1', 'true', 2); // remember for 2 days
      }
    }
  }
  private async getNewsCountInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (this._parent.lastRunTimestamps['newsCount']
      && Date.now() - this._parent.lastRunTimestamps['newsCount'] < this.time60Mins) {
      return;
    }
    if (!this._parent || this.navbarCollapsed) {
      return;
    }
    this.isLoadingNews = true;
    try {
      if (this._parent?.navigationItems) {
        const newsNav = this._parent.navigationItems.find(x => x.title === 'News');
        if (newsNav && this.hasUserSelectedNavItem('News')) {
          const count = await this.newsService.getNewsCount(sig);
          newsNav.content = count && count > 0 ? this.shortenCount(count) : '';
        }
      }
    } catch (err) {
      console.error('Error fetching news count:', err);
    }
    this.isLoadingNews = false;
    this.updateLastRunTimestamp('newsCount');
  }
  private shortenCount(value: number): string {
    if (value === null || value === undefined) return '';
    const num = value;
    const trillion = 1_000_000_000_000;
    const billion = 1_000_000_000;
    const million = 1_000_000;
    const thousand = 1_000;
    const format = (n: number, suffix: string) => (n).toFixed(2).replace(/\.0+$/, '').replace(/(\.[0-9]*[1-9])0+$/, '$1') + suffix;
    if (num >= trillion) return format(num / trillion, 'T');
    if (num >= billion) return format(num / billion, 'B');
    if (num >= million) return format(num / million, 'M');
    if (num >= thousand) return format(num / thousand, 'K');
    return num.toFixed(0);
  }
  private _startGamepadPolling() {
    if (!this.hasUserSelectedNavItem('Emulator')) {
      return;
    }
    if (this._gamepadPollingInterval) {
      cancelAnimationFrame(this._gamepadPollingInterval);
      this._gamepadPollingInterval = undefined;
    }
    const poll = () => {
      if (!this._gamepadPollActive) {
        return;
      }
      const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
      for (let i = 0; i < gamepads.length; i++) {
        const gp = gamepads[i];
        if (!gp) continue;
        if (!this._gamepadLastButtonStates[i]) {
          this._gamepadLastButtonStates[i] = gp.buttons.map(b => b.pressed);
        }
        for (let b = 0; b < gp.buttons.length; b++) {
          const wasPressed = this._gamepadLastButtonStates[i][b];
          const isPressed = gp.buttons[b].pressed;
          if (!wasPressed && isPressed) {
            if (!this.navbarCollapsed) {
              this._parent.createComponent('Emulator');
              this._gamepadPollActive = false;
              setTimeout(() => {
                this._gamepadPollActive = true;
                this._startGamepadPolling();
              }, 2000);
              return;
            }
          }
          this._gamepadLastButtonStates[i][b] = isPressed;
        }
      }
      this._gamepadPollingInterval = requestAnimationFrame(poll);
    };
    this._gamepadPollingInterval = requestAnimationFrame(poll);
  }
  descriptionsExist(item: string) {
    return this._parent.navigationItemDescriptions.some((x: MenuItem) => x.title == item);
  }
  closeNotifications() {
    this.isLoadingCryptoHub = false;
    this.isLoadingNotifications = false;
    this.isLoadingTheme = false;
    this.isLoadingWordlerStreak = false;
    this.isLoadingCalendar = false;
    this.isLoadingBones = false;
    this.isLoadingGrandTheft = false;
    this.isLoadingDigcraft = false;
    this.isLoadingEnder = false;
    this.isLoadingNexus = false;
    this.isLoadingMeta = false;
    this.isLoadingEmulator = false;
    this.isLoadingSocial = false;
    this.isLoadingCrawler = false;
    this.isLoadingArt = false;
    this.isLoadingArray = false;
    this.isLoadingMusic = false;
    this.isLoadingTodo = false;
    this.isLoadingWeather = false;
    this.isLoadingNews = false;
    this.notificationsServerDown = false;
  }
  cleanItemTitle(title: string): string {
    return this._parent.componentTitles[title] || title;
  }
  hasUserSelectedNavItem(title: string): boolean {
    return this._parent.userSelectedNavigationItems.some(x => x.title == title);
  }
  hexWithAlpha(hex?: string | undefined | null, alpha?: number): string | null {
    if (!hex || !alpha) return null;
    if (hex && hex.length > 7) {
      console.warn(`Expected hex in #RRGGBB format, got ${hex}`);
      return hex;
    }
    const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
    const aa = a.toString(16).padStart(2, '0');
    let h = hex.replace('#', '').trim();
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    if (h.length !== 6) throw new Error(`Invalid hex color: ${hex}`);
    return `#${h}${aa}`;
  }
  private async getMovieInfo() {
    const sig = this._abortController.signal;
    if (sig.aborted) return;
    if (!this._parent.notificationsActive) return;
    if (this._parent.lastRunTimestamps['movie'] && Date.now() - this._parent.lastRunTimestamps['movie'] < this.time60Mins) {
      return;
    }
    // Check for user selection before proceeding
    if (!this.hasUserSelectedNavItem('Movie')) {
      console.log("Movie nav item not selected, skipping fetch");
      return;
    }
    this.isLoadingMovies = true;
    try {
      const movieNav = this._parent.navigationItems.find(x => x.title === 'Movie');
      if (movieNav) {
        // Fetch the count of saved movies using todoService similar to music implementation
        const res: any = await this.todoService.getTodoCount(this._parent?.user?.id ?? 0, 'Movie', undefined, sig);
        this.movieTodoCount = res?.count ?? null;
        // Update navigation content with shortened count or empty string when zero
        movieNav.content = this.movieTodoCount && this.movieTodoCount > 0 ? this.shortenCount(this.movieTodoCount) : '';
      } else {
        console.warn('Navigation item for Movies was null.');
      }
    } catch (error) {
      this.movieTodoCount = null;
      console.error("Error fetching movie todo count:", error);
    } finally {
      this.isLoadingMovies = false;
      this.updateLastRunTimestamp('movie');
    }
  }
}