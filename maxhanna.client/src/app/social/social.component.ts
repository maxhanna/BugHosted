import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, Input, OnDestroy, OnInit, Renderer2, ViewChild } from '@angular/core';
import { Compactness, ShowPostsFrom } from '../../services/datacontracts/user/show-posts-from';
import { ChildComponent } from '../child.component';
import { Story } from '../../services/datacontracts/social/story';
import { SocialService, SocialSidebarResponse, SocialSidebarThread, SocialViewer, SocialViewingResponse, StoryAccessDenied, isStoryAccessDenied } from '../../services/social.service';
import { TopicService } from '../../services/topic.service';
import { AppComponent } from '../app.component';
import { Topic } from '../../services/datacontracts/topics/topic';
import { TopicsComponent } from '../topics/topics.component';
import { StoryResponse } from '../../services/datacontracts/social/story-response';
import { FileEntry } from '../../services/datacontracts/file/file-entry';
import { User } from '../../services/datacontracts/user/user';
import { MediaSelectorComponent } from '../media-selector/media-selector.component';
import { UserService } from '../../services/user.service';
import { FileService } from '../../services/file.service';
import { CommentService } from '../../services/comment.service';
import { EncryptionService } from '../../services/encryption.service';

@Component({
  selector: 'app-social',
  templateUrl: './social.component.html',
  styleUrl: './social.component.css',
  standalone: false
})
export class SocialComponent extends ChildComponent implements OnInit, OnDestroy, AfterViewInit {
  fileMetadata: any;
  youtubeMetadata: any;
  storyResponse?: StoryResponse;
  deepLinkDenied?: StoryAccessDenied | null;
  trendingSearches: string[] = [];
  isMobileTopicsPanelOpen = false;
  isSearchSocialsPanelOpen = false;
  isMenuPanelOpen = false;
  isPostOptionsPanelOpen = false;
  showPostInput = false;
  showComponentSelector = false;
  wasFromSearchId = false;
  isShowingPostFromHelpInfo = false;
  isDisplayingNSFW = false;
  showHiddenFiles = false;
  canLoad = false;
  attachedFiles: FileEntry[] = [];
  attachedTopics: Array<Topic> = [];
  userProfileId?: number = undefined;
  fileType: string | undefined;
  abortAttachmentRequestController: AbortController | null = null;
  notifications: String[] = [];
  attachedSearchTopics: Array<Topic> = [];
  currentPage: number = 1;
  totalPages: number = 1;
  totalPagesArray: number[] = [];
  userSearch = "";
  searchTimeout: any;
  filter = {
    hidden: this.showHiddenFiles ? 'yes' : 'no',
  };
  showPostsFromFilter: ShowPostsFrom = "all";
  compactness: Compactness = "yes";
  private storyUpdateInterval: any;
  city: string | undefined;
  country: string | undefined;
  socialSidebar?: SocialSidebarResponse;
  socialSidebarLoading = false;
  socialSidebarUnavailable = false;
  private socialSidebarRequestId = 0;
  /** How many people are reading the open topic now, and who they are. */
  topicViewerCount = 0;
  topicViewers: SocialViewer[] = [];
  topicViewersOpen = false;
  topicViewersLoading = false;
  private viewerHeartbeat: any;

  @ViewChild('story') story!: ElementRef<HTMLInputElement>;
  @ViewChild('pageSelect') pageSelect!: ElementRef<HTMLSelectElement>;
  @ViewChild('pageSelect2') pageSelect2!: ElementRef<HTMLSelectElement>;
  @ViewChild('search') search!: ElementRef<HTMLInputElement>;
  @ViewChild('searchIdInput') searchIdInput!: ElementRef<HTMLInputElement>;
  @ViewChild('nsfwCheckmark') nsfwCheckmark!: ElementRef<HTMLInputElement>;
  @ViewChild('nsfwCheckmark2') nsfwCheckmark2!: ElementRef<HTMLInputElement>;
  @ViewChild('componentMain') componentMain!: ElementRef<HTMLDivElement>;
  @ViewChild(MediaSelectorComponent) mediaSelectorComponent!: MediaSelectorComponent;
  @ViewChild(MediaSelectorComponent) postMediaSelector!: MediaSelectorComponent;
  @ViewChild(TopicsComponent) topicComponent!: TopicsComponent;

  @Input() storyId: number | undefined = undefined;
  @Input() commentId: number | undefined = undefined;
  @Input() topic: string | undefined = undefined;
  @Input() showTopicSelector: boolean = true;
  @Input() showOnlyPost: boolean = false;
  @Input() user?: User;
  @Input() canScroll?: boolean = true;
  @Input() parent?: AppComponent;
  @Input() chatId?: number;
  @Input() chatRoomName?: string; 
  @Input() showRightSideBar: boolean = true;

  groupChatUsers: User[] = [];
  isGroupMembersPanelOpen = false;
  /** Whether people added from this panel may read the chat's earlier messages. */
  shareChatHistoryForNewMembers = true;
  chatRoomDescription = '';
  chatRoomIcon = '';
  isChatRoomModerator = false;
  showModRequestBox = false;
  modRequestText = '';
  isSubmittingModRequest = false;
  hasPendingModRequest = false;
  modRequestMessage = '';
  modRequestMessageIsError = false;
  isGroupInfoEditOpen = false;
  editGroupName = '';
  editGroupDescription = '';
  editGroupIcon = '';
  editGroupThemeId: number | null = null;
  isSavingGroupInfo = false;
  boardThemes: any[] = [];
  currentBoardThemeId: number | null = null;
  isLoadingBoardTheme = false;
  topicModerators: any[] = [];
  topicModeratorsLoading = false;
  isTopicModerator = false;
  showTopicModRequestBox = false;
  topicModRequestText = '';
  isSubmittingTopicModRequest = false;
  hasPendingTopicModRequest = false;
  topicModRequestMessage = '';
  topicModRequestMessageIsError = false;
  private roomCreatedBy?: number;
  private chatService = undefined as any;

  constructor(private socialService: SocialService,
    private topicService: TopicService,
    private userService: UserService,
    private fileService: FileService,
    private encryptionService: EncryptionService,
    private commentService: CommentService,
    private cd: ChangeDetectorRef,
    private renderer: Renderer2,
    private elementRef: ElementRef
  ) {
    super();
  }

