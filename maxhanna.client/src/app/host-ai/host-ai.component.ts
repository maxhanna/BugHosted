import { Component, ViewChild, ElementRef, OnDestroy, ChangeDetectorRef, Input, OnInit, AfterViewInit } from '@angular/core';
import { AiService, HostAiStoredChat } from '../../services/ai.service';
import { ChildComponent } from '../child.component';
import { User } from '../../services/datacontracts/user/user';
import { SpeechRecognitionComponent } from '../speech-recognition/speech-recognition.component';
import { FileEntry } from '../../services/datacontracts/file/file-entry';
import { MediaSelectorComponent } from '../media-selector/media-selector.component';
import { AppComponent } from '../app.component';

type PictureIntent = 'draw' | 'edit' | 'chat';

export class AIMessage { sender?: string; message: any; kind?: string; attachedImage?: string; createdAt?: number; durationMs?: number; pictureProgress?: number; pictureHasEstimate?: boolean; pictureLive?: boolean; pictureProgressText?: string };

/** One saved HostAI conversation, shown as a tab. */
export interface HostAiConversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: AIMessage[];
  memory: string[];
  medical: { role: string; content: any }[];
}

@Component({
  selector: 'app-host-ai',
  templateUrl: './host-ai.component.html',
  styleUrl: './host-ai.component.css',
  standalone: false
})
export class HostAiComponent extends ChildComponent implements OnInit, AfterViewInit, OnDestroy {
  constructor(
    private aiService: AiService, 
    private cdr: ChangeDetectorRef
  ) { super(); }

  selectedFile?: FileEntry;
  isShowingHelpPopup: boolean = false;
  userMessage: string = '';
  chatMessages: AIMessage[] = [];
  hostName: string = "Host";

  aiMode: 'general' | 'medical' = 'medical';
  capturedImage: string | null = null;
  medicalChatHistory: { role: string; content: any }[] = [];

  // Saved conversations, newest first. Each tab is one conversation, stored in
  // this browser under the signed-in user's id.
  chatHistory: HostAiConversation[] = [];
  activeConversationId: string | null = null;
  private historySaveTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingServerSave: Promise<void> | null = null;
  private pictureProgressTimer: ReturnType<typeof setInterval> | null = null;
  private pictureProgressPoll: ReturnType<typeof setInterval> | null = null;
  private pictureProgressRun = 0;
  private loadedHistoryKey = '';

  // Streaming state for the general assistant: while a reply is being
  // streamed we show a live status (thinking… → streaming…) and a Cancel
  // button that aborts the fetch so long answers can be interrupted.
  isStreaming = false;
  isClassifying = false;
  hasReceivedToken = false;
  private streamAbortController: AbortController | null = null;

  get canSend(): boolean {
    if (this.isClassifying) return false;
    if (this.aiMode === 'medical') {
      return !!this.userMessage.trim() || !!this.capturedImage;
    }
    return !!this.userMessage.trim() || !!this.selectedFile;
  }

  responseLength? = 200;
  isMenuOpen = false;
  menuTab: 'general' | 'history' = 'history';
  startedTalking = false;
  tmpStartTalkingVariable = false;
  private utterance: SpeechSynthesisUtterance | null = null;
  private engineeredText: string = ". (previous message history: ";
  private savedMessageHistory: string[] = [];
  speechRecognitionUnavailable?: boolean = undefined;

  @ViewChild('chatInput') chatInput!: ElementRef<HTMLInputElement>;
  @ViewChild('chatContainer') chatContainer!: ElementRef<HTMLDivElement>;
  @ViewChild(SpeechRecognitionComponent) speechRecognitionComponent?: SpeechRecognitionComponent;
  @ViewChild(MediaSelectorComponent) fileSelector?: MediaSelectorComponent;

  // ── Embeddable mode (e.g. the crawler's AI search popup) ──
  // Pass an explicit AppComponent ref when HostAI is embedded inside another
  // component (parentRef is otherwise only set by the dynamic component host).
  @Input() inputtedParentRef?: AppComponent;
  // When set, the message is preloaded into the input and auto-sent once the
  // view is ready, so an embedded HostAI instantly answers the given query.
  @Input() preloadedMessage?: string;
  // Hide the title bar (and its remove_me close button) when embedded in a
  // popup that manages its own header/close.
  @Input() embedded = false;
  // Two embeddable modes: with a chat input box (default) or without one
  // (display-only AI conversation, e.g. rendering a preloaded answer inline).
  @Input() showChatbox = true;
  // When embedded inside another component (e.g. the crawler's AI search
  // card), hides the chat input behind an expand/collapse toggle so the
  // preloaded answer is shown compactly until the user reveals the input.
  @Input() collapsibleChat = false;
  aiChatExpanded = false;
  toggleAiChat() { this.aiChatExpanded = !this.aiChatExpanded; }

  ngOnInit() {
    if (this.inputtedParentRef) this.parentRef = this.inputtedParentRef;
    void this.loadChatHistory();
    if (this.preloadedMessage) {
      // Crawler AI search: use the general assistant (AIController) rather than
      // the medical model, and label the assistant accordingly.
      this.aiMode = 'general';
      this.hostName = 'AI Search';
    } else if (!this.embedded) {
      // Opening HostAI starts a fresh chat. The saved chats stay in the menu
      // until the user picks one; the first message creates the new chat and
      // names it after its first words.
      this.resetChatForOpen();
    }
  }

  ngAfterViewInit() {
    const input = this.chatInput?.nativeElement;
    setTimeout(() => { 
      input.focus();
    }, 100);
    if (!this.preloadedMessage) return;

    // Embedded crawler searches may use the collapsible chat layout. Expand it
    // before looking up the input so the preloaded question can actually be
    // submitted instead of leaving HostAI permanently empty.
    this.aiChatExpanded = true;

    const query = this.preloadedMessage.trim();
    if (!query) { 
      return;
    };
    // The input lives behind the collapsible *ngIf, so force a render pass
    // now — otherwise the ViewChild is still undefined when the send is
    // attempted (the old one-shot timer raced change detection and silently
    // gave up, leaving the input empty and nothing sent).
    try { this.cdr.detectChanges(); } catch { }
    let attempts = 0;
    const trySend = () => {
      attempts++;
      if (!input) {
        // Embedded view may need another tick to settle — retry briefly.
        if (attempts < 20) setTimeout(trySend, 250);
        return;
      }
      if (this.isStreaming || (this.chatMessages && this.chatMessages.length)) return;
      input.value = query;
      this.userMessage = query;
      // Let the embedded view and parent reference settle before sending.
      this.sendMessage();
    };
    setTimeout(trySend, 100);
  }



