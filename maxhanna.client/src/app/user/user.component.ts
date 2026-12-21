// Loading states for about panel stats
// Must be inside the class

import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, EventEmitter, Input, OnDestroy, OnInit, Output, ViewChild } from '@angular/core';
import { ChildComponent } from '../child.component';
import { UserService } from '../../services/user.service';
import { SessionVault } from '../../services/session-vault.service';
import { WeatherService } from '../../services/weather.service';
import { FriendService } from '../../services/friend.service';
import { ContactService } from '../../services/contact.service';
import { WordlerService } from '../../services/wordler.service';
import { SocialComponent } from '../social/social.component';
import { Story } from '../../services/datacontracts/social/story';
import { Todo } from '../../services/datacontracts/todo';
import { TodoService } from '../../services/todo.service';
import { Contact } from '../../services/datacontracts/user/contact';
import { AppComponent } from '../app.component';
import { User } from '../../services/datacontracts/user/user';
import { FriendRequest } from '../../services/datacontracts/friends/friendship-request';
import { Trophy } from '../../services/datacontracts/user/trophy';
import { NexusService } from '../../services/nexus.service';
import { NexusBase } from '../../services/datacontracts/nexus/nexus-base';
import { MetaService } from '../../services/meta.service';
import { NotificationService } from '../../services/notification.service';
import { SocialService, SocialSidebarUserStats } from '../../services/social.service';
import { CommentService } from '../../services/comment.service';
import { FileService } from '../../services/file.service';
import { EnderService } from '../../services/ender.service';
import { MastermindService } from '../../services/mastermind.service';
import { FavouriteService } from '../../services/favourite.service';
import { ReactionService } from '../../services/reaction.service';
import { FileEntry } from '../../services/datacontracts/file/file-entry';
import { TopService } from '../../services/top.service';
import { MediaSelectorComponent } from '../media-selector/media-selector.component';
import { MusicComponent } from '../music/music.component';
import { TradeService } from '../../services/trade.service';
import { RomService } from '../../services/rom.service';
import { MarblesService } from '../../services/marbles.service';
import { GrandtheftService } from '../../services/grandtheft.service';
import { PlanterService } from '../../services/planter.service';
import { FileComment } from '../../services/datacontracts/file/file-comment';

@Component({
  selector: 'app-user',
  templateUrl: './user.component.html',
  styleUrl: './user.component.css',
  standalone: false
})
export class UserComponent extends ChildComponent implements OnInit, AfterViewInit, OnDestroy {
  @Input() user?: User | undefined;
  @Input() userId: number | null = null;
  @Input() storyId: number | undefined = undefined;
  @Input() commentId: number | undefined = undefined;
  @Input() loginOnly?: boolean | undefined;
  @Input() inputtedParentRef?: AppComponent | undefined;
  @Input() loginReasonMessage?: string | undefined;
  @Input() canClose = true;
  @Output() closeUserComponentEvent = new EventEmitter<User>();


  @ViewChild('loginUsername') loginUsername!: ElementRef<HTMLInputElement>;
  @ViewChild('loginPassword') loginPassword!: ElementRef<HTMLInputElement>;
  @ViewChild('loginPin') loginPin!: ElementRef<HTMLInputElement>;

  // Reference to the embedded profile music player for programmatic control.
  @ViewChild('profileMusic') profileMusic?: MusicComponent;

  // Caps Lock awareness on secret inputs: the state is read off the key events
  // themselves (getModifierState), so it works without any permission prompt.
  loginCapsLockOn = false;
  securityAnswerCapsLockOn = false;

  /** Tracks Caps Lock state from keyup/keydown on a secret input. */
  onSecretInputKey(event: KeyboardEvent, target: 'login' | 'securityAnswer') {
    // Safari fires CapsLock state only on keydown; Chrome/Firefox on both — listening
    // to both events makes the indicator follow every browser.
    if (event.getModifierState) {
      const on = event.getModifierState('CapsLock');
      if (target === 'login') this.loginCapsLockOn = on;
      else this.securityAnswerCapsLockOn = on;
    }
  }
  @ViewChild('profileControls') profileControls!: ElementRef<HTMLSelectElement>;
  @ViewChild(SocialComponent) socialComponent!: SocialComponent;
  @ViewChild(MediaSelectorComponent) displayPictureSelector!: MediaSelectorComponent;
  @ViewChild(MediaSelectorComponent) backgroundPictureSelector!: MediaSelectorComponent;

  updateUserDivVisible = true;
  notifications: Array<string> = [];
  usersCount: string | null = null;
  guestAccountsCount: string | null = null;
  /** True while a new account (a guest or a named user) is being made. */
  isCreatingUser = false;
  /** True when that new account is a guest. */
  creatingGuest = false;
  isGeneralToggled = false;
  isNicehashApiKeysToggled = false;
  isWeatherLocationToggled = false;
  isMenuIconsToggled = true;
  isFriendRequestsExpanded = false;
  isAboutOpen = false;
  isFriendsPanelOpen = false;
  isAboutPanelOpen = false;
  isMoreInfoOpen = false;
  isEditingFriends = false;
  hasFriendRequests = false;
  isBeingFollowedByUser = false;
  isDisplayingNSFW = false;
  isMenuPanelOpen = false;
  showingFollowingList = false;
  showingFollowersList = false;
  showingFriendsList = true;
  isLoadingTopGamePlayed = false;
  isLoadingRomsUploaded = false;
  isLoggingIn = false;
  friends: User[] = [];
  friendRequests: FriendRequest[] = [];
  friendRequestsSent: FriendRequest[] = [];
  friendRequestsReceived: FriendRequest[] = [];
  contacts: Contact[] = [];
  isMusicContainerExpanded = false;
  isMovieContainerExpanded = false;
  isAboutExpanded = true;
  isTrophyExpanded = false;
  playListCount = 0;
  playListFirstFetch = true;
  justLoggedIn = false;
  appealText = '';
  loginLockInfo: { isLocked: boolean; lockedAt: string; reason: string; hasPendingAppeal: boolean } | null = null;
  loginPinRequired = false;
  loginPinValue = '';
  loginPinMessage = '';
  songPlaylist: Todo[] = [];
  userMovieList: Todo[] = [];
  trophies?: Trophy[] = undefined;
  numberOfNexusBases: number = 0;
  numberOfTrades: number = 0;
  numberOfMastermindGames?: number = undefined;
  numberOfFilesUploaded?: number = undefined;
  numberOfMemesUploaded?: number = undefined;
  numberOfArtUploaded?: number = undefined;
  numberOfFavouritesCreated?: number = undefined;
  numberOfReactions?: number = undefined;
  numberOfTopEntriesCreated?: number = undefined;
  numberOfRomsUploaded?: number = undefined;
  bestEnderScore?: any = undefined;
  wordlerStreak: number = 0;
  bestWordlerStreak: number = 0;
  metaBotLevelsSum: number = 0;
  userLoginStreakCurrent: number = 0;
  userLoginStreakLongest: number = 0;
  // Emulation stats (populated from server if available)
  emulationTotalTimeSeconds?: number = 0;
  topEmulationGameName?: string | null = null;
  topEmulationGamePlays?: number | null = null;
  // Marbles best single-player score (populated from server if available)
  userBestMarblesScore?: number | null = null;
  marblesStatsLoading = false;
  // GTA lifetime high score (composite: kills*100 + money) if available
  userBestGtaScore?: number | null = null;
  gtaStatsLoading = false;
  // Number of plants the user keeps in their planter list
  userPlantCount?: number | null = null;
  plantStatsLoading = false;
  // Breakdown per game (populated on demand when user clicks)
  emulationGameBreakdown: Array<{ romFileName: string; totalSeconds: number; plays: number }> = [];
  isEmulationBreakdownOpen = false;
  isNexusBasesPanelOpen = false;
  nexusBasesForUser: NexusBase[] = [];
  weatherLocation?: { city: string; country: string } = undefined;
  isUserBlocked = false;
  stoppedNotifications: number[] = [];
  showHiddenFiles: boolean = false;
  filter = {
    hidden: this.showHiddenFiles ? 'yes' : 'no',
  };
  latestSocialStoryId?: number = undefined;
  userPosts: Story[] = [];
  userPostsLoading = false;
  userPostsOpen = false;
  userComments: FileComment[] = [];
  userCommentsLoading = false;
  userCommentsOpen = false;
  userSocialStats?: SocialSidebarUserStats;
  userSocialStatsLoading = false;
  latestMeme?: FileEntry = undefined;
  changedTheme = false;
  private originalBackgroundColor: string | null = null;
  private hostComponentMainEl: HTMLDivElement | null = null;
  isDisplayPicturePanelOpen: boolean = false;
  showDisplayPictureSelector = false;
  showBackgroundPictureSelector = false;
  // Security questions reset flow
  showSecurityQuestionsPanel = false;
  securityQuestions: string[] = [];
  securityAnswers: string[] = [];
  securityTargetUserId: number | null = null;
  loginUsernameValue: string = '';
  loginUsernameHasEmail: boolean = false;
  emailCheckDebounce: any = null;
  displayUserLocation: boolean = true;
  banReason = "";

