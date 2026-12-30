import { Component, EventEmitter, Input, OnChanges, OnDestroy, OnInit, Output } from '@angular/core';
import { NotificationService } from '../../services/notification.service';
import { CommentService } from '../../services/comment.service';
import { ChildComponent } from '../child.component';
import { UserNotification } from '../../services/datacontracts/notification/user-notification';
import { AppComponent, AppComponentName } from '../app.component';
import { UserService } from '../../services/user.service';
import { UserSettings } from '../../services/datacontracts/user/user-settings';

@Component({
  selector: 'app-notifications',
  templateUrl: './notifications.component.html',
  styleUrl: './notifications.component.css',
  standalone: false
})
export class NotificationsComponent extends ChildComponent implements OnInit, OnDestroy, OnChanges {
  constructor(private notificationService: NotificationService, private commentService: CommentService, private userService: UserService) {
    super();
  }

  @Input() minimalInterface? = false;
  @Input() inputtedParentRef?: AppComponent;
  @Input() notificationIconSlot : 0 | 1 | 2 | 3 | 4 | 5 = 1;
  @Output() notificationRead: EventEmitter<void> = new EventEmitter<void>();

  showNotifications = false;
  notifications?: UserNotification[] = [];
  searchQuery: string = '';

  app?: any;
  messaging?: any;
  unreadNotifications = 0;

  currentPage = 1;
  itemsPerPage = 10;
  totalPages = 1;
  paginatedNotifications: UserNotification[] = [];
  filterCategory: string = 'All';
  categories: { name: string, count: number }[] = [];

  private pollingInterval: any;
  private notificationsEnabled?: boolean;
  private firebaseRegistrationWatched = false;
  private savedIpLocation: { ip: string; place: string } | null = null;

  async ngOnInit() {
    if (this.inputtedParentRef && !this.parentRef) {
      this.parentRef = this.inputtedParentRef;
    }
    this.startLoading();
    if (this.parentRef?.user?.id) { // only configure push notifications for logged-in users.
      try {
        const settings = await this.userService.getUserSettings(this.parentRef.user.id) as UserSettings | null;
        this.notificationsEnabled = settings?.notificationsEnabled;
        // undefined means the user has never made a choice. An explicit false
        // is a durable opt-out and must never trigger another browser prompt.
        if (this.notificationsEnabled !== false) {
          await this.requestNotificationPermission();
        }
      } catch (e) {
        console.log("error configuring firebase: ", e);
      }
    }

    await this.getNotifications();
    setTimeout(() => { 
      this.startPolling();
      this.scrollToTopNotification();
    }, 500);
    this.stopLoading();
  }

  ngOnDestroy() {
    if (this.inputtedParentRef)
      this.inputtedParentRef.closeOverlay();
    if (this.pollingInterval) {
      clearInterval(this.pollingInterval); // Clear the interval when component is destroyed
    }
  }
  ngOnChanges() {
    this.updateCategories();
  }

  private async getNotifications() {
    if (this.parentRef?.user?.id) {
      this.startLoading();
      try {
        const timeoutMs = 20 * 1000; // 20 seconds
        const timeoutPromise = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Timeout')), timeoutMs));

        const res = await Promise.race([
          this.notificationService.getNotifications(this.parentRef.user.id) as Promise<UserNotification[]>,
          timeoutPromise
        ]) as UserNotification[];

        if (res) {
          this.notifications = res;
          await this.loadSavedIpLocation();
          this.unreadNotifications = this.notifications?.filter(x => x.isRead == false).length;
          this.updateCategories(false);
          this.updatePagination();
        }
      } catch (error) {
        console.error('Error fetching notifications or timeout:', error);
        // On timeout or error, activate server-down mechanisms via parent's navigation component
        const parent = this.inputtedParentRef ?? this.parentRef;
        try {
          if (parent?.navigationComponent) { 
            parent.navigationComponent.announceNotificationsServerDown(); 
          } 
        } catch (e) {
          console.error('Error activating server-down mechanism:', e);
        }
      } finally {
        this.stopLoading();
      }
    }
  }
  private startPolling() {
    this.pollingInterval = setInterval(async () => {
      try {
        this.getNotifications();
      } catch (error) {
        console.error('Error fetching notifications:', error);
      }
    }, 30000); // Poll every 30 seconds
  }

