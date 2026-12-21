import { ChangeDetectorRef, Component, ElementRef, EventEmitter, Injector, Input, OnDestroy, OnInit, Output, ViewChild } from '@angular/core';
import { ActiveGamer, UserService } from '../../services/user.service';
import { ChatNotification } from '../../services/datacontracts/chat/chat-notification';
import { ChatService } from '../../services/chat.service';
import { ChildComponent } from '../child.component';
import { User } from '../../services/datacontracts/user/user';
import { AppComponent } from '../app.component';
import { FriendService } from '../../services/friend.service';
import { Message } from '../../services/datacontracts/chat/message';


@Component({
  selector: 'app-user-list',
  templateUrl: './user-list.component.html',
  styleUrl: './user-list.component.css',
  standalone: false
})
export class UserListComponent extends ChildComponent implements OnInit, OnDestroy {
  @Input() user?: User;
  @Input() inputtedParentRef?: AppComponent;
  @Input() chatNotifications?: ChatNotification[];
  @Input() friendsOnly: boolean = false;
  @Input() searchOnly: boolean = false;
  @Input() sharingSearch: boolean = false;
  @Input() displayOnlyFriends: boolean = true;
  @Input() hidePreviousMessages: boolean = false;
  @Input() displayRadioFilters: boolean = false;
  @Input() contactsOnly: boolean = false;
  @Input() openDirectlyToSearch: boolean = false;
  @Input() selectionMode: boolean = false;
  @Input() excludeUserIds: number[] = [];
  @Output() userClickEvent = new EventEmitter<User | undefined>();
  @Output() userSelectClickEvent = new EventEmitter<User[] | undefined>();
  @Output() groupChatEvent = new EventEmitter<User[] | undefined>();

  @ViewChild('searchInput') searchInput!: ElementRef<HTMLInputElement>;
  @ViewChild('allUsersRadio') allUsersRadio!: ElementRef<HTMLInputElement>;
  @ViewChild('friendsRadio') friendsRadio!: ElementRef<HTMLInputElement>;

  isSearchPanelOpen = false;
  isFriendsChecked: boolean = true;
  private chatInfoInterval: any;
  users: Array<User> = [];
  usersSearched: Array<User> = [];
  userRows: Array<User[]> = [];
  messageRows: Message[] = [];
  selectedUsers: Array<User> = [];
  filterOption: string = 'all';
  friendSelected = false;
  activeGamers: ActiveGamer[] = [];
  // Several initial requests run in parallel. Keep the list loading until all
  // of them finish instead of allowing the fastest request to hide the state.
  private loadingDepth = 0;

  constructor(private userService: UserService, private chatService: ChatService,
    private friendService: FriendService, private injector: Injector, private cdr: ChangeDetectorRef) {
    super();
  }
  async ngOnInit() {
    // Set the loading state before any async work and synchronously refresh the
    // view so the indicator is painted while the first request is in flight.
    this.startLoading();
    this.cdr.detectChanges();
    if (this.inputtedParentRef) {
      this.parentRef = this.inputtedParentRef;
    }
    if (!this.parentRef && this.injector.get(AppComponent)) {
      this.parentRef = this.injector.get(AppComponent);
    }

    if (!this.searchOnly) {
      const chatNotifPromise = this.getChatNotifications();
      const usersPromise = this.getUsers();
      const activeGamersPromise = this.userService.getActiveGamers().then(gamers => {
        this.activeGamers = gamers;
      });
      this.chatInfoInterval = setInterval(() => this.getChatNotifications(), 30 * 1000);
      await Promise.all([chatNotifPromise, usersPromise, activeGamersPromise]);
      this.sortUsersByNotifications();
      if (!this.user) {
        if (this.parentRef) {
          this.user = this.parentRef.user;
        }
      }
    }
    this.stopLoading();
  }

  async ngOnDestroy() {
    clearInterval(this.chatInfoInterval);
  }

  override startLoading() {
    this.loadingDepth++;
    if (this.loadingDepth === 1) {
      super.startLoading();
    }
  }

  override stopLoading() {
    this.loadingDepth = Math.max(0, this.loadingDepth - 1);
    if (this.loadingDepth === 0) {
      super.stopLoading();
    }
  }

  get visibleSearchedUsers(): User[] {
    if (!this.excludeUserIds?.length) return this.usersSearched;
    const excluded = new Set(this.excludeUserIds);
    return this.usersSearched.filter(user => !excluded.has(user.id ?? 0));
  }

  async searchUsers() {
    this.startLoading();
    this.cdr.detectChanges();
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    let search = undefined;
    if (this.searchInput.nativeElement.value.trim() != '') {
      search = this.searchInput.nativeElement.value.trim();
    }
    const fsRes = await this.userService.getAllUsers(this.inputtedParentRef?.user?.id ?? this.parentRef?.user?.id, search);
    if (fsRes) {
      this.usersSearched = fsRes;
    } else {
      this.usersSearched = [];
    }
    this.stopLoading();
  }