  constructor(private userService: UserService,
    private nexusService: NexusService,
    private tradeService: TradeService,
    private contactService: ContactService,
    private weatherService: WeatherService,
    private notificationService: NotificationService,
    private friendService: FriendService,
    private wordlerService: WordlerService,
    private todoService: TodoService,
    private metaService: MetaService,
    private socialService: SocialService,
    private commentService: CommentService,
    private fileService: FileService,
    private mastermindService: MastermindService,
    private enderService: EnderService,
    private favouriteService: FavouriteService,
    private topService: TopService,
    private romService: RomService,
    private reactionService: ReactionService,
    private marblesService: MarblesService,
    private grandtheftService: GrandtheftService,
    private planterService: PlanterService,
    private cdr: ChangeDetectorRef,
  ) {
    super();
  }

  async ngOnInit() {
    if (this.inputtedParentRef) {
      this.parentRef = this.inputtedParentRef;
    }
    this.parentRef?.setViewportScalability(false);
    this.startLoading();
    try {
      if (this.loginOnly) {
        // A login prompt must show the login form, even if a stale "user"
        // cookie is still around from an expired session.
        this.user = undefined;
      } else if (this.userId) {
        const res = await this.userService.getUserById(this.userId, this.parentRef?.userCache);
        if (res && res != null) {
          this.user = res;
          if (this.socialComponent) {
            this.socialComponent.user = this.user;
          }
        }
      } else {
        this.user = this.parentRef?.user;
      }

      await this.getLoggedInUser();
      if (this.user) {
        if (!this.loginOnly) {
          void this.loadUserSocialStats();
        }
        await this.loadFriendData();
        this.loadContactsData();
        this.loadLocation(this.user);
        this.getIsBeingFollowedByUser();
        this.getIsUserBlocked(this.user);
        this.getUserLoginStreak(); 
        this.getNSFWValue();
        if (this.user.id == this.parentRef?.user?.id && this.user.id != 0 && this.user.id !== undefined) {
          this.notificationService.getStoppedNotifications(this.user.id).then(res => this.stoppedNotifications = res);
        }
        this.changeTheme();
      }
      if (this.user?.id) {
        this.userService.getUserSettings(this.user.id).then(res => {
          if (res) {
            this.displayUserLocation = res.displayProfileLocation ?? true;
          }
        });
      }
      if (!this.user) {
        this.userService.getUserCount().then(res => {this.usersCount = res;});
        this.userService.getGuestAccountCount().then(res => {this.guestAccountsCount = res;});
        this.socialService.getLatestStoryId().then((lidRes) => {
          if (lidRes) {
            this.latestSocialStoryId = parseInt(lidRes);
          }
        });
       
        this.fileService.getLatestMeme().then(lmRes => {
          if (lmRes) {
            this.latestMeme = lmRes as FileEntry;
          }
        });
        
      } else {
        this.latestSocialStoryId = undefined;
      }
    }
    catch (error) { console.log((error as Error).message); }
    this.stopLoading();

    document.addEventListener('DOMContentLoaded', function () {
      if (/iPhone|iPad|iPod/i.test(navigator.userAgent)) {
        document.querySelectorAll('#loginInput, #passwordInput').forEach(el => {
          el.addEventListener('focus', function () {
            document.querySelector('meta[name="viewport"]')?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no');
          });
        });
      }
    });

    // Capture any autofilled username shortly after view init
    setTimeout(() => {
      try {
        if (this.loginUsername && this.loginUsername.nativeElement) {
          this.loginUsernameValue = this.loginUsername.nativeElement.value ?? '';
        }
      } catch (e) { }
    }, 120);
  }

  ngAfterViewInit() {
    setTimeout(() => {
      this.removeBorderOnSocial();
    }, 50);
    setTimeout(() => {
      this.removeBorderOnSocial();
    }, 500);
  }

  onLoginUsernameInput(event: Event) {
    try {
      const val = (event.target as HTMLInputElement).value;
      this.loginUsernameValue = val ?? '';
    } catch (e) { this.loginUsernameValue = ''; }
    // Debounce check for email
    this.loginUsernameHasEmail = false;
    if (this.emailCheckDebounce) clearTimeout(this.emailCheckDebounce);
    if (this.loginUsernameValue.length > 0) {
      this.emailCheckDebounce = setTimeout(async () => {
        this.loginUsernameHasEmail = await this.userService.checkUserHasEmail(this.loginUsernameValue);
        this.cdr.detectChanges();
      }, 500);
    }
    this.cdr.detectChanges();
  }

  private maskLoginPassword() {
    // Firefox can briefly repaint an autofilled password as plain text while a
    // form is submitted. Reassert the password input's type before reading it;
    // this does not alter the value sent to the login endpoint.
    const input = this.loginPassword?.nativeElement;
    if (input && input.type !== 'password') input.type = 'password';
  }

  onFormSubmit(event: Event) {
    event.preventDefault();
    this.maskLoginPassword();
    this.login();
  }

  private async loadExtraCounts() {
    const user = this.user ?? this.parentRef?.user ?? this.inputtedParentRef?.user;
    if (!user || !user.id) return;

    try {
      this.isLoadingTopGamePlayed = true;
      this.isLoadingRomsUploaded = true;
      this.numberOfMastermindGames = await this.mastermindService.getNumberOfGames(user.id);

      this.numberOfFilesUploaded = await this.fileService.getNumberOfFiles(user.id);

      this.numberOfMemesUploaded = await this.fileService.getNumberOfMemes(user.id);

      this.numberOfArtUploaded = await this.fileService.getNumberOfArt(user.id);

      this.numberOfFavouritesCreated = await this.favouriteService.getFavouritesCount(user.id);

      this.numberOfReactions = await this.reactionService.getReactionsCount(user.id);

      this.numberOfTopEntriesCreated = await this.topService.getEntriesCountByUser(user.id);

      this.enderService.getBestScoreForUser(user.id).then(be => {
        if (be) {
          this.bestEnderScore = be;
        }
      });

      this.romService.getUserEmulationStats(user.id).then(stats => {
        if (stats) {
          this.emulationTotalTimeSeconds = stats.totalSeconds ?? 0;
          this.topEmulationGameName = stats.topGameName ?? null;
          this.topEmulationGamePlays = stats.topGamePlays ?? null;
          this.numberOfRomsUploaded = stats.romCount ?? 0;
        }
        this.isLoadingTopGamePlayed = false;
        this.isLoadingRomsUploaded = false;
      }).catch(() => {
        this.isLoadingTopGamePlayed = false;
        this.isLoadingRomsUploaded = false;
      });

      // Breakdown will be fetched on demand when user clicks the top-game area

      if ((this.numberOfMemesUploaded === undefined || this.numberOfMemesUploaded === null)) {
        this.numberOfMemesUploaded = 0;
      }
    } catch (e) {
      this.isLoadingTopGamePlayed = false;
      this.isLoadingRomsUploaded = false;
    }
  }