  private async loadSavedIpLocation() {
    const userId = this.parentRef?.user?.id;
    if (!userId) return;
    try {
      const res = await this.userService.getUserIpFromBackend?.(userId);
      const ip = typeof res?.location === 'string' ? res.location.trim() : '';
      const parts = [res?.city, res?.country]
        .filter((part: unknown): part is string => typeof part === 'string' && part.trim() !== '')
        .map((part: string) => part.trim());
      if (ip && parts.length) {
        this.savedIpLocation = { ip, place: parts.join(', ') };
      }
    } catch {
      // Keep the notification text as stored when the saved location cannot load.
    }
  }

  notificationDisplayText(notification?: UserNotification): string {
    const text = notification?.text ?? '';
    const saved = this.savedIpLocation;
    if (!saved || !text.toLowerCase().includes('new device logged into your account')) return text;
    const match = text.match(/\bfrom\s+(\S+)\s*$/);
    if (!match || match[1] !== saved.ip) return text;
    return `${text} (${saved.place})`;
  }

  private updatePagination() {
    let notificationsToPaginate;

    if (this.filterCategory === 'All') {
      notificationsToPaginate = this.notifications || [];
    } else if (this.filterCategory === 'Unread') {
      notificationsToPaginate = this.notifications?.filter(n => !n.isRead) || [];
    } else {
      notificationsToPaginate = this.notifications?.filter(n => this.getNotificationCategory(n) === this.filterCategory) || [];
    }

    // Apply search filter if searchQuery exists
    if (this.searchQuery.trim()) {
      const searchTerm = this.searchQuery.toLowerCase().trim();
      notificationsToPaginate = notificationsToPaginate.filter(n =>
        n.text?.toLowerCase().includes(searchTerm)
        || this.getNotificationCategory(n).toLowerCase().includes(searchTerm)
      );
    }

    if (!notificationsToPaginate || notificationsToPaginate.length === 0) {
      this.paginatedNotifications = [];
      this.totalPages = 1;
      this.currentPage = 1;
      return;
    }

    this.totalPages = Math.ceil(notificationsToPaginate.length / this.itemsPerPage);

    // Ensure currentPage is within valid bounds
    if (this.currentPage > this.totalPages) {
      this.currentPage = this.totalPages > 0 ? this.totalPages : 1;
    }

    const startIndex = (this.currentPage - 1) * this.itemsPerPage;
    const endIndex = startIndex + this.itemsPerPage;
    this.paginatedNotifications = notificationsToPaginate.slice(startIndex, endIndex);
  }

  nextPage() {
    if (this.currentPage < this.totalPages) {
      this.currentPage++;
      this.updatePagination();
    }
    this.scrollToTopNotification();
  }

  previousPage() {
    if (this.currentPage > 1) {
      this.currentPage--;
      this.updatePagination();
    }
    this.scrollToTopNotification();
  }

  private scrollToTopNotification() {
    const notificationsListSubContainer = document.getElementsByClassName("notificationsListSubContainer")[0];
    if (notificationsListSubContainer) {
      notificationsListSubContainer.scrollTo({
        top: 0,
        behavior: 'smooth'
      });
    }
  }

  onItemsPerPageChange() {
    this.itemsPerPage = Number(this.itemsPerPage);
    this.currentPage = 1;
    this.updatePagination();
  }

  onSearchChange(event: Event) {
    const input = event.target as HTMLInputElement;
    this.searchQuery = input.value + "";
    this.currentPage = 1;
    this.updatePagination();
  }

  removeMe(type: string) {
    if (this.inputtedParentRef) {
      this.inputtedParentRef.removeAllComponents();
    } else {
      super.remove_me(type);
    }
  }

