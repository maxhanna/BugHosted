import { Component, ElementRef, EventEmitter, Input, OnDestroy, OnInit, Output, ViewChild, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AppModule } from '../app.module';
import { ChildComponent } from '../child.component';
import { ChatService } from '../../services/chat.service';
import { Message } from '../../services/datacontracts/chat/message';
import { FileEntry } from '../../services/datacontracts/file/file-entry';
import { User } from '../../services/datacontracts/user/user';
import { AppComponent } from '../app.component';
import { NotificationService } from '../../services/notification.service';
import { MediaSelectorComponent } from '../media-selector/media-selector.component';
import { UserService } from '../../services/user.service';
import { UserSettings } from '../../services/datacontracts/user/user-settings';
import { EncryptionService } from '../../services/encryption.service';
import { UserTheme } from '../../services/datacontracts/chat/chat-theme';
import { FileService } from '../../services/file.service';
import { ChatHubService } from '../../services/chat-hub.service';
import { ModeratorService } from '../../services/moderator.service';
import { PollService } from '../../services/poll.service';
import { Subscription } from 'rxjs';

@Component({
  selector: 'app-chat',
  templateUrl: './chat.component.html',
  styleUrl: './chat.component.css',
  standalone: true,
  imports: [AppModule, CommonModule, FormsModule]
})
export class ChatComponent extends ChildComponent implements OnInit, OnDestroy {
  showMiniTag: boolean = true;
  users: Array<User> = [];
  isPanelExpanded: boolean = true;
  currentChatUsers: User[] | undefined = undefined;
  currentChatId?: number;
  chatHistory: Message[] = [];
  selectedUsers: User[] = []
  isEditing: number[] = [];
  showPostInput = false;
  hasManuallyScrolled = false;
  pageNumber = 1;
  pageSize = 10;
  totalPages = 1;
  totalPagesArray: number[] = [];
  isDisplayingChatMembersPanel = false;
  isMenuPanelOpen = false;
  // Public chat features
  isMakingChatPublic = false;
  newChatName = '';
  /** Whether people who join this public chat later may read what was said before. */
  shareChatHistoryOnPublish = true;
  currentChatRoomName = '';
  currentChatIsPublic = false;
  publicChatSearch = '';
  publicChatResults: any[] = [];
  isSearchingPublicChats = false;
  isJoiningPublicChat = false;
  private publicChatSearchTimeout: any;
  showUserList = true;
  preChatTab: 'people' | 'public' = 'people';
  currentChatTheme: string = '';
  currentChatUserThemeId: number | null = null;
  userThemes: UserTheme[] = [];
  private fileEntryCache: Map<number, FileEntry | null> = new Map();
  private _preChatThemeClasses: string[] | null = null;
  private _preChatCssVars: { [key: string]: string | null } | null = null;
  app?: any;
  messaging?: any;
  ghostReadEnabled = false;
  notificationsEnabled?: boolean = undefined;
  private firebaseRegistrationWatched = false;
  firstMessageDetails: { content: string } | null = null;
  quoteMessage = "";
  serverDown = false;
  // Set when the server refuses the chat history: no session (401) or the
  // signed-in user is not a member of this private chat (403).
  accessDenied = false;
  accessDeniedMessage = '';
  failCount = 0;
  // Chat ban (low-level chat room moderation): when banned by the room's
  // moderators the composer is replaced by a notice + appeal option.
  isBannedFromChat = false;
  hasPendingAppeal = false;
  showBanAppealBox = false;
  banAppealText = '';
  isSubmittingAppeal = false;
  banAppealMessage = '';
  banAppealMessageIsError = false;
  // True when the current user holds the chat_moderator role for the open room.
  // Drives the "👮 Moderator" badge in the title bar.
  isChatModerator = false;
  // Moderator request for the open room: non-mods can ask to moderate, and the
  // request lands in the moderator panel for the room's moderators to review.
  showModRequestBox = false;
  modRequestText = '';
  isSubmittingModRequest = false;
  hasPendingModRequest = false;
  modRequestMessage = '';
  modRequestMessageIsError = false;
  private pollingInterval: any;
  private isChangingPage = false;
  private isInitialLoad = false;
  isLoadingPreviousPage = false;
  private inviewDebounceTimeout: any;

  @ViewChild('newMessage') newMessage!: ElementRef<HTMLTextAreaElement>;
  @ViewChild('newMessageTmpInput') newMessageTmpInput!: ElementRef<HTMLInputElement>;
  @ViewChild('chatWindow') chatWindow!: ElementRef;
  @ViewChild('changePageMenuSelect') changePageMenuSelect!: ElementRef<HTMLSelectElement>;
  @ViewChild(MediaSelectorComponent) attachmentSelector!: MediaSelectorComponent;

  @Input() selectedUser?: User;
  @Input() chatId?: number;
  @Input() inputtedParentRef?: AppComponent;
  @Output() closeChatEvent = new EventEmitter<void>();

  private _chatHubSubs: Subscription[] = [];

  constructor(
    private chatService: ChatService,
    private notificationService: NotificationService,
    private userService: UserService,
    private encryptionService: EncryptionService,
    private fileService: FileService,
    private chatHub: ChatHubService,
    private moderatorService: ModeratorService,
    private pollService: PollService) {
    super();
    if (this.inputtedParentRef) {
      this.parentRef = this.inputtedParentRef;
    }
  }

  async ngOnInit() {
    this.startLoading();
    const isMine = (senderId: number) => {
      const me = this.parentRef?.user?.id ?? this.inputtedParentRef?.user?.id ?? 0;
      return senderId !== 0 && senderId === me;
    };
    this._chatHubSubs.push(
      this.chatHub.messagePosted$.subscribe(e => { if (e.chatId === this.currentChatId && !isMine(e.senderId)) this.refreshAfterPush(); })
    );
    this._chatHubSubs.push(
      this.chatHub.messagePosted$.subscribe(e => { if (e.chatId === this.currentChatId) { this.checkChatBanStatus(true); this.checkChatModeratorStatus(true); } })
    );
    this._chatHubSubs.push(
      this.chatHub.messageEdited$.subscribe(e => { if (e.chatId === this.currentChatId && !isMine(e.senderId)) this.refreshAfterPush(); })
    );

    if (this.selectedUser) {
      await this.openChat([this.selectedUser]);
    } else if (this.chatId) {
      const app = this.inputtedParentRef ?? this.parentRef;
      if (!app?.user?.id) {
        this.handleChatAccessDenied('401');
      } else {
        try {
          const res = await this.chatService.getChatUsersByChatId(this.chatId);
          if (Array.isArray(res)) {
            this.selectedUsers = res;
            await this.openChat(this.selectedUsers);
          } else {
            this.handleChatAccessDenied();
          }
        } catch (err) {
          console.error('Error fetching chat users by chatId:', err);
        }
      }
    }

    if (this.parentRef?.user) {
      try {
        const res = await this.userService.getUserSettings(this.parentRef.user.id ?? 0) as UserSettings | null;
        if (res) {
          this.notificationsEnabled = res.notificationsEnabled;
          if (this.notificationsEnabled == undefined || this.notificationsEnabled) {
            await this.requestNotificationPermission();
          }
        }
      } catch (err) {
        console.error('Error fetching user settings:', err);
      }
    }

    this.userService.getAllThemes().then(themeRes => {
      if (themeRes) {
        this.userThemes = themeRes;
      }
    }).catch(err => {
      console.error('Error fetching all themes:', err);
    });

    this.stopLoading();
  }

  ngOnDestroy() {
    this.currentChatUsers = undefined;
    clearInterval(this.pollingInterval);
    clearInterval(this.inviewDebounceTimeout);
    if (this.pushRefreshTimer) clearTimeout(this.pushRefreshTimer);
    if (this._reconcileTimer) clearTimeout(this._reconcileTimer);
    if (this.currentChatId) this.chatHub.leaveChat(this.currentChatId);
    this.chatHub.disconnect();
    this._chatHubSubs.forEach(s => s.unsubscribe());
  }