  // Toggle the emulation breakdown list; fetch from server on first open
  async toggleEmulationBreakdown() {
    if (!this.user || !this.user.id) return;
    const parent = this.inputtedParentRef ?? this.parentRef;
    if (this.isEmulationBreakdownOpen) {
      // Close popup and overlay
      this.isEmulationBreakdownOpen = false;
      parent?.closeOverlay();
      return;
    }
    this.closeAboutPanel();
    setTimeout(() => {
      this.isEmulationBreakdownOpen = true;
      parent?.showOverlay();
    }, 200);
    try {
      const data = await this.romService.getUserEmulationBreakdown(this.user.id);
      if (Array.isArray(data)) {
        this.emulationGameBreakdown = data.map((d: any) => ({ romFileName: d.romFileName ?? d.rom_file_name ?? d.rom_fileName ?? '', totalSeconds: d.totalSeconds ?? 0, plays: d.plays ?? 0 }));
      } else {
        this.emulationGameBreakdown = [];
      }
    } catch (e) {
      this.emulationGameBreakdown = [];
      console.log("Failed to load emulation breakdown for user:", e);
    }
  }

  closeEmulationBreakdownPopup() {
    this.parentRef?.closeOverlay();
    this.isEmulationBreakdownOpen = false;
  }

  async toggleNexusBases() {
    const parent = this.inputtedParentRef ?? this.parentRef;
    const user = this.user ?? parent?.user;
    if (!user?.id) return;
    if (this.isNexusBasesPanelOpen) {
      this.closeNexusBasesPanel();
      return;
    }
    this.closeAboutPanel();
    setTimeout(() => {
      this.isNexusBasesPanelOpen = true;
      parent?.showOverlay();
    }, 200);
    try {
      const mapData = await this.nexusService.getMap();
      this.nexusBasesForUser = (mapData ?? []).filter((b: NexusBase) => b.user?.id === user.id);
    } catch (e) {
      this.nexusBasesForUser = [];
      console.log("Failed to load nexus bases for user:", e);
    }
  }

  closeNexusBasesPanel() {
    this.isNexusBasesPanelOpen = false;
    const parent = this.inputtedParentRef ?? this.parentRef;
    parent?.closeOverlay();
  }

  goToNexusBase(base: NexusBase) {
    this.closeNexusBasesPanel();
    const parent = this.inputtedParentRef ?? this.parentRef;
    if (parent) {
      parent.createComponent('Bug-Wars', { centerMapCoords: { x: base.coordsX, y: base.coordsY } });
    }
  }

  private getUserLoginStreak() {
    this.userService.getLoginStreak(this.user?.id ?? 0).then(streakRes => {
      if (streakRes) {
        this.userLoginStreakCurrent = streakRes.currentStreak ?? 0;
        this.userLoginStreakLongest = streakRes.longestStreak ?? 0;
      }
    });
  }

  private async loadUserSocialStats() {
    const userId = this.user?.id;
    if (!userId) return;

    this.userSocialStatsLoading = true;
    try {
      const stats = await this.socialService.getUserStats(userId);
      // The profile input could change while the request is in flight.
      if (this.user?.id === userId) {
        this.userSocialStats = stats ?? undefined;
      }
    } finally {
      this.userSocialStatsLoading = false;
      this.cdr.detectChanges();
    }
  }

  // Return true if the provided birthday (Date or parsable string) falls on today's month/day
  isBirthdayToday(birthday?: string | Date | null): boolean {
    if (!birthday) return false;
    try {
      const b = new Date(birthday as any);
      if (isNaN(b.getTime())) return false;
      const today = new Date();
      return b.getDate() === today.getDate() && b.getMonth() === today.getMonth();
    } catch (e) {
      return false;
    }
  }

  private async changeTheme() {
    // First reset to default settings
    this.resetToDefaultTheme();

    // Then apply new theme if conditions are met
    if (this.user?.id != this.parentRef?.user?.id && this.user?.id !== undefined) {
      try {
        const theme = await this.userService.getTheme(this.user?.id);
        if (theme) {
          this.parentRef?.navigationComponent?.getThemeInfo(this.user.id ?? 0);
          this.changedTheme = true;
        }
      } catch (e) {
        console.log("Failed to apply user theme:", e);
      }
    }

    // Apply profile background effects if they exist
    if (this.user?.profileBackgroundPictureFile) {
      this.applyProfileBackgroundEffects();
    }
  }

  private resetToDefaultTheme() {
    // Reset background
    this.restoreBackground();

    // Reset text shadows and other theme-specific styles
    const resetElements = [
      ...Array.from(document.getElementsByClassName('closeButton')),
      ...Array.from(document.getElementsByClassName('componentTitle')),
      ...Array.from(document.getElementsByClassName('menuButton'))
    ];

    resetElements.forEach(element => {
      if (element instanceof HTMLElement) {
        element.style.removeProperty('text-shadow');
      }
    });

    // Reset any other theme-specific properties
    const mainElement = document.querySelector('.componentMain') as HTMLDivElement;
    if (mainElement) {
      mainElement.style.removeProperty('--main-link-color');
      // Add any other CSS variables you need to reset
    }

    this.changedTheme = false;
  }

  private applyProfileBackgroundEffects() {
    if (this.loginOnly) return;
    const closeButton = document.getElementsByClassName('componentMain')[0]?.getElementsByClassName('closeButton')[0] as HTMLDivElement;
    if (closeButton) {
      closeButton.style.setProperty('text-shadow', '1px 1px var(--main-link-color)');
    }

    const titleComponent = document.getElementsByClassName('componentMain')[0]?.getElementsByClassName('componentTitle')[0] as HTMLDivElement;
    if (titleComponent) {
      titleComponent.style.setProperty('text-shadow', '1px 1px var(--main-link-color)');
    }

    const menuButton = document.getElementsByClassName('componentMain')[0]?.getElementsByClassName('menuButton')[0] as HTMLDivElement;
    if (menuButton) {
      menuButton.style.setProperty('text-shadow', '1px 1px var(--main-link-color)');
    }
  }

  private restoreBackground() {
    const element = this.hostComponentMainEl ?? (document.querySelector('.componentMain') as HTMLDivElement | null);
    if (element && this.originalBackgroundColor !== null) {
      if (this.originalBackgroundColor) {
        element.style.setProperty('background-color', this.originalBackgroundColor, 'important');
      } else {
        element.style.removeProperty('background-color');
      }
      this.hostComponentMainEl = null;
      this.originalBackgroundColor = null;
    }
  }

  private async loadLocation(user: User) {
    let gotLoc = false;
    const wRes = await this.weatherService.getWeatherLocation(user.id ?? 0);
    if (wRes) {
      this.weatherLocation = { city: wRes.city, country: wRes.country };
      gotLoc = true;
    }
    if (!gotLoc) {
      this.parentRef?.getLocation(this.user).then(res => {
        if (res?.city) {
          this.weatherLocation = res;
        }
      });
    }
  }