  async ngOnInit() {
    this.isLoading = true;
    if (this.parent) {
      this.parentRef = this.parent;
    }
    this.isLoading = false;

    const user = this.parentRef?.user;
    if (user && user.id) {
      await this.userService.getUserSettings(user.id).then(res => {
        if (res) {
          this.isDisplayingNSFW = res.nsfwEnabled ?? false;
          this.compactness = (res.compactness ?? "no") as Compactness;
          const candidate = res.showPostsFrom ?? "all";
          this.showPostsFromFilter = (['subscribed', 'local', 'popular', 'all', 'oldest'].includes(candidate) ? candidate as ShowPostsFrom : 'all');
        }
      });
    }

    const tmpStoryId = this.storyId;
    const tmpCommentId = this.commentId;

    // If a deep-linked storyId is present, fetch that single story directly (server will not apply per-user blocking when called this way)
    if (tmpStoryId) {
      await this.loadDeepLinkedStory(tmpStoryId, tmpCommentId);
    } else if (this.topic) {
      // ?topic= deep link: resolve the topic name(s) to real Topic ids and
      // pre-filter the feed, mirroring what the topic picker does. Skip the
      // unfiltered first load — the topic search is the only fetch we need.
      await this.applyTopicDeepLink(this.topic);
    } else if (tmpCommentId) {
      // Comment-only deep link (no story id): resolve the parent post first.
      await this.loadDeepLinkedStory(undefined, tmpCommentId);
    } else {
      await this.getStories();
    }

    if (this.chatId) {
      await this.loadGroupInfo();
    }

    if (!this.user && this.showRightSideBar) {
      void this.loadSocialSidebar();
      // A reader stays on the list while the page is open: the heartbeat keeps
      // the row fresh, and the background service drops it once it stops.
      void this.recordSocialViewing();
      this.viewerHeartbeat = setInterval(() => { void this.recordSocialViewing(); }, 30000);
    }

    this.parentRef?.getLocation().then(res => {
      if (res) {
        this.country = res.country;
        this.city = res.city;
      }
    })
    this.changeComponentMainHeight();

    this.stopLoading();
  }

  async loadGroupInfo() {
    if (!this.chatId) return;
    try {
      const { ChatService } = await import('../../services/chat.service');
      const chatService = new (ChatService as any)();
      this.chatService = chatService;
      const room = await chatService.getChatRoom(this.chatId);
      if (room) {
        // Server is the source of truth for the board header (title, description, icon, owner).
        this.chatRoomName = room.name || this.chatRoomName || '';
        this.chatRoomDescription = room.description ?? '';
        this.chatRoomIcon = room.icon ?? '';
        this.roomCreatedBy = room.createdBy;
      }
      const members = await chatService.getChatUsersByChatId(this.chatId);
      this.groupChatUsers = Array.isArray(members) ? members : [];
      await this.refreshChatModeratorStatus();
      this.loadBoardTheme();
      this.loadBoardThemeOptions();
    } catch (ex) {
      console.warn('Failed to load group chat info', ex);
    }
  }

  async refreshChatModeratorStatus() {
    const me = this.parentRef?.user?.id ?? 0;
    if (!me || !this.chatId) { this.isChatRoomModerator = false; return; }
    if (this.roomCreatedBy === me) { this.isChatRoomModerator = true; return; }
    try {
      const { ModeratorService } = await import('../../services/moderator.service');
      const moderatorService = new (ModeratorService as any)();
      const sessionToken = await this.parentRef?.getSessionToken() ?? '';
      const roles = await moderatorService.getMyRoles(me, sessionToken);
      this.isChatRoomModerator = roles.some((r: any) =>
        (r.targetType === 'chat' && r.role === 'chat_moderator' && r.targetId === this.chatId) ||
        (r.targetType === 'global' && (r.role === 'admin' || r.role === 'moderator'))
      );
      // Non-mods may have a pending request to moderate this board's room.
      if (!this.isChatRoomModerator) {
        const pending = await moderatorService.getMyModeratorRequest(this.chatId, me, sessionToken);
        this.hasPendingModRequest = !!pending;
      } else {
        this.hasPendingModRequest = false;
      }
    } catch (ex) {
      this.isChatRoomModerator = false;
      this.hasPendingModRequest = false;
    }
  }

  toggleModRequestBox() {
    this.showModRequestBox = !this.showModRequestBox;
    this.modRequestMessage = '';
  }

  async submitModRequest() {
    const me = this.parentRef?.user?.id ?? 0;
    const text = (this.modRequestText || '').trim();
    if (!me || !this.chatId) return;
    if (!text) {
      this.modRequestMessage = 'Please write a short note about why you want to moderate.';
      this.modRequestMessageIsError = true;
      return;
    }
    this.isSubmittingModRequest = true;
    try {
      const { ModeratorService } = await import('../../services/moderator.service');
      const moderatorService = new (ModeratorService as any)();
      const sessionToken = await this.parentRef?.getSessionToken() ?? '';
      const res = await moderatorService.requestModerator(this.chatId, me, text, sessionToken);
      if (res.ok) {
        this.hasPendingModRequest = true;
        this.showModRequestBox = false;
        this.modRequestText = '';
        this.modRequestMessage = res.message;
        this.modRequestMessageIsError = false;
      } else {
        this.modRequestMessage = res.message;
        this.modRequestMessageIsError = true;
      }
    } catch (ex) {
      this.modRequestMessage = 'Failed to submit the request. Please try again.';
      this.modRequestMessageIsError = true;
    }
    this.isSubmittingModRequest = false;
  }

