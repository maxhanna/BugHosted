import { Component, ElementRef, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges, ViewChild } from '@angular/core';
import { ChildComponent } from '../child.component';
import { AppComponent } from '../app.component';
import { Topic } from '../../services/datacontracts/topics/topic';
import { FileEntry } from '../../services/datacontracts/file/file-entry';
import { TopicService } from '../../services/topic.service';
import { User } from '../../services/datacontracts/user/user';
import { NotificationService } from '../../services/notification.service';
import { ChatService } from '../../services/chat.service';
import { CommentService } from '../../services/comment.service';
import { SocialService } from '../../services/social.service';
import { Story } from '../../services/datacontracts/social/story';
import { FileComment } from '../../services/datacontracts/file/file-comment';
import { MediaSelectorComponent } from '../media-selector/media-selector.component';
import { TopicsComponent } from '../topics/topics.component';
import { EncryptionService } from '../../services/encryption.service';
import { TopicRank } from '../../services/datacontracts/topics/topic-rank';
import { UserService } from '../../services/user.service';
import { UserSettings } from '../../services/datacontracts/user/user-settings';

@Component({
  selector: 'app-text-input',
  standalone: false,
  templateUrl: './text-input.component.html',
  styleUrl: './text-input.component.css'
})
export class TextInputComponent extends ChildComponent implements OnInit, OnChanges {
  constructor(
    private topicService: TopicService,
    private notificationService: NotificationService,
    private commentService: CommentService,
    private chatService: ChatService,
    private socialService: SocialService,
    private encryptionService: EncryptionService,
    private userService: UserService
  ) { super(); }

  @Input() inputtedParentRef?: AppComponent;
  @Input() profileUser?: User;
  @Input() commentParent?: FileComment | Story | FileEntry | undefined;
  @Input() city?: string;
  @Input() country?: string;
  @Input() hide = false;
  @Input() storyId?: number = undefined
  @Input() recipeId?: number = undefined
  @Input() commentId?: number = undefined
  @Input() chatId?: number;
  @Input() messageId?: number;
  @Input() fileId?: number;
  @Input() parentClass? = "";
  @Input() attachedTopics: Array<Topic> = [];
  @Input() showTopicSelector: boolean = true;
  @Input() showTopics: boolean = true;
  @Input() saveAsStory: boolean = true;
  @Input() skipSendingNotifications: boolean = false;
  @Input() type?: "Social" | "Comment" | "Chat" | "Notepad";
  @Input() currentChatUsers?: User[];
  @Input() quoteMessage?: string;
  @Input() initialContent?: string;
  @Input() isEditing = false;
  @Input() showPostInput = false;
  @Input() hideMediaSelector = false;
  @Input() enterToPost: boolean = false;
  @Input() attachedFiles: FileEntry[] = [];
  @Input() isReplyingToSubComment?: boolean;
  @Input() postButtonText?: string;
  @Input() placeholderText?: string;
  @Output() contentPosted = new EventEmitter<{ results: any, content: any, originalContent: string }>();
  @Output() contentUpdated = new EventEmitter<{ results: any, content: any, originalContent: string }>();
  @Output() cancelEdit = new EventEmitter<void>();
  @Output() selectFileEvent = new EventEmitter<FileEntry[]>();
  @Output() topicClicked = new EventEmitter<Topic[] | undefined>();
  @Output() topicAdded = new EventEmitter<Topic[]>();
  @Output() topicIgnored = new EventEmitter<Topic[] | null>();

  @ViewChild('mediaSelector') mediaSelector!: MediaSelectorComponent;
  @ViewChild('topicSelector') topicSelector!: TopicsComponent;
  @ViewChild('postInput') postInput!: ElementRef<HTMLInputElement>;
  @ViewChild('postTextArea') postTextArea!: ElementRef<HTMLTextAreaElement>;

  isTopicsPanelOpen = false;
  visibility: 'public' | 'following' | 'self' = 'public';
  eachAttachmentSeperatePost = false;
  isPostOptionsPanelOpen = false;
  isAppFormattingOptionsOpen = false;
  isComponentPanelOpen = false;
  topTopics?: TopicRank[] | null = [];
  ignoredTopics?: Topic[] | null = [];
  favTopics?: Topic[] | null = [];
  showHelpPopup: boolean = false;
  highlightTopicsButton: boolean = false;
  isPostLoading: boolean = false;
  // Preserve the existing private-by-default behavior until the user changes
  // the setting in User Settings.
  socialPostsEncrypted = false;
  private socialSettingsReady: Promise<void> = Promise.resolve();