  ngOnDestroy() {
    if (this.justLoggedIn) {
      setTimeout(() => {
        const parent = this.parentRef ?? this.inputtedParentRef;
        if (parent && parent.navigationComponent) {
          parent.notificationsActive = true;
          parent.navigationComponent.getNotifications();
        }
      }, 100);
    }
    if (this.changedTheme) {
      this.parentRef?.navigationComponent?.getThemeInfo(this.parentRef.user?.id ?? 0);
      this.restoreBackground();
    }
    // Always attempt to restore any background we modified for this component.
    try { this.restoreBackground(); } catch (e) { }
  }

  override remove_me(title: string) {
    this.closeUserComponentEvent.emit();
    super.remove_me(title);
  }
  async getTrophies() {
    const user = this.user ?? this.inputtedParentRef?.user ?? this.parentRef?.user;
    if (user?.id) {
      this.userService.getTrophies(user.id).then(res => {
        if (res) {
          this.trophies = res as Trophy[];
        } else {
          this.trophies = [];
        }
      })
    } else {
      this.trophies = [];
    }
  }
  async gotPlaylistEvent(event: Array<Todo>) {
    this.playListCount = event.length;
  }

  /** The embedded profile music player, for other components to control programmatically. */
  get musicPlayer(): MusicComponent | undefined {
    return this.profileMusic;
  }
  async loadSongData() {
    const user = this.user ?? this.parentRef?.user;
    if (!user?.id) return;
    try {
      const res = await this.todoService.getTodo(user.id, "Music");
      if (res) {
        this.songPlaylist = res;
      }
    } catch (e) { }
  }
  async loadUserMovies() {
    const user = this.user ?? this.parentRef?.user;
    if (!user?.id) return;
    try {
      const res = await this.todoService.getTodo(user.id, "Movie");
      if (res) {
        this.userMovieList = res;
      }
    } catch (e) { }
  }
  async loadContactsData() {
    try {
      if (this.parentRef && this.parentRef.user?.id) {
        const res = await this.contactService.getContacts(this.parentRef.user.id);

        if (res) {
          this.contacts = res;
        }
      }
    } catch (e) { }
  }
  async loadWordlerData() {
    const user = this.user ?? this.parentRef?.user;
    if (user?.id) {
      try {
        const wsRes = await this.wordlerService.getBestConsecutiveDayStreak(user.id);
        if (wsRes) {
          this.bestWordlerStreak = parseInt(wsRes);
        }

        const wsRes2 = await this.wordlerService.getTodaysDayStreak(user.id);
        if (wsRes2) {
          this.wordlerStreak = parseInt(wsRes2);
        }
      } catch (e) { }
    }
  }

  async loadMetaheroData() {
    const user = this.user ?? this.parentRef?.user;
    if (user?.id) {
      try {
        const mhRes = await this.metaService.getHero(user.id);
        if (mhRes) {
          let sum = 0;
          for (let bot of mhRes.metabots) {
            sum += bot.level;
          }
          this.metaBotLevelsSum = sum;
        }
      } catch (e) { }
    }
  }

  async loadFriendData() {
    this.hasFriendRequests = false;
    const user = this.user ?? this.parentRef?.user ?? this.inputtedParentRef?.user;

    if (user?.id) {
      this.friends = await this.friendService.getFriends(user.id);
      const res = await this.friendService.getFriendRequests(user.id);
      this.friendRequests = res;
      this.friendRequests = this.friendRequests.filter(x => x.status != 1);
      this.friendRequestsSent = this.friendRequests.filter(x => (x.status == 0 || x.status == 3) && x.sender.id == user.id);
      this.friendRequestsReceived = this.friendRequests.filter(x => (x.status == 0 || x.status == 3) && x.sender.id != user.id);

      if (this.friendRequests.length > 0) {
        this.hasFriendRequests = true;
      }
    }

  }

  expandDiv(event: string) {
    const isOpen = event === "aboutContainer" ? this.isAboutExpanded
      : event === "musicProfileContainer" ? this.isMusicContainerExpanded
        : event === "movieProfileContainer" ? this.isMovieContainerExpanded
          : this.isTrophyExpanded;


    if (event === "aboutContainer") {
      this.isAboutExpanded = !!!isOpen;
    } else if (event === "musicProfileContainer") {
      this.isMusicContainerExpanded = !!!isOpen;
    } else if (event === "movieProfileContainer") {
      this.isMovieContainerExpanded = !!!isOpen;
    } else if (event === "trophyContainer") {
      this.isTrophyExpanded = !!!isOpen;
    }
  }

  async addContact(user: User) {
    const userId = this.parentRef?.user?.id;
    if (userId) {
      const res = await this.contactService.addUserContact(userId, user.id ?? 0);
      this.parentRef?.showNotification(res);
    }
  }

  async blockContact(user: User) {
    const userId = this.parentRef?.user?.id;
    if (userId) {
      const res = await this.userService.blockUser(userId, user.id ?? 0);
      if (res) {
        this.parentRef?.showNotification(res);
        this.isUserBlocked = true;
      }
    }
  }
  async unblockContact(user: User) {
    const userId = this.parentRef?.user?.id;
    if (userId) {
      const res = await this.userService.unblockUser(userId, user.id ?? 0);
      if (res) {
        this.parentRef?.showNotification(res);
        this.isUserBlocked = false;
      }
    }
  }
  async getIsUserBlocked(user: User) {
    const userId = this.parentRef?.user?.id;
    if (userId) {
      await this.userService.isUserBlocked(userId, user.id ?? 0).then(res => {
        if (res) {
          this.isUserBlocked = res.isBlocked;
        }
      });

    }
  }


  canAddFriend(user: User) {
    let found = false;
    if (Array.isArray(this.friends)) {
      this.friends?.forEach(x => {
        if (x.username == this.parentRef?.user?.username) {
          found = true;
        }
      });
    }

    if (Array.isArray(this.friendRequests)) {
      this.friendRequests?.forEach(x => {
        if (x.sender.username == this.parentRef?.user?.username) {
          found = true;
        }
      });
    }
    return !found;
  }

  friendsIncludeMe() {
    if (!Array.isArray(this.friends)) {
      return false;
    }

    return this.friends.some(x => x.username === this.parentRef?.user?.username);
  }

  contactsContains(user: User) {
    if (this.contacts?.some(x => x.user!.id == user.id)) {
      return true;
    }
    return false;
  }

  clearForm() {
    this.isNicehashApiKeysToggled = false;
    this.isGeneralToggled = false;
    this.updateUserDivVisible = false;
    this.isWeatherLocationToggled = false;
    this.isMenuIconsToggled = true;

    this.friends = [];
    this.friendRequests = [];
  }

  async logout() {
    if (this.parentRef) {
      // Revoke the server-side session so the token can't be replayed, then
      // clear the local session state.
      const token = await this.parentRef.getSessionToken();
      await this.userService.logout(token);
      this.parentRef.sessionToken = undefined;
      SessionVault.clear();
      this.parentRef.navigationItems = this.parentRef.navigationItems.filter(x => {
        const title = x.title.toLowerCase();
        title == "chat" || title == "meme" || title == "emulation" || title == "social" || title == "bug-wars" || title == "user" || title == "close menu"
      });
      this.parentRef.userSelectedNavigationItems = this.parentRef.userSelectedNavigationItems.filter(x => {
        const title = x.title.toLowerCase();
        title == "chat" || title == "meme" || title == "emulation" || title == "social" || title == "bug-wars" || title == "user" || title == "close menu"
      });
      this.parentRef.deleteCookie("user");
      // The BHUserToken cookie is HttpOnly and server-managed — the logout
      // endpoint already revoked the session and cleared it.
      this.parentRef.navigationComponent?.clearNotifications();
      this.parentRef.user = undefined;
    }
    this.clearForm();
    this.friendRequests = [];
    this.friends = [];
    this.user = undefined;
    this.parentRef?.showNotification("Logged out successfully, refresh in 100 milliseconds.");

    setTimeout(() => {
      window.location.reload();
    }, 100);
  }