  async applyUserTheme(ut: UserTheme | null) {
    const container = document.querySelector('.chatArea') as HTMLElement | null;
    if (!container) return;

    if (!ut) {
      container.style.removeProperty('--main-background-image-url');
      container.style.removeProperty('--main-bg-color');
      container.style.removeProperty('--component-background-color');
      container.style.removeProperty('--secondary-component-background-color');
      container.style.removeProperty('--main-font-color');
      container.style.removeProperty('--secondary-font-color');
      container.style.removeProperty('--third-font-color');
      container.style.removeProperty('--main-highlight-color');
      container.style.removeProperty('--main-highlight-color-quarter-opacity');
      container.style.removeProperty('--main-link-color');
      container.style.removeProperty('--main-font-family');
      container.style.removeProperty('--main-font-size');
      container.style.backgroundImage = 'none';
      return;
    }

    const bgImage = ut.backgroundImage;
    let directLink: string | null = null;

    try {
      let tmpBackImage: FileEntry | undefined | null = undefined;
      if (bgImage?.id) {
        const cached = this.fileEntryCache.get(bgImage.id);
        if (cached === undefined) {
          try {
            tmpBackImage = await this.fileService.getFileEntryById(bgImage.id, this.parentRef?.user?.id, this.parentRef?.fileCache);
            this.fileEntryCache.set(bgImage.id, tmpBackImage ?? null);
          } catch (e) {
            this.fileEntryCache.set(bgImage.id, null);
            tmpBackImage = undefined;
            console.warn('Failed to fetch file entry for theme background:', e);
          }
        } else {
          tmpBackImage = cached ?? undefined;
        }
      }

      if (tmpBackImage && tmpBackImage.fileName) {
        const base = 'https://bughosted.com';
        const uploadsRoot = 'assets/Uploads';
        const dir = this.parentRef?.getDirectoryName(tmpBackImage);
        const path = this.joinUrl(uploadsRoot, dir && dir !== '.' ? dir : undefined, tmpBackImage.fileName);
        directLink = `${base}/${this.encodePath(path)}`;
      }
    } catch (e) {
      console.warn('Failed to resolve background image:', e);
    }

    if (directLink) {
      const cssUrl = `url("${directLink}")`;
      requestAnimationFrame(() => {
        container.style.setProperty('--main-background-image-url', cssUrl);
        container.style.backgroundImage = cssUrl;
      });

      (async () => {
        try {
          const ok = await new Promise<boolean>((resolve) => {
            const img = new Image();
            img.onload = () => resolve(true);
            img.onerror = () => resolve(false);
            img.referrerPolicy = 'no-referrer';
            img.src = directLink!;
          });
          const currentVar = container.style.getPropertyValue('--main-background-image-url');
          if (!ok && currentVar === cssUrl) {
            requestAnimationFrame(() => {
              container.style.setProperty('--main-background-image-url', 'none');
              container.style.backgroundImage = 'none';
            });
          }
        } catch (e) {
          console.warn('Background verification failed:', e);
        }
      })();
    } else {
      requestAnimationFrame(() => {
        container.style.setProperty('--main-background-image-url', 'none');
        container.style.backgroundImage = 'none';
      });
    }

    const {
      backgroundColor: bgColor,
      fontColor,
      secondaryFontColor: secondaryFont,
      thirdFontColor: thirdFont,
      componentBackgroundColor: compBg,
      secondaryComponentBackgroundColor: secCompBg,
      mainHighlightColor: highlight,
      mainHighlightColorQuarterOpacity: highlightQuarter,
      linkColor,
      fontFamily,
      fontSize
    } = ut;

    if (bgColor) container.style.setProperty('--main-bg-color', bgColor);
    if (compBg) container.style.setProperty('--component-background-color', compBg);
    if (secCompBg) container.style.setProperty('--secondary-component-background-color', secCompBg);
    if (fontColor) container.style.setProperty('--main-font-color', fontColor);
    if (secondaryFont) container.style.setProperty('--secondary-font-color', secondaryFont);
    if (thirdFont) container.style.setProperty('--third-font-color', thirdFont);
    if (highlight) container.style.setProperty('--main-highlight-color', highlight);
    if (highlightQuarter) container.style.setProperty('--main-highlight-color-quarter-opacity', highlightQuarter);
    if (linkColor) container.style.setProperty('--main-link-color', linkColor);
    if (fontFamily) container.style.setProperty('--main-font-family', fontFamily);
    if (fontSize) container.style.setProperty('--main-font-size', (typeof fontSize === 'number' ? `${fontSize}px` : fontSize));
  }


  async changeChatUserTheme(event: any) {
    if (!this.currentChatId) return;
    const val = event.target.value;
    const userThemeId = val ? +val : null;
    try {
      const res = await this.chatService.setChatTheme(this.currentChatId, this.currentChatTheme ?? '', userThemeId);
      if (res) {
        this.currentChatUserThemeId = userThemeId;
        if (userThemeId) {
          const ut = this.userThemes.find(u => u.id === userThemeId);
          if (ut) {
            await this.applyUserTheme(ut);
          }
        } else {
          const container = document.querySelector('.chatArea') as HTMLElement | null;
          if (container) {
            container.style.removeProperty('--main-bg-color');
            container.style.removeProperty('--main-font-color');
            const classesToRemove = Array.from(container.classList).filter((c: string) => c.startsWith('theme-'));
            for (const c of classesToRemove) container.classList.remove(c);
          }
          this.currentChatTheme = '';
        }
        this.parentRef?.showNotification('Chat saved theme updated.');
      }
    } catch (ex) {
      console.error('Failed to set chat theme userThemeId', ex); this.parentRef?.showNotification('Failed to update chat theme.');
    }
  }


  async pollForMessages() {
    if (this.currentChatUsers) {
      this.pollingInterval = setInterval(async () => {
        if (!this.isComponentInView()) {
          clearInterval(this.pollingInterval);
          return;
        }
        if (this.chatHub.connected) return;
        // Skip round-trips while the tab is hidden — nothing visible needs
        // updating, and the next interaction repolls anyway.
        if (typeof document !== 'undefined' && document.hidden) return;
        if (this.currentChatUsers) {
          await this.getMessageHistory(this.pageNumber, this.pageSize);
        }
      }, 10000);
    }
  }

  private pushRefreshTimer: any = null;
  // One-shot re-reconcile for a just-sent message whose refetch raced the send.
  private _reconcileTimer: any = null;
  // Last-rendered signature per poll componentId — updateChatPollsInDOM runs
  // on every history poll, so skip the innerHTML rebuild (and the reflow it
  // causes) when a poll's state hasn't actually changed.
  private _pollRenderSignatures = new Map<string, string>();
  // Server-side payload signature at the time we last fetched live results for
  // a poll — avoids hammering /Poll/Results on every 10s history poll while
  // still picking up new votes (and the user's own vote after a reload).
  private _pollFetchedSignatures = new Map<string, string>();
  // Retry bookkeeping for polls whose message row wasn't committed to the DOM
  // yet when the refresh ran (first paint after a reload) — results should
  // always catch up once the row renders, not be dropped by one missed lookup.
  private _pollRetryCount = new Map<string, number>();

  /** Merges live poll results (tallies + the voter list) into the server-
   *  attached poll payload so an already-voted poll renders results even when
   *  the message-history poll data lagged or was missing the vote. Keeps the
   *  full option list and folds vote counts in by text match. */
  private async mergeFreshPollData(poll: any): Promise<any> {
    if (!poll || !poll.componentId) return poll;
    try {
      const pre = `${(poll.options ?? []).map((o: any) => `${o.id ?? o.text}:${o.voteCount ?? 0}`).join(',')}|${poll.userVotes?.length ?? 0}`;
      if (this._pollFetchedSignatures.get(poll.componentId) === pre) return poll;
      const fresh = await this.pollService.getResults(poll.componentId);
      this._pollFetchedSignatures.set(poll.componentId, pre);
      if (!fresh || !fresh.options || fresh.options.length === 0) return poll;
      const total = fresh.totalVoters ?? fresh.totalVotes ?? poll.totalVotes ?? 0;
      const existing = poll.options ?? [];
      const mergedOptions = existing.map((opt: any) => {
        const match = (fresh.options ?? []).find((o: any) =>
          String(o.value ?? o.text ?? '').toLowerCase() === String(opt.text ?? opt.value ?? '').toLowerCase());
        const voteCount = match ? (match.voteCount ?? 0) : (opt.voteCount ?? 0);
        return {
          ...opt,
          id: opt.id ?? opt.text ?? '',
          text: opt.text ?? opt.value ?? '',
          voteCount,
          percentage: match?.percentage ?? (total > 0 ? Math.round((voteCount / total) * 100) : opt.percentage ?? 0),
        };
      });
      for (const o of fresh.options ?? []) {
        const text = String(o.value ?? o.text ?? '');
        if (!mergedOptions.some((m: any) => String(m.text ?? '').toLowerCase() === text.toLowerCase())) {
          mergedOptions.push({ id: o.value ?? o.id ?? '', text, voteCount: o.voteCount ?? 0, percentage: o.percentage ?? 0 });
        }
      }
      return { ...poll, options: mergedOptions, userVotes: fresh.userVotes ?? poll.userVotes ?? [], totalVotes: total };
    } catch { return poll; }
  }
  private refreshAfterPush() {
    if (this.pushRefreshTimer) clearTimeout(this.pushRefreshTimer);
    this.pushRefreshTimer = setTimeout(() => {
      if (this.currentChatUsers) {
        // User just sent — force the scroll so the new message is visible even
        // though the composer is still focused.
        this.getMessageHistory(this.pageNumber, this.pageSize, true);
      }
    }, 150);
  }