  createComponent(name: AppComponentName, args: any) {
    const parent = this.parentRef ?? this.inputtedParentRef;
    if (parent) {
      parent.createComponent(name, args);
    }
    this.showNotifications = false;
  }
  goToFileId(notification: UserNotification) {
    //this.location.replaceState("/File/" + notification.fileId);
    if (!notification.isRead) { this.read(notification, true); }
    const parent = this.inputtedParentRef ?? this.parentRef;
    const currentComponent = parent?.componentsReferences[0];
    console.log("Current top component instance:", currentComponent?.instance, parent?.componentsReferences);
    if (currentComponent 
        && (typeof currentComponent.instance.getDirectory === 'function'
            || typeof currentComponent.instance.fileSearchComponent?.getDirectory === 'function'
        )) {
      const existing = currentComponent.instance;
      if (existing) {
        console.log("Attempting to update existing Files component with new fileId and commentId");
        try {
          const inst: any = existing;
          inst.fileId = notification.fileId;
          inst.commentId = notification.commentId;
          const savedSort = inst.sortOption;
          inst.sortOption = '';
          if (typeof inst.getDirectory === 'function') {
            inst.getDirectory(undefined, notification.fileId).then(() => {
              inst.sortOption = savedSort;
            });
          } else if (typeof inst.fileSearchComponent?.getDirectory === 'function') {
            inst.fileSearchComponent.getDirectory(undefined, notification.fileId).then(() => {
              inst.sortOption = savedSort;
            });
          }
          this.showNotifications = false;
          this.parentRef?.closeOverlay();
          return;
        } catch (e) {
          // fallthrough to createComponent if update fails
          console.error('Failed to update existing Files component:', e);
        }
      }
    }
  
    this.createComponent("Files", { "fileId": notification.fileId, "commentId": notification.commentId });
  }
  goToStoryId(notification: UserNotification) {
    if (notification.userProfileId) {
      //this.location.replaceState("/User/" + notification.userProfileId);
      this.createComponent("User", { "userId": notification.userProfileId });
    } else {
      //this.location.replaceState("/Social/" + notification.storyId);
      this.createComponent("Social", { "storyId": notification.storyId, "commentId": notification.commentId });
    }
    if (!notification.isRead) { this.read(notification, true); }
  }
  goToCryptoHub(notification?: UserNotification) {
    let selectedCoin = notification?.text?.match(/\b(XBT|BTC|XRP|SOL|ETH|XDG|Doge|Dogecoin|Ethereum|Solana)\b/i)?.[0] || 'Bitcoin';
    if (selectedCoin == "XBT" || selectedCoin == "BTC") {
      selectedCoin = "Bitcoin";
    }
    else if (selectedCoin == "SOL" || selectedCoin == "Solana") {
      selectedCoin = "Solana";
    }
    else if (selectedCoin == "XDG" || selectedCoin == "Doge" || selectedCoin == "Dogecoin") {
      selectedCoin = "Dogecoin";
    }
    else if (selectedCoin == "ETH" || selectedCoin == "Ethereum") {
      selectedCoin = "Ethereum";
    }
    console.log("opening crypto hub with ", selectedCoin);
    const options = selectedCoin ? { currentSelectedCoin: selectedCoin } : {};
    this.createComponent("Crypto-Hub", options);
  }
  goToChat(notification?: UserNotification) {
    if (!notification?.chatId) return alert("Error: Must select a user to chat!");
    if (!notification.isRead) { this.read(notification, true); }
    this.createComponent("Chat", { chatId: notification.chatId });
  }
  notificationTextLowercase(notification?: UserNotification | undefined): string {
    return notification?.text?.toLowerCase() ?? "";
  }
  viewProfileByNotification(notification?: UserNotification) {
    if (!notification) return;
    this.read(notification, true);
    const userProfileId = notification.userProfileId;
    if (userProfileId && userProfileId != 0) {
      const storyId = notification.storyId;
      const commentId = notification.commentId;
      this.parentRef?.closeOverlay();
      this.parentRef?.createComponent("User", {
        "userId": userProfileId,
        "storyId": storyId,
        "commentId": commentId,
      });
    }
  }
  async goToCommentId(notification?: UserNotification) {
    if (!notification || !notification.commentId) return;
    if (!notification.isRead) { this.read(notification, true); }
    if (notification.storyId) {
      return this.goToStoryId(notification);
    }
    if (notification.fileId) {
      return this.goToFileId(notification); 
    }

    // Comment-only deep link (e.g. a reply to a reply): resolve the parent
    // post so the comment can actually be shown.
    try {
      const parent = await this.commentService.getParentByCommentId(notification.commentId);
      if (parent?.storyId) {
        this.createComponent("Social", { "storyId": parent.storyId, "commentId": notification.commentId });
      } else if (parent?.fileId) {
        this.createComponent("Files", { "fileId": parent.fileId, "commentId": notification.commentId });
      } else if (parent?.recipeId) {
        this.createComponent("Recipe", { "recipeId": parent.recipeId, "commentId": notification.commentId });
      } else {
        alert("Could not locate the post for this comment.");
      }
    } catch (e) {
      console.error('Failed to resolve comment parent', e);
      alert("Could not locate the post for this comment.");
    }
  }
  async delete(notification?: UserNotification) {
    const parent = this.inputtedParentRef ?? this.parentRef;
    if (!parent || !parent.user || !this.notifications) return;

    if (notification) { 
      if (notification.id === undefined) return;
      this.startLoading();
      await this.notificationService.deleteNotifications(parent.user.id ?? 0, [notification.id]);
      this.notifications = this.notifications.filter(x => x.id !== notification.id);
      if (!notification.isRead) {
        this.unreadNotifications--;
      }
      this.stopLoading();
    } else {
      this.startLoading();
      let notificationsToDelete = [...this.notifications];

      if (this.filterCategory === 'Unread') {
        notificationsToDelete = notificationsToDelete.filter(n => !n.isRead);
      } else if (this.filterCategory !== 'All') {
        notificationsToDelete = notificationsToDelete.filter(n => this.getNotificationCategory(n) === this.filterCategory);
      }

      // Get only valid IDs
      const validNotifications = notificationsToDelete.filter(n => n.id !== undefined);
      const ids = validNotifications.map(n => n.id as number); // Safe cast since we filtered undefined

      if (ids.length > 0) {
        await this.notificationService.deleteNotifications(parent.user.id ?? 0, ids);

        // Remove deleted notifications
        const idSet = new Set(ids);
        this.notifications = this.notifications.filter(n => !idSet.has(n.id as number));

        // Update unread count
        this.unreadNotifications -= validNotifications.filter(n => !n.isRead).length;
      }
      this.stopLoading();
    }

    this.updateCategories(false);
    if (!notification) {
      this.filterCategory = 'All';
    }
    this.updatePagination();
    if (!notification) {
      this.scrollToTopNotification();
    }
    parent.navigationComponent?.setNotificationNumber(this.unreadNotifications);
  }
  async read(notification?: UserNotification, forceRead: boolean = false) {
    const parent = this.inputtedParentRef ?? this.parentRef;
    if (!parent || !parent.user || !this.notifications) return;

    if (notification) {
      // Single notification read/unread - ensure ID exists
      if (notification.id === undefined) return;
      this.startLoading();
      if (notification.isRead && !forceRead) {
        notification.isRead = false;
        this.unreadNotifications++;
        await this.notificationService.unreadNotifications(parent.user.id ?? 0, [notification.id]);
      } else if (!notification.isRead) {
        notification.isRead = true;
        this.unreadNotifications--;
        await this.notificationService.readNotifications(parent.user.id ?? 0, [notification.id]);
      }
      this.stopLoading();
    } else {
      // Read all or filtered notifications
      this.startLoading();
      let notificationsToRead = [...this.notifications];

      if (this.filterCategory === 'Unread') {
        notificationsToRead = notificationsToRead.filter(n => !n.isRead);
      } else if (this.filterCategory !== 'All') {
        notificationsToRead = notificationsToRead.filter(n => this.getNotificationCategory(n) === this.filterCategory);
      }

      // Get only valid unread notifications
      const unreadNotifications = notificationsToRead
        .filter(n => !n.isRead && n.id !== undefined);

      if (unreadNotifications.length > 0) {
        const ids = unreadNotifications.map(n => n.id as number);
        await this.notificationService.readNotifications(parent.user.id ?? 0, ids);

        unreadNotifications.forEach(n => n.isRead = true);
        this.unreadNotifications -= unreadNotifications.length;

        if (this.parentRef?.navigationComponent) {
          this.parentRef.navigationComponent.tradeNotifsCount = 0;
        }
      }
      this.stopLoading();
    }

    this.updateCategories(false);
    this.notificationRead.emit();
    parent.navigationComponent?.setNotificationNumber(this.unreadNotifications, notification);
  }