  /** Applies the chat's saved theme to this board by setting scoped CSS vars on
   *  the component's host element (same theme the chat window uses). */
  async applyBoardTheme(ut: any | null) {
    const host = this.elementRef?.nativeElement as HTMLElement | null;
    if (!host) return;
    const resetVars = () => {
      const keys = [
        '--main-background-image-url', '--main-bg-color', '--main-background-color',
        '--component-background-color', '--secondary-component-background-color',
        '--main-font-color', '--secondary-font-color', '--third-font-color',
        '--main-highlight-color', '--main-highlight-color-quarter-opacity',
        '--main-link-color', '--main-font-family', '--main-font-size', '--main-border-color'
      ];
      for (const k of keys) host.style.removeProperty(k);
      host.style.backgroundImage = 'none';
    };
    if (!ut) { resetVars(); return; }
    resetVars();

    let directLink: string | null = null;
    try {
      const bg = ut.backgroundImage;
      if (bg?.id) {
        const fe = await this.fileService.getFileEntryById(bg.id, this.parentRef?.user?.id, this.parentRef?.fileCache);
        if (fe?.fileName) {
          const dir = this.parentRef?.getDirectoryName(fe);
          const parts = ['assets', 'Uploads', dir && dir !== '.' ? dir : undefined, fe.fileName].filter(Boolean);
          directLink = `https://bughosted.com/${parts.map(s => encodeURIComponent(s as string)).join('/')}`;
        }
      }
    } catch (e) { /* non-fatal */ }
    if (directLink) {
      host.style.setProperty('--main-background-image-url', `url("${directLink}")`);
      host.style.backgroundImage = `url("${directLink}")`;
    } else {
      host.style.setProperty('--main-background-image-url', 'none');
    }

    const apply = (v: string | null | undefined, prop: string) => { if (v) host.style.setProperty(prop, v); };
    apply(ut.backgroundColor, '--main-bg-color');
    apply(ut.backgroundColor, '--main-background-color');
    apply(ut.componentBackgroundColor, '--component-background-color');
    apply(ut.secondaryComponentBackgroundColor, '--secondary-component-background-color');
    apply(ut.fontColor, '--main-font-color');
    apply(ut.secondaryFontColor, '--secondary-font-color');
    apply(ut.thirdFontColor, '--third-font-color');
    apply(ut.mainHighlightColor, '--main-highlight-color');
    apply(ut.mainHighlightColor, '--main-border-color');
    apply(ut.mainHighlightColorQuarterOpacity, '--main-highlight-color-quarter-opacity');
    apply(ut.linkColor, '--main-link-color');
    apply(ut.fontFamily, '--main-font-family');
    if (ut.fontSize) host.style.setProperty('--main-font-size', typeof ut.fontSize === 'number' ? `${ut.fontSize}px` : ut.fontSize);
    // Derive an rgb() triplet so elements using --main-highlight-color-rgb match.
    if (ut.mainHighlightColor) {
      const rgb = this.hexToRgb(ut.mainHighlightColor);
      if (rgb) host.style.setProperty('--main-highlight-color-rgb', rgb);
    }
  }