  async acceptFriendshipRequest(request: FriendRequest) {
    const res = await this.friendService.acceptFriendRequest(request.sender.id ?? 0, request.receiver.id ?? 0);
    this.parentRef?.showNotification(res);
    await this.ngOnInit();
  }
  async denyFriendshipRequest(request: FriendRequest) {
    const res = await this.friendService.rejectFriendRequest(request.sender.id ?? 0, request.receiver.id ?? 0);
    this.parentRef?.showNotification(res);
    await this.ngOnInit();
  }
  async deleteFriendshipRequest(request: FriendRequest) {
    const res = await this.friendService.deleteFriendRequest(request.id);
    this.parentRef?.showNotification(res);
    await this.ngOnInit();
  }

  onProfileControlsChange() {
    const command = this.profileControls.nativeElement.value;

    switch (command) {
      case 'shareProfile':
        this.copyLink();
        break;
      case 'addFriend':
        if (this.user) {
          this.addFriend(this.user);
        }
        break;
      case 'removeFriend':
        this.removeFriend(this.user);
        break;
      case 'unfollow':
        this.unfollowUser(this.user);
        break;
      case 'addContact':
        if (this.user) {
          this.addContact(this.user);
        }
        break;
      case 'blockContact':
        if (this.user) {
          this.blockContact(this.user);
        }
        break;
      case 'unblockContact':
        if (this.user) {
          this.unblockContact(this.user);
        }
        break;
      case 'chat':
        this.openChat();
        break;
      case 'userInfo':
        this.openAboutPanel();
        break;
      case 'showFriends':
        this.openFriendsPanel();
        break;
      case 'settings':
        this.openSettingsPanel();
        break;
      case 'logout':
        this.logout()
        break;
      default:
        break;
    }

    // Reset the select dropdown to the default "Options" placeholder
    this.profileControls.nativeElement.selectedIndex = 0;
  }

  async toggleUserPosts(): Promise<void> {
    this.userPostsOpen = !this.userPostsOpen;
    if (!this.userPostsOpen || this.userPosts.length || this.userPostsLoading) return;
    const target = this.user?.id ?? this.parentRef?.user?.id;
    if (!target) return;
    this.userPostsLoading = true;
    try {
      const response = await this.socialService.getStories(this.parentRef?.user?.id, undefined, undefined, target, undefined, 1, 50, false, 'all', true);
      this.userPosts = response?.stories ?? [];
    } catch {
      this.userPosts = [];
    } finally {
      this.userPostsLoading = false;
      this.cdr.detectChanges();
    }
  }

  openUserPost(post: Story): void {
    if (!post?.id) return;
    this.closeAboutPanel();
    this.parentRef?.createComponent('Social', { storyId: post.id });
  }

  async toggleUserComments(): Promise<void> {
    this.userCommentsOpen = !this.userCommentsOpen;
    if (!this.userCommentsOpen || this.userComments.length || this.userCommentsLoading) return;
    const target = this.user?.id ?? this.parentRef?.user?.id;
    if (!target) return;
    this.userCommentsLoading = true;
    try {
      const data = await this.commentService.getComments({ userId: target, page: 1, pageSize: 100 });
      // The API has returned several envelope/property casings over time.
      // Normalize them here so valid comments are not discarded and so the
      // count/list remain useful for both own and public profiles.
      const raw = Array.isArray(data)
        ? data
        : (data?.comments ?? data?.Comments ?? data?.results ?? data?.Results ?? data?.items ?? data?.Items ?? []);
      this.userComments = (Array.isArray(raw) ? raw : []).map((comment: any) => ({
        ...comment,
        id: Number(comment.id ?? comment.Id ?? comment.commentId ?? comment.CommentId),
        commentText: comment.commentText ?? comment.CommentText ?? comment.comment ?? comment.Comment ?? comment.text ?? comment.Text,
        storyId: comment.storyId ?? comment.StoryId,
        fileId: comment.fileId ?? comment.FileId,
        date: comment.date ?? comment.Date ?? comment.createdAt ?? comment.CreatedAt,
      } as FileComment)).filter(comment => Number.isFinite(comment.id) && comment.id > 0);
    } catch {
      this.userComments = [];
    } finally {
      this.userCommentsLoading = false;
      this.cdr.detectChanges();
    }
  }

  async openUserComment(comment: FileComment): Promise<void> {
    if (!comment?.id) return;
    try {
      const parent = await this.commentService.getParentByCommentId(comment.id);
      this.closeAboutPanel();
      const host = this.parentRef ?? this.inputtedParentRef;
      if (!host) return;
      if (parent?.storyId) host.createComponent('Social', { storyId: parent.storyId, commentId: comment.id });
      else if (parent?.fileId) host.createComponent('Files', { fileId: parent.fileId, commentId: comment.id });
      else if (comment.storyId) host.createComponent('Social', { storyId: comment.storyId, commentId: comment.id });
      else if (comment.fileId) host.createComponent('Files', { fileId: comment.fileId, commentId: comment.id });
      else host.createComponent('Social', { commentId: comment.id });
    } catch {
      this.parentRef?.showNotification('Unable to open this comment.');
    }
  }

  openSettingsPanel() {
    this.parentRef?.openUserSettings("User");
  }

  async addFriend(userToAdd: User) {
    const user = this.parentRef?.user;
    if (user?.id && userToAdd.id) {
      const res = await this.friendService.sendFriendRequest(user.id, userToAdd.id);
      this.parentRef?.showNotification(res);
      await this.ngOnInit();
    } else {
      this.parentRef?.showNotification("You must be logged in to send a friendship request");
    }
  }
  async removeFriend(userToRemove?: User) {
    const user = this.parentRef?.user;
    if (!userToRemove?.id || !user?.id) return;
    if (this.parentRef && this.parentRef.user) {
      const res = await this.friendService.removeFriend(user.id, userToRemove.id);
      this.parentRef?.showNotification(res);
      await this.loadFriendData();
    } else {
      this.parentRef?.showNotification("You must be logged in to remove a friend");
    }
  }
  async unfollowUser(user?: User) {
    if (!user) return alert("You must select a user to unfollow first!");
    const parent = this.parentRef ?? this.inputtedParentRef;
    const parentUser = parent?.user;
    if (parentUser) {
      const tgtFollowRequest = this.friendRequests.filter(x => x.sender.id == parentUser.id)[0];
      if (tgtFollowRequest) {
        this.deleteFriendshipRequest(tgtFollowRequest);
      }
    }
  }