  async getUsers() {
    this.startLoading();
    this.cdr.detectChanges();
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    const user = this.user ?? this.parentRef?.user ?? this.inputtedParentRef?.user ?? new User(0, "Anonymous");

    // Collect promises conditionally, then await them together
    const promises: Promise<any>[] = [];
    let friendsIdx = -1;
    let allUsersIdx = -1;
    let groupChatsIdx = -1;

    if (!this.friendsRadio || this.friendsRadio.nativeElement?.checked) {
      friendsIdx = promises.push(this.friendService.getFriends(user.id ?? 0)) - 1;
    } else {
      allUsersIdx = promises.push(this.userService.getAllUsers(this.parentRef?.user?.id)) - 1;
    }

    // Always request group chats (original logic did this after fetching users)
    groupChatsIdx = promises.push(this.chatService.getGroupChats(user.id)) - 1;

    const results = await Promise.all(promises);
    this.cdr.detectChanges();
    // Assign group chats result
    this.messageRows = (groupChatsIdx >= 0 ? results[groupChatsIdx] : null) ?? [];

    // Assign users based on which promise we queued
    if (friendsIdx >= 0) {
      this.users = results[friendsIdx] ?? [];
    } else if (allUsersIdx >= 0) {
      this.users = results[allUsersIdx] ?? [];
    } else {
      this.users = [];
    }

    if (!this.displayRadioFilters && this.messageRows.length == 0) {
      if (allUsersIdx >= 0) {
        this.users = results[allUsersIdx] ?? [];
      } else {
        const fsRes = await this.userService.getAllUsers(this.parentRef?.user?.id);
        this.users = fsRes ?? [];
      }
    }

    this.stopLoading();
  }

  closeOverlayOnClick(user?: User) {
    if (this.selectionMode && user) {
      const idx = this.selectedUsers.findIndex(u => u.id === user.id);
      if (idx >= 0) {
        this.selectedUsers.splice(idx, 1);
      } else {
        this.selectedUsers.push(user);
      }
      this.userSelectClickEvent.emit([...this.selectedUsers]);
      return;
    }
    this.userClickEvent.emit(user);
    this.openChat(user);
    this.parentRef?.closeOverlay();
  }

  openChat(users: User | User[] | undefined) {
    if (!users) {
      return;
    }
    const tmpusers = Array.isArray(users) ? users : [users];
    this.groupChatEvent.emit(tmpusers);
  }

  openChatById(chatId: number | undefined) {
    if (!chatId) {
      return;
    }
    const tmpusers = this.messageRows.find(x => x.chatId == chatId)?.receiver;
    this.groupChatEvent.emit(tmpusers);
  }

  getChatNotificationsByChatId(chatId?: number) {
    if (chatId && this.chatNotifications && this.chatNotifications.length > 0) {
      const tmpChatNotif = this.chatNotifications.find(x => x.chatId == chatId);
      if (this.chatNotifications && tmpChatNotif) {
        return tmpChatNotif.count;
      }
    }
    return '';
  }

  getChatNotificationsByUserId(userId?: number) {
    if (!userId || !this.chatNotifications) return;
    if (userId == 1) {
    }
    const tgtMessage = this.messageRows.find(x => x.receiver.some(r => r.id === userId) && x.receiver.length == 2 && x.receiver[0]);
    const tmpChatNotif = this.chatNotifications.find(x => x.chatId == tgtMessage?.chatId);
    if (this.chatNotifications && tmpChatNotif) {
      return tmpChatNotif.count;
    } else {
      return null;
    }
  }

  async getChatNotifications() {
    this.startLoading();
    this.cdr.detectChanges();
    if (this.user) {
      const chatNotifsRes = await this.chatService.getChatNotificationsByUser(this.user.id);
      if (chatNotifsRes) {
        this.chatNotifications = chatNotifsRes;
      }
    }
    this.stopLoading();
  }

  private sortUsersByNotifications() {
    if (this.chatNotifications && this.chatNotifications.length > 0) {
      const userNotificationCount = this.chatNotifications!.reduce((acc: { [key: number]: number }, notification) => {
        acc[notification.chatId] = (acc[notification.chatId] || 0) + 1;
        return acc;
      }, {});
      this.users.sort((a, b) => {
        const countA = userNotificationCount[a.id!] || 0;
        const countB = userNotificationCount[b.id!] || 0;

        if (countA === countB) {
          return a.id! - b.id!;
        }
        return countB - countA;
      });
    }
  }