  // A background poll must never yank the scroll while the user is typing in
  // the composer — that made the view jump and recalculate on mobile on every
  // poll. Pass force=true for user-initiated flows (send, opening a chat) so
  // the new message still scrolls into view.
  private composerOrInputFocused(): boolean {
    const ae = document.activeElement as HTMLElement | null;
    if (!ae) return false;
    // The shared app-text-input composer/editor fields use these fixed ids.
    if (ae.id === 'postInput' || ae.id === 'postTextArea') return true;
    const t = ae.tagName;
    if ((t === 'INPUT' || t === 'TEXTAREA') && ae.closest('.chatArea')) return true;
    return false;
  }
  scrollToBottomIfNeeded(force = false) {
    if (this.chatWindow && (force || !this.composerOrInputFocused())) {
      const chatWindow = this.chatWindow.nativeElement;
      requestAnimationFrame(() => {
        setTimeout(() => {
          if (!this.hasManuallyScrolled) {
            chatWindow.scrollTop = chatWindow.scrollHeight;
          }
        }, 0);
      });
    }
  }
  async getMessageHistory(pageNumber?: number, pageSize: number = 10, forceScroll = false) {
    if (!this.currentChatUsers) return;
    try {
      const user = this.parentRef?.user ? this.parentRef.user : new User(0, "Anonymous");
      if (!this.currentChatUsers.some(x => x.id == user.id)) {
        this.currentChatUsers.push(user);
      }
      const receiverUserIds: number[] = this.currentChatUsers.map(x => x?.id ?? 0);

      const res = await this.chatService.getMessageHistory(
        user.id,
        receiverUserIds,
        this.currentChatId,
        pageNumber,
        pageSize
      );
      if (res && res.accessDenied) {
        this.handleChatAccessDenied(res.status);
        return;
      }
      this.setServerDown(res);
      if (res && res.status && res.status == "404") {
        // 404 = the chat/messages don't exist yet. Only drop the rows that
        // came from the server — keep fresh optimistic rows (negative id) from
        // a just-sent message, since the send itself races this refetch and the
        // message will be committed (and reconciled) moments later.
        this.chatHistory = this.chatHistory.filter(
          (m: Message) => m.id < 0 && Date.now() - Math.abs(m.id) < 30000
        );
        return;
      }
      if (res) {
        let hasChanges = false;
        const newMessages: Message[] = [];
        const updatedChatHistory = [...this.chatHistory];

        // Resolve the chat id before decrypting (the decrypt key is the chat
        // id), so the very first load of a new chat renders plaintext.
        if (!this.currentChatId && res.messages[0]?.chatId) {
          this.currentChatId = res.messages[0].chatId;
        }

        res.messages.forEach((incomingMessage: Message) => {
          const existingIndex = updatedChatHistory.findIndex(
            (existingMessage: Message) => existingMessage.id === incomingMessage.id
          );
          if (existingIndex !== -1) {
            // Update only if content or relevant fields differ
            const existing = updatedChatHistory[existingIndex];
            if (
              existing.content !== incomingMessage.content || existing.timestamp !== incomingMessage.timestamp
            ) {
              // Changed — decrypt + render ONCE here instead of in the template
              // on every change-detection tick; both results are cached.
              const decrypted = this.decryptContent(incomingMessage.content);
              incomingMessage.decrypted = decrypted;
              incomingMessage.domHtml = this.getTextForDOM(decrypted, 'messageText' + incomingMessage.id);
              updatedChatHistory[existingIndex] = { ...incomingMessage };
              hasChanges = true;
            }
            // Unchanged messages keep their cached decrypted/domHtml — no
            // decrypt or HTML rebuild on a quiet poll.
          } else {
            const decrypted = this.decryptContent(incomingMessage.content);
            incomingMessage.decrypted = decrypted;
            incomingMessage.domHtml = this.getTextForDOM(decrypted, 'messageText' + incomingMessage.id);
            if (decrypted && decrypted.trim()) {
              // An optimistic temp row (negative id) from the send path — replace
              // it in place with the real server message instead of duplicating.
              const tempIndex = updatedChatHistory.findIndex(
                (m: Message) => m.id < 0 && (m.decrypted ?? '') === decrypted
              );
              if (tempIndex !== -1) {
                updatedChatHistory[tempIndex] = { ...incomingMessage };
                hasChanges = true;
                return;
              }
            }
            newMessages.push({ ...incomingMessage });
            hasChanges = true;
          }
        });

        if (hasChanges) {
          // Append new messages and sort
          const merged = [...updatedChatHistory, ...newMessages].sort(
            (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
          );
          // Drop optimistic temp rows that never reconciled with a server
          // message (e.g. the server transformed the stored text) — stale
          // ghosts older than 30s are no longer waiting on their refetch.
          this.chatHistory = merged.filter(
            (m: Message) => m.id > 0 || Date.now() - Math.abs(m.id) < 30000
          );
          // Precompute per-row display values (mine / day / time / divider)
          // once here instead of re-running that logic in the template on
          // every change-detection tick.
          this.annotateMessages(this.chatHistory);
          this.updateSeenStatus(res);
          if (!this.isChangingPage) {
            this.playSoundIfNewMessage(newMessages);
          }
          this.pageNumber = res.currentPage;
          if (this.firstMessageDetails && res.messages[0]) {
              const encryptedContent = this.encryptContent(this.firstMessageDetails.content);
              if (encryptedContent !== res.messages[0].content) {
                const editRes = await this.chatService.editMessage(
                  res.messages[0].id,
                  user.id,
                  encryptedContent
                );
                if (editRes) {
                  this.parentRef?.showNotification(`First message encrypted successfully.`);
                  // Refresh message history to reflect the edited message
                  await this.getMessageHistory(this.pageNumber, this.pageSize);
                } else {
                  this.parentRef?.showNotification(`Failed to encrypt first message.`);
                }
              }
              // Clear firstMessageDetails after processing
              this.firstMessageDetails = null;
          }
          this.scrollToBottomIfNeeded(forceScroll);
        }
        this.checkChatBanStatus();
        // A chatId may have just been discovered (e.g. the first message created
        // a room) — refresh the moderator badge for it.
        this.checkChatModeratorStatus();
        this.isChangingPage = false;
        setTimeout(() => {
          // After messages load, update any poll results in DOM.
          if (res && res.messages && res.messages.length) {
            for (const m of res.messages as Message[]) {
              try {
                const msgPolls = m.polls;
                if (msgPolls && msgPolls.length) {
                  this.updateChatPollsInDOM(msgPolls);
                }
              } catch (inner) {
                console.warn('Error updating chat polls for message', m.id, inner);
                continue;
              }
            }
          }

          this.isInitialLoad = true;
        }, 1000);
      }
    } catch (error) {
      console.error('Error fetching message history:', error);
    }
  }

  private setServerDown(res: any) {
    if (!res || res == null) {
      this.incrementFailCount();
    }
    else if ((res as any).status && (res as any).status >= 500) {
      this.incrementFailCount();
    }
    else if (res) {
      this.resetFailCount();
    }
  }

  private resetFailCount() {
    this.serverDown = false;
    this.failCount = 0;
  }

  private incrementFailCount() {
    this.failCount++;
    if (this.failCount > 2) {
      this.serverDown = true;
      this.scrollToBottomIfNeeded();
    } else {
      this.serverDown = false;
    }
  }

  private updateSeenStatus(res: any) {
    res.messages.forEach((newMessage: Message) => {
      const existingMessage = this.chatHistory.find((msg: Message) => msg.id === newMessage.id);
      if (existingMessage) {
        existingMessage.seen = newMessage.seen;
      }
    });
  }

  async updateChatPollsInDOM(polls: any[]) {
    if (!polls || polls.length === 0) return;
    for (const poll of polls) {
      try {
        if (!poll || !poll.componentId) continue;
        if (!poll.componentId.startsWith('messageText') && !poll.componentId.startsWith('chatMessage')) continue;

        // Refresh tallies + voter list from the live results endpoint so a poll
        // the current user already answered always renders results (even right
        // after a reload, when the history payload can be stale).
        const p = await this.mergeFreshPollData(poll);

        // Skip polls whose state hasn't changed since the last render pass —
        // this runs on every history poll and would otherwise rebuild the poll
        // DOM (innerHTML + reflow) every few seconds in chats with polls.
        // Per-option voteCounts are in the signature so a vote switch (same
        // total voters, different tallies) still re-renders.
        const optionTallies = (p.options ?? [])
          .map((o: any) => `${o.id ?? o.text}:${o.voteCount ?? 0}`)
          .join(',');
        const signature = `${p.componentId}|${optionTallies}|${p.userVotes?.length ?? 0}|${p.question ?? ''}`;
        if (this._pollRenderSignatures.get(p.componentId) === signature) continue;
        // If the user is peeking at this poll's results without voting ('View
        // results'), leave the peeked view alone until they vote or go back.
        if (this.parentRef && typeof this.parentRef.isPollViewingResults === 'function' && this.parentRef.isPollViewingResults(p.componentId)) {
          this._pollRenderSignatures.set(p.componentId, signature);
          continue;
        }

        const tgt = document.getElementById(p.componentId);
        if (!tgt) {
          // The message row may not be committed to the DOM yet (first paint
          // right after a reload/open) — retry a few times instead of dropping
          // the poll, so results always catch up once the row renders. The
          // render signature is only stored on success, so a later attempt
          // isn't skipped.
          const attempts = this._pollRetryCount.get(p.componentId) ?? 0;
          if (attempts < 15) {
            this._pollRetryCount.set(p.componentId, attempts + 1);
            setTimeout(() => { this.updateChatPollsInDOM([poll]); }, 500);
          } else {
            this._pollRetryCount.delete(p.componentId);
          }
          continue;
        }
        this._pollRetryCount.delete(p.componentId);
        this._pollRenderSignatures.set(p.componentId, signature);

        // Build poll container similar to SocialComponent.updatePollsInDOM
        // Ensure the global hidden pollQuestion is set to this poll's question when interacting with this poll
        const safeQuestion = (p.question || '').toString().replace(/'/g, "");

        // Determine whether the current user has already voted on this poll
        const currentUser = this.inputtedParentRef?.user ?? this.parentRef?.user;
        const currentUserId = currentUser?.id ?? 0;
        const currentUserName = currentUser?.username ?? '';
        let hasCurrentUserVoted = false;
        try {
          if (p.userVotes && p.userVotes.length) {
            for (const v of p.userVotes) {
              if (!v) continue;
              // check multiple possible id/username shapes
              if (v.userId && +v.userId === +currentUserId) { hasCurrentUserVoted = true; break; }
              if (v.UserId && +v.UserId === +currentUserId) { hasCurrentUserVoted = true; break; }
              if (v.id && +v.id === +currentUserId) { hasCurrentUserVoted = true; break; }
              if (v.user && v.user.id && +v.user.id === +currentUserId) { hasCurrentUserVoted = true; break; }
              const uname = (v.username || v.Username || (v.user && v.user.username) || '').toString();
              if (uname && currentUserName && uname.toLowerCase() === currentUserName.toLowerCase()) { hasCurrentUserVoted = true; break; }
            }
          }
        } catch { hasCurrentUserVoted = false; }

        // Delegate all poll rendering to the parent AppComponent to centralize behavior.
        try {
          if (this.parentRef && typeof this.parentRef.renderPollIntoElement === 'function') {
            this.parentRef.renderPollIntoElement(p.componentId, p, { includeVoters: true, includeDelete: hasCurrentUserVoted, safeQuestion: safeQuestion });
          } else if (this.parentRef && typeof this.parentRef.buildPollHtmlFromPollObject === 'function') {
            const html = this.parentRef.buildPollHtmlFromPollObject(p, p.componentId);
            // The id lives on the outer message ROW; only replace the poll
            // container inside the bubble so the bubble markup survives.
            (tgt.querySelector('.poll-container') ?? tgt).innerHTML = html;
          } else {
            // As a last resort, render minimal container (shouldn't happen if AppComponent is present)
            (tgt.querySelector('.poll-container') ?? tgt).innerHTML = `<div class="poll-container" data-component-id="${p.componentId}"><div class="poll-question">${p.question}</div></div>`;
          }
          continue;
        } catch (e) {
          console.error('Error delegating poll render to parent', e);
          continue;
        }
      } catch (ex) {
        console.warn('Error updating chat poll for', poll.componentId, ex);
        continue;
      }
    }
  }

  onScroll() {
    if (this.chatWindow) {
      const chatWindow = this.chatWindow.nativeElement;
      const isScrolledToBottom = chatWindow.scrollHeight - chatWindow.clientHeight <= chatWindow.scrollTop + 60;
      this.hasManuallyScrolled = !isScrolledToBottom;
    }
  }

  formatTimestamp(timestamp: Date) {
    const parent = this.inputtedParentRef ?? this.parentRef;
    return parent?.formatTimestamp(timestamp)
  }

  isComponentInView(): boolean {
    return this.parentRef!.componentsReferences.filter(x => x.componentType == ChatComponent).length > 0;
  }

  togglePanel() {
    this.isPanelExpanded = !this.isPanelExpanded;
  }

  async changePage(event: any) {
    this.pageNumber = +event.target.value;
    this.chatHistory = [];
    this.isChangingPage = true;
    this.closeMenuPanel();
    await this.getMessageHistory(this.pageNumber, this.pageSize);
  }
  private handleChatAccessDenied(status?: string) {
    clearInterval(this.pollingInterval);
    this.accessDenied = true;
    this.accessDeniedMessage = status === '403'
      ? 'You do not have access to this chat.'
      : 'Sign in to view this chat.';
    this.chatHistory = [];
    this.showUserList = false;
    this.isPanelExpanded = true;
    if (this.currentChatId) this.chatHub.leaveChat(this.currentChatId);
    this.stopLoading();
  }

  returnToChatList() {
    this.accessDenied = false;
    this.accessDeniedMessage = '';
    this.currentChatUsers = undefined;
    this.chatHistory = [];
    this.showUserList = true;
    this.isPanelExpanded = true;
  }

  async openChat(users?: User[]) {
    if (!users) { return; }
    this.accessDenied = false;
    this.accessDeniedMessage = '';
    // Message ids can repeat across chats — reset the poll-render cache so a
    // previously seen componentId doesn't skip rendering in this room.
    this._pollRenderSignatures.clear();
    // capture existing theme state so we can restore it when leaving the chat
    try {
      const container = document.querySelector('.chatArea') as HTMLElement | null;
      if (container) {
        this._preChatThemeClasses = Array.from(container.classList).filter((c: string) => c.startsWith('theme-'));
        // capture known CSS variables used by ThemesComponent
        this._preChatCssVars = {
          '--main-background-image-url': container.style.getPropertyValue('--main-background-image-url') || null,
          '--main-bg-color': container.style.getPropertyValue('--main-bg-color') || null,
          '--component-background-color': container.style.getPropertyValue('--component-background-color') || null,
          '--secondary-component-background-color': container.style.getPropertyValue('--secondary-component-background-color') || null,
          '--main-font-color': container.style.getPropertyValue('--main-font-color') || null,
          '--secondary-font-color': container.style.getPropertyValue('--secondary-font-color') || null,
          '--third-font-color': container.style.getPropertyValue('--third-font-color') || null,
          '--main-highlight-color': container.style.getPropertyValue('--main-highlight-color') || null,
          '--main-highlight-color-quarter-opacity': container.style.getPropertyValue('--main-highlight-color-quarter-opacity') || null,
          '--main-link-color': container.style.getPropertyValue('--main-link-color') || null,
          '--main-font-family': container.style.getPropertyValue('--main-font-family') || null,
          '--main-font-size': container.style.getPropertyValue('--main-font-size') || null
        };
      } else {
        this._preChatThemeClasses = null;
        this._preChatCssVars = null;
      }
    } catch (e) {
      this._preChatThemeClasses = null;
      this._preChatCssVars = null;
    }
    setTimeout(() => {
      const parent = this.parentRef ?? this.inputtedParentRef;
      parent?.updateLastSeen();
    }, 50);

    this.startLoading();
    this.isPanelExpanded = true;
    this.showUserList = false;
    this.chatHistory = [];
    // Leave the previous chat's SignalR group before switching to a new one so
    // the connection doesn't accumulate stale group memberships server-side.
    const previousChatId = this.currentChatId;
    this.currentChatId = undefined;
    this.isInitialLoad = false;
    users = this.filterUniqueUsers(users);
    const user = this.getChatUsers(users);
    if (!this.currentChatUsers) {
      this.stopLoading();
      return;
    }
    const receiverUserIds: number[] = this.currentChatUsers.map(x => x?.id ?? 0);

    // If we already know the chat id, start fetching its theme in parallel.
    let themePromise: Promise<any> | null = null;
    if (this.currentChatId) {
      themePromise = this.chatService.getChatTheme(this.currentChatId);
    }

    const res = await this.chatService.getMessageHistory(user.id, receiverUserIds, undefined, undefined, this.pageSize);

    if (res && res.accessDenied) {
      this.handleChatAccessDenied(res.status);
      return;
    }
    if (res && res.status && res.status == "404") {
      this.chatHistory = [];
      this.togglePanel();
      this.stopLoading();
      return;
    }

    if (res && res.messages) {
      this.chatHistory = (res.messages as Message[]).reverse();
      this.pageNumber = res.currentPage;
      this.totalPages = res.totalPages;
      this.totalPagesArray = Array(this.totalPages).fill(0).map((_, i) => i + 1);
      const message0 = (res.messages[0] as Message);

      if (!this.currentChatId && message0.chatId) {
        this.currentChatId = message0.chatId;
      }
      // Join the SignalR group for this chat so pushes wake us up instead of
      // us having to poll. Leave the previous group first (chat switch).
      if (this.currentChatId) {
        if (previousChatId && previousChatId !== this.currentChatId) {
          this.chatHub.leaveChat(previousChatId);
        }
        this.chatHub.joinChat(this.currentChatId);
      }
      this.refreshChatRoomInfo();
    }

    setTimeout(() => {
      this.scrollToBottomIfNeeded();
      this.pollForMessages();
      // If server returned polls with this initial openChat response, inject them per-message (message.Polls)
      try {
        if (res && res.messages && res.messages.length) {
          for (const m of res.messages) {
            try {
              const msgPolls = (m && (m.Polls || m.polls)) ? (m.Polls || m.polls) : null;
              if (msgPolls && msgPolls.length) {
                this.updateChatPollsInDOM(msgPolls);
              }
            } catch { continue; }
          }
        }
      } catch { }
      this.isInitialLoad = true;
    }, 410);
    this.togglePanel();

    // Handle theme result without blocking message load. If we started a themePromise above, use it.
    const handleTheme = (themeRes: any) => {
      if (!themeRes) return;
      if (themeRes.userTheme) {
        this.currentChatUserThemeId = themeRes.userTheme.id;
        // fire-and-forget: apply theme asynchronously so messages/UI aren't blocked
        this.applyUserTheme(themeRes.userTheme).catch(e => console.warn('applyUserTheme failed', e));
        this.currentChatTheme = '';
      } else {
        this.currentChatTheme = '';
        this.applyChatTheme('');
      }
    };

    if (themePromise) {
      themePromise.then(handleTheme).catch(e => console.warn('getChatTheme failed', e));
    } else if (this.currentChatId) {
      // currentChatId may have been set by the messages we just fetched
      this.chatService.getChatTheme(this.currentChatId).then(handleTheme).catch(e => console.warn('getChatTheme failed', e));
    }

    this.stopLoading();
  }

  private getChatUsers(users: User[]) {
    const user = this.parentRef?.user ? this.parentRef.user : new User(0, "Anonymous");
    this.currentChatUsers = users;
    if (!this.currentChatUsers.some(x => x.id == user.id)) {
      this.currentChatUsers.push(user);
    }
    this.currentChatUsers = this.filterUniqueUsers(this.currentChatUsers);
    this.refreshChatTitleUsers();
    return user;
  }

  closeChat() {
    this.startLoading();
    this.closeChatEvent.emit();
    this.hasManuallyScrolled = false;
    this.accessDenied = false;
    this.accessDeniedMessage = '';
    this.currentChatUsers = undefined;
    this._cachedChatUsersKey = '';
    this.chatTitleUsers = [];
    this.chatHistory = [];
    this.currentChatRoomName = '';
    this.currentChatIsPublic = false;
    this.isChatModerator = false;
    this.hasPendingModRequest = false;
    this.showModRequestBox = false;
    // Reset the moderator-status throttle so reopening the same chat re-checks.
    this._lastModCheckChatId = 0;
    this.pageNumber = 0;
    this.totalPages = 0;
    this.totalPagesArray = new Array<number>();
    clearInterval(this.pollingInterval);
    if (this.currentChatId) this.chatHub.leaveChat(this.currentChatId);
    this.showUserList = true;
    this.firstMessageDetails = null;
    this.isPanelExpanded = true;

    // restore the theme that was active before entering the chat
    try {
      const container = document.querySelector('.chatArea') as HTMLElement | null;
      if (container) {
        // remove any theme-* classes applied while in chat
        const classesToRemove = Array.from(container.classList).filter((c: string) => c.startsWith('theme-'));
        for (const c of classesToRemove) {
          container.classList.remove(c);
        }
        // restore pre-chat classes
        if (this._preChatThemeClasses && this._preChatThemeClasses.length) {
          for (const c of this._preChatThemeClasses) {
            container.classList.add(c);
          }
        }
        // restore CSS vars
        if (this._preChatCssVars) {
          for (const preChatCSSKey of Object.keys(this._preChatCssVars)) {
            const preChatCSSVal = this._preChatCssVars[preChatCSSKey as keyof typeof this._preChatCssVars];
            if (!preChatCSSVal) {
              container.style.removeProperty(preChatCSSKey);
            } else {
              container.style.setProperty(preChatCSSKey, preChatCSSVal as string);
            }
          }
        }
      }
    } catch (e) {
      console.warn('Failed to restore pre-chat theme state:', e);
    }
    this.parentRef?.closeOverlay();
    this.stopLoading();
  }

  async loadPreviousPage() {
    if (!this.isInitialLoad || this.isLoadingPreviousPage || this.pageNumber >= this.totalPages) {
      return; // Prevent loading during initial load, while already loading, or if no more pages
    }
    this.startLoading();

    // Debounce to prevent rapid triggers
    if (this.inviewDebounceTimeout) {
      clearTimeout(this.inviewDebounceTimeout);
    }

    this.inviewDebounceTimeout = setTimeout(async () => {
      this.isLoadingPreviousPage = true;
      const currentScrollHeight = this.chatWindow.nativeElement.scrollHeight;
      const currentScrollTop = this.chatWindow.nativeElement.scrollTop;

      try {
        const previousPage = this.pageNumber + 1; // Load the next page (older messages)
        const res = await this.chatService.getMessageHistory(
          this.parentRef?.user?.id ?? 0,
          this.currentChatUsers!.map(x => x?.id ?? 0),
          this.currentChatId,
          previousPage,
          this.pageSize
        );

        if (res && res.accessDenied) {
          this.handleChatAccessDenied(res.status);
          return;
        }
        if (res && res.messages) {
          const newMessages = (res.messages as Message[]).reverse();
          this.chatHistory = [...newMessages, ...this.chatHistory]; // Prepend new messages
          // Prepend path bypasses getMessageHistory, so annotate the merged
          // list here too — otherwise older rows would render blank timestamps
          // and no day dividers (their display fields are precomputed).
          this.annotateMessages(this.chatHistory);
          this.pageNumber = res.currentPage;
          this.totalPages = res.totalPages;
          this.totalPagesArray = Array(this.totalPages).fill(0).map((_, i) => i + 1);

          // Adjust scroll position to keep the same messages in view
          requestAnimationFrame(() => {
            const newScrollHeight = this.chatWindow.nativeElement.scrollHeight;
            this.chatWindow.nativeElement.scrollTop = currentScrollTop + (newScrollHeight - currentScrollHeight);
          });
        }
      } catch (error) {
        console.error('Error loading previous page:', error);
      } finally {
        this.isLoadingPreviousPage = false;
        this.stopLoading();
      }
    }, 200); // 200ms debounce
  }

  userSelectClickEvent(users: User[] | undefined) {
    if (!users) this.selectedUsers = [];
    else this.selectedUsers = users;
  }
  groupChatEvent(users: User[] | undefined) {
    if (!users) {
      this.selectedUsers = [];
      return;
    }
    else this.selectedUsers = users;
    this.openGroupChat();
  }
  singleUserSelected(user?: User) {
    if (!user) return;
    this.openChat([user]);
  }

  async openGroupChat() {
    if (!this.selectedUsers || this.selectedUsers.length == 0) { return alert("You must select more than one user."); }
    this.openChat(this.selectedUsers);
  }
  getCommaSeperatedGroupChatUserNames() {
    if (this.currentChatUsers) {
      return this.chatService.getCommaSeparatedGroupChatUserNames(this.currentChatUsers, this.parentRef?.user);
    }
    else return "";
  }

  /** Static title prefix — the clickable @usernames are rendered as links in
   *  the title bar itself (via [titleUsers]), not as plain text here. */
  getChatUserMentions(): string {
    // Public rooms show their own community name instead of listing members.
    if (this.currentChatIsPublic) {
      return this.currentChatRoomName || ('Chat #' + (this.currentChatId ?? ''));
    }
    if (!this.currentChatUsers) return 'Chat';
    const others = this.getChatUsersWithoutSelf();
    if (!others || others.length === 0) return 'Chat';
    return 'Chat with';
  }

  /** Open a user profile component for the given user — delegates to the base class */
  override viewProfile(user?: User, previousComponent?: string, previousComponentParameters?: any) {
    super.viewProfile(user, previousComponent || 'Chat', previousComponentParameters);
  }
  getChatUsersWithoutCurrentUser() {
    const parent = this.parentRef ?? this.inputtedParentRef;
    return this.currentChatUsers?.filter(x => x.id != (parent?.user?.id ?? 0));
  }

  displayChatMembers() {
    const parent = this.inputtedParentRef ?? this.parentRef;
    if (parent) {
      parent.closeOverlay();
      setTimeout(() => {
        this.isDisplayingChatMembersPanel = true;
        parent.showOverlay();
      }, 10);
    }
  }
  closeChatMembersPanel() {
    this.isDisplayingChatMembersPanel = false;
    const parent = this.inputtedParentRef ?? this.parentRef;
    if (parent) {
      parent.closeOverlay();
    }
  }
  async addChatMember(users?: User[]) {
    if (!users || users.length === 0) return;
    if (users.some(user => this.currentChatUsers?.some(z => z.id === user.id))) {
      alert("Duplicate users found. Aborting.");
      return;
    }
    const parent = this.parentRef ?? this.inputtedParentRef;
    // Adding someone to a group that already has messages is a privacy decision:
    // either they can read everything already said in it, or they join the same
    // chat and only see what is said from the moment they are added.
    const chatId = this.currentChatId;
    if (chatId && this.chatHistory.length > 0) {
      const names = users.map(u => u.username).filter(n => !!n).join(', ');
      const shareHistory = confirm(
        `Add ${names} to this group chat?\n\n` +
        `OK: share this chat's message history with them.\n` +
        `Cancel: add them without the earlier messages — they only see what is said from now on.`);
      const userIds = users.map(u => u.id).filter((id): id is number => !!id);
      const ok = await this.chatService.addChatMembers(chatId, parent?.user?.id ?? 0, userIds, shareHistory);
      if (ok) {
        const members = await this.chatService.getChatUsersByChatId(chatId);
        if (members && members.length > 0) {
          this.getChatUsers(members);
        }
        parent?.showNotification(shareHistory
          ? `${names} added with this chat's history.`
          : `${names} added. They only see messages sent from now on.`);
        return;
      }
      parent?.showNotification('Could not add the members.');
    }
    this.selectedUsers = this.selectedUsers.concat(users);
    this.selectedUsers = this.filterUniqueUsers(this.selectedUsers);
    this.openGroupChat();
  }
  safeStringify(obj: any) {
    const seen = new WeakSet();
    return JSON.stringify(obj, (key, value) => {
      if (typeof value === "object" && value !== null) {
        if (seen.has(value)) {
          return "[Circular]";
        }
        seen.add(value);
      }
      return value;
    });
  }

  encryptContent(msg: string) {
    try {
      return this.encryptionService.encryptContent(msg, this.currentChatId ? this.currentChatId + "" : undefined);
    } catch (error) {
      console.error('Encryption error:', error);
      return msg;
    }
  }

  decryptContent(encryptedContent: string) {
    try {
      return this.encryptionService.decryptContent(encryptedContent, this.currentChatId ? this.currentChatId + "" : undefined);
    } catch (error) {
      console.error('Decryption error:', error);
      return encryptedContent;
    }
  }

  async requestNotificationPermission() {
    const parent = this.inputtedParentRef ?? this.parentRef;
    if (!parent?.user || !parent.user.id) {
      return;
    }
    try {
      // Firebase is dynamically imported so the messaging SDK stays out of the
      // initial main.js bundle and loads only when push notifications are used.
      const { initializeApp } = await import('firebase/app');
      const { getMessaging } = await import('firebase/messaging');
      const firebaseConfig = {
        apiKey: "AIzaSyAR5AbDVyw2RmW4MCLL2aLVa2NLmf3W-Xc",
        authDomain: "bughosted.firebaseapp.com",
        projectId: "bughosted",
        storageBucket: "bughosted.firebasestorage.app",
        messagingSenderId: "288598058428",
        appId: "1:288598058428:web:a4605e4d8eea73eac137b9",
        measurementId: "G-MPRXZ6WVE9"
      };
      this.app = initializeApp(firebaseConfig);
      this.messaging = await getMessaging(this.app);
      if (this.notificationsEnabled == undefined) {
        if (Notification.permission === 'default') {
          const permission = await Notification.requestPermission();
          if (permission === "granted") {
            await this.startFirebaseRegistration();
            this.userService.updateUserSettings(parent.user.id, [{ settingName: 'notifications_enabled', value: true }]);
          } else {
            //console.log('User declined notification permission');
            this.userService.updateUserSettings(parent.user.id, [{ settingName: 'notifications_enabled', value: false }]);
          }
        } else if (Notification.permission === 'granted') {
          await this.startFirebaseRegistration();
          this.userService.updateUserSettings(parent.user.id, [{ settingName: 'notifications_enabled', value: true }]);
        } else {
          //console.log('User denied notification permission');
          this.userService.updateUserSettings(parent.user.id, [{ settingName: 'notifications_enabled', value: false }]);
        }
      } else {
        //console.log("User has already enabled or disabled notifications.");
      }
    } catch (error) {
      console.log('Error requesting notification permission:', error);
    }
  }

  getTextForDOM(text?: string, componentId?: any) {
    const parent = this.inputtedParentRef ?? this.parentRef;
    return parent?.getTextForDOM(text, componentId);
  }

  filterUniqueUsers(users: User[]): User[] {
    return users.filter((user, index, self) =>
      index === self.findIndex(u => (u.id === user.id || u.username === user.username))
    );
  }

  quote(message: Message) {
    this.quoteMessage = `[Quoting {${message.sender.username}|${message.sender.id}|${message.timestamp}}: ${this.decryptContent(message.content)}] \n`;
    setTimeout(() => {
      if (this.newMessage && this.newMessage.nativeElement) {
        const input = this.newMessage.nativeElement;
        input.focus();
        const length = input.value.length;
        input.setSelectionRange(length, length);
        input.scrollTop = input.scrollHeight;
      }
    }, 50);
  }

  showMenuPanel() {
    if (this.isMenuPanelOpen) {
      this.closeMenuPanel();
      return;
    }
    setTimeout(() => {
      if (this.changePageMenuSelect && this.changePageMenuSelect.nativeElement) {
        this.changePageMenuSelect.nativeElement.value = this.pageNumber.toString();
      }
    }, 50);

    this.isMenuPanelOpen = true;
    const parent = this.inputtedParentRef ?? this.parentRef;
    parent?.showOverlay();
  }
  closeMenuPanel() {
    this.isMenuPanelOpen = false;
    const parent = this.inputtedParentRef ?? this.parentRef;
    parent?.closeOverlay();
  }

  async makeChatPublic() {
    const userId = this.parentRef?.user?.id ?? this.inputtedParentRef?.user?.id;
    if (!userId || !this.currentChatId) {
      this.parentRef?.showNotification('Open a chat first to make it public.');
      return;
    }
    if (!this.newChatName.trim()) {
      this.parentRef?.showNotification('Please name the public chat.');
      return;
    }
    this.isMakingChatPublic = true;
    const token = await this.parentRef?.getSessionToken() ?? '';
    const shareHistory = this.shareChatHistoryOnPublish;
    const ok = await this.chatService.makeChatPublic(this.currentChatId, this.newChatName.trim(), userId, token, shareHistory);
    this.isMakingChatPublic = false;
    if (ok) {
      this.currentChatIsPublic = true;
      this.currentChatRoomName = this.newChatName.trim();
      this.parentRef?.showNotification(shareHistory
        ? 'Chat is now public! Members were promoted to chat moderators, and new joiners can read its history.'
        : 'Chat is now public! Members were promoted to chat moderators; new joiners start from now.');
    } else {
      this.parentRef?.showNotification('Failed to make the chat public. Are you a moderator?');
    }
  }

  switchPreChatTab(tab: 'people' | 'public') {
    this.preChatTab = tab;
    if (tab === 'public') {
      this.searchPublicChats();
    }
  }

  async searchPublicChats() {
    // Search itself doesn't require login (the server ignores the id beyond logging);
    // only joining a chat needs a user. Pass 0 when logged out so the search still works.
    const userId = this.parentRef?.user?.id ?? this.inputtedParentRef?.user?.id ?? 0;
    this.isSearchingPublicChats = true;
    this.publicChatResults = await this.chatService.searchPublicChats(this.publicChatSearch.trim(), userId);
    this.isSearchingPublicChats = false;
  }

  debouncedPublicChatSearch() {
    clearTimeout(this.publicChatSearchTimeout);
    this.publicChatSearchTimeout = setTimeout(() => {
      this.searchPublicChats();
    }, 350);
  }

  openSocialBoard() {
    if (!this.currentChatId) return;
    this.closeMenuPanel();
    const parent = this.inputtedParentRef ?? this.parentRef;
    parent?.createComponent('Social', { chatId: this.currentChatId, chatRoomName: this.currentChatRoomName });
  }

  openSocialBoardFor(chatId: number, chatName?: string) {
    this.closeMenuPanel();
    const parent = this.inputtedParentRef ?? this.parentRef;
    parent?.createComponent('Social', { chatId: chatId, chatRoomName: chatName ?? '' });
  }

  async joinPublicChat(chatId: number) {
    const userId = this.parentRef?.user?.id ?? this.inputtedParentRef?.user?.id;
    if (!userId) {
      this.parentRef?.showNotification('Log in to join public chats.');
      return;
    }
    this.isJoiningPublicChat = true;
    const ok = await this.chatService.joinPublicChat(chatId, userId);
    this.isJoiningPublicChat = false;
    if (ok) {
      this.parentRef?.showNotification('Joined the public chat!');
      // Load the chat users and open it
      const users = await this.chatService.getChatUsersByChatId(chatId);
      if (users && users.length > 0) {
        this.closeMenuPanel();
        await this.openChat(users);
      }
    } else {
      this.parentRef?.showNotification('Failed to join the public chat.');
    }
  }

  async refreshChatRoomInfo() {
    if (!this.currentChatId) {
      this.currentChatRoomName = '';
      this.currentChatIsPublic = false;
      this.isChatModerator = false;
      return;
    }
    const room = await this.chatService.getChatRoom(this.currentChatId);
    if (room) {
      this.currentChatIsPublic = !!room.isPublic;
      this.currentChatRoomName = room.name || '';
    }
    this.refreshChatTitleUsers();
    await this.checkChatModeratorStatus();
    await this.checkChatBanStatus();
  }

  private _lastBanCheckChatId = 0;
  private _lastBanCheckAt = 0;

  /** Polls the moderator service to see whether the current user is banned from
   *  this chat. When banned, the composer is replaced by a notice + appeal box.
   *  Only checks when logged in and a chat is open. Throttled per chat (the 5s
   *  polling fallback calls getMessageHistory repeatedly, and we don't want an
   *  HTTP request on every tick). Pass force=true after an appeal or a chat
   *  switch to bypass the throttle. */
  async checkChatBanStatus(force = false) {
    const userId = this.parentRef?.user?.id ?? this.inputtedParentRef?.user?.id ?? 0;
    if (!userId || !this.currentChatId) {
      this.isBannedFromChat = false;
      this.hasPendingAppeal = false;
      return;
    }
    // Throttle: same chat, checked within the last 30s → skip (unless forced).
    const now = Date.now();
    if (!force && this._lastBanCheckChatId === this.currentChatId && now - this._lastBanCheckAt < 30000) {
      return;
    }
    this._lastBanCheckChatId = this.currentChatId;
    this._lastBanCheckAt = now;
    try {
      const sessionToken = await this.parentRef?.getSessionToken() ?? '';
      const status = await this.moderatorService.isChatUserBanned(this.currentChatId, userId, sessionToken);
      this.isBannedFromChat = !!status?.isBanned;
      this.hasPendingAppeal = !!status?.hasPendingAppeal;
      if (!this.isBannedFromChat) {
        this.showBanAppealBox = false;
        this.banAppealText = '';
        this.banAppealMessage = '';
      }
    } catch (e) {
      // Non-fatal: just keep the composer usable if the check fails.
      this.isBannedFromChat = false;
    }
  }

  private _lastModCheckChatId = 0;
  private _lastModCheckAt = 0;

  /** Checks whether the current user holds the chat_moderator role for the open
   *  room. When true, the title bar shows the "👮 Moderator" badge. Runs whenever
   *  the open chat changes (openChat / getMessageHistory discovering a chatId),
   *  and is reset when the chat closes. Throttled per chat like checkChatBanStatus
   *  so the 5s polling fallback / message pushes don't fire an HTTP call every tick.
   *  Pass force=true after a chat switch or role change to bypass the throttle.
   *  Note: the flag is only cleared when the chat actually changed (or on error), so
   *  a throttled re-check never clobbers the current badge. */
  async checkChatModeratorStatus(force = false) {
    const userId = this.parentRef?.user?.id ?? this.inputtedParentRef?.user?.id ?? 0;
    const chatId = this.currentChatId;
    if (!userId || !chatId) {
      this.isChatModerator = false;
      return;
    }
    // Throttle: same chat, checked within the last 30s → skip (unless forced).
    const now = Date.now();
    if (!force && this._lastModCheckChatId === chatId && now - this._lastModCheckAt < 30000) {
      return;
    }
    // Chat switched (or first check for this chat) → clear any stale badge now.
    if (chatId !== this._lastModCheckChatId) {
      this.isChatModerator = false;
    }
    this._lastModCheckChatId = chatId;
    this._lastModCheckAt = now;
    try {
      const sessionToken = await this.parentRef?.getSessionToken() ?? '';
      const roles = (await this.moderatorService.getMyRoles(userId, sessionToken)) ?? [];
      this.isChatModerator = !!roles.some(r =>
        (r.role ?? '').toLowerCase() === 'chat_moderator' &&
        (r.targetType ?? '').toLowerCase() === 'chat' &&
        r.targetId != null && +r.targetId === +chatId
      );
      // Non-mods may have a pending request to moderate this room — show a
      // pending state instead of the request button.
      if (!this.isChatModerator) {
        const pending = await this.moderatorService.getMyModeratorRequest(chatId, userId, sessionToken);
        this.hasPendingModRequest = !!pending;
      } else {
        this.hasPendingModRequest = false;
      }
    } catch (e) {
      this.isChatModerator = false;
      this.hasPendingModRequest = false;
    }
  }

  toggleModRequestBox() {
    this.showModRequestBox = !this.showModRequestBox;
    this.modRequestMessage = '';
  }

  async submitModRequest() {
    const userId = this.parentRef?.user?.id ?? this.inputtedParentRef?.user?.id ?? 0;
    const chatId = this.currentChatId;
    const text = (this.modRequestText || '').trim();
    if (!userId || !chatId) return;
    if (!text) {
      this.modRequestMessage = 'Please write a short note about why you want to moderate.';
      this.modRequestMessageIsError = true;
      return;
    }
    this.isSubmittingModRequest = true;
    const sessionToken = await this.parentRef?.getSessionToken() ?? '';
    const res = await this.moderatorService.requestModerator(chatId, userId, text, sessionToken);
    this.isSubmittingModRequest = false;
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
  }

  toggleBanAppealBox() {
    this.showBanAppealBox = !this.showBanAppealBox;
    this.banAppealMessage = '';
  }

  async submitBanAppeal() {
    const userId = this.parentRef?.user?.id ?? this.inputtedParentRef?.user?.id ?? 0;
    if (!userId || !this.currentChatId) return;
    const text = (this.banAppealText || '').trim();
    if (!text) {
      this.banAppealMessage = 'Please write a short appeal explaining why you should be let back in.';
      this.banAppealMessageIsError = true;
      return;
    }
    this.isSubmittingAppeal = true;
    const sessionToken = await this.parentRef?.getSessionToken() ?? '';
    const res = await this.moderatorService.appealChatBan(this.currentChatId, userId, text, sessionToken);
    this.isSubmittingAppeal = false;
    if (res?.ok) {
      this.hasPendingAppeal = true;
      this.showBanAppealBox = false;
      this.banAppealText = '';
      this.banAppealMessage = res.message;
      this.banAppealMessageIsError = false;
      // Refresh the underlying status immediately so the pending-appeal state sticks.
      this.checkChatBanStatus(true);
    } else {
      this.banAppealMessage = res?.message || 'Failed to submit the appeal. Please try again.';
      this.banAppealMessageIsError = true;
    }
  }



  applyChatTheme(themeClass: string) {
    try {
      // apply a class to the chat container element to scope the theme
      const container = document.querySelector('.chatArea');
      if (!container) return;
      // remove previous theme classes (any class beginning with 'theme-')
      const classesToRemove = Array.from(container.classList).filter((c: string) => c.startsWith('theme-'));
      for (const c of classesToRemove) {
        container.classList.remove(c);
      }
      if (themeClass) container.classList.add(themeClass);
    } catch (ex) {
      // ignore
    }
  }
  async enableGhostRead() {
    const parent = this.inputtedParentRef ?? this.parentRef;
    const user = parent?.user;
    if (!user || !user.id) return alert("You must be logged in to enable Ghost Read.");
    this.userService.updateGhostRead(user.id, !this.ghostReadEnabled).then(res => {
      if (res) {
        parent.showNotification(res);
        this.ghostReadEnabled = !this.ghostReadEnabled;
      }
    });
  }
  getUtcTimestampString(date?: Date) {
    if (!date) return "";
    const parent = this.inputtedParentRef ?? this.parentRef;
    return parent?.convertUtcToLocalTime(date) ?? date;
  }

  isMyMessage(message: Message): boolean {
    const me = this.parentRef?.user?.id ?? this.inputtedParentRef?.user?.id ?? 0;
    return message.sender.id === me;
  }

  showDayDivider(message: Message, index: number): boolean {
    if (index <= 0) return true;
    const prev = this.chatHistory[index - 1];
    if (!prev) return true;
    return new Date(message.timestamp).toDateString() !== new Date(prev.timestamp).toDateString();
  }

  getDayLabel(message: Message): string {
    if (!message?.timestamp) return '';
    const d = new Date(message.timestamp);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() !== today.getFullYear() ? 'numeric' : undefined });
  }
  /**
   * Registers this browser with FCM and subscribes its Firebase Installation ID
   * (FID) to the user's topic. register() + onRegistered() are the FID-based
   * replacement for the deprecated getToken() API; the two must not be mixed.
   */
  private async startFirebaseRegistration() {
    const { onRegistered, register } = await import('firebase/messaging');
    if (!this.firebaseRegistrationWatched) {
      this.firebaseRegistrationWatched = true;
      // Fires after every register() and again when the FID or the push
      // subscription changes — the server has to learn the new ID or pushes
      // stop arriving.
      onRegistered(this.messaging, (fid: string) => {
        void this.subscribeToNotificationTopic(fid);
      });
    }
    await register(this.messaging, { vapidKey: "BOdqEEb-xWiCvKqILbKr92U6ETC3O0SmpbpAtulpvEqNMMRq79_0JidqqPgrzOLDo_ZnW3Xh7PNMwzP9uBQSCyA" });
  }