  notificationTextClick(notification: UserNotification) {
    if (!notification.isRead) {
      this.read(notification, true);
      if ((notification.text?.includes('Executed Trade') || notification.text?.includes('KrakenService') || notification.text?.includes('TTL'))
          && this.parentRef?.navigationComponent) {
        this.parentRef.navigationComponent.tradeNotifsCount--;
      }
    }
    if (notification.route === 'myappeals') {
      this.createComponent('Moderator', { initialTab: 'myappeals' });
      return;
    }
    if (notification.text?.toLowerCase().includes('new device logged into your account')) {
      // The alert is about a session, so open the list of sessions it names.
      this.createComponent('UpdateUserSettings', { expandActiveSessions: true });
      return;
    }
    else if (notification?.text?.toLowerCase().includes('you were slain by') || notification?.text?.toLowerCase().includes('you died') || notification?.text?.toLowerCase().includes('you killed')) {
      this.parentRef?.createComponent('Bones');
    }
    if (notification.text?.toLowerCase().includes('captured') || notification.text?.includes('base at')) {
      this.parentRef?.createComponent('Bug-Wars');
    } else if (notification.text?.includes('BugWars')) {
      this.parentRef?.createComponent('Bug-Wars');
    } else if (notification.text?.toLowerCase().includes('you vaporized')) {
      this.parentRef?.createComponent('Ender');
    } else if (notification.text?.toLowerCase().includes('lightcycle')) {
      this.parentRef?.createComponent('Ender');
    } else if (notification?.text?.toLowerCase().includes('shared a note') || notification?.text?.toLowerCase().includes('a note was shared') || notification?.text?.toLowerCase().includes('note was shared')) {
      this.parentRef?.createComponent('Notepad');
    } else if (notification.text?.includes('Executed Trade') || notification.text?.includes('KrakenService') || notification.text?.includes('TTL')) {
      this.goToCryptoHub(notification);
    } else if (notification.fileId) {
      this.goToFileId(notification)
    } else if (notification.userProfileId) {
      this.viewProfileByNotification(notification);
    } else if (notification.storyId) {
      this.goToStoryId(notification)
    } else if (notification.commentId) {
      this.goToCommentId(notification);
    } else if (notification.chatId) {
      this.goToChat(notification);
    } else if (notification?.text?.toLowerCase().includes("following")) {
      this.viewProfile(notification.fromUser,
        this.parentRef?.currentComponent,
        this.parentRef?.currentComponentParameters
      );
    } else if (notification?.text?.toLowerCase().includes("friend request")) {
      this.viewProfile(notification.fromUser,
        this.parentRef?.currentComponent,
        this.parentRef?.currentComponentParameters
      );
    }
  }