  private hexToRgb(value: string): string | null {
    let hex = value.trim().replace(/^#/, '');
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    if (!/^[0-9a-fA-F]{6}$/.test(hex)) return null;
    const n = parseInt(hex, 16);
    return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  }

  /** Loads the chat's saved theme (chat_themes) and applies it to this board. */
  async loadBoardTheme() {
    if (!this.chatId || this.isLoadingBoardTheme) return;
    this.isLoadingBoardTheme = true;
    try {
      const res = await this.chatService.getChatTheme(this.chatId);
      if (res?.userTheme) {
        this.currentBoardThemeId = res.userTheme.id;
        await this.applyBoardTheme(res.userTheme);
      } else {
        this.currentBoardThemeId = null;
        await this.applyBoardTheme(null);
      }
    } catch (ex) {
      console.warn('Failed to load board theme', ex);
    } finally {
      this.isLoadingBoardTheme = false;
    }
  }

  /** Loads the theme catalogue for the picker in the edit popup. */
  async loadBoardThemeOptions() {
    try {
      const res = await this.userService.getAllThemes();
      if (res) this.boardThemes = res;
    } catch (ex) {
      console.warn('Failed to load board theme options', ex);
    }
  }

  openGroupInfoEditor() {
    this.editGroupName = this.chatRoomName || '';
    this.editGroupDescription = this.chatRoomDescription || '';
    this.editGroupIcon = this.chatRoomIcon || '';
    this.editGroupThemeId = this.currentBoardThemeId;
    this.isGroupInfoEditOpen = true;
  }

  async saveGroupInfo() {
    if (!this.chatId || this.isSavingGroupInfo) return;
    const me = this.parentRef?.user?.id ?? 0;
    if (!me) return;
    this.isSavingGroupInfo = true;
    try {
      const sessionToken = await this.parentRef?.getSessionToken() ?? '';
      const ok = await this.chatService.updateChatRoomInfo(this.chatId, this.editGroupName, this.editGroupDescription, this.editGroupIcon, me, sessionToken);
      if (ok) {
        if (this.editGroupName.trim()) this.chatRoomName = this.editGroupName.trim();
        this.chatRoomDescription = this.editGroupDescription.trim();
        this.chatRoomIcon = this.editGroupIcon.trim();
        // Save the board theme selection (shared per-chat theme in chat_themes).
        const themeId = this.editGroupThemeId;
        const themeRes = await this.chatService.setChatTheme(this.chatId, '', themeId);
        if (themeRes !== null) {
          this.currentBoardThemeId = themeId;
          const ut = themeId ? (this.boardThemes.find(t => t.id === themeId) ?? null) : null;
          await this.applyBoardTheme(ut);
        }
        this.isGroupInfoEditOpen = false;
        this.parentRef?.showNotification('Room info updated.');
      } else {
        this.parentRef?.showNotification('Failed to update room info.');
      }
    } catch (ex) {
      this.parentRef?.showNotification('Failed to update room info.');
    } finally {
      this.isSavingGroupInfo = false;
    }
  }

  onEditGroupNameInput(value: string) { this.editGroupName = value; }
  onEditGroupDescriptionInput(value: string) { this.editGroupDescription = value; }
  onEditGroupIconInput(value: string) { this.editGroupIcon = value; }
  onEditGroupThemeChange(value: string) { this.editGroupThemeId = value ? +value : null; }

  openGroupChat() {
    if (!this.chatId) return;
    const parent = this.parent ?? this.parentRef;
    parent?.createComponent('Chat', { chatId: this.chatId });
  }

  toggleGroupMembersPanel() {
    this.isGroupMembersPanelOpen = !this.isGroupMembersPanelOpen;
  }

  async addChatMembers(users?: User[]) {
    if (!this.chatId || !users || users.length === 0) return;
    if (!this.chatService) {
      await this.loadGroupInfo();
    }
    if (!this.chatService) return;
    const me = this.parentRef?.user?.id ?? 0;
    const shareHistory = this.shareChatHistoryForNewMembers;
    const ok = await this.chatService.addChatMembers(this.chatId, me, users.map(u => u.id).filter((id): id is number => !!id), shareHistory);
    if (ok) {
      this.groupChatUsers = [...this.groupChatUsers, ...users.filter(u => !this.groupChatUsers.some(z => z.id === u.id))];
      this.isGroupMembersPanelOpen = false;
      this.parentRef?.showNotification(shareHistory
        ? 'Members added to the group chat.'
        : 'Members added. They only see messages sent from now on.');
    } else {
      this.parentRef?.showNotification('Failed to add members.');
    }
  }

  /**
   * Loads and displays a single deep-linked story (decrypts it, scrolls to the
   * post and its comment, updates the page title). Used on first load and when
   * a notification deep-links into the feed while Social is already open.
   */
  private async loadDeepLinkedStory(storyId?: number, commentId?: number): Promise<void> {
    // A comment-only deep link (e.g. a reply-to-reply notification that only
    // carries a commentId) has no story id — resolve the parent post first.
    if (!storyId && commentId) {
      try {
        const parent = await this.commentService.getParentByCommentId(commentId);
        if (parent?.storyId) {
          storyId = parent.storyId;
        } else if (parent?.fileId) {
          this.parentRef?.createComponent('Files', { 'fileId': parent.fileId, 'commentId': commentId });
          return;
        } else if (parent?.recipeId) {
          this.parentRef?.createComponent('Recipe', { 'recipeId': parent.recipeId, 'commentId': commentId });
          return;
        }
      } catch (ex) {
        console.warn('Error resolving parent story for comment deep link', ex);
      }
    }
    if (!storyId) return;
    // Clear any previous "follow to view" card left by an earlier deep link.
    this.deepLinkDenied = null;
    try {
      const single = await this.socialService.getStoryById(storyId, this.parentRef?.user?.id);
      if (single) {
        if (isStoryAccessDenied(single)) {
          // Visibility-restricted post (e.g. 'following' shared with a
          // non-follower): show the follow prompt instead of a 404/empty feed.
          this.deepLinkDenied = single;
          return;
        }
        // Decrypt story text client-side to match normal flow
        try {
          if (!single.storyTextDecrypted) {
          single.storyText = this.encryptionService.decryptContent(single.storyText ?? '', String(single.user?.id ?? 0));
          single.storyTextDecrypted = true;
        }
        } catch (ex) {
          console.error('Failed to decrypt deep-linked story text', ex);
        }
        // Wrap into storyResponse so the templates and downstream logic work
        this.storyResponse = {
          stories: [single],
          totalCount: 1,
          pageCount: 1,
          currentPage: 1
        } as StoryResponse;

        // If the current user has blocked the author, show placeholder locally
        try {
          const currentUserId = this.parentRef?.user?.id ?? this.parent?.user?.id;
          if (currentUserId && single.user && single.user.id) {
            const blockedRes: any = await this.userService.isUserBlocked(currentUserId, single.user.id);
            const isBlocked = (blockedRes && (blockedRes.isBlocked === true || blockedRes.IsBlocked === true || blockedRes.IsBlocked === 1 || blockedRes.isBlocked === 1));
            if (isBlocked) {
              const blockedName = single.user.username ?? (`User ${single.user.id}`);
              const placeholder = `You have blocked ${blockedName}. Unblock to view this post.`;
              try { single.storyText = placeholder; } catch { }
              try { single.storyFiles = []; } catch { }
              try { single.metadata = []; } catch { }
              try { single.storyComments = []; } catch { }
            }
          }
        } catch (ex) {
          console.warn('Failed checking blocked status for story author', ex);
        }

        this.scrollToStory(single.id);
        this.scrollToInputtedCommentId(commentId);
        this.changePageTitleAndDescription(single);
        // we're done with deep-linked story handling
      } else {
        // fallback to normal getStories if single story not found
        await this.getStories();
      }
    } catch (ex) {
      console.warn('Error fetching deep-linked story by id, falling back to getStories', ex);
      await this.getStories();
    }
  }

  ngOnDestroy() {
    if (this.storyUpdateInterval) {
      clearInterval(this.storyUpdateInterval); // Clean up interval on component destroy
    }
    if (this.viewerHeartbeat) {
      clearInterval(this.viewerHeartbeat);
      this.viewerHeartbeat = undefined;
    }
  }

  // ── Unsaved-draft guard ──
  // Blocks closing the component (✕) or navigating away while any app-text-input
  // on this page still has content, showing a discard-confirmation popup first.
  discardConfirmOpen = false;
  private discardConfirmAction: (() => void) | null = null;

  // Contract used by app.component before it tears components down on navigation.
  hasUnsavedInput(): boolean {
    return this.anyTextInputNonEmpty();
  }

  requestDiscardConfirm(onConfirmed: () => void) {
    this.discardConfirmAction = onConfirmed;
    this.discardConfirmOpen = true;
    this.focusFirstTextInput();
  }

  override remove_me(componentTitle: string) {
    if (this.anyTextInputNonEmpty()) {
      this.discardConfirmAction = () => super.remove_me(componentTitle);
      this.discardConfirmOpen = true;
      this.focusFirstTextInput();
      return;
    }
    super.remove_me(componentTitle);
  }

  confirmDiscard() {
    const action = this.discardConfirmAction;
    this.discardConfirmAction = null;
    this.discardConfirmOpen = false;
    this.clearAllTextInputs();
    action?.();
  }

  cancelDiscard() {
    this.discardConfirmAction = null;
    this.discardConfirmOpen = false;
    this.focusFirstTextInput();
  }

  private getVisibleTextInputFields(): HTMLInputElement[] {
    const root = this.elementRef?.nativeElement as HTMLElement | undefined;
    if (!root) return [];
    return Array.from(root.querySelectorAll<HTMLInputElement>('app-text-input input, app-text-input textarea'))
      .filter(el => el.getClientRects().length > 0);
  }

  private anyTextInputNonEmpty(): boolean {
    return this.getVisibleTextInputFields().some(el => !!el.value?.trim());
  }

  private focusFirstTextInput() {
    const first = this.getVisibleTextInputFields()[0];
    first?.focus();
  }

  private clearAllTextInputs() {
    this.getVisibleTextInputFields().forEach(el => { el.value = ''; });
  }

  async ngAfterViewInit() {
    if (this.user) {
      this.userProfileId = this.user.id;
      this.componentMain.nativeElement.style.paddingTop = "0px";
      this.componentMain.nativeElement.classList.add("mobileMaxHeight");
      if (document.getElementsByClassName('storyInputDiv')[0]) {
        (document.getElementsByClassName('storyInputDiv')[0] as HTMLDivElement).style.marginTop = "0px";
      }
    }
    if (this.showOnlyPost) {
      this.componentMain.nativeElement.style.paddingTop = "0px";
      this.componentMain.nativeElement.classList.add("mobileMaxHeight");
    }
  }

  /**
   * Re-activation hook: clicking Social in the nav while the feed is already
   * open resets every filter and re-runs the search with none (a clean slate).
   * A notification deep-link (story/comment) instead loads that single post in
   * place so the clicked notification actually shows its target.
   */
  async onReopen(inputs?: { [key: string]: any; }) {
    if (inputs && (inputs['storyId'] || inputs['commentId'])) {
      this.storyId = inputs['storyId'];
      this.commentId = inputs['commentId'];
      this.startLoading();
      await this.loadDeepLinkedStory(this.storyId, this.commentId);
      this.stopLoading();
      return;
    }
    if (this.search?.nativeElement) this.search.nativeElement.value = '';
    this.userSearch = '';
    this.attachedTopics = [];
    this.attachedSearchTopics = [];
    this.showPostsFromFilter = 'all';
    this.filter.hidden = this.showHiddenFiles ? 'yes' : 'no';
    if (this.searchIdInput?.nativeElement) this.searchIdInput.nativeElement.value = '';
    this.storyId = undefined;
    this.wasFromSearchId = false;
    this.currentPage = 1;
    this.cd.detectChanges();
    // A ?topic= deep link while Social is already open filters the feed
    // instead of clearing it (same as a fresh load).
    if (inputs && inputs['topic']) {
      this.applyTopicDeepLink(inputs['topic']);
      return;
    }
    this.searchStories();
    void this.loadSocialSidebar();
  }

  async searchStories(searchTopics?: Array<Topic>, debounced?: boolean) {
    let search = this.userSearch;

    let topics = '';
    if (searchTopics && searchTopics.length > 0) {
      topics = topics.trim() != '' ? topics + ',' : topics;
      searchTopics.forEach(x => { topics += topics.trim() != '' ? ',' + x.id : x.id })
    }
    this.currentPage = 1;
    await this.getStories(this.currentPage, 10, search, topics);
    if (!!!debounced) {
      this.closeMenuPanel();
      this.closeSearchSocialsPanel();
    }
  }

  async getStories(page: number = 1, pageSize: number = 10, keywords?: string, topics?: string, append?: boolean, showHiddenStories = false) {
    this.startLoading();
    this.canLoad = false;
    const search = keywords ?? this.search?.nativeElement.value;
    const userId = this.user?.id;
    let storyId = this.getSearchStoryId();
    this.parentRef?.updateLastSeen();
    const res = await this.socialService.getStories(
      this.parentRef?.user?.id,
      search,
      topics,
      userId,
      storyId,
      page,
      pageSize,
      showHiddenStories,
      // Group boards always show the full public feed for the chat, never the user's personal feed filter.
      this.chatId ? 'all' : this.showPostsFromFilter,
      false, // details=false: list returns lightweight stubs; each app-social-post fetches its own details
      this.chatId
    );

    if (res && res.stories && res.stories.length > 0) {
      if (append && this.storyResponse?.stories) {
        this.storyResponse.stories = this.storyResponse.stories.concat(
          res.stories.filter(
            (story) =>
              !this.storyResponse?.stories?.some(
                (existingStory) => existingStory.id === story.id
              )
          )
        );
        this.cd.detectChanges();
      } else {
        this.storyResponse = res;
        this.cd.detectChanges();
      }
      this.totalPages = this.storyResponse?.pageCount ?? 0;
      this.totalPagesArray = Array.from({ length: this.totalPages }, (_, index) => index + 1);
    } else if (!append) {
      // Search/filter returned no results — clear the feed so empty state renders
      this.storyResponse = res ?? { stories: [], totalCount: 0, pageCount: 0, currentPage: 1 } as StoryResponse;
      this.totalPages = 0;
      this.totalPagesArray = [];
      this.cd.detectChanges();
    }
    setTimeout(() => {
      this.canLoad = true;
    }, 1000);
    this.stopLoading();
  }

  private getSearchStoryId() {
    let storyId = undefined;
    this.wasFromSearchId = false;
    if (this.searchIdInput?.nativeElement.value) {
      storyId = parseInt(this.searchIdInput.nativeElement.value);
    } else if (this.storyId) {
      storyId = this.storyId;
      this.wasFromSearchId = true;
    }
    this.storyId = undefined;
    return storyId;
  }

  removeAttachment(fileId: number) {
    this.attachedFiles = this.attachedFiles.filter(x => x.id != fileId);
  }

  async pageChanged(selectorId?: number) {
    let pageSelect = this.pageSelect?.nativeElement;
    if (!pageSelect || selectorId == 2) {
      pageSelect = this.pageSelect2.nativeElement;
    }
    this.currentPage = parseInt(pageSelect.value);
    await this.getStories(this.currentPage).then(res => {
      this.scrollToStory();
    });
    if (this.parentRef) {
      this.parentRef.closeOverlay();
    }
  }
  scrollToStory(storyId?: number): void {
    if (!this.canScroll) return;
    setTimeout(() => {
      if (storyId) {
        const storyContainer = document.getElementById(`storyDiv${storyId}`) as HTMLElement;
        if (storyContainer) {
          storyContainer.scrollIntoView();
          this.flashNotificationTarget(storyContainer);
        }
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }, 20);
  }

  onTopicAdded(topics?: Array<Topic>) {
    if (topics) {
      this.currentPage = 1;
      this.attachedTopics = topics;
      // Keep the menu's moderator list in sync with the newly picked topic(s)
      // while it's open — the board's chat-room moderators ride along with
      // every topic selection.
      if (this.isMenuPanelOpen) this.loadTopicModerators();
      this.searchStories(topics);
      void this.loadSocialSidebar();
      this.scrollToStory();
      this.closeMenuPanel();
      this.closePostOptionsPanel();
    }
  }
  removeTopic(topic: Topic) {
    this.attachedTopics = this.attachedTopics.filter(x => x.id != topic.id);
    if (this.isMenuPanelOpen) this.loadTopicModerators();
    this.searchStories(this.attachedTopics);
    void this.loadSocialSidebar();
    this.scrollToStory();
  }
  topicClicked(topics?: Topic[]) {
    this.attachedTopics = topics ?? [];
    this.currentPage = 1;
    this.onTopicAdded(this.attachedTopics);
    this.scrollToStory();
  }
  onPostDeleted(story: Story) {
    if (!this.storyResponse?.stories) return;
    this.storyResponse.stories = this.storyResponse.stories.filter(x => x.id != story.id);
    this.refreshDOM();
    void this.loadSocialSidebar();
  }
  onPostTopicClicked(topics: Topic[]) {
    this.topicClicked(topics);
  }
  onPostTopicIgnored() {
    this.getStories();
    void this.loadSocialSidebar();
  }
  onPostHidden() {
    this.getStories();
    void this.loadSocialSidebar();
  }
  topTopicClicked(topicName: string, topicId: number) {
    this.attachedTopics.push(new Topic(topicId, topicName));
    this.onTopicAdded(this.attachedTopics);
    this.scrollToStory();
  }

  /** Resolve a ?topic= deep link (comma-separated names) into real Topic ids
   *  and pre-filter the feed. Unknown names are silently dropped; if none
   *  resolve, falls back to the unfiltered feed. */
  private async applyTopicDeepLink(topicParam: string) {
    const names = topicParam.split(',').map(t => t.trim()).filter(Boolean);
    if (names.length === 0) return;
    const resolved: Topic[] = [];
    for (const name of names) {
      try {
        const matches = await this.topicService.getTopics(name, this.parentRef?.user);
        const list = Array.isArray(matches) ? matches : [];
        const exact = list.find(t => t.topicText?.toLowerCase() === name.toLowerCase())
          ?? list.find(t => t.topicText?.toLowerCase().includes(name.toLowerCase()));
        if (exact && !resolved.some(t => t.id === exact.id)) {
          resolved.push(exact);
        }
      } catch (ex) {
        console.warn('Failed resolving deep-linked topic', name, ex);
      }
    }
    if (resolved.length > 0) {
      this.currentPage = 1;
      this.attachedTopics = resolved;
      if (this.isMenuPanelOpen) this.loadTopicModerators();
      await this.searchStories(resolved);
      void this.loadSocialSidebar();
    } else {
      await this.getStories();
    }
  }

  /** Share link for the current feed view. A public-chat board is identified
   *  by its chat id (?chatId=), while a topic-filtered feed uses ?topic=.
   *  Boards must link by id — a topic name isn't a stable/unique ref for them. */
  getSocialShareLink(): string {
    if (this.chatId) {
      return `Social?chatId=${this.chatId}`;
    }
    if (this.attachedTopics && this.attachedTopics.length > 0) {
      const names = this.attachedTopics.map(t => encodeURIComponent(t.topicText)).join(',');
      return `Social?topic=${names}`;
    }
    return 'Social';
  }

  uploadInitiate() {

  }
  uploadNotification(notification: string) {

  }
  selectFile(files: FileEntry[]) {
    if (files) {
      this.attachedFiles = files.flatMap(fileArray => fileArray);
    }
  }

  showSearchSocialsPanel() {
    this.isSearchSocialsPanelOpen = true;
    if (this.parentRef) {
      this.parentRef.showOverlay();
    }

    this.fileService.getTrending('social', 5).then(res => {
      this.trendingSearches = Array.isArray(res) ? res.map((r: any) => r.query) : [];
    }).catch(() => { this.trendingSearches = []; });

    try {
      this.cd.detectChanges();
    } catch { }
    setTimeout(() => { try { this.search?.nativeElement?.focus(); } catch { } }, 50);
  }
  closeSearchSocialsPanel() {
    this.isSearchSocialsPanelOpen = false;
    if (this.parentRef) {
      this.parentRef.closeOverlay();
    }
  }

  showMenuPanel() {
    if (this.isMenuPanelOpen) {
      this.closeMenuPanel();
      return;
    }
    this.isMenuPanelOpen = true;
    const parent = this.parent ?? this.parentRef;
    parent?.showOverlay();
    this.loadTopicModerators();
  }
  get currentModeratorTopic(): Topic | null {
    return this.attachedTopics && this.attachedTopics.length > 0
      ? this.attachedTopics[this.attachedTopics.length - 1]
      : null;
  }

  async loadTopicModerators() {
    const me = this.parentRef?.user?.id ?? this.user?.id ?? 0;
    if (!me) return;
    const topic = this.currentModeratorTopic;
    this.topicModeratorsLoading = true;
    try {
      const { ModeratorService } = await import('../../services/moderator.service');
      const moderatorService = new (ModeratorService as any)();
      const sessionToken = await this.parentRef?.getSessionToken() ?? '';
      this.topicModerators = await moderatorService.getModeratorsFor(me, topic?.id ?? 0, sessionToken, this.chatId);

      const roles = await moderatorService.getMyRoles(me, sessionToken);
      this.isTopicModerator = roles.some((r: any) =>
        (r.targetType === 'topic' && r.role === 'topic_moderator' && topic && r.targetId === topic.id) ||
        (r.targetType === 'global' && (r.role === 'admin' || r.role === 'moderator')) || me === 1
      );
      this.hasPendingTopicModRequest = false;
      if (!this.isTopicModerator && topic) {
        const pending = await moderatorService.getMyModeratorRequest(0, me, sessionToken, topic.id);
        this.hasPendingTopicModRequest = !!pending;
      }
    } catch (ex) {
      this.topicModerators = [];
      this.isTopicModerator = false;
      this.hasPendingTopicModRequest = false;
    } finally {
      this.topicModeratorsLoading = false;
    }
  }

  /** Badge label for a moderator in the menu list: scope + role, so chat-room
   *  moderators read differently from general ones. */
  getModRoleBadgeLabel(mod: any): string {
    if (!mod) return 'Moderator';
    if (mod.targetType === 'chat') return '🗨️ Chat Moderator';
    if (mod.targetType === 'topic') return '📌 Topic Moderator';
    if (mod.userId === 1 || mod.username === 'Owner') return '👑 Owner';
    return '🌐 General';
  }
  modBadgeClass(mod: any): string {
    if (!mod) return 'modRoleBadge-general';
    if (mod.targetType === 'chat') return 'modRoleBadge-chat';
    if (mod.targetType === 'topic') return 'modRoleBadge-topic';
    return 'modRoleBadge-general';
  }

  toggleTopicModRequestBox() {
    this.showTopicModRequestBox = !this.showTopicModRequestBox;
    this.topicModRequestMessage = '';
  }

  async submitTopicModRequest() {
    const me = this.parentRef?.user?.id ?? this.user?.id ?? 0;
    const topic = this.currentModeratorTopic;
    const text = (this.topicModRequestText || '').trim();
    if (!me || !topic) {
      this.topicModRequestMessage = 'Pick a topic to filter by first, then request to moderate it.';
      this.topicModRequestMessageIsError = true;
      return;
    }
    if (!text) {
      this.topicModRequestMessage = 'Please write a short note about why you want to moderate this topic.';
      this.topicModRequestMessageIsError = true;
      return;
    }
    this.isSubmittingTopicModRequest = true;
    try {
      const { ModeratorService } = await import('../../services/moderator.service');
      const moderatorService = new (ModeratorService as any)();
      const sessionToken = await this.parentRef?.getSessionToken() ?? '';
      const res = await moderatorService.requestModerator(0, me, text, sessionToken, topic.id);
      if (res.ok) {
        this.hasPendingTopicModRequest = true;
        this.showTopicModRequestBox = false;
        this.topicModRequestText = '';
        this.topicModRequestMessage = res.message;
        this.topicModRequestMessageIsError = false;
      } else {
        this.topicModRequestMessage = res.message;
        this.topicModRequestMessageIsError = true;
      }
    } finally {
      this.isSubmittingTopicModRequest = false;
    }
  }

  closeMenuPanel() {
    this.isMenuPanelOpen = false;
    const parent = this.parent ?? this.parentRef;
    parent?.closeOverlay();
  }
  showPostOptionsPanel() {
    if (this.isPostOptionsPanelOpen) {
      this.closePostOptionsPanel();
      const parent = this.parent ?? this.parentRef;
      parent?.closeOverlay();
      return;
    }
    this.isPostOptionsPanelOpen = true;

    const parent = this.parent ?? this.parentRef;
    parent?.showOverlay();
  }
  closePostOptionsPanel() {
    this.isPostOptionsPanelOpen = false;
    const parent = this.parent ?? this.parentRef;
    parent?.closeOverlay();
  }

  async loadMorePosts() {
    if (this.isLoading || !this.canLoad) return;
    this.canLoad = false;
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(async () => {
      this.currentPage++;
      this.getStories(this.currentPage + 1, 10, undefined, undefined, true)
    }, 500);
  }

  debouncedSearch() {
    this.userSearch = this.search.nativeElement.value;
    clearTimeout(this.searchTimeout);
    this.searchTimeout = setTimeout(() => {
      this.searchStories(this.attachedTopics, true);
      try {
        const user = this.parent?.user ?? this.parentRef?.user;
        this.fileService.recordSearch(this.userSearch, 'social', user?.id);
      } catch { }
    }, 1000);
  }

  clearSearchInput() {
    this.search.nativeElement.value = '';
    this.userSearch = '';
    // use the debounced search behavior to match clicking the search button
    this.debouncedSearch();
  }

  clearSearchIdInput() {
    if (this.searchIdInput && this.searchIdInput.nativeElement) {
      this.searchIdInput.nativeElement.value = '';
    }
    this.storyId = undefined;
    this.debouncedSearch();
  }
  setFilterHidden(event: Event): void {
    const target = event.target as HTMLSelectElement;
    this.filter.hidden = target.value;
    const showHidden = this.filter.hidden == "yes";

    this.getStories(undefined, undefined, undefined, undefined, undefined, showHidden);
    void this.loadSocialSidebar();
  }
  async updateNSFW(event: Event) {
    const parent = this.parent ?? this.parentRef;
    const user = parent?.user;
    if (!user || !user.id) return alert("You must be logged in to view NSFW content.");
    const isChecked = (event.target as HTMLInputElement).checked;
    this.isDisplayingNSFW = isChecked;
    this.userService.updateUserSettings(user.id, [
      { settingName: 'nsfw_enabled', value: isChecked }
    ]).then(res => {
      if (res) {
        parent.showNotification(res);
        this.searchStories();
      }
    });
  }
  onNSFWChange(event: Event) {
    const selectElement = event.target as HTMLSelectElement;
    const selectedValue = selectElement.value;
    this.isDisplayingNSFW = (selectedValue === 'yes');
    const parent = this.parent ?? this.parentRef;
    const user = parent?.user;
    if (!user || !user.id) return alert("You must be logged in to view NSFW content.");

    this.userService.updateUserSettings(user.id, [
      { settingName: 'nsfw_enabled', value: this.isDisplayingNSFW }
    ]).then(res => {
      if (res) {
        parent.showNotification(res);
        this.searchStories();
      }
    });
  }


  showPostsFrom(filter: ShowPostsFrom) {
    this.showPostsFromFilter = filter;
    this.userService.updateUserSettings(this.parentRef?.user?.id ?? 0, [{ settingName: 'show_posts_from', value: this.showPostsFromFilter }]).then(res => {
      if (res) {
        this.parentRef?.showNotification(res);
      }
    });
    this.getStories();
  }
  setCompactness(event: Event) {
    this.compactness = (event.target as HTMLSelectElement).value as Compactness;
    this.userService.updateCompactness(this.parentRef?.user?.id ?? 0, this.compactness).then(res => {
      if (res) {
        this.parentRef?.showNotification(res.message);
        this.getStories();
      }
    });
  }
  contentPosted(event: { results: any, originalContent: string }) {
    this.getStories();
    void this.loadSocialSidebar();
  }

  /** Loads the right-hand Social sidebar: personal activity stats and the
   *  most-engaged public threads in the active topic (or all topics). The
   *  sidebar is intentionally skipped while this component is embedded in a
   *  user's profile (the `user` input). */
  async loadSocialSidebar() {
    if (this.user || !this.showRightSideBar) {
      // Invalidate any in-flight request when the sidebar is disabled. This
      // avoids fetching level, karma, thread and moderator data at all.
      this.socialSidebarRequestId += 1;
      this.socialSidebarLoading = false;
      this.socialSidebarUnavailable = false;
      return;
    }

    const requestId = ++this.socialSidebarRequestId;
    const userId = this.parentRef?.user?.id ?? 0;
    const topicId = this.currentModeratorTopic?.id;
    // The topic just changed (or the sidebar was asked again): say so, so the
    // readers' list follows the topic this page is showing.
    void this.recordSocialViewing();
    this.socialSidebarLoading = true;
    this.socialSidebarUnavailable = false;

    try {
      const sessionToken = userId > 0 ? await this.parentRef?.getSessionToken() ?? '' : '';
      const res = await this.socialService.getSidebar(userId, topicId, this.chatId, sessionToken);
      if (requestId !== this.socialSidebarRequestId) return;
      if (!res) {
        this.socialSidebar = undefined;
        this.socialSidebarUnavailable = true;
        return;
      }
      res.popularThreads = (res.popularThreads ?? []).map(thread => ({
        ...thread,
        excerpt: this.encryptionService.decryptContent(
          thread.excerpt ?? '', String(thread.authorId ?? 0))
      }));
      this.socialSidebar = res;
      this.cd.detectChanges();
    } catch (error) {
      console.warn('Unable to load the social sidebar', error);
      if (requestId === this.socialSidebarRequestId) {
        this.socialSidebar = undefined;
        this.socialSidebarUnavailable = true;
      }
    } finally {
      if (requestId === this.socialSidebarRequestId) {
        this.socialSidebarLoading = false;
      }
    }

    if (userId > 0) {
      void this.loadTopicModerators();
    }
  }

  /** Tells the server which topic this reader has open, and takes the count back. */
  private async recordSocialViewing(): Promise<void> {
    const userId = this.parentRef?.user?.id ?? 0;
    const topicId = this.currentModeratorTopic?.id ?? 0;
    const chatId = this.chatId ?? 0;
    if (!userId) {
      // A visitor is no named reader, but the topic's list still stands.
      this.applyTopicViewing(await this.socialService.getViewers(topicId, chatId));
      return;
    }
    const sessionToken = await this.parentRef?.getSessionToken() ?? '';
    this.applyTopicViewing(
      await this.socialService.recordViewing(userId, topicId, chatId, sessionToken),
    );
  }

  private async refreshTopicViewers(): Promise<void> {
    this.applyTopicViewing(await this.socialService.getViewers(
      this.currentModeratorTopic?.id ?? 0, this.chatId ?? 0,
    ));
  }

  private applyTopicViewing(viewing: SocialViewingResponse | null): void {
    if (!viewing) return;
    this.topicViewerCount = Math.max(0, viewing.count ?? 0);
    this.topicViewers = viewing.users ?? [];
    this.cd.detectChanges();
  }

  /** Opens or closes the list of people reading the same topic. */
  toggleTopicViewers(): void {
    this.topicViewersOpen = !this.topicViewersOpen;
    if (!this.topicViewersOpen) return;
    this.topicViewersLoading = true;
    void this.refreshTopicViewers().finally(() => {
      this.topicViewersLoading = false;
      this.cd.detectChanges();
    });
  }

  popularThreadTitle(thread: SocialSidebarThread): string {
    const text = (thread?.excerpt ?? '').replace(/\s+/g, ' ').trim();
    if (!text) return `Post #${thread?.id ?? ''}`;
    return text.length > 105 ? `${text.slice(0, 105)}…` : text;
  }

  async openPopularThread(thread: SocialSidebarThread) {
    if (!thread?.id) return;
    this.storyId = thread.id;
    this.startLoading();
    await this.loadDeepLinkedStory(thread.id);
    this.stopLoading();
    this.scrollToStory(thread.id);
  }

  private changeComponentMainHeight() {
    if (this.user) {
      const elements = document.getElementsByClassName('componentMain');

      if (elements.length > 0) {
        Array.from(elements).forEach((e) => {
          (e as HTMLElement).style.maxHeight = 'none';
        });
      }
    }
  }

  private changePageTitleAndDescription(tgtStory: Story) {
    const storyText = tgtStory.storyText;
    if (storyText && !this.showOnlyPost) {
      const titleAndDescrip = this.parentRef?.replacePageTitleAndDescription(storyText.trim(), storyText);
      const script = document.createElement('script');
      script.setAttribute('type', 'application/ld+json');
      script.textContent = titleAndDescrip?.title ?? "";
      document.head.appendChild(script);
    }
  }

  private scrollToInputtedCommentId(commentId?: number) {
    if (!this.canScroll) return;
    if (commentId) {
      setTimeout(() => {
        const subCommentElement = document.getElementById("subComment" + commentId);
        if (subCommentElement) {
          subCommentElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
          this.flashNotificationTarget(subCommentElement);
        } else {
          const parentCommentElement = document.getElementById("commentText" + commentId);
          if (parentCommentElement) {
            parentCommentElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
            this.flashNotificationTarget(parentCommentElement);
          }
        }
      }, 1000);
    }
  }

  private flashNotificationTarget(el?: HTMLElement | null) {
    if (!el) return;
    el.classList.remove('notificationFlash');
    void el.offsetWidth;
    el.classList.add('notificationFlash');
    setTimeout(() => el.classList.remove('notificationFlash'), 1700);
  }

  refreshDOM() {
    setTimeout(() => {
      this.cd.detectChanges();
    }, 50);
  }
}