  private async subscribeToNotificationTopic(token: string) {
    const parent = this.inputtedParentRef ?? this.parentRef;
    if (parent?.user?.id) {
      this.notificationService.subscribeToTopic(parent.user.id, token, "notification" + parent.user.id);
    }
  }
  getChatUsersWithoutSelf() {
    const user = this.inputtedParentRef?.user ?? this.parentRef?.user;
    return this.currentChatUsers?.filter(x => x.id != user?.id);
  }
  /** Cached title-bar user list. The template binds this instead of calling
   *  getChatUsersWithoutSelf(), which returned a fresh array reference on every
   *  change-detection tick — that fired title-bar ngOnChanges constantly and
   *  cascaded into ~16 querySelector page-meta updates per tick (the chat lag
   *  profiled as 96% scripting). Recomputed only when the member list changes. */
  chatTitleUsers: User[] = [];
  private _cachedChatUsersKey = '';
  private refreshChatTitleUsers() {
    const key = (this.currentChatIsPublic ? 'public:' + this.currentChatRoomName : 'private:')
      + (this.currentChatUsers ?? []).map(u => u.id).join(',');
    if (key === this._cachedChatUsersKey) return;
    this._cachedChatUsersKey = key;
    // A public room shows its room name; do not append member @names after it.
    if (this.currentChatIsPublic) {
      this.chatTitleUsers = [];
      return;
    }
    const user = this.inputtedParentRef?.user ?? this.parentRef?.user;
    this.chatTitleUsers = (this.currentChatUsers ?? []).filter(x => x.id != user?.id);
  }
  async edit(message: Message) {
    if (!this.isEditing.some(id => id === message.id)) {
      this.isEditing.push(message.id);
    }
  }
  async stopEdit(message: Message) {
    if (this.isEditing.some(id => id === message.id)) {
      this.isEditing = this.isEditing.filter(x => x != message.id);
    }
  }
  async acceptEdit(message: Message) {
    if (this.isEditing.some(id => id === message.id)) {
      this.isEditing = this.isEditing.filter(x => x != message.id);
    }
    // Attempt to read legacy textarea if present (backwards compatibility). If not, instruct user to use the editor's Update button.
    const textarea = document.getElementById(`editTextArea${message.id}`) as HTMLTextAreaElement | null;
    if (!textarea) {
      this.parentRef?.showNotification('Please use the editor Update button to save changes.');
      return;
    }
    const tmpMessage = this.encryptContent(textarea.value.trim());
    if (tmpMessage == message.content) {
      return;
    }
    this.chatService.editMessage(message.id, this.parentRef?.user?.id, tmpMessage).then(res => {
      if (res) {
        this.parentRef?.showNotification(`Message #${message.id} edited successfully.`);
        this.getMessageHistory();
      } else {
        this.parentRef?.showNotification(`Failed to edit message #${message.id}.`);
      }
    });
  }