  triggerCamera() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.capture = 'environment';
    input.onchange = (e) => this.handleImageInput(e);
    input.click();
  }

  triggerImageUpload() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = (e) => this.handleImageInput(e);
    input.click();
  }

  handleImageInput(event: any) {
    const file = event.target?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      this.capturedImage = e.target?.result as string;
      this.cdr.detectChanges();
    };
    reader.readAsDataURL(file);
  }

  removeCapturedImage() {
    this.capturedImage = null;
  }

  async sendMedicalMessage() {
    if (!this.parentRef) return alert("No parent ref?");
    const userText = this.userMessage.trim();
    if (!userText && !this.capturedImage) return;

    this.startLoading();
    // Keep the picture on the message for this browser session. It is not saved.
    this.pushMessage({
      sender: 'You',
      message: userText,
      attachedImage: this.capturedImage ?? undefined,
    });

    const content: any[] = [{ type: 'text', text: userText || 'Analyze this medical image' }];
    if (this.capturedImage) {
      content.push({ type: 'image_url', image_url: { url: this.capturedImage } });
    }

    const messages = [
      ...this.medicalChatHistory.slice(-20),
      { role: 'user', content }
    ];

    try {
      const response = await fetch('/ai/medicalchat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages })
      });

      if (!response.ok) {
        throw new Error(`Medical AI returned ${response.status}`);
      }

      const data = await response.json();
      const reply = data.choices?.[0]?.message?.content || 'No response from medical AI';
      const parsedReply = this.aiService.parseMessage(reply);

      this.medicalChatHistory.push({ role: 'user', content });
      this.medicalChatHistory.push({ role: 'assistant', content: reply });

      this.pushMessage({ sender: this.hostName, message: parsedReply });
      this.capturedImage = null;
      this.chatInput.nativeElement.value = '';
      this.userMessage = '';
    } catch (error) {
      console.error('Medical AI error:', error);
      this.parentRef.showNotification('Medical AI unavailable.');
      this.pushMessage({ sender: 'System', message: 'Failed to reach Medical AI.' });
    }

    this.stopLoading();
  }

  ngOnDestroy() { 
    this.flushChatHistory();
    if (this.speechRecognitionComponent) {
      this.speechRecognitionComponent.stopListening();
    }
    // Tear down any in-flight stream so a closed component can't leak.
    this.streamAbortController?.abort();
    this.streamAbortController = null;
    this.stopPictureProgress();
    setTimeout(() => {
      this.stopTalking();
    }, 50);
  }

  sendMessage() {
    if (!this.parentRef) return alert("No parent ref?");
    this.userMessage = this.chatInput.nativeElement.value.trim();
    if (this.preloadedMessage) this.preloadedMessage = undefined;
    if (this.isClassifying || this.isStreaming) return;
    void this.routeMessage();
  }

  /** Ask the AI what the message wants, then take the right path. */
  private async routeMessage(): Promise<void> {
    const text = this.userMessage.trim();
    if (!text) {
      this.sendChatMessage();
      return;
    }
    const hasImage = !!(this.capturedImage || this.pickedImageUrl(this.selectedFile));
    this.isClassifying = true;
    let intent: PictureIntent = 'chat';
    try {
      intent = await this.classifyPictureIntent(text, hasImage);
    } catch (error) {
      console.error('Could not classify the message.', error);
      intent = this.pictureIntentFromRules(text);
    } finally {
      this.isClassifying = false;
    }
    if (this.isStreaming) return;
    // Send the words the classifier saw, even if the user typed more while waiting.
    this.userMessage = text;
    this.chatInput.nativeElement.value = text;
    if (intent === 'draw' || intent === 'edit') {
      void this.generatePicture(text, intent === 'edit');
      return;
    }
    this.sendChatMessage();
  }

  /** One fast word from the AI; the old word check is the fallback. */
  private async classifyPictureIntent(message: string, hasImage: boolean): Promise<PictureIntent> {
    try {
      return await this.aiService.classifyMessage(message, hasImage);
    } catch (error) {
      console.error('AI message classification failed; using the old picture check.', error);
      return this.pictureIntentFromRules(message);
    }
  }

  private pictureIntentFromRules(message: string): PictureIntent {
    const legacy = this.pictureRequestFrom(message);
    if (!legacy) return 'chat';
    return legacy.edit ? 'edit' : 'draw';
  }

  private sendChatMessage(): void {
    if (this.aiMode === 'medical') {
      this.sendMedicalMessage();
      return;
    }

    // Don't start a second request while one is streaming — otherwise the
    // new AbortController would orphan the in-flight stream (and its Cancel
    // button would no longer be able to stop it).
    if (this.isStreaming) return;

    const parent = this.parentRef;
    if (!parent) return;
    const user = parent.user ?? new User(0);

    if (!this.userMessage.trim() && !this.selectedFile) return alert("No message sent");

    // Check for voice commands
    if (this.userWantsToForgetHistory(this.userMessage)) {
      this.savedMessageHistory = [];
      parent.showNotification("Memory cleared.");
    }
    if (this.userWantsToChangeResponseLength(this.userMessage)) {
      this.userMessage = "";
      this.chatInput.nativeElement.value = "";
      this.chatInput.nativeElement.focus();
      return;
    }

    this.checkIfUserWantsToChangeResponseLengthToVerbose(this.userMessage);

    this.startLoading();
    const userText = this.userMessage;
    const attachedImage = this.pickedImageUrl(this.selectedFile) ?? undefined;
    this.pushMessage({ sender: 'You', message: userText.replace('\n', "<br>"), attachedImage });
    this.isStreaming = true;
    this.hasReceivedToken = false;
    this.streamAbortController = new AbortController();
    parent.getSessionToken().then(async sessionToken => {
      const prompt = userText + this.engineeredText + JSON.stringify(this.savedMessageHistory) + ")";
      // Live assistant bubble — tokens stream into it as they arrive.
      this.pushMessage({ sender: this.hostName, message: '' });
      const liveMsg = this.chatMessages[this.chatMessages.length - 1];
      let acc = '';
      let lastRender = 0;
      const renderThrottle = 40; // ms between DOM updates while streaming
      const controller = this.streamAbortController;

      try {
        const fullReply = await this.aiService.sendMessageStream(
          user.id ?? 0, false, prompt, sessionToken,
          (token) => {
            acc += token;
            this.hasReceivedToken = true;
            const now = Date.now();
            if (now - lastRender >= renderThrottle) {
              lastRender = now;
              liveMsg.message = this.aiService.parseMessage(acc);
              this.cdr.detectChanges();
              const tgt = document.getElementsByClassName("chat-box")[0];
              if (tgt) tgt.scrollTop = tgt.scrollHeight;
            }
          },
          this.responseLength, this.selectedFile?.id,
          controller?.signal
        );

        if (fullReply) {
          this.savedMessageHistory.push(fullReply);
          liveMsg.message = this.aiService.parseMessage(fullReply);
        } else if (acc) {
          // Stream ended early (abort/disconnect) — keep what we already got.
          liveMsg.message = this.aiService.parseMessage(acc);
          if (controller?.signal.aborted) {
            liveMsg.message += ' <span class="ai-stopped-note">(stopped)</span>';
          }
        } else if (controller?.signal.aborted) {
          // User cancelled before any tokens arrived.
          liveMsg.message = '<span class="ai-stopped-note">Response cancelled.</span>';
        } else {
          liveMsg.message = 'No response from the AI.';
        }
        this.cdr.detectChanges();
        this.chatInput.nativeElement.value = "";
        this.chatInput.nativeElement.focus();
        this.savedMessageHistory.push(userText);
        this.userMessage = '';
        this.selectedFile = undefined;
        this.fileSelector?.removeAllFiles();
        this.isStreaming = false;
        this.streamAbortController = null;
        this.saveCurrentConversation();
        this.stopLoading();
      } catch (error: any) {
        console.error(error);
        const errorMsg = error?.reply ?? error?.message ?? (typeof error === 'string' ? error : '');
        if (typeof errorMsg === 'string' && errorMsg.toLowerCase().includes('access denied')) {
          this.parentRef?.showNotification('Access Denied');
          // Remove the empty live bubble so an Access Denied doesn't leave a
          // blank message row in the chat.
          const idx = this.chatMessages.indexOf(liveMsg);
          if (idx >= 0) this.chatMessages.splice(idx, 1);
        } else {
          liveMsg.message = this.aiService.parseMessage(errorMsg || 'Failed to reach the AI.');
        }
        this.cdr.detectChanges();
        this.chatInput.nativeElement.value = "";
        setTimeout(() => {
          this.chatInput.nativeElement.focus();
        }, 50);
        this.savedMessageHistory.push(userText);
        this.userMessage = '';
        this.selectedFile = undefined;
        this.fileSelector?.removeAllFiles();
        this.isStreaming = false;
        this.streamAbortController = null;
        this.saveCurrentConversation();
        this.stopLoading();
      }
    }).catch(() => {
      console.error('Failed to get session token');
      this.isStreaming = false;
      this.streamAbortController = null;
      this.saveCurrentConversation();
      this.stopLoading();
      this.pushMessage({ sender: 'System', message: 'Failed to reach the AI.' });
    });
  }

  /**
   * Fallback when the AI classifier is unavailable. The full words of a
   * drawing request, and whether it asks to change a picture at hand.
   */
  private pictureRequestFrom(message: string): { prompt: string; edit: boolean } | null {
    const original = (message || '').trim();
    if (!original) return null;

    const thisPicture = '(?:this|the|my)\\s+(?:picture|image|photo|drawing|selfie)';
    const verbs = '(?:generate|create|draw|paint|sketch|illustrate|render|make|design|edit|change|modify|alter|replace|remove|add|turn|redraw|rework|repaint|restyle|convert)';
    const nouns = '(?:picture|image|photo|drawing|artwork|art|illustration|painting|sketch|portrait|cartoon|wallpaper|scene|landscape|character|poster|logo|banner|icon)';

    const basePhrase = new RegExp(
      `\\b(?:use\\s+${thisPicture}\\s+to|turn\\s+${thisPicture}\\s+(?:into|to)|`
      + `(?:redraw|rework|repaint|restyle)\\s+${thisPicture}\\s+(?:as|into|to)|`
      + `make\\s+${thisPicture}\\b|convert\\s+${thisPicture}\\s+(?:to|into)|`
      + `edit\\s+${thisPicture}\\b|based\\s+on\\s+${thisPicture}\\b)`, 'i');
    // "instead of breakfast, edit this picture" still changes a picture.
    const changesPicture = new RegExp(
      `\\b(?:edit|change|modify|alter|replace|remove|add|turn|make|redraw|rework|repaint|restyle|convert)\\b[\\s\\S]*\\b${thisPicture}\\b`, 'i');
    const namesDrawing = new RegExp(`\\b${verbs}\\b[\\s\\S]*\\b${nouns}\\b`, 'i');

    const edit = basePhrase.test(original) || changesPicture.test(original);
    if (!edit && !namesDrawing.test(original)) return null;
    return { prompt: original, edit };
  }

  /**
   * The picture an edit starts from: the one in the camera or upload box,
   * else one picked with the file selector. Null when there is no picture.
   */
  private async basePicture(): Promise<string | null> {
    if (this.capturedImage) return this.capturedImage;
    const url = this.pickedImageUrl(this.selectedFile);
    if (!url) return null;
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      const blob = await response.blob();
      return await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  }

  /** The served URL of a picked file, when that file is an image. */
  private pickedImageUrl(file?: FileEntry): string | null {
    if (!file || file.isFolder || !file.fileName) return null;
    const name = file.fileName.toLowerCase();
    const isImage = (file.fileType ?? '').toLowerCase().startsWith('image')
      || /\.(png|jpe?g|webp|gif|bmp)$/.test(name);
    if (!isImage) return null;
    let folder = (file.directory ?? '').replace(/\\/g, '/');
    const cut = folder.toLowerCase().lastIndexOf('assets/uploads/');
    if (cut >= 0) folder = folder.slice(cut + 'assets/uploads/'.length);
    folder = folder.replace(/^\.?\/?/, '').replace(/\/+$/, '');
    const path = folder && folder !== '.' ? `${folder}/${file.fileName}` : file.fileName;
    return `/assets/Uploads/${path.split('/').map(encodeURIComponent).join('/')}`;
  }

  /** Draws one picture on the server's GPU and shows it in the chat. */
  private async generatePicture(prompt: string, editRequest = false): Promise<void> {
    const parent = this.parentRef;
    if (!parent) return;
    if (this.isStreaming) return;

    this.startLoading();
    // The attached picture stays in the chat. Only an edit sends it as the base;
    // a draw starts from text, because the classifier chose text-to-image.
    const attachedPicture = await this.basePicture();
    const baseImage = editRequest ? attachedPicture : null;
    if (editRequest && !baseImage) {
      this.stopLoading();
      this.pushMessage({
        sender: this.hostName,
        message: 'To edit a picture, add one with Camera, Upload, or the file selector, then send the message again.'
      });
      this.cdr.detectChanges();
      return;
    }

    // The server has every saved picture time. The browser copy is the fallback
    // for a guest, or when the server cannot answer.
    let averageMs = 0;
    const userId = parent.user?.id ?? 0;
    if (userId > 0) {
      try {
        const sessionToken = await parent.getSessionToken();
        if (sessionToken) {
          const estimate = await this.aiService.getImageGenerationEstimate(userId, sessionToken);
          averageMs = estimate.averageMs;
        }
      } catch (error) {
        console.error('Could not load the picture time estimate.', error);
      }
    }
    if (averageMs <= 0) averageMs = this.averageImageGenerationMs();

    // Show the user's exact words. The server writes the picture prompt; the
    // browser does not replace the request with a shorter sentence.
    this.pushMessage({
      sender: 'You',
      kind: 'image',
      message: this.aiService.parseMessage(prompt),
      attachedImage: attachedPicture ?? undefined,
    });
    const imagePromptMsg = this.chatMessages[this.chatMessages.length - 1];
    this.pushMessage({ sender: this.hostName, message: 'Drawing that picture…' });
    const liveMsg = this.chatMessages[this.chatMessages.length - 1];
    const startedAt = Date.now();
    const progressId = this.newPictureProgressId();
    this.startPictureProgress(liveMsg, averageMs, startedAt, progressId);

    try {
      const reply = await this.aiService.generateImage(parent.user?.id ?? 0, prompt, baseImage, progressId);
      const url: string | undefined = reply?.imageUrl ?? reply?.ImageUrl;
      if (!url) throw new Error('The picture server sent no picture.');
      const serverMs = Number(reply?.durationMs ?? reply?.DurationMs);
      const durationMs = serverMs > 0 ? serverMs : Date.now() - startedAt;
      imagePromptMsg.durationMs = Math.max(1, Math.round(durationMs));
      // The server returns the words it sent to the picture model. For an edit,
      // the text model may have made them longer and clearer, so show them under
      // the picture to compare with what the user typed.
      const promptUsed = (reply?.Prompt ?? reply?.prompt ?? prompt).trim();
      liveMsg.message = this.pictureMarkup(url, prompt, promptUsed);
      this.savedMessageHistory.push(`[picture of ${prompt}]`);
      // The base picture is spent, as the medical assistant's picture is.
      if (attachedPicture) {
        this.capturedImage = null;
        this.selectedFile = undefined;
        this.fileSelector?.removeAllFiles();
      }
    } catch (error: any) {
      console.error('Picture generation failed:', error);
      const reason = typeof error?.message === 'string' ? error.message : '';
      liveMsg.message = reason
        ? `I could not draw that picture. The picture server said: ${reason}`
        : 'I could not draw that picture. The picture server did not answer.';
      parent.showNotification('Picture generation unavailable.');
    } finally {
      this.finishPictureProgress(liveMsg);
    }

    this.chatInput.nativeElement.value = '';
    this.userMessage = '';
    this.cdr.detectChanges();
    this.chatInput.nativeElement.focus();
    this.saveCurrentConversation();
    this.stopLoading();
  }

  /** Average time of the last 10 saved picture prompts, from the browser copy. */
  private averageImageGenerationMs(): number {
    const recent: AIMessage[] = [];
    for (const conversation of this.chatHistory) {
      for (const message of conversation.messages) {
        if (message.kind === 'image' && typeof message.durationMs === 'number' && message.durationMs > 0) {
          recent.push(message);
        }
      }
    }
    const durations = recent
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
      .slice(0, 10)
      .map(message => message.durationMs ?? 0);
    if (!durations.length) return 0;
    return Math.round(durations.reduce((sum, ms) => sum + ms, 0) / durations.length);
  }

  /** Show the average while waiting, then switch to ComfyUI's real step percent. */
  private startPictureProgress(message: AIMessage, averageMs: number, startedAt: number, progressId: string): void {
    this.stopPictureProgress();
    message.pictureHasEstimate = averageMs > 0;
    message.pictureProgress = 0;
    message.pictureLive = false;
    message.pictureProgressText = '';
    const run = ++this.pictureProgressRun;
    const update = () => {
      if (run !== this.pictureProgressRun) return;
      if (!message.pictureLive && message.pictureHasEstimate && averageMs > 0) {
        const elapsed = Date.now() - startedAt;
        // Stop at 95% until a real step or the finished picture arrives.
        message.pictureProgress = Math.min(95, Math.round((elapsed / averageMs) * 100));
        const seconds = Math.max(0, Math.ceil((averageMs - elapsed) / 1000));
        message.pictureProgressText = seconds > 0
          ? `About ${seconds} second${seconds === 1 ? '' : 's'} left`
          : 'Almost done';
      }
      this.cdr.detectChanges();
    };
    update();
    this.pictureProgressTimer = setInterval(update, 500);
    this.startPictureProgressPoll(message, progressId, run);
  }

  /** Poll the server's ComfyUI WebSocket step percent while the picture runs. */
  private startPictureProgressPoll(message: AIMessage, progressId: string, run: number): void {
    let inFlight = false;
    const poll = async () => {
      if (inFlight || run !== this.pictureProgressRun) return;
      inFlight = true;
      try {
        const progress = await this.aiService.getImageProgress(progressId);
        if (run !== this.pictureProgressRun) return;
        if (progress.stage === 'Error' || progress.stage === 'Interrupted') return;
        if (progress.done || progress.percent > 0) {
          const finishing = progress.done || progress.stage === 'Finishing';
          message.pictureLive = true;
          message.pictureHasEstimate = true;
          message.pictureProgress = progress.done ? 100 : progress.percent;
          message.pictureProgressText = finishing ? 'Finishing…' : `Drawing… ${progress.percent}%`;
          this.cdr.detectChanges();
        }
      } catch {
        // The average bar is the fallback until ComfyUI reports a step.
      } finally {
        inFlight = false;
      }
    };
    this.pictureProgressPoll = setInterval(poll, 500);
    void poll();
  }

  /** A valid UUID for one progress slot; crypto is missing in some webviews. */
  private newPictureProgressId(): string {
    const cryptoApi = globalThis.crypto;
    if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
      const random = Math.floor(Math.random() * 16);
      const value = char === 'x' ? random : (random & 0x3) | 0x8;
      return value.toString(16);
    });
  }

  private finishPictureProgress(message: AIMessage): void {
    this.stopPictureProgress();
    message.pictureProgress = undefined;
    message.pictureHasEstimate = undefined;
    message.pictureLive = undefined;
    message.pictureProgressText = undefined;
  }

  private stopPictureProgress(): void {
    this.pictureProgressRun += 1;
    if (this.pictureProgressTimer) {
      clearInterval(this.pictureProgressTimer);
      this.pictureProgressTimer = null;
    }
    if (this.pictureProgressPoll) {
      clearInterval(this.pictureProgressPoll);
      this.pictureProgressPoll = null;
    }
  }

  /** The picture and, under it, the prompt the picture model was given. */
  private pictureMarkup(url: string, alt: string, sentPrompt: string): string {
    const safeUrl = this.escapeHtml(url);
    const safeAlt = this.escapeHtml(alt);
    const image = `<a class="generated-picture-link" href="${safeUrl}" target="_blank">`
      + `<img class="generated-picture" src="${safeUrl}" alt="${safeAlt}"></a>`;
    const sent = (sentPrompt ?? '').trim();
    if (!sent) return image;
    return image
      + '<div class="generated-prompt"><span class="generated-prompt-label">Prompt used:</span>'
      + `${this.escapeHtml(sent)}</div>`;
  }

  private escapeHtml(value: any): string {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /** Interrupt the in-flight stream (used by the Cancel button). */
  cancelStream() {
    this.streamAbortController?.abort();
    // Keep isStreaming true so the status bar stays visible until the fetch
    // unwinds and the live bubble gets its final (stopped) state.
  }

  // The words of the utterance still being heard. They are kept apart from the
  // typed text, so the next partial replaces them instead of repeating them.
  private voiceInterimTail = '';

  // Live partial transcript — the words appear in the message box as they are
  // spoken. This is the notepad's dictation: each new chunk is added after the
  // text already there, and nothing is sent until the user presses Send.
  speechInterimEvent(transcript?: string) {
    this.applyVoiceText((transcript ?? '').trim(), true);
  }

  speechRecognitionEvent(transcript: string | undefined) {
    if (!transcript?.trim()) {
      // The mic closed: the words it left are the message's own now.
      this.voiceInterimTail = '';
      return;
    }
    this.applyVoiceText(transcript.trim(), false);
  }

  /** Add the spoken words to the message box, after the text already typed. */
  private applyVoiceText(spoken: string, interim: boolean) {
    const input = this.chatInput?.nativeElement;
    if (!input) return;
    const base = this.voiceWithoutInterim(input.value);
    const text = spoken ? this.voiceJoin(base, spoken) : base;
    this.voiceInterimTail = interim ? spoken : '';
    input.value = text;
    this.userMessage = text;
    this.cdr.detectChanges();
  }

  private voiceWithoutInterim(value: string): string {
    if (!this.voiceInterimTail || !value.endsWith(this.voiceInterimTail)) return value;
    return value.slice(0, -this.voiceInterimTail.length).replace(/\s+$/, '');
  }

  private voiceJoin(base: string, spoken: string): string {
    const separator = base && !base.endsWith(' ') ? ' ' : '';
    return base + separator + spoken;
  }
  generateImage() {
    return alert("Feature not yet available");
  }
  refreshScreen() {
    // Keep the text exactly as typed, spaces included. Writing a trimmed copy
    // back to the box (or letting [value] rewrite it) moved the caret on every
    // keystroke, and mobile autocorrect made that worse.
    this.userMessage = this.chatInput.nativeElement.value;
  }
  handleKeyDown(event: KeyboardEvent) {
    // Enter that confirms a mobile keyboard suggestion must not send the chat.
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      if (event.shiftKey) {
        return;
      } else {
        event.preventDefault();
        this.sendMessage();
      }
    }
  }

  insertAtCursor(text: string): void {
    const chatInput = this.chatInput.nativeElement;
    const cursorPos = chatInput.selectionStart ?? chatInput.value.length;
    const textBefore = chatInput.value.substring(0, cursorPos);
    const textAfter = chatInput.value.substring(cursorPos);

    // Update the textarea itself, then the model keeps the same text.
    chatInput.value = textBefore + text + textAfter;
    this.userMessage = chatInput.value;

    // Move the cursor position after the inserted snippet
    setTimeout(() => {
      chatInput.selectionStart = chatInput.selectionEnd = cursorPos + text.length;
      chatInput.focus();
    }, 0);
  }

  createCodeSnippet(): void {
    const codeSnippet = `\`\`\`
console.log("Hello, world!");
\`\`\``;
    this.insertAtCursor(codeSnippet);
  }

  pushMessage(message: any) {
    if (!this.activeConversationId
        || !this.chatHistory.some(conversation => conversation.id === this.activeConversationId)) {
      this.beginConversation(message.sender === 'You' ? message.message : '');
    }
    const outgoing = {
      ...message,
      createdAt: typeof message.createdAt === 'number' ? message.createdAt : Date.now(),
    };
    this.chatMessages.push(outgoing);
    this.scheduleHistorySave();
    if (outgoing.sender === this.hostName) {
      this.speakMessage(outgoing.message);
    }
    setTimeout(() => {
      const tgt = document.getElementsByClassName("chat-box")[0];
      if (tgt) {
        tgt.scrollTop = tgt.scrollHeight;
      }
    }, 500);
  }

  speakMessage(message: string, listenAfter = true) {
    if (!this.startedTalking) {
      return;
    }
    if ('speechSynthesis' in window) {
      console.log("Speech synthesis is supported! ", message);
      let cleanMessage = message.replace(/<\/?[^>]+(>|$)/g, "").replace(/[^\x20-\x7E]/g, "");

      // Replace "e.g.", "eg.", or "ex." (case-insensitive) with "example".
      cleanMessage = cleanMessage.replace(/\b(e\.g\.|eg\.|ex\.)\b/gi, "example");

      // Remove parentheses and their contents.
      cleanMessage = cleanMessage.replace(/\(.*?\)/g, '');

      // Split the message into segments based on punctuation.
      // This regular expression captures groups of characters ending with punctuation.
      const segments: string[] = [];
      const regex = /[^,;:\-\.]+[,:;\-\.]*/g;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(cleanMessage)) !== null) {
        segments.push(match[0].trim());
      }

      // Function to speak the segments sequentially.
      const speakSegments = (index: number) => {
        if (index >= segments.length) {
          this.startedTalking = false;
          this.cdr.detectChanges(); // Ensure UI updates
          console.log("Finished speaking all segments.");
          if (listenAfter) {
            console.log("Resuming listening after speaking.");
            this.startListening();
          }
          return;
        }

        const segment = segments[index];
        const utterance = new SpeechSynthesisUtterance(segment);
        utterance.lang = 'en-US';
        utterance.pitch = 0.8; // Lower than the default for a more natural tone.
        utterance.rate = 1.2;    // Normal speaking rate.
        utterance.volume = 1;

        // Choose a preferred voice if available.
        const voices = window.speechSynthesis.getVoices();
        if (voices.length > 0) {
          const naturalVoice = voices.find(voice =>
            voice.name.toLowerCase().includes('mark') ||
            voice.name.toLowerCase().includes('zira') ||
            voice.name.toLowerCase().includes('microsoft')
          );
          utterance.voice = naturalVoice || voices[0];
        }

        utterance.onend = () => {
          if (this.startedTalking) {
            setTimeout(() => speakSegments(index + 1), 0);
          }
        };

        window.speechSynthesis.speak(utterance);
      };

      // Start the recursive speaking of segments.
      speakSegments(0);
    } else {
      console.log("Speech synthesis is NOT supported in this browser.");
      this.startedTalking = false;
      this.cdr.detectChanges();
    }
  }

  private startListening() {
    this.stopListening();
    setTimeout(() => {
      // Call startListening and pass the onResult callback
      this.speechRecognitionComponent?.startListening((transcript: string) => {
        console.log('Transcript received:', transcript);
      });
    }, 1);
  }

  stopTalking() {
    this.startedTalking = false;
    this.cdr.detectChanges();
    setTimeout(() => {
      speechSynthesis.cancel();

      if (this.utterance) {
        this.utterance.onend = null;
        this.utterance.onerror = null;
        this.utterance = null;
      }

      this.speechRecognitionComponent?.stopListening();
    }, 10);
  }

  stopListening() {
    // The mic is off: the words it left are the message's own now.
    this.voiceInterimTail = '';
    this.startedTalking = false;
    this.cdr.detectChanges();
  }

  userWantsToStopVoice(message: string): boolean {
    //console.log(message);
    const stopWords = [
      "cancel", "stop", "quit", "forget about it", "nevermind",
      "halt", "no", "pause", "end"
    ];

    const lowerMessage = message.toLowerCase();

    // Check for exact phrase matches first (like "forget about it")
    for (const phrase of stopWords) {
      if (lowerMessage === phrase) return true;
      if (lowerMessage.includes(phrase) && phrase.includes(" ")) return true;
    }

    // Tokenize for single-word exact matches (e.g., "no" vs "know")
    const tokens = lowerMessage.split(/\b[\s,!.?;]+\b/);
    for (const token of tokens) {
      if (stopWords.includes(token)) return true;
    }

    return false;
  }

  userWantsToForgetHistory(message: string): boolean {
    //console.log(message);
    const forgetKeywords = new Set([
      "forget", "erase", "clear", "delete", "remove",
      "reset", "wipe", "discard", "start over", "start fresh",
      "clean slate", "forget everything", "forget what i said"
    ]);
    const lowered = message.toLowerCase();

    for (const keyword of forgetKeywords) {
      if (lowered.includes(keyword)) {
        console.log(`Matched forget intent keyword: "${keyword}"`);
        return true;
      }
    }
    return false;
  }

  userWantsToChangeResponseLength(message: string): boolean {
    const lowerMessage = message.toLowerCase().trim();
    const responseLengthPatterns = [
      /set response length to (\d+)/,
      /change response length to (\d+)/,
      /response length (\d+)/,
      /make response length (\d+)/
    ];

    for (const pattern of responseLengthPatterns) {
      const match = lowerMessage.match(pattern);
      if (match && match[1]) {
        //console.log("user wants to change length");
        const newLength = parseInt(match[1], 10);
        // Validate the response length (e.g., ensure it's a reasonable number)
        if (newLength >= 0 && newLength <= 1000) { // Adjust max limit as needed
          this.responseLength = newLength === 0 ? undefined : newLength;
          this.parentRef?.showNotification(`Response length set to ${newLength === 0 ? 'unlimited' : newLength}.`);
          this.pushMessage({ sender: 'System', message: `Response length changed to ${newLength === 0 ? 'unlimited' : newLength}.` });
          return true;
        } else {
          this.parentRef?.showNotification("Invalid response length. Please choose a number between 0 and 1000.");
          this.pushMessage({ sender: 'System', message: "Invalid response length. Please choose a number between 0 and 1000." });
          return true;
        }
      }
    }
    return false;
  }

  checkIfUserWantsToChangeResponseLengthToVerbose(message: string): boolean {
    const lowerMessage = message.toLowerCase().trim();
    const responseLengthPatterns = [
      /(?:^|\s)(?:go in )?detail(?:ed|s)?(?:$|\s)/,  // matches "detail", "details", "detailed", "go in detail"
      /(?:^|\s)more detail(?:s|ed)?(?:$|\s)/,         // matches "more detail", "more details"
      /(?:^|\s)be verbose(?:$|\s)/,                   // matches "be verbose"
      /(?:^|\s)elaborate(?:$|\s)/,                   // matches "elaborate"
      /(?:^|\s)long(?:er)? response(?:$|\s)/          // matches "long response", "longer response"
    ];

    for (const pattern of responseLengthPatterns) {
      if (pattern.test(lowerMessage)) {
        this.responseLength = 450;
        this.parentRef?.showNotification(`Response length changed to Medium.`);
        return true;
      }
    }
    return false;
  }

  speechRecognitionNotSupportedEvent(event: boolean) {
    this.speechRecognitionUnavailable = event;
  }

  greetingMessage(): string {
    const hour = new Date().getHours();

    if (hour < 5) {
      return 'Burning the midnight oil 🌌';
    } else if (hour < 12) {
      return 'Good morning ☀️';
    } else if (hour < 17) {
      return 'Good afternoon 🌤️';
    } else if (hour < 21) {
      return 'Good evening 🌇';
    } else {
      return 'Good night 🌙';
    }
  }

  changeResponseLength(event: Event) {
    this.responseLength = parseInt((event.target as HTMLSelectElement).value);
    if (this.responseLength == 0 || !this.responseLength) {
      this.responseLength = undefined;
    }
  }

  showMenuPanel() {
    // Save the chat on screen before the menu reads the list.
    this.flushChatHistory();
    if (this.isMenuOpen) {
      this.closeMenuPanel();
      return;
    }
    this.isMenuOpen = true;
    // Chat history is the main menu view every time the popup opens.
    this.menuTab = 'history';
    if (this.parentRef) {
      this.parentRef.showOverlay();
    }
    // The menu is opened from the title bar, outside this component's own
    // click handler; render it now so the history list is visible at once.
    this.cdr.detectChanges();
  }

  setMenuTab(tab: 'general' | 'history'): void {
    this.menuTab = tab;
  }

  closeMenuPanel() {
    this.isMenuOpen = false;
    if (this.parentRef) {
      this.parentRef.closeOverlay();
    }
  }

  async deleteAllChats(): Promise<void> {
    if (this.isLoading || this.isStreaming) {
      this.parentRef?.showNotification('Wait for the current answer to finish.');
      return;
    }
    if (!confirm('Delete all chats? This cannot be undone.')) return;

    // A save may still be on its way. Let it finish before the delete, or it
    // could put the chat back on the server after the delete.
    if (this.pendingServerSave) {
      try { await this.pendingServerSave; } catch { }
    }

    const userId = this.parentRef?.user?.id ?? 0;
    if (userId > 0) {
      try {
        const sessionToken = await this.parentRef?.getSessionToken();
        if (!sessionToken) {
          this.parentRef?.showNotification('Could not delete the chats. Please sign in again.');
          return;
        }
        await this.aiService.deleteAllChats(userId, sessionToken);
      } catch (error) {
        console.error('Could not delete all chats from the server.', error);
        this.parentRef?.showNotification('Could not delete the saved chats. Nothing was removed.');
        return;
      }
    }

    this.chatHistory = [];
    this.activeConversationId = null;
    this.chatMessages = [];
    this.savedMessageHistory = [];
    this.medicalChatHistory = [];
    this.userMessage = '';
    if (this.chatInput) this.chatInput.nativeElement.value = '';
    this.clearLocalChatHistory();
    this.cdr.detectChanges();
    this.parentRef?.showNotification('All chats deleted.');
    this.closeMenuPanel();
  }

  // ── Chat history ──
  private historyKey(): string {
    return `hostAi.chatHistory.v1.${this.parentRef?.user?.id ?? 0}`;
  }

  /**
   * A signed-in user gets the saved chats from the server. Chats left in this
   * browser are merged in and uploaded once, then the browser copy is removed.
   * A guest has no server identity, so the browser copy stays the source.
   */
  private async loadChatHistory(): Promise<void> {
    this.loadLocalChatHistory();
    const userId = this.parentRef?.user?.id ?? 0;
    if (userId <= 0) return;

    try {
      const sessionToken = await this.parentRef?.getSessionToken();
      if (!sessionToken) return;

      const remote = await this.aiService.getChats(userId, sessionToken);
      const local = this.chatHistory.slice();
      this.chatHistory = this.mergeChats(local, remote);
      this.cdr.detectChanges();

      const remoteById = new Map(remote.map(chat => [chat.id, chat]));
      const toSave = local.filter(chat => {
        const saved = remoteById.get(chat.id);
        return !saved || chat.updatedAt > saved.updatedAt;
      });
      if (toSave.length) {
        await this.aiService.syncChats(userId, toSave.map(chat => this.toServerChat(chat)), sessionToken);
      }

      // The server now holds every browser chat. Drop the browser copy so a
      // cleared browser cannot lose the history.
      this.clearLocalChatHistory();
    } catch (error) {
      console.error('Could not load the server chat history.', error);
      this.parentRef?.showNotification('Could not load saved chats. This browser keeps a copy.');
    }
  }

  private mergeChats(local: HostAiConversation[], remote: HostAiStoredChat[]): HostAiConversation[] {
    const byId = new Map<string, HostAiConversation>();
    for (const chat of local) byId.set(chat.id, chat);
    for (const row of remote) {
      const saved = this.conversationFromServerChat(row);
      const current = byId.get(saved.id);
      if (!current || saved.updatedAt >= current.updatedAt) byId.set(saved.id, saved);
    }
    return [...byId.values()]
      .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt))
      .slice(0, 20);
  }

  private conversationFromServerChat(row: HostAiStoredChat): HostAiConversation {
    const createdAt = Number(row.createdAt) || Date.now();
    const updatedAt = Number(row.updatedAt) || createdAt;
    const messages: AIMessage[] = (row.messages ?? [])
      .filter(message => message && typeof message.content === 'string')
      .map(message => ({
        sender: message.role === 'user' ? 'You' : message.role === 'system' ? 'System' : this.hostName,
        message: message.content,
        kind: message.kind === 'image' ? 'image' : 'text',
        durationMs: Number(message.durationMs) || undefined,
        createdAt: Number(message.createdAt) || undefined,
      }));
    return {
      id: row.id,
      title: row.title || this.conversationTitle(messages.find(message => message.sender === 'You')?.message ?? ''),
      createdAt,
      updatedAt,
      messages,
      memory: Array.isArray(row.memory) ? row.memory.map(item => String(item)) : [],
      medical: Array.isArray(row.medical) ? row.medical : [],
    };
  }

  private toServerChat(conversation: HostAiConversation): HostAiStoredChat {
    return {
      id: conversation.id,
      title: conversation.title,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt,
      messages: conversation.messages.map(message => ({
        role: message.sender === 'You' ? 'user' : message.sender === 'System' ? 'system' : 'assistant',
        kind: message.kind === 'image' ? 'image' : 'text',
        content: this.storableMessage(message.message),
        durationMs: message.durationMs ?? undefined,
        createdAt: message.createdAt ?? conversation.createdAt,
      })),
      memory: (conversation.memory ?? []).map(entry => this.storableMessage(entry)),
      medical: this.storableMedical(conversation.medical),
    };
  }

  private storableMedical(medical: { role: string; content: any }[]): any[] {
    return (medical ?? []).map(entry => ({
      role: entry.role,
      content: Array.isArray(entry.content)
        ? entry.content.map(part => part?.type === 'image_url' ? { type: 'text', text: '[picture]' } : part)
        : entry.content,
    }));
  }

  private localHistoryKeys(): string[] {
    const key = this.historyKey();
    return [...new Set([key, 'hostAi.chatHistory.v1.0', 'hostAi.chatHistory.v1', 'hostAi.chatHistory'])];
  }

  private clearLocalChatHistory(): void {
    for (const storageKey of this.localHistoryKeys()) {
      try { localStorage.removeItem(storageKey); } catch { }
    }
  }

  /**
   * Read the browser copy. The current user's key is the source of truth, but a
   * chat saved before sign-in (the guest key) or by an older build (the legacy
   * keys) is merged in and moved to the current key, so a history that was
   * already in this browser is not hidden by a changed user id.
   */
  private loadLocalChatHistory(force = false): void {
    const key = this.historyKey();
    if (!force && key === this.loadedHistoryKey) return;
    this.loadedHistoryKey = key;
    const keys = this.localHistoryKeys();

    const byId = new Map<string, HostAiConversation>();
    let migrated = false;
    for (const storageKey of keys) {
      let raw: string | null = null;
      try {
        raw = localStorage.getItem(storageKey);
      } catch {
        continue;
      }
      if (!raw) continue;
      let parsed: any;
      try {
        parsed = JSON.parse(raw);
      } catch {
        continue;
      }
      const conversations = this.normalizeStoredHistory(parsed);
      if (!conversations.length) continue;
      if (storageKey !== key) migrated = true;
      for (const conversation of conversations) {
        if (!byId.has(conversation.id)) byId.set(conversation.id, conversation);
      }
    }

    this.chatHistory = [...byId.values()]
      .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt))
      .slice(0, 20);

    if (migrated && this.chatHistory.length) {
      // Only drop the old copies once the merged list is safely stored.
      if (this.persistLocalChatHistory()) {
        for (const storageKey of keys) {
          if (storageKey === key) continue;
          try {
            localStorage.removeItem(storageKey);
          } catch {
            // Storage is blocked: the old copy stays, and the merge runs again.
          }
        }
      }
    }
  }

  /** Turn a stored value into conversations, including the older shapes. */
  private normalizeStoredHistory(value: any): HostAiConversation[] {
    if (!value) return [];
    if (Array.isArray(value) && value.length
        && value.every((item: any) => item && typeof item === 'object'
          && typeof item.sender === 'string' && 'message' in item)) {
      return [this.makeConversation(value)];
    }
    const entries = Array.isArray(value) ? value : [value];
    const conversations: HostAiConversation[] = [];
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue;
      let messages: AIMessage[] = Array.isArray(entry.messages)
        ? entry.messages
            .filter((message: any) => message && typeof message === 'object'
              && 'sender' in message && 'message' in message)
            .map((message: any) => ({
              sender: String(message.sender),
              message: typeof message.message === 'string'
                ? message.message
                : String(message.message ?? ''),
              kind: message.kind === 'image' ? 'image' : 'text',
              durationMs: typeof message.durationMs === 'number' ? message.durationMs : undefined,
              createdAt: typeof message.createdAt === 'number' ? message.createdAt : undefined,
            }))
        : [];
      if (!messages.length && typeof entry.sender === 'string' && 'message' in entry) {
        messages = [{
          sender: String(entry.sender),
          message: typeof entry.message === 'string' ? entry.message : String(entry.message ?? ''),
          kind: entry.kind === 'image' ? 'image' : 'text',
          durationMs: typeof entry.durationMs === 'number' ? entry.durationMs : undefined,
          createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : undefined,
        }];
      }
      if (!messages.length) continue;
      conversations.push(this.makeConversation(messages, entry));
    }
    return conversations;
  }

  private makeConversation(messages: AIMessage[], entry: any = {}): HostAiConversation {
    const now = Date.now();
    const createdAt = typeof entry.createdAt === 'number' ? entry.createdAt : now;
    const updatedAt = typeof entry.updatedAt === 'number' ? entry.updatedAt : createdAt;
    const firstUser = messages.find(message => message.sender === 'You');
    const storedTitle = typeof entry.title === 'string' ? entry.title.trim() : '';
    const title = storedTitle && storedTitle !== 'New chat'
      ? storedTitle
      : this.conversationTitle(firstUser?.message ?? '');
    return {
      id: typeof entry.id === 'string' && entry.id
        ? entry.id
        : `chat-${createdAt}-${Math.random().toString(36).slice(2, 8)}`,
      title,
      createdAt,
      updatedAt,
      messages,
      memory: Array.isArray(entry.memory) ? entry.memory.map((item: any) => String(item)) : [],
      medical: Array.isArray(entry.medical) ? entry.medical : [],
    };
  }

  /** A short name for a chat, taken from its first words. */
  conversationTitle(text: any): string {
    const clean = String(text ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!clean) return 'New chat';
    return clean.length > 48 ? `${clean.slice(0, 48)}…` : clean;
  }

  conversationDate(conversation: HostAiConversation): string {
    const time = conversation.updatedAt || conversation.createdAt;
    return time
      ? new Date(time).toLocaleString(undefined, {
          month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
        })
      : '';
  }

  private beginConversation(firstText?: string): void {
    // The embedded crawler answer has no tabs and no menu: keep it out of the
    // HostAI page's own history.
    if (this.embedded) return;
    const now = Date.now();
    const id = `chat-${now}-${Math.random().toString(36).slice(2, 8)}`;
    this.activeConversationId = id;
    this.chatHistory.unshift({
      id,
      title: this.conversationTitle(firstText),
      createdAt: now,
      updatedAt: now,
      messages: [],
      memory: [],
      medical: [],
    });
    if (this.chatHistory.length > 20) this.chatHistory.length = 20;
  }

  /** Keep the tab's copy of the chat in step with the conversation on screen. */
  private saveCurrentConversation(): void {
    if (!this.activeConversationId) return;
    // A chat with no messages is only the empty page: do not fill the menu
    // with "New chat" entries.
    if (!this.chatMessages.length) return;
    const conversation = this.chatHistory.find(item => item.id === this.activeConversationId);
    if (!conversation) return;
    conversation.messages = this.chatMessages.map(message => ({ ...message }));
    conversation.memory = [...this.savedMessageHistory];
    conversation.medical = this.medicalChatHistory.map(message => ({ ...message }));
    conversation.updatedAt = Date.now();
    if (conversation.title === 'New chat') {
      const first = conversation.messages.find(message => message.sender === 'You');
      if (first) conversation.title = this.conversationTitle(first.message);
    }
    this.chatHistory = [conversation, ...this.chatHistory.filter(item => item.id !== conversation.id)];
    this.persistChatHistory();
  }

  /**
   * Save the active chat. A signed-in user saves to the server; a guest keeps
   * the browser copy, because a guest has no server account to attach it to.
   */
  private persistChatHistory(): boolean {
    const userId = this.parentRef?.user?.id ?? 0;
    if (userId <= 0) return this.persistLocalChatHistory();
    const save = this.saveConversationToServer();
    this.pendingServerSave = save;
    void save.then(() => {
      if (this.pendingServerSave === save) this.pendingServerSave = null;
    });
    return true;
  }

  private async saveConversationToServer(): Promise<void> {
    const userId = this.parentRef?.user?.id ?? 0;
    if (userId <= 0) return;
    const conversation = this.chatHistory.find(chat => chat.id === this.activeConversationId);
    if (!conversation) return;
    try {
      const sessionToken = await this.parentRef?.getSessionToken();
      if (!sessionToken) return;
      await this.aiService.syncChats(userId, [this.toServerChat(conversation)], sessionToken);
    } catch (error) {
      console.error('Could not save the chat to the server.', error);
      // Keep a browser copy so the next load can try the upload again.
      this.persistLocalChatHistory();
    }
  }

  private persistLocalChatHistory(): boolean {
    try {
      const stored = this.chatHistory.slice(0, 20).map(conversation => ({
        ...conversation,
        messages: conversation.messages.map(message => ({
          sender: message.sender,
          message: this.storableMessage(message.message),
          kind: message.kind === 'image' ? 'image' : 'text',
          durationMs: message.durationMs ?? undefined,
          createdAt: message.createdAt ?? conversation.createdAt,
        })),
        medical: this.storableMedical(conversation.medical),
        memory: conversation.memory.map(entry => this.storableMessage(entry)),
      }));
      localStorage.setItem(this.historyKey(), JSON.stringify(stored));
      return true;
    } catch {
      // Storage is full or blocked: the chats stay in memory for this visit.
      return false;
    }
  }

  /** A message as it goes to storage: pictures from the camera stay out of it. */
  private storableMessage(message: any): string {
    let text = typeof message === 'string' ? message : String(message ?? '');
    text = text.replace(/<img[^>]*src="data:[^"]*"[^>]*>/gi, '[picture]');
    return text.length > 12000 ? `${text.slice(0, 12000)}…` : text;
  }

  private scheduleHistorySave(): void {
    if (this.historySaveTimer) clearTimeout(this.historySaveTimer);
    this.historySaveTimer = setTimeout(() => {
      this.historySaveTimer = null;
      this.saveCurrentConversation();
    }, 400);
  }

  private flushChatHistory(): void {
    if (this.historySaveTimer) {
      clearTimeout(this.historySaveTimer);
      this.historySaveTimer = null;
    }
    this.saveCurrentConversation();
  }

  /** Open a saved chat again, with its messages and the AI's memory of it. */
  openConversation(id: string): void {
    if (this.isStreaming) {
      this.parentRef?.showNotification('Stop the current answer first.');
      return;
    }
    this.flushChatHistory();
    const conversation = this.chatHistory.find(item => item.id === id);
    if (!conversation) return;
    this.activeConversationId = conversation.id;
    this.chatMessages = conversation.messages.map(message => ({ ...message }));
    this.savedMessageHistory = [...(conversation.memory ?? [])];
    this.medicalChatHistory = (conversation.medical ?? []).map(message => ({ ...message }));
    this.userMessage = '';
    if (this.chatInput) this.chatInput.nativeElement.value = '';
    if (this.isMenuOpen) this.closeMenuPanel();
    this.cdr.detectChanges();
    this.scrollChatToBottom();
  }

  startNewChat(): void {
    if (this.isStreaming) {
      this.parentRef?.showNotification('Stop the current answer first.');
      return;
    }
    this.flushChatHistory();
    this.resetChatForOpen();
    if (this.isMenuOpen) this.closeMenuPanel();
    this.cdr.detectChanges();
    setTimeout(() => this.chatInput?.nativeElement.focus(), 50);
  }

  /** Clear the page for a fresh chat, keeping the saved list. */
  private resetChatForOpen(): void {
    this.activeConversationId = null;
    this.chatMessages = [];
    this.savedMessageHistory = [];
    this.medicalChatHistory = [];
    this.userMessage = '';
    this.capturedImage = null;
    this.selectedFile = undefined;
    this.fileSelector?.removeAllFiles();
    if (this.chatInput) this.chatInput.nativeElement.value = '';
  }

  deleteConversation(id: string, event?: Event): void {
    event?.stopPropagation();
    if (this.isStreaming && id === this.activeConversationId) {
      this.parentRef?.showNotification('Stop the current answer first.');
      return;
    }
    this.chatHistory = this.chatHistory.filter(conversation => conversation.id !== id);
    if (id === this.activeConversationId) {
      this.activeConversationId = null;
      this.chatMessages = [];
      this.savedMessageHistory = [];
      this.medicalChatHistory = [];
      this.userMessage = '';
      if (this.chatInput) this.chatInput.nativeElement.value = '';
    }
    if ((this.parentRef?.user?.id ?? 0) > 0) {
      void this.deleteChatOnServer(id);
    }
    // Remove the deleted chat from any browser fallback copy too, so it cannot
    // be uploaded again on the next load.
    this.persistLocalChatHistory();
    this.cdr.detectChanges();
  }

  private async deleteChatOnServer(chatId: string): Promise<void> {
    const userId = this.parentRef?.user?.id ?? 0;
    if (userId <= 0) return;
    try {
      const sessionToken = await this.parentRef?.getSessionToken();
      if (!sessionToken) return;
      await this.aiService.deleteChat(userId, chatId, sessionToken);
    } catch (error) {
      console.error('Could not delete the chat from the server.', error);
      this.parentRef?.showNotification('Could not delete the saved chat. It may come back.');
    }
  }

  private scrollChatToBottom(): void {
    setTimeout(() => {
      const target = document.getElementsByClassName('chat-box')[0] as HTMLElement | undefined;
      if (target) target.scrollTop = target.scrollHeight;
    }, 50);
  }

  listenToChatMessage(message: AIMessage) {
    if (!this.startedTalking) {
      this.startedTalking = true;
      this.cdr.detectChanges();
      setTimeout(() => {
        this.speakMessage(message.message, false);
      }, 20);
    } else {
      this.startedTalking = false;
      this.stopTalking();
    }
  }
  sayOutloud() {
    this.startedTalking = true;
    this.cdr.detectChanges();
    // console.log("Saying out loud: ", this.chatInput.nativeElement.value);
    this.speakMessage(this.chatInput.nativeElement.value ?? "", false)
  }
  async selectFile(files: FileEntry[]) {
    this.selectedFile = files.flatMap(fileArray => fileArray)[0];
  }
  showHelpPopup() {
    this.isShowingHelpPopup = true;
    this.parentRef?.showOverlay();
  }
  closeHelpPopup() {
    this.isShowingHelpPopup = false;
    this.parentRef?.closeOverlay();
  }
}