  async createUser(guest?: boolean) {
    let tmpUserName = this.loginUsername.nativeElement.value;
    const tmpPassword = this.loginPassword.nativeElement.value;
    const parent = this.parentRef ?? this.inputtedParentRef;
    if (guest && tmpUserName.trim() == "") {
      tmpUserName = "Guest" + Math.random().toString().slice(2, 5);
    }
    if (tmpUserName.trim() == "") { return alert("Username cannot be empty!"); }
    if (!confirm(`Create user ${tmpUserName}?`)) { return; }
    // The account takes a moment to make, so a spinner stands by the buttons and
    // the top loading bar runs until the whole operation is done.
    this.isCreatingUser = true;
    this.creatingGuest = !!guest;
    this.startLoading();
    if (tmpUserName) {
      const tmpUser = new User(undefined, tmpUserName, tmpPassword);
      try {
        const resCreateUser = await this.userService.createUser(tmpUser);
        if (resCreateUser && !resCreateUser.toLowerCase().includes("error")) {
          tmpUser.id = parseInt(resCreateUser!);
          await this.userService.addMenuItem(tmpUser.id, ["Social", "Meme", "Wordler", "Files", "Emulation", "Bug-Wars", "Crypto-Hub", "Notifications", "Help"]);
          // Auto-capture the browser timezone at sign-up so calendar
          // notifications (15 min / 1 hr before an event) fire in the
          // user's local timezone instead of the server's.
          const browserTz = this.getBrowserTimezone();
          if (browserTz) {
            this.userService.updateUserSettings(tmpUser.id, [{ settingName: 'timezone', value: browserTz }]);
          }
          await this.login(guest ? tmpUserName : undefined, true);
          parent?.getLocation();
          setTimeout(() => {
            if (parent) {
              parent.navigationComponent?.displayAppSelectionHelp(true);
            }
            this.remove_me("UserComponent");
          }, 50);
        } else {
          parent?.showNotification(`${JSON.parse(resCreateUser!)["message"]}`);
        }
      } catch (error: any) {
        const message = error["message"];
        if (message.includes("409")) {
          parent?.showNotification(`User already exists`);
        } else {
          parent?.showNotification(`Error: ${message}`);
        }
      } finally {
        this.isCreatingUser = false;
        this.stopLoading();
      }
    } else {
      this.isCreatingUser = false;
      this.stopLoading();
    }
  }

  private getBrowserTimezone(): string {
    try {
      return (Intl.DateTimeFormat().resolvedOptions() as any).timeZone ?? '';
    } catch {
      return '';
    }
  }

  async getLoggedInUser() {
    if (this.loginOnly) return;
    if (this.parentRef!.getCookie("user")) {
      this.parentRef!.user = JSON.parse(this.parentRef!.getCookie("user"));
    }
  }

  async login(guest?: string, fromUserCreation?: boolean) {
    this.maskLoginPassword();
    this.startLoading();
    this.isLoggingIn = true;
    if (this.parentRef?.user) {
      this.parentRef.user = undefined;
    }
    let success = false;
    let tmpUserName = this.loginUsername.nativeElement.value;
    if (guest) {
      tmpUserName = guest;
    }
    try {
      const tmpUser = await this.parentRef?.login(tmpUserName, this.loginPassword.nativeElement.value, fromUserCreation, undefined, this.loginPinValue || undefined);
      if (tmpUser && tmpUser.username) {
        this.resetNavigationAppSelectionHelp();
        if (this.loginOnly) {
          this.closeUserComponentEvent.emit(tmpUser);
        } else {
          this.parentRef?.navigationComponent?.getNotifications().then(() => {
            this.parentRef?.navigationComponent?.stopNotifications();
          });
        }
        this.latestSocialStoryId = undefined;
        this.loginPinRequired = false;
        this.loginPinValue = '';
        this.loginPinMessage = '';
        success = true;
      } else if (this.parentRef?.loginPinData) {
        this.loginPinRequired = true;
        const pinMessage = this.parentRef.loginPinData.message || 'A login PIN was sent to the email address on this account. It expires in 10 minutes.';
        this.loginPinMessage = pinMessage;
        this.parentRef.loginPinData = null;
        this.parentRef?.showNotification(pinMessage);
        setTimeout(() => this.loginPin?.nativeElement?.focus(), 0);
      } else if (this.parentRef?.loginLockData) {
        this.loginLockInfo = this.parentRef.loginLockData;
        this.parentRef.loginLockData = null;
      } else {
        this.parentRef?.showNotification("Access denied");
      }
    } catch (e) {
      this.parentRef?.showNotification("Login error: " + e);
    } finally {
      if (success) {
        this.justLoggedIn = true;
        this.ngOnInit();
      }
      this.isLoggingIn = false;
      this.stopLoading();
    }
  }

  async submitAppeal() {
    if (!this.loginLockInfo || !this.appealText?.trim()) return;
    this.startLoading();
    try {
      const username = this.loginUsername?.nativeElement?.value?.trim();
      if (!username) { this.parentRef?.showNotification('Enter your username first'); return; }
      const user = await this.userService.getUserByUsername(username);
      if (!user?.id) { this.parentRef?.showNotification('User not found'); return; }
      const res = await this.userService.appeal(user.id, this.appealText.trim());
      if (res) {
        this.parentRef?.showNotification(res);
        this.loginLockInfo = null;
      } else {
        this.parentRef?.showNotification('Failed to submit appeal.');
      }
    } catch {
      this.parentRef?.showNotification('Error submitting appeal.');
    } finally {
      this.stopLoading();
    }
  }

  async fetchSecurityQuestionsForUsername() {
    const username = this.loginUsername?.nativeElement?.value?.trim();
    if (!username) return this.parentRef?.showNotification('Enter a username first');
    this.startLoading();
    try {
      // get user by username
      const user = await this.userService.getUserByUsername(username, this.parentRef?.userCache);
      if (!user || !user.id) {
        this.parentRef?.showNotification('User not found');
        return;
      }
      const qres = await this.userService.getSecurityQuestionsByUserId(user.id);
      const questionsArray: string[] = (qres && (qres.Questions ?? qres.questions)) ?? [];
      if (!questionsArray || questionsArray.length === 0) {
        this.parentRef?.showNotification('No security questions configured for this user');
        return;
      }
      this.securityQuestions = questionsArray as string[];
      this.securityAnswers = new Array(this.securityQuestions.length).fill('');
      this.securityTargetUserId = user.id;
      this.showSecurityQuestionsPanel = true;
    } catch (e) {
      this.parentRef?.showNotification('Error fetching security questions');
    } finally {
      this.stopLoading();
    }
  }

  async submitSecurityAnswers() {
    if (!this.securityTargetUserId) return;
    const answers: Array<{ index: number; answer: string }> = [];
    for (let i = 0; i < this.securityAnswers.length; i++) {
      const a = this.securityAnswers[i]?.trim() ?? '';
      if (a) answers.push({ index: i + 1, answer: a });
    }
    if (answers.length < 3) return this.parentRef?.showNotification('Please answer at least 3 questions');
    this.startLoading();
    try {
      const res = await this.userService.verifySecurityQuestionsReset(this.securityTargetUserId, answers);
      if (res && (res as any).message) {
        this.parentRef?.showNotification((res as any).message);
        // After reset, clear panel and prompt user to login
        this.showSecurityQuestionsPanel = false;
        this.securityQuestions = [];
        this.securityAnswers = [];
        this.loginPassword.nativeElement.value = '';
      } else {
        this.parentRef?.showNotification('Verification failed');
      }
    } catch (e) {
      this.parentRef?.showNotification('Error submitting answers');
    } finally {
      this.stopLoading();
    }
  }

  async adminResetPassword(targetUserId: number | undefined) {
    if (!targetUserId) return;
    // Only allow if current logged-in user is admin (id === 1)
    const parent = this.inputtedParentRef ?? this.parentRef;
    if (!parent?.user || parent.user.id !== 1) return;
    if (!confirm(`Reset password for user ID ${targetUserId}? This will blank their password.`)) return;
    this.startLoading();
    try {
      const token = await parent.getSessionToken();
      const res = await this.userService.resetPassword(targetUserId, token ?? '');
      if (res && (res as any).message) {
        parent.showNotification((res as any).message);
      } else {
        parent.showNotification('Password reset failed');
      }
    } catch (e) {
      parent.showNotification('Error resetting password');
    } finally {
      this.stopLoading();
    }
  }