  // Handler for app-text-input contentUpdated event for chat edits
  async onChatUpdated(event: { results: any, content: any, originalContent: string }, message: Message) {
    try {
      if (event && event.results) {
        this.parentRef?.showNotification(`Message #${message.id} edited successfully.`);
        // Prefer a full message object returned by the server if available
        let updatedMsg: any = null;

        updatedMsg = event.results.message || event.results.Message || event.results.updatedMessage || event.results;


        let decryptedText: string | undefined = undefined;
        if (updatedMsg && updatedMsg.content) {
          message.content = updatedMsg.content;
          decryptedText = event.originalContent ?? this.decryptContent(updatedMsg.content);
        } else if (event.content && event.content.chatText) {
          // fallback: editor provided encrypted chatText
          message.content = event.content.chatText;
          decryptedText = event.originalContent ?? this.decryptContent(event.content.chatText);
        } else {
          // last resort: use originalContent
          decryptedText = event.originalContent;
        }

        // set both transient and convenient decrypted properties on message so templates can use either
        message.decrypted = decryptedText;
        // Invalidate the cached rendered HTML so the row rebuilds with the edit
        message.domHtml = undefined;
        // mark message as edited now
        message.editDate = new Date();
        // clear edit state for this message
        this.isEditing = this.isEditing.filter(x => x != message.id);
      } else {
        this.parentRef?.showNotification(`Failed to edit message #${message.id}.`);
      }
    } catch (err) {
      console.error('onChatUpdated error', err);
    }
  }
  async leaveChat(chatId: number) {
    if (!this.parentRef?.user?.id) { return alert("Must be logged in."); }
    if (!confirm("Warning: This chat will be archived and only reappear if you get a new message. Proceed?")) { return; }
    this.chatService.leaveChat(this.parentRef.user.id, chatId).then(res => {
      if (res) {
        this.parentRef?.showNotification(`You've left chat#${chatId}.`);
        this.closeChat();
      }
    });
  }
  openPostInputPopup() {
    const msg = this.newMessageTmpInput.nativeElement.value;
    this.showPostInput = true;
    this.parentRef?.showOverlay();
    setTimeout(() => {
      this.newMessage.nativeElement.value = msg;
      this.newMessage.nativeElement.focus();
    }, 50);
  }
  closePostInputPopup() {
    console.log("closing post input popup");
    const msg = this.newMessage.nativeElement.value;
    this.showPostInput = false;
    this.parentRef?.closeOverlay();
    setTimeout(() => {
      this.newMessageTmpInput.nativeElement.value = msg;
    }, 50);
  }