  toggleNotifications() {
    this.showNotifications = !this.showNotifications;

    if (this.inputtedParentRef) {
      if (this.showNotifications) {
        this.inputtedParentRef.showOverlay();
      } else {
        this.inputtedParentRef.closeOverlay();
      }
    }
  }
  async requestNotificationPermission() {
    const userId = this.parentRef?.user?.id;
    if (!userId || this.notificationsEnabled === false) {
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

      console.log('Current Notification Permission:', Notification.permission);

      if (Notification.permission === 'default') {
        // Ask for permission
        const permission = await Notification.requestPermission();
        console.log('User responded with:', permission);
      }

      if (Notification.permission === 'granted') {
        await this.startFirebaseRegistration();
      } else if (Notification.permission === 'denied') {
        console.log('Notification permission denied');
        this.notificationsEnabled = false;
        await this.userService.updateNotificationsEnabled(userId, false);
      }
    } catch (error) {
      console.log('Error requesting notification permission:', error);
    }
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
        console.log('FCM Installation ID:', fid);
        void this.subscribeToNotificationTopic(fid);
      });
    }
    await register(this.messaging, { vapidKey: "BOdqEEb-xWiCvKqILbKr92U6ETC3O0SmpbpAtulpvEqNMMRq79_0JidqqPgrzOLDo_ZnW3Xh7PNMwzP9uBQSCyA" });
  }

  private async subscribeToNotificationTopic(token: string) {
    this.startLoading();
    if (this.parentRef?.user?.id) {
      this.notificationService.subscribeToTopic(this.parentRef.user.id, token, "notification" + this.parentRef.user.id).then(res => {
        console.log(res);
      });
    }
    this.stopLoading();
  }

  getShowClearAll() {
    if (!this.notifications || this.notifications.length === 0) return false;

    if (this.filterCategory === 'All') {
      return this.notifications.length > 0;
    } else if (this.filterCategory === 'Unread') {
      return true; // Always show "Read All" when filtering unread notifications
    } else {
      return this.notifications.some(x => this.getNotificationCategory(x) === this.filterCategory);
    }
  }

  getShowReadAll() {
    if (!this.notifications || this.notifications.length === 0) return false;

    if (this.filterCategory === 'All') {
      return this.notifications.some(x => !x.isRead);
    } else if (this.filterCategory === 'Unread') {
      return true; // Always show "Read All" when filtering unread notifications
    } else {
      return this.notifications.some(x => !x.isRead && this.getNotificationCategory(x) === this.filterCategory);
    }
  }

  updateCategories(resetFilter: boolean = true) {
    if (!this.notifications) {
      this.categories = [
        { name: 'All', count: 0 }, 
        { name: 'Unread', count: 0 }
      ];
      if (resetFilter) this.filterCategory = 'All';
      return;
    } 

    // Calculate new counts
    const newCounts: { [key: string]: number } = {
      All: this.notifications.length,
      Unread: this.notifications.filter(n => !n.isRead).length
    };

    this.notifications.forEach(n => {
      const category = this.getNotificationCategory(n);
      newCounts[category] = (newCounts[category] || 0) + 1;
    });

    // Update categories while preserving order and existing objects where possible
    const newCategories = this.categories.map(c => {
      return { ...c, count: newCounts[c.name] || 0 };
    });

    // Add any new categories that weren't there before
    Object.keys(newCounts).forEach(name => {
      if (!newCategories.some(c => c.name === name)) {
        newCategories.push({ name, count: newCounts[name] });
      }
    });

    this.categories = newCategories;

    if (resetFilter) {
      this.filterCategory = 'All';
    }
  }

  isLoginSecurityNotification(notification: UserNotification): boolean {
    const text = notification.text?.toLowerCase() || '';
    return text.includes('logged into your account')
      || text.includes('new device')
      || text.includes('password')
      || text.includes('security question')
      || text.includes('two-factor')
      || text.includes('2fa')
      || text.includes('account locked')
      || text.includes('suspicious login')
      || text.includes('login code')
      || /\b(login|log in|sign-in|sign in)\b/.test(text);
  }

  getNotificationCategory(notification: UserNotification): string {
    const text = notification.text?.toLowerCase() || '';

    if (this.isLoginSecurityNotification(notification)) return 'Login & Security';
    // Trophies are awarded by the server with this exact wording.
    if (text.includes('awarded the trophy')) return 'Trophies';
    if (text.includes('you were slain by') || text.includes('you died') || text.includes('you killed')) return 'Bones';
    if (text.includes('executed trade') || text.includes('krakenservice') || text.includes('ttl')) return 'Crypto-Hub';
    if (text.includes('chat')) return 'Chat';
    if (!text.includes('profile') && (text.includes('post') || text.includes('comment'))) return 'Social';
    if (text.includes('profile') || text.includes('friend request') || text.includes('following')) return 'User';
    if (text.includes('bugwars') || text.includes('captured')) return 'Bug-Wars';
    if (text.includes('lightcycle') || text.includes('vaporized')) return 'Ender';
    if (text.includes('shared a note')) return 'Notepad';

    return 'Other';
  }
  get filteredNotifications(): UserNotification[] {
    if (this.filterCategory === 'All') return this.paginatedNotifications;
    if (this.filterCategory === 'Unread') return this.paginatedNotifications.filter(n => !n.isRead);
    return this.paginatedNotifications.filter(n => this.getNotificationCategory(n) === this.filterCategory);
  }
  get topIconClass() {
    let classList = [];
    if (this.notifications && this.notifications.length > 0 && this.unreadNotifications > 0) {
      classList.push("glowing");
    }
    classList.push(`notificationTopButtonSlot${this.notificationIconSlot}`);
    classList.push('notificationTopButton');
     
    return classList.join(' ');
  }
  get notificationContainerClass(): string {
    let classList = [];
    if (this.minimalInterface) {
      classList.push('notificationsList');
      classList.push('notificationsListContainer');
    }
    return classList.join(' ');
  }
  onFilterChange(event: Event): void {
    this.currentPage = 1;
    const select = event.target as HTMLSelectElement;
    this.filterCategory = select.value;
    this.updatePagination();
  }
}