  async sendPasswordResetEmail() {
    if (!confirm('Send password reset email?')) {
      return;
    }
    const username = this.loginUsername?.nativeElement?.value?.trim();
    if (!username) {
      this.parentRef?.showNotification('Enter a username first');
      return;
    }
    this.startLoading();
    try {
      const res = await this.userService.sendPasswordResetEmail(username);
      if (res?.message) {
        this.parentRef?.showNotification(res.message);
      } else {
        this.parentRef?.showNotification('Failed to send reset email.');
      }
    } catch {
      this.parentRef?.showNotification('Error sending reset email.');
    } finally {
      this.stopLoading();
    }
  }
  private resetNavigationAppSelectionHelp() {
    if (this.parentRef?.navigationComponent) {
      this.parentRef.navigationComponent.showAppSelectionHelp = false;
      setTimeout(() => {
        if (this.parentRef?.navigationComponent) {
          this.parentRef.navigationComponent.displayAppSelectionHelp();
        }
      }, 50);
    }
  }

  getNewFriendRequestCount() {
    const count = this.friendRequests.filter(x => x.status == 3).length;
    return count > 0 ? `(${count})` : '';
  }
  copyLink() {
    const userId = this.user?.id ?? this.userId ?? this.parentRef?.user?.id;
    const link = `https://bughosted.com/${userId ? `User/${userId}` : ''}`;
    try {
      navigator.clipboard.writeText(link).then(() => {
        this.parentRef?.showNotification('Link copied to clipboard!');
      }).catch(err => {
        this.parentRef?.showNotification('Failed to copy link!');
      });
    }
    catch {
      this.parentRef?.showNotification('Failed to copy link!');
    }
  }
  getFilteredFriendRequests() {
    return this.friendRequests.filter(x => x.status == 0);
  }

  areWeFriends(other?: User) {
    if (!other || !Array.isArray(this.friends) || this.friends.length === 0) {
      return false;
    }
    return this.friends.some(x => x.id === other.id);
  }
  openChat() {
    this.parentRef?.createComponent("Chat", { selectedUser: this.user });
  }
  openFriendsPanel() {
    this.isFriendsPanelOpen = true;
    const parent = this.parentRef ?? this.inputtedParentRef;
    if (parent) {
      parent.showOverlay();
    }
  }
  closeFriendsPanel() {
    this.isFriendsPanelOpen = false;
    const parent = this.parentRef ?? this.inputtedParentRef;
    if (parent) {
      parent.closeOverlay();
    }
  }
  async loadUserMarblesScore() {
    const userId = this.user?.id ?? this.userId ?? this.parentRef?.user?.id;
    if (!userId) return;
    this.marblesStatsLoading = true;
    const res = await this.marblesService.getHighScores(userId);
    this.marblesStatsLoading = false;
    this.userBestMarblesScore = res?.myBest?.score != null ? res.myBest.score : null;
    this.cdr.detectChanges();
  }
  async loadUserGtaScore() {
    const userId = this.user?.id ?? this.userId ?? this.parentRef?.user?.id;
    if (!userId) return;
    this.gtaStatsLoading = true;
    const res = await this.grandtheftService.getHighScores('score', userId, 500);
    this.gtaStatsLoading = false;
    const entry = (res?.results ?? []).find((r: any) => Number(r.playerId ?? r.PlayerId ?? r.userId ?? r.UserId) === userId);
    this.userBestGtaScore = entry ? Number(entry.score ?? 0) : null;
    this.cdr.detectChanges();
  }
  async loadUserPlantCount() {
    const userId = this.user?.id ?? this.userId ?? this.parentRef?.user?.id;
    if (!userId) return;
    this.plantStatsLoading = true;
    const plants = await this.planterService.getPlants(userId);
    this.plantStatsLoading = false;
    this.userPlantCount = Array.isArray(plants) ? plants.length : null;
    this.cdr.detectChanges();
  }
  openAboutPanel() {
    this.loadWordlerData();
    this.loadMetaheroData();
    this.loadUserMarblesScore();
    this.loadUserGtaScore();
    this.loadUserPlantCount();
    this.loadSongData();
    this.loadUserMovies();
    this.loadSongData();
    this.getNumberOfNexusBases();
    this.getNumberOfTrades();
    this.loadExtraCounts();
    if (!this.trophies) {
      this.getTrophies();
    }
    this.isAboutPanelOpen = true;
    const parent = this.parentRef ?? this.inputtedParentRef;
    if (parent) {
      parent.showOverlay();
    }
  }
  closeAboutPanel() {
    console.log("closing about panel");
    this.isAboutPanelOpen = false; 
    this.isTrophyExpanded = false;
    this.isAboutExpanded = false;
    this.isFriendRequestsExpanded = false;
    this.isMusicContainerExpanded = false;
    const parent = this.parentRef ?? this.inputtedParentRef;
    if (parent) {
      parent.closeOverlay();
    }
  }
  isFollowingUser() {
    const parent = this.parentRef ?? this.inputtedParentRef;
    const parentUser = parent?.user;
    if (parentUser) {
      const tgtFollowRequest = this.friendRequests.filter(x => x.sender.id == parentUser.id)[0];
      if (tgtFollowRequest) {
        return true;
      }
    }
    return false;
  }
  async getIsBeingFollowedByUser() {
    const parent = this.parentRef ?? this.inputtedParentRef;
    const parentUser = parent?.user;
    if (parentUser?.id && this.user) {
      // friendRequests may not have been loaded yet; if empty, skip and let later invocation set flag
      if (!this.friendRequests || this.friendRequests.length === 0) {
        this.isBeingFollowedByUser = false;
        return;
      }
      const tgtFollowRequest = this.friendRequests.find(x => x.sender.id === this.user?.id);
      if (tgtFollowRequest) {
        this.isBeingFollowedByUser = true;
        return;
      }
    }
    this.isBeingFollowedByUser = false;
  }
  showMenuPanel() {
    if (this.isMenuPanelOpen) {
      this.closeMenuPanel();
      return;
    }
    this.isMenuPanelOpen = true;
    this.parentRef?.showOverlay();
    this.inputtedParentRef?.showOverlay();
  }
  closeMenuPanel() {
    this.isMenuPanelOpen = false;
    this.parentRef?.closeOverlay();
    this.inputtedParentRef?.closeOverlay();
  }
  private getNumberOfNexusBases() {
    const parent = this.inputtedParentRef ?? this.parentRef;
    const user = this.user ?? parent?.user;
    if (user?.id) {
      this.nexusService.getNumberOfBases(user.id).then(res => {
        if (res) {
          this.numberOfNexusBases = res ?? 0;
        }
      });
    }
  }
  private async getNumberOfTrades() {
    const parent = this.inputtedParentRef ?? this.parentRef;
    const user = this.user ?? parent?.user;
    if (user?.id) {
      const sessionToken = await parent?.getSessionToken();
      if (!sessionToken) return;
      const res = await this.tradeService.getNumberOfTrades(user.id, sessionToken);
      if (typeof res === 'number') {
        this.numberOfTrades = res;
      }
    }
  }
  setFilterHidden(event: Event): void {
    const target = event.target as HTMLSelectElement;
    this.filter.hidden = target.value;
    const showHidden = this.filter.hidden == "yes";

    this.socialComponent.getStories(undefined, undefined, undefined, undefined, undefined, showHidden);
  }
  isUserOnline(lastSeen: string): boolean {
    const parent = this.inputtedParentRef ?? this.parentRef;
    return parent?.isUserOnline(lastSeen) ?? false;
  }