  async chatMessagePosted(event: { results: any, originalContent: string }) {
    // If we just sent a message and there's no chatId yet, stash the original content so
    // when the server returns the created message (with chatId) we can encrypt it and
    // call editMessage to replace the plaintext with the encrypted version.
    if (!this.currentChatId && event?.originalContent) {
      this.firstMessageDetails = { content: event.originalContent };
    }

    // Optimistic append: paint the sent message instantly instead of waiting
    // for a full history round trip. Paints for new chats too (chatId is
    // resolved on the refetch) — the background refetch below reconciles ids,
    // ordering and the temp row (negative id) in getMessageHistory.
    const user = this.parentRef?.user ? this.parentRef.user : new User(0, 'Anonymous');
    const plain = event?.originalContent ?? '';
    if (plain.trim()) {
      const tempId = -Date.now();
      const optimistic = new Message(tempId, this.currentChatId ?? 0, user, this.currentChatUsers ?? [], this.encryptContent(plain), new Date());
      optimistic.decrypted = plain;
      optimistic.domHtml = this.getTextForDOM(plain, 'messageText' + tempId);
      this.chatHistory = [...this.chatHistory, optimistic].sort(
        (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );
      this.annotateMessages(this.chatHistory);
      this.hardScrollChatToBottom();
    }

    // Don't block the send on the refetch — the optimistic row already
    // painted, so reconcile quietly in the background (no 250ms scroll hack).
    await this.getMessageHistory();
    // The refetch races the actual send (the server write starts after this
    // event fires), so the message may not be committed yet. If the temp row is
    // still pending, reconcile once more after the write lands.
    this.reconcilePendingTempRow();
    this.hardScrollChatToBottom();
    this.checkChatBanStatus();
  }
  /** One short-delay re-reconcile if the just-sent optimistic row is still
   *  waiting on the server (the refetch raced the send), so the real message
   *  replaces the temp row without waiting for the 10s poll. */
  private reconcilePendingTempRow() {
    const hasPending = this.chatHistory.some(
      (m: Message) => m.id < 0 && Date.now() - Math.abs(m.id) < 30000
    );
    if (!hasPending || this._reconcileTimer) return;
    this._reconcileTimer = setTimeout(() => {
      this._reconcileTimer = null;
      const stillPending = this.chatHistory.some(
        (m: Message) => m.id < 0 && Date.now() - Math.abs(m.id) < 30000
      );
      if (stillPending) this.getMessageHistory();
    }, 800);
  }
  /** Force the chat window to the newest message — the send path must always
   *  reveal what the user just typed, overriding the focus/manual-scroll gates
   *  that normally keep the view pinned. */
  private hardScrollChatToBottom() {
    if (!this.chatWindow) return;
    const el = this.chatWindow.nativeElement;
    requestAnimationFrame(() => {
      setTimeout(() => {
        el.scrollTop = el.scrollHeight;
        this.hasManuallyScrolled = false;
      }, 0);
    });
  }

  // Rendered HTML for a message row — computed once when the history loads and
  // cached on the message, so change detection re-reads a property instead of
  // rebuilding the HTML for every message on every CD tick.
  messageTextHtml(m: Message): any {
    if (!m.domHtml) {
      const text = m.decrypted ?? this.decryptContent(m.content);
      m.domHtml = this.getTextForDOM(text, 'messageText' + m.id);
      // First-paint poll refresh: the openChat/history refresh timers can be
      // missed on a reload (component teardown, slow decrypt, DOM timing), so
      // also ask for a poll refresh the moment a message row renders. The
      // render + fetch signature short-circuits make this a no-op once the
      // results are already in place, and the missing-row retry in
      // updateChatPollsInDOM covers the few ms before the row is committed.
      const firstPaintPolls = m.polls;
      if (firstPaintPolls && firstPaintPolls.length) {
        setTimeout(() => { this.updateChatPollsInDOM(firstPaintPolls as any[]); }, 0);
      }
    }
    return m.domHtml;
  }

  // Precompute per-row display values once when the history is assembled (and
  // whenever rows are added), so Angular change detection only re-reads cached
  // properties instead of re-running date formatting / identity checks for
  // every message on every tick (typing, polling and hub pushes all trigger CD).
  private annotateMessages(messages: Message[]): void {
    let lastDay = '';
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      const day = m.timestamp ? new Date(m.timestamp).toDateString() : '';
      m._showDivider = day !== lastDay;
      m._dayLabel = this.getDayLabel(m);
      m._timeLabel = this.getUtcTimestampString(m.timestamp);
      m._mine = this.isMyMessage(m);
      lastDay = day;
    }
  }

