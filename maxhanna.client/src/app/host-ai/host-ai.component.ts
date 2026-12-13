import { Component, ViewChild, ElementRef, OnDestroy, ChangeDetectorRef, Input, OnInit, AfterViewInit } from '@angular/core';
import { AiService } from '../../services/ai.service';
import { ChildComponent } from '../child.component';
import { User } from '../../services/datacontracts/user/user';
import { SpeechRecognitionComponent } from '../speech-recognition/speech-recognition.component';
import { FileEntry } from '../../services/datacontracts/file/file-entry';
import { MediaSelectorComponent } from '../media-selector/media-selector.component';
import { AppComponent } from '../app.component';

export class AIMessage { sender?: string; message: any };

/** One saved HostAI conversation, shown as a tab and kept in this browser. */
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
  private loadedHistoryKey = '';

  // Streaming state for the general assistant: while a reply is being
  // streamed we show a live status (thinking… → streaming…) and a Cancel
  // button that aborts the fetch so long answers can be interrupted.
  isStreaming = false;
  hasReceivedToken = false;
  private streamAbortController: AbortController | null = null;

  get canSend(): boolean {
    if (this.aiMode === 'medical') {
      return !!this.userMessage.trim() || !!this.capturedImage;
    }
    return !!this.userMessage.trim() || !!this.selectedFile;
  }

  responseLength? = 200;
  isMenuOpen = false;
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
    this.loadChatHistory();
    if (this.preloadedMessage) {
      // Crawler AI search: use the general assistant (AIController) rather than
      // the medical model, and label the assistant accordingly.
      this.aiMode = 'general';
      this.hostName = 'AI Search';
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
    // The picture the user sent stands in his own bubble, not a camera glyph.
    const pictureTag = this.capturedImage
      ? `<a href="${this.capturedImage}" target="_blank"><img class="chat-image" src="${this.capturedImage}" alt="Your picture"></a>`
      : '';
    this.pushMessage({ sender: 'You', message: userText + pictureTag });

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
    setTimeout(() => {
      this.stopTalking();
    }, 50);
  }

  sendMessage() {
    if (!this.parentRef) return alert("No parent ref?");
    this.userMessage = this.chatInput.nativeElement.value.trim();
    if (this.preloadedMessage) this.preloadedMessage = undefined;

    // "Generate ... picture ..." draws with the server's image model instead of
    // the chat model. This check must come before the mode check: the medical
    // assistant is the default mode, and it answered picture requests with text.
    const picturePrompt = this.picturePromptFrom(this.userMessage);
    if (picturePrompt !== null) {
      // A polite opener still asks for an edit: "Please edit this picture".
      void this.generatePicture(picturePrompt, /^\s*(?:please\s*,?\s*)?edit\b/i.test(this.userMessage));
      return;
    }

    if (this.aiMode === 'medical') {
      this.sendMedicalMessage();
      return;
    }

    // Don't start a second request while one is streaming — otherwise the
    // new AbortController would orphan the in-flight stream (and its Cancel
    // button would no longer be able to stop it).
    if (this.isStreaming) return;

    const user = this.parentRef.user ?? new User(0);

    if (!this.userMessage.trim() && !this.selectedFile) return alert("No message sent");

    // Check for voice commands
    if (this.userWantsToForgetHistory(this.userMessage)) {
      this.savedMessageHistory = [];
      this.parentRef.showNotification("Memory cleared.");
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
    this.pushMessage({ sender: 'You', message: userText.replace('\n', "<br>") });
    this.isStreaming = true;
    this.hasReceivedToken = false;
    this.streamAbortController = new AbortController();
    this.parentRef.getSessionToken().then(async sessionToken => {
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
   * The picture prompt inside a drawing request. A message counts when it says
   * a drawing word (generate, draw, paint, ...) and a picture word (picture,
   * image, art, ...), or when it asks to change an existing picture: "use this
   * picture to ...", "turn this picture into ...", "based on this picture
   * ...", "redraw this picture as ...", "make this picture look like ...".
   * The words that name what to draw are the prompt. Null when the message is
   * not a drawing request.
   */
  private picturePromptFrom(message: string): string | null {
    const original = (message || '').trim();
    if (!original) return null;

    const thisPicture = '(?:this|the|my)\\s+(?:picture|image|photo|drawing|selfie)';
    const verbs = '(?:generate|create|draw|paint|sketch|illustrate|render|make|design|edit)';
    const nouns = '(?:picture|image|photo|drawing|artwork|art|illustration|painting|sketch|portrait|cartoon|wallpaper|scene|landscape|character|poster|logo|banner|icon)';

    // A message about a picture already at hand: the words after the phrase
    // name the change to draw.
    const usesBasePicture = new RegExp(
      `\\b(?:use\\s+${thisPicture}\\s+to|turn\\s+${thisPicture}\\s+(?:into|to)|`
      + `(?:redraw|rework|repaint|restyle)\\s+${thisPicture}\\s+(?:as|into|to)|`
      + `make\\s+${thisPicture}\\b|convert\\s+${thisPicture}\\s+(?:to|into)|`
      + `edit\\s+${thisPicture}\\b|based\\s+on\\s+${thisPicture}\\b)`, 'i').test(original);

    const namesDrawing = new RegExp(`\\b${verbs}\\b[\\s\\S]*\\b${nouns}\\b`, 'i').test(original);
    if (!usesBasePicture && !namesDrawing) return null;

    // Take the words after the base-picture phrase.
    let text = original
      .replace(new RegExp(`^[\\s\\S]*?\\buse\\s+${thisPicture}\\s+to\\b`, 'i'), ' ')
      .replace(new RegExp(`^[\\s\\S]*?\\bturn\\s+${thisPicture}\\s+(?:into|to)\\b`, 'i'), ' ')
      .replace(new RegExp(`^[\\s\\S]*?\\b(?:redraw|rework|repaint|restyle)\\s+${thisPicture}\\s+(?:as|into|to)\\b`, 'i'), ' ')
      .replace(new RegExp(`^[\\s\\S]*?\\bedit\\s+${thisPicture}\\s+(?:to|into|as)\\b`, 'i'), ' ')
      .replace(new RegExp(`^[\\s\\S]*?\\bedit\\s+${thisPicture}\\b`, 'i'), ' ')
      .replace(new RegExp(`^[\\s\\S]*?\\bmake\\s+${thisPicture}\\b`, 'i'), ' ')
      .replace(new RegExp(`^[\\s\\S]*?\\bconvert\\s+${thisPicture}\\s+(?:to|into)\\b`, 'i'), ' ')
      .replace(new RegExp(`^[\\s\\S]*?\\bbased\\s+on\\s+${thisPicture}\\b,?`, 'i'), ' ');

    // Drop the request verb, then leading "me", "it" and "look like" words.
    text = text
      .replace(new RegExp(`^\\s*(?:please\\s+)?${verbs}\\b`, 'i'), ' ')
      .replace(/^\s*me\s+/i, ' ')
      .replace(/^\s*it\s+/i, ' ')
      .replace(/^\s*(?:look\s+like|be|into)\s+/i, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // "a picture of a bear" gives "a bear". When only the picture word is
    // left ("a cartoon"), keep it as the subject.
    const withoutNoun = text
      .replace(new RegExp(`^\\s*(?:an?\\s+|the\\s+)?${nouns}\\b(?:\\s*(?:of|showing|with|about))\\s*`, 'i'), ' ')
      .replace(/^\s*(?:of|showing|with)\s+/i, '')
      .replace(/^\s*(?:and|then)\s+/i, '')
      .replace(/^[\s,;:.!?\-]+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (withoutNoun) text = withoutNoun;

    if (text) return text;

    // "Edit this picture" with no change named: improve it, do not rebuild it.
    if (usesBasePicture) {
      return 'Improve this picture with small changes, keeping the subject and details the same.';
    }

    // "Generate a picture" with no subject still names what was asked.
    const fallback = original
      .replace(new RegExp(verbs, 'gi'), ' ')
      .replace(new RegExp(nouns, 'gi'), ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return fallback || original;
  }

  /**
   * The picture a drawing starts from: the one in the camera or upload box,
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
    // A picture in the camera or upload box is the base of the drawing, and so
    // is one picked with the file selector: the same prompt redraws it instead
    // of starting from nothing.
    const baseImage = await this.basePicture();
    if (editRequest && !baseImage) {
      this.stopLoading();
      this.pushMessage({
        sender: this.hostName,
        message: 'To edit a picture, add one with Camera, Upload, or the file selector, then send the message again.'
      });
      this.cdr.detectChanges();
      return;
    }
    const asked = editRequest
      ? this.userMessage
      : baseImage
        ? `Generate a picture of ${prompt} from my picture`
        : `Generate a picture of ${prompt}`;
    this.pushMessage({ sender: 'You', message: this.aiService.parseMessage(asked) });
    this.pushMessage({ sender: this.hostName, message: 'Drawing that picture…' });
    const liveMsg = this.chatMessages[this.chatMessages.length - 1];

    try {
      const reply = await this.aiService.generateImage(parent.user?.id ?? 0, prompt, baseImage);
      const url: string | undefined = reply?.imageUrl ?? reply?.ImageUrl;
      if (!url) throw new Error('The picture server sent no picture.');
      // The server returns the words it sent to the picture model. For an edit,
      // the text model may have made them longer and clearer, so show them under
      // the picture to compare with what the user typed.
      const promptUsed = (reply?.Prompt ?? reply?.prompt ?? prompt).trim();
      liveMsg.message = this.pictureMarkup(url, prompt, promptUsed);
      this.savedMessageHistory.push(`[picture of ${prompt}]`);
      // The base picture is spent, as the medical assistant's picture is.
      if (baseImage) {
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
    }

    this.chatInput.nativeElement.value = '';
    this.userMessage = '';
    this.cdr.detectChanges();
    this.chatInput.nativeElement.focus();
    this.saveCurrentConversation();
    this.stopLoading();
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
    if (!this.activeConversationId) {
      this.beginConversation(message.sender === 'You' ? message.message : '');
    }
    this.chatMessages.push(message);
    this.scheduleHistorySave();
    if (message.sender === this.hostName) {
      this.speakMessage(message.message);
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
    this.loadChatHistory();
    if (this.isMenuOpen) {
      this.closeMenuPanel();
      return;
    }
    this.isMenuOpen = true;
    if (this.parentRef) {
      this.parentRef.showOverlay();
    }
  }

  closeMenuPanel() {
    this.isMenuOpen = false;
    if (this.parentRef) {
      this.parentRef.closeOverlay();
    }
  }

  clearMemory() {
    this.savedMessageHistory = [];
    this.saveCurrentConversation();
    this.parentRef?.showNotification("Memory cleared.");
    this.closeMenuPanel();
  }

  // ── Chat history ──
  private historyKey(): string {
    return `hostAi.chatHistory.v1.${this.parentRef?.user?.id ?? 0}`;
  }

  /** Read this user's saved chats once per browser session. */
  private loadChatHistory(): void {
    const key = this.historyKey();
    if (key === this.loadedHistoryKey) return;
    this.loadedHistoryKey = key;
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      this.chatHistory = Array.isArray(parsed)
        ? parsed.filter((conversation: HostAiConversation) =>
            !!conversation
            && typeof conversation.id === 'string'
            && Array.isArray(conversation.messages)).slice(0, 20)
        : [];
    } catch {
      this.chatHistory = [];
    }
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

  private persistChatHistory(): void {
    try {
      const stored = this.chatHistory.slice(0, 20).map(conversation => ({
        ...conversation,
        messages: conversation.messages.map(message => ({
          sender: message.sender,
          message: this.storableMessage(message.message),
        })),
        medical: (conversation.medical ?? []).map(entry => ({
          role: entry.role,
          content: Array.isArray(entry.content)
            ? entry.content.map(part => part?.type === 'image_url' ? { type: 'text', text: '[picture]' } : part)
            : entry.content,
        })),
        memory: conversation.memory.map(entry => this.storableMessage(entry)),
      }));
      localStorage.setItem(this.historyKey(), JSON.stringify(stored));
    } catch {
      // Storage is full or blocked: the chats stay in memory for this visit.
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
    this.activeConversationId = null;
    this.chatMessages = [];
    this.savedMessageHistory = [];
    this.medicalChatHistory = [];
    this.userMessage = '';
    this.capturedImage = null;
    this.selectedFile = undefined;
    this.fileSelector?.removeAllFiles();
    if (this.chatInput) this.chatInput.nativeElement.value = '';
    if (this.isMenuOpen) this.closeMenuPanel();
    this.cdr.detectChanges();
    setTimeout(() => this.chatInput?.nativeElement.focus(), 50);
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
    this.persistChatHistory();
    this.cdr.detectChanges();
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