  async filterUsers() {
    this.startLoading();
    this.cdr.detectChanges();
    this.isFriendsChecked = this.friendsRadio?.nativeElement.checked || false;
    if (this.searchInput && this.searchInput.nativeElement) {
      this.searchInput.nativeElement.value = "";
    }
    await this.getUsers();
    this.stopLoading();
  }
  openSearchPanel() {
    this.isSearchPanelOpen = true;
    setTimeout(() => {
      this.searchInput?.nativeElement?.focus();
    }, 50);
  }
  closeSearchPanel() {
    console.log("close search poanel");
    if (!this.sharingSearch) {
      this.isSearchPanelOpen = false;
    } else {
      this.userClickEvent.emit();
    }
    this.usersSearched = [];
  }
  getCommaSeparatedGroupChatUserNames(users: User | User[], includeCurrentUser?: boolean): string {
    return this.chatService.getCommaSeparatedGroupChatUserNames(users, this.user, includeCurrentUser);
  }
  removeSelfFromReceivers(users?: User[]) {
    if (!users) return users;
    if (users.length == 2 && users[0].id === users[1].id) {
      return [users[0]];
    }
    const user = this.inputtedParentRef?.user ?? this.parentRef?.user ?? new User(0, "Anonymous");

    const tmpUserList = users.filter(x => x.id != user.id && user.username?.toLowerCase() != "unknown");
    return tmpUserList.filter((user, index, self) =>
      index === self.findIndex(u => u.id === user.id)
    );
  }
  isUserChecked(user: User): boolean {
    return this.selectedUsers.some(u => u.id === user.id);
  }
  getOnlineUserCount() {
    const parent = this.inputtedParentRef ?? this.parentRef;
    return this.users.filter(user => {
      if (user.lastSeen) {
        // Apply the timeSince pipe to lastSeen
        const timeSinceValue = this.timeSinceTransform(user.lastSeen);
        return parent?.isUserOnline(timeSinceValue);
      }
      return false;
    }).length;
  }

  isUsersActiveGame(user: User): string | undefined {
    return this.activeGamers.filter(gamer => gamer.userId === user.id || gamer.user?.id == user.id)[0]?.game;
  } 

  getOnlineUserCountFromMessageRows() {
    const parent = this.inputtedParentRef ?? this.parentRef;
    // Use a Set to avoid counting the same user multiple times
    const onlineReceivers = new Set<number>();

    this.messageRows.forEach(message => {
      const receivers = message.receiver || []; // Handle case where receiver array might be undefined
      receivers.forEach(receiver => {
        if (receiver.lastSeen) {
          const timeSinceValue = this.timeSinceTransform(receiver.lastSeen);
          if (parent?.isUserOnline(timeSinceValue)) {
            onlineReceivers.add(receiver.id ?? 0);
          }
        }
      });
    });

    return onlineReceivers.size;
  }


  private timeSinceTransform(date?: Date | string, granularity: 'year' | 'month' | 'day' | 'hour' | 'minute' | 'second' = 'minute'): string {
    if (!date) return "0";

    const dateObj = this.parseDate(date);
    if (!dateObj || isNaN(dateObj.getTime())) return "0";

    return this.calculateTimeSince(dateObj, granularity);
  }

  private parseDate(date: Date | string): Date {
    if (date instanceof Date) return date;

    // Handle ISO strings (with or without 'Z') and other formats
    if (typeof date === 'string') {
      // If it's already in ISO format with timezone info
      if (date.includes('Z') || date.includes('+')) {
        return new Date(date);
      }
      // If it's in ISO format without timezone, treat as UTC
      if (date.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/)) {
        return new Date(date + 'Z');
      }
      // Try parsing as is
      return new Date(date);
    }

    return new Date(NaN); // Invalid date
  }

  private calculateTimeSince(date: Date, granularity?: 'year' | 'month' | 'day' | 'hour' | 'minute' | 'second'): string {
    const now = new Date();
    const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

    if (diffInSeconds < 0) return "0"; // Future date

    // Calculate all time units
    const years = Math.floor(diffInSeconds / (60 * 60 * 24 * 365));
    const months = Math.floor(diffInSeconds / (60 * 60 * 24 * 30)) % 12;
    const days = Math.floor(diffInSeconds / (60 * 60 * 24)) % 30;
    const hours = Math.floor(diffInSeconds / (60 * 60)) % 24;
    const minutes = Math.floor(diffInSeconds / 60) % 60;
    const seconds = diffInSeconds % 60;

    // Build the result string
    const parts: string[] = [];

    if (years > 0) parts.push(`${years}y`);
    if (granularity === 'year') return parts.join(' ') || '0y';

    if (months > 0) parts.push(`${months}m`);
    if (granularity === 'month') return parts.join(' ') || '0m';

    if (days > 0) parts.push(`${days}d`);
    if (granularity === 'day') return parts.join(' ') || '0d';

    if (hours > 0) parts.push(`${hours}h`);
    if (granularity === 'hour') return parts.join(' ') || '0h';

    if (minutes > 0) parts.push(`${minutes}m`);
    if (granularity === 'minute') return parts.join(' ') || '0m';

    if (seconds > 0) parts.push(`${seconds}s`);

    return parts.join(' ') || '0s';
  }
}