  // Stable row identity — stops Angular from rebuilding every message row when
  // the history array is replaced (jitter when messages load in).
  trackByMessage(_i: number, m: Message): number {
    return m.id;
  }
  private _notificationAudio: HTMLAudioElement | null = null;
  private playSoundIfNewMessage(newMessages: Message[]) {
    const user = this.inputtedParentRef?.user ?? this.parentRef?.user ?? new User(0, "Anonymous");
    const receivedNewMessages = newMessages.length > 0 && newMessages.some(x => x.sender.id != user.id);

    if (receivedNewMessages) {
      // Reuse one Audio element instead of allocating a new one per message.
      if (!this._notificationAudio) {
        this._notificationAudio = new Audio("https://bughosted.com/assets/Uploads/Users/Max/arcade-ui-30-229499.mp4");
        this._notificationAudio.volume = 0.3;
      }
      try {
        this._notificationAudio.currentTime = 0;
        void this._notificationAudio.play();
      } catch (e) { console.error("Error playing notification sound:", e) }
    }
  }

  private joinUrl(...parts: (string | undefined | null)[]): string {
    const cleaned = parts
      .filter((p): p is string => !!p)
      .map(p => p.replace(/(^\/+|\/+$)/g, ''));
    return cleaned.join('/');
  }

  private encodePath(path: string): string {
    return path.split('/').map(s => encodeURIComponent(s)).join('/');
  }

  onMiniTagToggle(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.showMiniTag = input.checked;
  }
}