  private async getNSFWValue() {
    const parent = this.inputtedParentRef ?? this.parentRef;
    const user = parent?.user;
    if (user && user.id) {
      const res = await this.userService.getUserSettings(user.id);
      if (res) {
        this.isDisplayingNSFW = res.nsfwEnabled ?? false;
      }
    }    
  }
  async updateNSFW(event: Event) {
    const user = this.parentRef?.user;
    if (!user || !user.id) return alert("You must be logged in to view NSFW content.");
    const isChecked = (event.target as HTMLInputElement).checked;
    this.isDisplayingNSFW = isChecked;
    this.userService.updateUserSettings(user.id, [{ settingName: 'nsfw_enabled', value: isChecked }]).then(res => {
      if (res) {
        this.parentRef?.showNotification(res);
      }
    });
  }

  private removeBorderOnSocial() {
    const tgtElement = document.getElementsByClassName("componentMain")[1];
    if (tgtElement) {
      (tgtElement as HTMLDivElement).style.border = "unset";
    }
  }

  preventNotifications(frReq: FriendRequest) {
    if (!this.parentRef?.user?.id) return alert("You must be logged in");
    if (!frReq.receiver.id || !frReq.sender.id) return alert("Data mismatch error.");
    const user = frReq.receiver.id != this.parentRef.user.id ? frReq.receiver : frReq.sender;
    this.notificationService.stopNotifications(this.parentRef.user.id, user.id ?? 0).then(res => {
      if (res) {
        this.parentRef?.showNotification(`You will no longer see notifications from ${user.username}`);
        this.stoppedNotifications.push(user.id ?? 0);
        this.closeFriendsPanel();
      }
    })
  }

  async allowNotifications(frReq: FriendRequest) {
    if (!this.parentRef?.user?.id) return alert("You must be logged in");
    if (!frReq.receiver.id || !frReq.sender.id) return alert("Data mismatch error.");
    const user = frReq.receiver.id != this.parentRef.user.id ? frReq.receiver : frReq.sender;
    await this.notificationService.allowNotifications(this.parentRef.user.id, user.id ?? 0).then(res => {
      if (res !== undefined) {
        this.parentRef?.showNotification(`You will now see notifications from ${user.username}`);
        this.stoppedNotifications = this.stoppedNotifications.filter(x => x == user.id);
        this.closeFriendsPanel();
      }
    })
  }
  changeDisplayPic() {
    this.closeDisplayPicturePanel();
    this.showDisplayPictureSelector = true;
    const targetParent = this.inputtedParentRef ?? this.parentRef;
    targetParent?.showOverlay();

    setTimeout(() => {
      this.displayPictureSelector.toggleMediaChoices();
    }, 50);
  }

  changeBackgroundPic() {
    this.closeDisplayPicturePanel();
    this.showBackgroundPictureSelector = true;
    const targetParent = this.inputtedParentRef ?? this.parentRef;
    targetParent?.showOverlay();

    setTimeout(() => {
      this.backgroundPictureSelector.toggleMediaChoices();
    }, 50);
  }
  openDisplayPicturePanel() {
    const targetParent = this.inputtedParentRef ?? this.parentRef;
    if (!(this.user && this.user.id == this.parentRef?.user?.id)) {
      return;
    }
    this.isDisplayPicturePanelOpen = true;
    targetParent?.showOverlay();
  }
  closeDisplayPicturePanel() {
    this.isDisplayPicturePanelOpen = false;
    const targetParent = this.inputtedParentRef ?? this.parentRef;
    targetParent?.closeOverlay();
    setTimeout(() => {
      if (!this.showBackgroundPictureSelector && !this.showDisplayPictureSelector) {
        this.showBackgroundPictureSelector = false;
        this.showDisplayPictureSelector = false;
      }
    });
  }
  async avatarSelected(files: FileEntry[]) {
    const targetParent = this.parentRef ?? this.inputtedParentRef;
    if (targetParent?.user?.id) {
      if (files && files.length > 0) {
        await this.userService.updateDisplayPicture(targetParent.user.id, files[0].id);
        targetParent.user.displayPictureFile = files[0];
      } else {
        // No files selected -> user removed the display picture. Clear the DB column.
        await this.userService.updateDisplayPicture(targetParent.user.id, 0);
        targetParent.user.displayPictureFile = undefined as any;
      }
      targetParent.deleteCookie("user");
      targetParent.setCookie("user", JSON.stringify(targetParent.user), 10);
      setTimeout(() => { this.ngOnInit(); }, 100);
    }
    this.showDisplayPictureSelector = false;
    targetParent?.closeOverlay();
  }
  async profileBackgroundSelected(files: FileEntry[]) {
    const targetParent = this.parentRef ?? this.inputtedParentRef;
    if (targetParent?.user?.id) {
      if (files && files.length > 0) {
        await this.userService.updateProfileBackgroundPicture(targetParent.user.id, files[0].id);
        targetParent.user.profileBackgroundPictureFile = files[0];
      } else {
        // No files selected -> user removed the profile background picture. Clear the DB column.
        await this.userService.updateProfileBackgroundPicture(targetParent.user.id, 0);
        targetParent.user.profileBackgroundPictureFile = undefined as any;
      }
      targetParent.deleteCookie("user");
      targetParent.setCookie("user", JSON.stringify(targetParent.user), 10);
      setTimeout(() => { this.ngOnInit(); }, 100);
    }
    this.showBackgroundPictureSelector = false;
    targetParent?.closeOverlay();
  }
  visitLink(url?: string) {
    this.parentRef?.visitExternalLink(url);
  }
  showTrophies() {
    this.openAboutPanel();
    if (!this.trophies) {
      this.getTrophies();
    }
    setTimeout(() => {
      this.isTrophyExpanded = true;
    }, 50);
  }
  canBanUser(tgt?: User): boolean {
    if (!tgt) return false;
    if (tgt.id === this.parentRef?.user?.id) {
      return false;
    }
    if (tgt.role === "admin" || tgt.id === 1) {
      return false;
    }
    const user = this.parentRef?.user;
    const sessionToken = this.parentRef?.getSessionToken();
    if (user?.role === "admin" || user?.role === "moderator") {
      return true;
    }
    return false;
  }

  async banUser(tgt?: User): Promise<boolean> {
    if (!tgt) return false;
    if (tgt.id === this.parentRef?.user?.id) {
      return false;
    }
    if (tgt.role === "admin" || tgt.id === 1) {
      return false;
    }
    const user = this.parentRef?.user;
    const sessionToken = await this.parentRef?.getSessionToken();
    if (user?.role === "admin" || user?.role === "moderator") {
      this.startLoading();
      this.cdr.detectChanges();
      await this.userService.banUser(tgt.id ?? 0, this.parentRef?.user?.id ?? 0, this.banReason, sessionToken ?? "").then((res: any) => {
        if (res) {
          this.parentRef?.showNotification(res);
          this.ngOnInit();
        }
        this.stopLoading();
      });
    }
    return false;
  }
  get componentMainClass(): string {
    if (this.loginOnly) {
      return "";
    }

    let classes = ["componentMain", "noBackgroundColor"];
    if (this.user) {
      classes.push("componentMainFullHeight");
    }
    if (!this.user || !this.parentRef) {
      classes = classes.filter(x => x !== "noBackgroundColor");
    }

    return classes.join(" ");
  }
}