  // Prevent duplicate posts: simple debounce and in-flight guard
  _isPosting: boolean = false;
  private _postDebounceMs: number = 1500;
  private _lastPostTime: number = 0;

  ngOnInit() {
    if (this.inputtedParentRef) {
      this.parentRef = this.inputtedParentRef;
    }
    if (this.parentRef?.user?.id && this.type == "Social") {
      this.socialSettingsReady = this.userService.getUserSettings(this.parentRef.user.id).then((settings: UserSettings | undefined) => {
        this.socialPostsEncrypted = settings?.socialPostsEncrypted ?? false;
      }).catch(() => { /* retain the opt-in default */ });
      this.topicService.getFavTopics(this.parentRef.user).then(res => this.favTopics = res);
      this.topicService.getIgnoredTopics(this.parentRef.user).then(res => this.ignoredTopics = res);
    }
    this.topicService.getTopStoryTopics().then(res => {
      if (res) {
        this.topTopics = res;
      }
    });
  }

  // Update existing content (comment, story, chat)
  async update() {
    if (this.type === 'Social') await this.socialSettingsReady;
    const parent = this.parentRef;
    const user = parent?.user ?? new User(0, "Anonymous");
    const sessionToken = await parent?.getSessionToken();
    const updatedText = this.textarea.value?.trim() || '';

    try {
      this.startLoading();
      const encrypted = this.encryptContent(updatedText);
      if (this.type === 'Comment') {
        // update comment (service expects userId, commentId, text)
        const result = await this.commentService.editComment(user.id ?? 0, this.commentId ?? 0, encrypted);
        // include any selected files in the update payload; some servers will accept a separate files update
        const selectedFiles = this.mediaSelector?.selectedFiles ?? [];
        // Try to update files for the comment if any were selected
        try {
          if (selectedFiles && selectedFiles.length > 0) {
            // call comment service file update (added below in service)
            await this.commentService.editCommentFiles(user.id ?? 0, this.commentId ?? 0, selectedFiles);
          }
        } catch (fileErr) {
          console.warn('Failed to update comment files during edit', fileErr);
        }

        this.contentUpdated.emit({ results: result, content: { commentText: updatedText, selectedFiles: selectedFiles }, originalContent: updatedText });
        return result;
      } else if (this.type === 'Social') {
        // update story
        const storyPayload: any = { id: this.storyId, storyText: encrypted, user: user };
        const result = await this.socialService.editStory(user.id ?? 0, storyPayload, sessionToken ?? '');
        // update story files if media selector has selections
        const selectedFiles = this.mediaSelector?.selectedFiles ?? [];
        try {
          if (selectedFiles && selectedFiles.length > 0) {
            await this.socialService.editStoryFiles(user.id ?? 0, this.storyId ?? 0, selectedFiles, sessionToken ?? '');
          }
        } catch (fileErr) {
          console.warn('Failed to update story files during edit', fileErr);
        }
        this.contentUpdated.emit({ results: result, content: { storyText: updatedText, selectedFiles: selectedFiles }, originalContent: updatedText });
        return result;
      } else if (this.type === 'Chat') {
        // update chat message: use messageId when provided (the id of the message being edited).
        const targetMessageId = this.messageId ?? this.chatId ?? 0;
        const result = await this.chatService.editMessage(targetMessageId, user.id ?? 0, encrypted);
        const selectedFiles = this.mediaSelector?.selectedFiles ?? [];
        try {
          if (selectedFiles && selectedFiles.length > 0) {
            await this.chatService.editMessageFiles(targetMessageId, user.id ?? 0, selectedFiles);
          }
        } catch (fileErr) {
          console.warn('Failed to update chat message files during edit', fileErr);
        }
        this.contentUpdated.emit({ results: result, content: { chatText: encrypted, selectedFiles: selectedFiles }, originalContent: updatedText });
        return result;
      } else if (this.type === 'Notepad') {
        // Notepad content is owned by the parent form, so emit the edited text
        // without sending it to a separate persistence endpoint.
        const result = { originalContent: updatedText };
        this.contentPosted.emit({ results: true, content: result, originalContent: updatedText });
        return result;
      }
    }
    catch (err) {
      console.error('Update failed', err);
      throw err;
    }
    finally {
      this.stopLoading();
    }
    return null;
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['quoteMessage'] && changes['quoteMessage'].currentValue) {
      const quote = changes['quoteMessage'].currentValue;
      const current = this.textarea?.value || '';
      console.log("quoteMessage changed: ", this.quoteMessage);
      this.showPostInput = true;
      setTimeout(() => {
        this.textarea.value = quote + current;
        this.textarea.scrollIntoView({ behavior: 'smooth', block: 'center' });
        this.textarea.focus();
        setTimeout(() => {
          this.textarea.scrollTop = this.textarea.scrollHeight;
        }, 50);
        this.quoteMessage = undefined;
      }, 100);
    }
    // If initialContent is provided (even on first change), populate the textarea so
    // editing an existing comment that only contains attachments still shows the edit UI.
    if (changes['initialContent'] && changes['initialContent'].currentValue !== undefined) {
      const val = changes['initialContent'].currentValue as string | undefined;
      if (val !== undefined) {
        setTimeout(() => {
          this.showPostInput = true;
          try {
            if (this.textarea) {
              this.textarea.value = val;
              this.textarea.focus();
            }
          } catch (e) {
            // ignore if DOM not ready
          }
        }, 50);
      }
    }
  }

  onTopicAdded(event: Topic[] | undefined) {
    this.attachedTopics = event ?? [];
    this.topicAdded.emit(this.attachedTopics);
    this.highlightTopicsButton = this.getButtonHighlightState();
    this._isPosting = false;
    console.log("topic added");
  }

  onTopicClicked(event: Topic[] | undefined) {
    this.highlightTopicsButton = this.getButtonHighlightState();
    this.attachedTopics = event ?? [];
    this.topicClicked.emit(this.attachedTopics);
    console.log("topic clicked");
  }

  onAddTopicClicked(topic: Topic) {
    console.log("Topic clicked: ", [...this.attachedTopics, topic]);
    return this.onTopicClicked([...this.attachedTopics, topic]);
  }

  async post() {
    this.isPostLoading = true;
    // Debounce / guard: ignore if a post is already in progress or last post was very recent
    const now = Date.now();
    if (this._isPosting) {
      console.warn('Post already in progress; ignoring duplicate call');
      this.isPostLoading = false;
      return;
    }
    if (now - this._lastPostTime < this._postDebounceMs) {
      console.warn('Post ignored due to debounce window');
      this.isPostLoading = false;
      return;
    }
    // mark as posting and record time
    this._isPosting = true;
    this._lastPostTime = now;

    console.log("Posting...");
    const text = this.textarea.value?.trim() || '';
    this.attachedFiles = this.mediaSelector?.selectedFiles ?? [];
    this.attachedTopics = this.topicSelector?.attachedTopics ?? this.attachedTopics;
    this.highlightTopicsButton = false;

    if (this.type === 'Social' && this.showTopics && !this.profileUser && (!this.attachedTopics || this.attachedTopics.length === 0)) {
      this.parentRef?.showNotification('Please select at least one topic before posting to the feed.');
      this.highlightTopicsButton = true;
      this.isTopicsPanelOpen = true;
      this._isPosting = false;
      this.isPostLoading = false;
      this.parentRef?.showOverlay();
      return;
    }

    if (!text && (!this.attachedFiles || this.attachedFiles.length === 0)) {
      alert("Message contents are empty!");
      this._isPosting = false;
      this.isPostLoading = false;
      return;
    }

    this.startLoading();
    try {
      if (this.type === 'Social') await this.socialSettingsReady;
      const parent = this.parentRef;
      const user = parent?.user ?? new User(0, "Anonymous");
      parent?.updateLastSeen();
      const sessionToken = await parent?.getSessionToken();

      // Handle attachments based on eachAttachmentSeperatePost
      const filesToPost = this.eachAttachmentSeperatePost && this.attachedFiles.length > 0
        ? this.attachedFiles.map(file => [file]) // Separate each file into its own array
        : [this.attachedFiles]; // Single array with all files (or empty array if no files)

      // Ensure at least one post is made even if there are no files
      if (filesToPost.length === 0) {
        filesToPost.push([]);
      }

      for (const files of filesToPost) {
        let results = undefined;
        let content = undefined;
        let originalContent = "";

        let derivedIds: { userProfileId?: number, storyId?: number, recipeId?: number, fileId?: number, commentId?: number } | undefined = undefined;
        let skipNotifications = false;
        if (this.type == "Social" && this.saveAsStory) {
          content = await this.createStory(files);
          originalContent = content.originalContent;
          derivedIds = {
            userProfileId: content.story?.profileUserId ?? this.profileUser?.id ?? undefined,
            storyId: this.storyId ?? content.story?.id ?? undefined,
            fileId: this.fileId ?? content.story?.fileId ?? undefined,
            commentId: undefined
          };
          results = await this.socialService.postStory(user.id ?? 0, content.story, sessionToken ?? "");
        } else if (this.type == "Social") {
          originalContent = this.parentRef?.replaceEmojisInMessage(this.textarea.value?.trim() || '') ?? '';
          content = { originalContent: originalContent };
          results = true;
          skipNotifications = true;
        } else if (this.type == "Comment") {
          const commentStart = Date.now();
          content = await this.createComment(files);
          originalContent = content.originalContent;
          derivedIds = {
            userProfileId: content.comment?.userProfileId ?? this.profileUser?.id ?? undefined,
            storyId: this.storyId ?? content.comment?.storyId ?? undefined,
            recipeId: this.recipeId ?? content.comment?.recipeId ?? undefined,
            fileId: this.fileId ?? content.comment?.fileId ?? undefined,
            commentId: this.commentId ?? content.comment?.commentId ?? undefined
          };
          try {
            results = await this.commentService.addComment(
              content.comment.commentText ?? "",
              user?.id,
              this.fileId ?? content.comment.fileId,
              this.storyId ?? content.comment.storyId,
              this.recipeId ?? content.comment.recipeId,
              this.commentId ?? content.comment.commentId,
              content.comment.userProfileId ?? this.profileUser?.id,
              content.comment.commentFiles,
              content.comment.city,
              content.comment.country,
              content.comment.ip,
            );
          } catch (err) {
            throw err; // rethrow to be caught by outer try/catch
          }
        } else if (this.type == "Chat") {
          content = await this.createChatMessage(files);
          originalContent = content.originalContent;
          derivedIds = {};
          // Optimistic chat send: paint the bubble and clear the composer
          // immediately — the network round-trip runs in the background and the
          // chat component reconciles ids/ordering via its history refetch. The
          // old flow only cleared the input after the server responded, which
          // made sends feel laggy and left the text stuck on slower links.
          this.contentPosted.emit({ results: true, content: content, originalContent: originalContent });
          this.clearInputs();
          this.showPostInput = false;
          results = await this.chatService.sendMessage(user?.id ?? 0, content.chatUsersIdsArray, this.chatId, content.msg, files);
          if (results && !skipNotifications && !this.skipSendingNotifications) {
            this.createNotifications({ results: results, originalContent: originalContent }, derivedIds);
          }
        }

        const isNotepad = this.type === "Notepad";
        if ((results || isNotepad) && this.type !== "Chat") {
          const resultData = { results: results, content: content, originalContent: originalContent };
          this.contentPosted.emit(resultData);
          if (!skipNotifications && !this.skipSendingNotifications) {
            this.createNotifications(resultData, derivedIds);
          }
        } else if (!results && !isNotepad) {
          parent?.showNotification("Error: No response from server.");
        }
      }

      if (this.type != "Notepad") { 
        this.clearInputs();
        this.showPostInput = false;
      }
    } catch (error) {
      console.error("Error while posting:", error);
      this.parentRef?.showNotification("An unexpected error occurred.");
    } finally {
      this.stopLoading();
      this._isPosting = false;
      this.isPostLoading = false;
      setTimeout(() => {
        this.textarea.focus();
      }, 50);
    }
  }

  get textarea(): HTMLTextAreaElement | HTMLInputElement {
    let element: HTMLTextAreaElement | HTMLInputElement | null = null;
    // Both fields stay mounted (visibility is CSS-toggled), so return whichever
    // is the ACTIVE one — reading the hidden sibling would see stale/empty text.
    if (this.showPostInput) {
      element = this.postTextArea?.nativeElement ?? null;
    }
    if (!element) {
      element = this.postInput?.nativeElement ?? null;
    }

    if (!element) {
      console.warn('Textarea element not found');
    }

    return element!;
  }
  async createNotifications(results: { results: any, originalContent: string }, ids?: { userProfileId?: number, storyId?: number, recipeId?: number, fileId?: number, commentId?: number }) {
    const parent = this.parentRef;
    const user = parent?.user;
    // if component has an explicit storyId, prefer and propagate it into ids so downstream code sees it
    if (this.storyId !== undefined) {
      ids = ids ?? {};
      ids.storyId = this.storyId;
    }
    // Track all users notified in this call
    const notifiedUserIds = new Set<number>();
    if (parent && user) {
      const mentionedUsers = (this.type == "Social" || this.type == "Comment") ? await parent.getUsersByUsernames(results.originalContent) || [] : [];
      const mentionedUserIds = (mentionedUsers || []).map(x => x.id).filter((id): id is number => typeof id === 'number' && id > 0);
      const mentionedSet = new Set<number>(mentionedUserIds as number[]);
      const replyingToUser = this.commentParent?.user;
      const { isStory, isFile, isComment } = this.getParentType();
      // prefer component-provided storyId, then ids param, then server result (check PascalCase), then fallbacks
      const storyIdFromResults = (results && (results as any).results) ? ((results as any).results.StoryId ?? (results as any).results.storyId) : undefined;
      const storyIdToUse = this.storyId ?? ids?.storyId ?? storyIdFromResults ?? (isStory ? this.commentParent?.id : undefined);

      // Profile user notification
      if (this.profileUser?.id && this.profileUser.id != user.id && !mentionedSet.has(this.profileUser.id) && !notifiedUserIds.has(this.profileUser.id)) {            const notificationData: any = {
              fromUserId: user.id,
              toUserIds: [this.profileUser.id],
              message: "New post on your profile!",
              userProfileId: ids?.userProfileId ?? this.profileUser.id,
              recipeId: ids?.recipeId
            };
        this.notificationService.createNotifications(notificationData);
        notifiedUserIds.add(this.profileUser.id);
      }
      // Mentioned users notification
      if ((this.type == "Social" || this.type == "Comment") && mentionedUsers && mentionedUsers.length > 0) {
        const uniqueMentioned = mentionedUserIds.filter(id => !notifiedUserIds.has(id));
        if (uniqueMentioned.length > 0) {
          const notificationData: any = {
            fromUserId: user.id,
            toUserIds: uniqueMentioned,
            message: "You were mentioned by " + (user?.username ?? 'Anonymous') + "!",
            userProfileId: ids?.userProfileId ?? undefined,
            storyId: storyIdToUse,
            recipeId: ids?.recipeId ?? undefined,
            fileId: ids?.fileId ?? results.results?.fileId ?? (isFile ? this.commentParent?.id : undefined),
            commentId: ids?.commentId ?? results.results?.commentId ?? (isComment ? this.commentParent?.id : undefined),
          };
          this.notificationService.createNotifications(notificationData);
          uniqueMentioned.forEach(id => notifiedUserIds.add(id));
        }
        let notificationMessage = results.results;
        if (results.results.message) {
          notificationMessage = results.results.message;
        }
        parent.showNotification(notificationMessage);
      }
      // Replying to user notification
      if (this.type == "Comment") {
        const fromUserId = user?.id ?? 0;
        const toUserIds = [replyingToUser?.id ?? 0].filter(id => id != fromUserId && !notifiedUserIds.has(id));
        if (replyingToUser?.id && toUserIds.length > 0) {
          const filteredToUserIds = toUserIds.filter(id => !mentionedSet.has(id));
          if (filteredToUserIds.length > 0) {
            let message = results.originalContent.length > 50 ? results.originalContent.slice(0, 50) + "…" : results.originalContent;
            const notificationData = {
              fromUserId: fromUserId,
              toUserIds: filteredToUserIds,
              message: message,
              storyId: storyIdToUse,
              recipeId: ids?.recipeId ?? undefined,
              fileId: ids?.fileId ?? results.results?.fileId ?? (isFile ? this.commentParent?.id : undefined),
              commentId: ids?.commentId ?? results.results?.commentId ?? (isComment ? this.commentParent?.id : undefined),
              userProfileId: ids?.userProfileId ?? this.profileUser?.id,
            };
            this.notificationService.createNotifications(notificationData);
            filteredToUserIds.forEach(id => notifiedUserIds.add(id));
          }
        }
        // Thread participants notification
        if (isComment) { // send it to everyone else involved in the thread except the user who made the comment, the replyingToUser, and any mentioned users
          try {
            const threadRoot = this.commentParent as FileComment | undefined;
            const participantIds = new Set<number>();

            const collect = (c?: FileComment) => {
              if (!c) return;
              if (c.user?.id) participantIds.add(c.user.id);
              if (c.comments && c.comments.length) {
                for (const sub of c.comments) {
                  collect(sub);
                }
              }
            };
            collect(threadRoot);
            const posterId = user?.id ?? 0;
            if (posterId) participantIds.delete(posterId);
            if (replyingToUser?.id) participantIds.delete(replyingToUser.id);
            for (const m of mentionedSet) participantIds.delete(m);
            for (const n of notifiedUserIds) participantIds.delete(n);

            const notifyIds = Array.from(participantIds).filter(id => typeof id === 'number' && id > 0);
            if (notifyIds.length > 0) {
              const message = results.originalContent.length > 50 ? results.originalContent.slice(0, 50) + '…' : results.originalContent;
              const threadNotification = {
                fromUserId: posterId,
                toUserIds: notifyIds,
                message,
                storyId: storyIdToUse,
                recipeId: ids?.recipeId ?? undefined,
                fileId: this.fileId ?? ids?.fileId ?? results.results?.fileId ?? (isFile ? this.commentParent?.id : undefined),
                commentId: this.commentId ?? ids?.commentId ?? results.results?.commentId ?? (isComment ? this.commentParent?.id : undefined),
                userProfileId: ids?.userProfileId ?? this.profileUser?.id,
              };
              this.notificationService.createNotifications(threadNotification);
              notifyIds.forEach(id => notifiedUserIds.add(id));
            }
          } catch (e) {
            console.warn('Failed to notify thread participants:', e);
          }
        }
      }
      // Chat notification
      if (this.type == "Chat") {
        const chatUserIds = this.currentChatUsers!.filter(x => x.id != (user?.id ?? 0)).map(x => x.id ?? 0).filter(id => !notifiedUserIds.has(id));
        if (chatUserIds.length > 0) {
          this.notificationService.createNotifications({
            fromUserId: user?.id ?? 0,
            toUserIds: chatUserIds,
            message: 'New chat message from ' + (user?.username ?? 'Anonymous') + '!',
            chatId: this.chatId
          });
          chatUserIds.forEach(id => notifiedUserIds.add(id));
        }
      }
    }
  }

  clearInputs() {
    this.attachedFiles = [];
    this.attachedTopics = [];
    this.textarea.value = '';
    this.eachAttachmentSeperatePost = false;
    this.mediaSelector.removeAllFiles();
    this.topicSelector?.removeAllTopics();
  }
  showTopicsPanel() { 
    this.isTopicsPanelOpen = true; 
    this.parentRef?.showOverlay(); 
  }
  closeTopicsPanel() {
    this.isTopicsPanelOpen = false; 
    this.parentRef?.closeOverlay();
  }
  getOptionsCount() {
    let count = 0;
    if (this.eachAttachmentSeperatePost) count++;
    return count;
  }

  showPostOptionsPanel() {
    if (this.isPostOptionsPanelOpen) {
      this.closePostOptionsPanel();
      const parent = this.parentRef;
      parent?.closeOverlay();
      return;
    }
    this.isPostOptionsPanelOpen = true; 
    this.parentRef?.showOverlay();
  }
  closePostOptionsPanel() {
    this.isPostOptionsPanelOpen = false;
    const parent = this.parentRef;
    parent?.closeOverlay();
  }
  removeIgnoredTopic(topic: Topic) {
    console.log(topic); 
    if (this.parentRef?.user?.id) {
      this.topicService.removeIgnoredTopic(this.parentRef.user.id, [topic.id]).then(res => {
        if (res) {
          this.parentRef?.showNotification(res.message);
          if (res.success) {
            this.ignoredTopics = res.remainingIgnoredTopics;
          }
        }
      });
    }
  }

  addFavouriteTopic() { 
    if (this.parentRef?.user?.id) {
      this.topicService.addFavTopic(this.parentRef.user.id, this.attachedTopics).then(res => {
        if (res) {
          this.parentRef?.showNotification(res.message);
          if (res.success) {
            this.favTopics = res.allFavoriteTopics;
          }
        }
      });
    }
  }

  selectFile(files: FileEntry[]) {
    if (files) {
      this.attachedFiles = files.flatMap(fileArray => fileArray);
    }
  }

  getNonFavoriteTopics(): Topic[] {
    if (!this.attachedTopics || !this.favTopics) return [];

    return this.attachedTopics.filter(attachedTopic =>
      !this.favTopics?.some(favTopic => favTopic.id === attachedTopic.id)
    );
  }
  removeFavTopic(topic: Topic) {
    if (this.parentRef?.user?.id) {
      this.topicService.removeFavTopic(this.parentRef.user.id, [topic.id]).then(res => {
        if (res) {
          this.parentRef?.showNotification(res.message);
          if (res.success) {
            this.favTopics = res.remainingFavoriteTopics;
          }
        }
      });
    }
  }
  ignoreTopic(topic: Topic) {
    if (this.parentRef?.user?.id) {
      this.topicService.addIgnoredTopic(this.parentRef.user.id, topic).then(res => {
        if (res && this.parentRef) {
          this.parentRef.showNotification(res.message);
          if (res.success) {
            this.ignoredTopics = res.allIgnoredTopics;
            this.closePostOptionsPanel();
            this.topicIgnored.emit(this.ignoredTopics);
            this.clickedTopic(undefined);
          }
        }
      });
    }
  }

  private getParentType() {
    if (!this.commentParent) {
      return { isStory: false, isFile: false, isComment: false };
    }

    const isStory =
      (this.commentParent as Story).storyText !== undefined ||
      (this.commentParent as Story).storyFiles !== undefined ||
      this.commentParent instanceof Story;

    const isFile =
      (this.commentParent as FileEntry).givenFileName !== undefined ||
      (this.commentParent as FileEntry).fileName !== undefined ||
      this.commentParent instanceof FileEntry;

    const isComment =
      (this.commentParent as FileComment).commentText !== undefined ||
      (this.commentParent as FileComment).commentFiles !== undefined ||
      this.commentParent instanceof FileComment;

    return { isStory, isFile, isComment };
  }

  private async createStory(files?: FileEntry[]): Promise<{ story: Story, originalContent: string }> {
    const location = await this.parentRef?.getLocation();
    const originalContent = this.parentRef?.replaceEmojisInMessage(this.textarea.value?.trim() || '') ?? '';
    const storyObj: any = {
      id: 0,
      user: this.parentRef?.user!,
      storyText: this.encryptContent(originalContent),
      fileId: null,
      date: new Date(),
      upvotes: 0,
      downvotes: 0,
      commentsCount: 0,
      storyComments: undefined,
      metadata: undefined,
      storyFiles: files ?? this.attachedFiles,
      storyTopics: this.attachedTopics,
      profileUserId: this.profileUser?.id,
      chatId: this.chatId,
      // Group-board posts are always public so every member can see them regardless of the poster's personal default.
      visibility: this.chatId ? 'public' : this.visibility,
      city: location?.city,
      country: location?.country,
      ip: location?.ip
    };
    return { story: storyObj as Story, originalContent: originalContent };
  }

  private async createComment(files?: FileEntry[]): Promise<{ comment: FileComment, originalContent: string }> {
    const commentsWithEmoji = this.parentRef?.replaceEmojisInMessage(this.textarea.value?.trim() || '') || '';
    const { isStory, isFile, isComment } = this.getParentType();

    console.log("Creating comment for:", this.commentParent);
    console.log("Is Story:", isStory, "Is File:", isFile, "Is Comment:", isComment);

    const currentDate = new Date();
    const location = await this.parentRef?.getLocation();
    const tmpComment = new FileComment();

    tmpComment.user = this.parentRef?.user ?? new User(0, "Anonymous");
    tmpComment.commentText = this.encryptContent(commentsWithEmoji);
    tmpComment.date = currentDate;
    tmpComment.fileId = this.fileId ?? (isFile ? this.commentParent?.id : undefined);
    tmpComment.storyId = this.storyId ?? (isStory ? this.commentParent?.id : undefined);
    tmpComment.recipeId = this.recipeId ?? undefined;
    tmpComment.commentId = this.commentId ?? (isComment ? this.commentParent?.id : undefined);
    tmpComment.commentFiles = files ?? this.attachedFiles;
    tmpComment.country = location?.country;
    tmpComment.city = location?.city;
    tmpComment.userProfileId = this.profileUser?.id;
    tmpComment.ip = location?.ip;
    return { comment: tmpComment, originalContent: commentsWithEmoji };
  }

  private async createChatMessage(files?: FileEntry[]): Promise<{ msg: string, chatUsersIdsArray: number[], originalContent: string }> {
    const user = this.parentRef?.user;
    const originalContent = this.parentRef?.replaceEmojisInMessage(this.textarea.value?.trim() || '') ?? '';
    const msg = this.encryptContent(originalContent);
    let chatUsersIds = new Set(this.currentChatUsers!.map(u => u.id ?? 0));
    if (user?.id) {
      chatUsersIds.add(user.id);
    }
    const chatUsersIdsArray = [...chatUsersIds];
    return { msg, chatUsersIdsArray, originalContent };
  }


  encryptContent(msg: string) {
    try { 
      let id: number | undefined = undefined;
      if (this.type == "Chat") {
        id = this.chatId;
      } else {
        id = this.parentRef?.user?.id ?? 0;
      }

      if (id === undefined || id === null) {
        return msg;
      }
      if (this.type === "Social" && !this.socialPostsEncrypted) {
        return msg;
      }
      return this.encryptionService.encryptContent(msg, (id + "").trim());
    } catch (error) {
      console.error('Encryption error:', error);
      return msg;
    }
  }
  prepPostTextArea() {
    clearTimeout(this.debounceTimer);
    if (this.showPostInput) return; // already expanded — focus/click can double-fire
    // Snapshot what the user typed in the currently visible field, reveal the
    // textarea, and carry the text + focus across. Both fields stay mounted
    // (CSS-toggled) so focus moves without destroying the element — which is
    // what used to close/reopen the mobile keyboard twice per tap.
    const savedVal = this.textarea.value ?? '';
    // Reveal the textarea and move focus onto it BEFORE Angular hides the
    // single-line input on the next change-detection tick. The focused element
    // therefore never becomes display:none — which is what used to close the
    // mobile keyboard and make the drawer pop open twice per tap.
    const target = this.postTextArea?.nativeElement;
    const source = this.postInput?.nativeElement;
    if (target) {
      target.classList.remove('input-hidden');
      target.value = savedVal;
    }
    // The single-line input is never destroyed now (CSS-toggled), so clear it
    // after the copy — otherwise its stale text resurfaces on the next expand.
    if (source) source.value = '';
    this.showPostInput = true;
    if (target && target.isConnected) {
      target.focus();
      target.scrollTop = target.scrollHeight;
      // Insurance: some mobile browsers drop a programmatic focus issued
      // synchronously inside another element's focus dispatch — if so, retry
      // on the next frame (the textarea is already visible by then).
      if (document.activeElement !== target) {
        requestAnimationFrame(() => {
          if (target.isConnected) target.focus();
        });
      }
    }
  }

  // Workaround for Firefox dragging interference: when textarea is focused, disable dragstart so text selection works.
  isFocused: boolean = false;

  onTextFocus() {
    this.isFocused = true;
  }

  onTextBlur() {
    this.isFocused = false;
  }

  onDragStart(event: DragEvent) {
    // If focused (user is typing/selecting), prevent dragging to allow selection in Firefox.
    if (this.isFocused) {
      try { event.preventDefault(); } catch { /* ignore */ }
    }
  }
  onKeyDown(event: KeyboardEvent) {
    if (this.enterToPost) {
      if (event.key === 'Enter' && !event.ctrlKey && !event.shiftKey) {
        event.preventDefault();
        clearTimeout(this.debounceTimer);
        if (!this.isEditing) {
          this.debounceTimer = setTimeout(() => {
            this.post();
          }, 100);
        } else if (this.isEditing) {
          this.debounceTimer = setTimeout(() => {
            this.update();
          }, 100);
        }
      }
      else if (event.ctrlKey && event.key === 'Enter') {
        event.preventDefault();
        const textarea = this.textarea;
        const start = textarea.selectionStart ?? 0;
        const end = textarea.selectionEnd ?? 0;
        textarea.value =
          textarea.value.substring(0, start) + "\n" + textarea.value.substring(end);
        textarea.selectionStart = textarea.selectionEnd = start + 1;
      }
    } else {
      if (event.ctrlKey && event.key === 'Enter') {
        event.preventDefault();
        clearTimeout(this.debounceTimer);
        if (!this.isEditing) {
          this.debounceTimer = setTimeout(() => {
            this.post();
          }, 100);
        } else if (this.isEditing) {
          this.debounceTimer = setTimeout(() => {
            this.update();
          }, 100);
        }
      }
    }
    this.hapticFeedback();
  }

  private hapticFeedback() {
    if (this.onMobile() && "vibrate" in navigator) {
      navigator.vibrate(30);
    }
  }
  onExpandingCrawlerPanel(event: boolean) {
    this.closePostOptionsPanel();
    this.isAppFormattingOptionsOpen = event;
  }
  onExpandingEmojiPanel(event: boolean) {
    this.closePostOptionsPanel();
    this.isAppFormattingOptionsOpen = event;
  }
  onExpandingComponentPanel(event: boolean) {
    this.closePostOptionsPanel();
    this.isComponentPanelOpen = event;
  }
  clickedTopic(event: Topic[] | undefined) {
    this.topicClicked.emit(event);
    this.closeTopicsPanel();
    this.highlightTopicsButton = this.getButtonHighlightState();
  }
  clickedTopicRank(event: TopicRank) {
    const tmpTopic = { id: event.topicId, topicText: event.topicName } as Topic;
    this.topicClicked.emit([tmpTopic]);
    this.onAddTopicClicked(tmpTopic);
    this.closeTopicsPanel();
    this.highlightTopicsButton = this.getButtonHighlightState();
  }
  showHelp() {
    this.closePostOptionsPanel();
    setTimeout(() => { this.showHelpPopup = true; this.parentRef?.showOverlay(); }, 50);
  }
  closeHelp() {
    this.showHelpPopup = false;
    this.parentRef?.closeOverlay();
  }
  getButtonHighlightState(): boolean {
    return this.type == "Social"
     && this.showTopics
     && !this.profileUser 
     && !(this.attachedTopics && this.attachedTopics.length > 0)
     && (this.textarea.value.trim().length > 0 || (this.attachedFiles && this.attachedFiles.length > 0));
  }

  onVisibilityChange(event: Event) {
    const val = (event.target as HTMLSelectElement | null)?.value;
    if (val === 'public' || val === 'following' || val === 'self') {
      this.visibility = val;
    }
  }
}
