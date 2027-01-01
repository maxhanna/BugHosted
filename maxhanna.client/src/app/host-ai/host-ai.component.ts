import { Component, ViewChild, ElementRef, OnDestroy, ChangeDetectorRef, Input, OnInit, AfterViewInit } from '@angular/core';
import { AiService, ChatIntent, HostAiChatOptions, HostAiImageOptions, HostAiStoredChat, HostAiVideoOptions } from '../../services/ai.service';
import { ChildComponent } from '../child.component';
import { User } from '../../services/datacontracts/user/user';
import { SpeechRecognitionComponent } from '../speech-recognition/speech-recognition.component';
import { FileEntry } from '../../services/datacontracts/file/file-entry';
import { MediaSelectorComponent } from '../media-selector/media-selector.component';
import { AppComponent } from '../app.component';
import { UserEventService } from '../../services/user-event.service';
import { TextToSpeechService } from '../../services/text-to-speech.service';
type AdvancedPanel = 'image' | 'video' | '3d' | 'audio' | 'text';
type AdvancedAction = 'image' | 'video' | '3d' | 'song' | 'sound' | 'text';
export interface GenerationRequestParameter { label: string; value: string; }
export class AIMessage { sender?: string; message: any; kind?: string; attachedImage?: string; attachedVideo?: string; attachedModelUrl?: string; attachedLabel?: string; imageUrl?: string; audioUrl?: string; videoUrl?: string; model3dUrl?: string; createdAt?: number; durationMs?: number; pictureProgress?: number; pictureHasEstimate?: boolean; pictureLive?: boolean; pictureCancelled?: boolean; pictureProgressText?: string; generationPrompt?: string; generationModelPrompt?: string; generationParameters?: GenerationRequestParameter[]; generationModelParameters?: GenerationRequestParameter[]; feedbackRating?: 'up' | 'down' };
/** One saved HostAI conversation, shown as a tab. */
export interface HostAiConversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: AIMessage[];
  memory: string[];
  chat: { role: string; content: any }[];
}
@Component({
  selector: "app-host-ai",
  templateUrl: "./host-ai.component.html",
  styleUrl: "./host-ai.component.css",
  standalone: false,
})
export class HostAiComponent
  extends ChildComponent
  implements OnInit, AfterViewInit, OnDestroy
{
  selectedFile?: FileEntry;
  isShowingHelpPopup: boolean = false;
  feedbackMessage: AIMessage | null = null;
  feedbackRating: 'up' | 'down' | null = null;
  feedbackComment = "";
  feedbackSubmitting = false;
  feedbackError = "";
  helpExamples = [
    { text: "Explain quantum computing simply" },
    { text: "What's in this image?", note: "with file attached" },
    { text: "Give me a detailed analysis of..." },
    { text: "Generate a picture of a foggy jungle temple" },
    { text: "Generate a song of a rainy harbour at night" },
    { text: "Generate a sound effect of rain on a tin roof" },
    { text: "Generate a video of a dragon flying over a castle" },
    { text: "Generate a 3D model of a treasure chest" },
    { text: "Use this picture to add a hat", note: "with a picture attached" },
    { text: "Response length 50", note: "for very short answers" },
  ];
  userMessage: string = "";
  chatMessages: AIMessage[] = [];
  hostName: string = "Host";
  aiMode: "general" | "chat" = "general";
  capturedImage: string | null = null;
  capturedVideo: string | null = null;
  capturedVideoName = "";
  // References chosen inside the advanced panels. They stay separate from the
  // chat attachments so one kind of generation does not consume another's file.
  advancedImageReference: string | null = null;
  advancedImageReferenceName = "";
  advancedVideoReference: string | null = null;
  advancedVideoReferenceName = "";
  advancedVideoImageReference: string | null = null;
  advancedVideoImageReferenceName = "";
  advanced3DReference: string | null = null;
  advanced3DReferenceName = "";
  advancedModelReference: string | null = null;
  advancedModelReferenceName = "";
  private readonly maxVideoUploadBytes = 30 * 1024 * 1024;
  chatMessageHistory: { role: string; content: any }[] = [];
  responseLength? = 200;
  isMenuOpen = false;
  menuTab: "general" | "history" = "history";
  historySearch = "";
  advancedPanel: AdvancedPanel | null = null;
  advancedPrompt = "";
  readonly textModels = ["gemma4", "gemma3:1b", "gemma3:4b", "gemma3:12b", "llava", "qwen2.5vl:7b"];
  // Advanced picture request values. 0 keeps the server default.
  imageWidth = 0;
  imageHeight = 0;
  imageSteps = 0;
  imageCfg = 0;
  imageGuidance = 0;
  imageStrength = 100;
  imageSeed = 0;
  imageNegativePrompt = "";
  imageEnhance = true;
  // Advanced video request values. 0 keeps the server default.
  videoSeconds = 0;
  videoWidth = 0;
  videoHeight = 0;
  videoQuality: "fast" | "quality" = "fast";
  videoSteps = 0;
  videoGuidance = 0;
  videoStrength = 100;
  videoSeed = 0;
  videoNegativePrompt = "";
  videoEnhance = false;
  videoSound = false;
  videoSoundPrompt = "";
  videoMask: string | null = null;
  // Seconds until the next video is allowed, shown in the advanced video panel.
  videoCooldownRemaining = 0;
  private videoCooldownUntil = 0;
  private videoCooldownTimer: ReturnType<typeof setInterval> | null = null;
  private videoCooldownRequest = 0;
  private maskDrawing = false;
  private maskLastPoint: { x: number; y: number } | null = null;
  private videoMaskLayer: HTMLCanvasElement | null = null;
  private videoMaskFrame: HTMLCanvasElement | null = null;
  // Advanced audio request values. 0 keeps the server default.
  songSeconds = 0;
  soundSeconds = 0;
  // Advanced text request values. Empty keeps the server default.
  textModel = "";
  textTemperature: number | null = null;
  textTopP: number | null = null;
  textMaxTokens: number | null = null;
  textSeed = 0;
  startedTalking = false;
  tmpStartTalkingVariable = false;
  speechRecognitionUnavailable?: boolean = undefined;
  chatHistory: HostAiConversation[] = [];
  activeConversationId: string | null = null;
  isStreaming = false;
  isClassifying = false;
  hasReceivedToken = false;
  aiChatExpanded = false;
  private engineeredText: string = ". (previous message history: ";
  private savedMessageHistory: string[] = [];
  private historySaveTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingServerSave: Promise<void> | null = null;
  private pictureProgressTimer: ReturnType<typeof setInterval> | null = null;
  private pictureProgressPoll: ReturnType<typeof setInterval> | null = null;
  private pictureProgressRun = 0;
  private activePictureProgressId = "";
  private activePictureMessage: AIMessage | null = null;
  private loadedHistoryKey = "";
  private streamAbortController: AbortController | null = null;
  @ViewChild("chatInput") chatInput!: ElementRef<HTMLInputElement>;
  @ViewChild("chatContainer") chatContainer!: ElementRef<HTMLDivElement>;
  @ViewChild(SpeechRecognitionComponent)
  speechRecognitionComponent?: SpeechRecognitionComponent;
  @ViewChild(MediaSelectorComponent) fileSelector?: MediaSelectorComponent;
  @Input() inputtedParentRef?: AppComponent;
  @Input() preloadedMessage?: string;
  @Input() embedded = false;
  @Input() showChatbox = true;
  @Input() collapsibleChat = false;
  @Input() skipClassifier = false;

  constructor(
    private aiService: AiService,
    private cdr: ChangeDetectorRef,
    private userEventService: UserEventService,
    private textToSpeech: TextToSpeechService,
  ) {
    super();
  }
  
  ngOnInit() {
    if (this.inputtedParentRef) this.parentRef = this.inputtedParentRef;
    void this.loadChatHistory();
    this.loadGenerationOptions();
    if (this.preloadedMessage) {
      this.aiMode = "chat";
      this.hostName = "AI Search";
    } else if (!this.embedded) {
      this.resetChatForOpen();
    }
  }
  ngAfterViewInit() {
    const input = this.chatInput?.nativeElement;
    if (!this.onMobile()) {
      setTimeout(() => {
        input.focus();
      }, 100);
    }
    if (!this.preloadedMessage) return;
    this.aiChatExpanded = true;
    const query = this.preloadedMessage.trim();
    if (!query) {
      return;
    }
    try {
      this.cdr.detectChanges();
    } catch {}
    let attempts = 0;
    const trySend = () => {
      attempts++;
      if (!input) {
        if (attempts < 20) setTimeout(trySend, 250);
        return;
      }
      if (this.isStreaming || (this.chatMessages && this.chatMessages.length))
        return;
      input.value = query;
      this.userMessage = query;
      this.sendMessage(true);
    };
    setTimeout(trySend, 100);
  }
  get canSend(): boolean {
    if (this.isClassifying) return false;
    if (this.aiMode === "chat") {
      return !!this.userMessage.trim() || !!this.capturedImage;
    }
    return !!this.userMessage.trim() || !!this.selectedFile;
  }
  toggleAiChat() {
    this.aiChatExpanded = !this.aiChatExpanded;
  }
  triggerCamera() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*,video/*";
    input.capture = "environment";
    input.onchange = (e) => this.handleImageInput(e);
    input.click();
  }
  triggerImageUpload() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*,video/*";
    input.onchange = (e) => this.handleImageInput(e);
    input.click();
  }
  handleImageInput(event: any) {
    const file = event.target?.files?.[0];
    if (!file) return;
    const isVideo =
      (file.type ?? "").startsWith("video/") ||
      /\.(mp4|m4v|mov|webm|mkv|avi)$/i.test(file.name ?? "");
    if (isVideo && file.size > this.maxVideoUploadBytes) {
      this.parentRef?.showNotification(
        "That video is too big. Choose a file under 30 MB.",
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      if (isVideo) {
        this.capturedVideo = e.target?.result as string;
        this.capturedVideoName = file.name || "reference video";
        this.capturedImage = null;
      } else {
        this.capturedImage = e.target?.result as string;
        this.capturedVideo = null;
        this.capturedVideoName = "";
      }
      this.cdr.detectChanges();
    };
    reader.readAsDataURL(file);
  }
  removeCapturedImage() {
    this.capturedImage = null;
  }
  removeCapturedVideo() {
    this.capturedVideo = null;
    this.capturedVideoName = "";
  }
  /** Reads a reference file chosen inside an advanced options panel. */
  handleAdvancedReferenceInput(event: Event, target: "image" | "video" | "3d" | "videoImage"): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const isVideo =
      (file.type ?? "").startsWith("video/") ||
      /\.(mp4|m4v|mov|webm|mkv|avi)$/i.test(file.name ?? "");
    if (target === "video" && !isVideo) {
      this.parentRef?.showNotification("Choose a video file for this reference.");
      input.value = "";
      return;
    }
    if (target !== "video" && isVideo) {
      this.parentRef?.showNotification("Choose an image file for this reference.");
      input.value = "";
      return;
    }
    if (isVideo && file.size > this.maxVideoUploadBytes) {
      this.parentRef?.showNotification(
        "That video is too big. Choose a file under 30 MB.",
      );
      input.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : null;
      if (!dataUrl) return;
      if (target === "image") {
        this.advancedImageReference = dataUrl;
        this.advancedImageReferenceName = file.name || "reference image";
      } else if (target === "video") {
        this.advancedVideoReference = dataUrl;
        this.advancedVideoReferenceName = file.name || "reference video";
        this.resetVideoMaskState();
      } else if (target === "videoImage") {
        this.advancedVideoImageReference = dataUrl;
        this.advancedVideoImageReferenceName = file.name || "reference picture";
      } else {
        this.advanced3DReference = dataUrl;
        this.advanced3DReferenceName = file.name || "reference image";
      }
      this.cdr.detectChanges();
    };
    reader.readAsDataURL(file);
    input.value = "";
  }
  removeAdvancedReference(target: "image" | "video" | "3d" | "videoImage"): void {
    if (target === "image") {
      this.advancedImageReference = null;
      this.advancedImageReferenceName = "";
    } else if (target === "video") {
      this.advancedVideoReference = null;
      this.advancedVideoReferenceName = "";
      this.resetVideoMaskState();
    } else if (target === "videoImage") {
      this.advancedVideoImageReference = null;
      this.advancedVideoImageReferenceName = "";
    } else {
      this.advanced3DReference = null;
      this.advanced3DReferenceName = "";
    }
    this.cdr.detectChanges();
  }
  /** Clears the painted swap mask and its cached first frame. */
  private resetVideoMaskState(): void {
    this.videoMask = null;
    this.videoMaskLayer = null;
    this.videoMaskFrame = null;
    this.maskDrawing = false;
    this.maskLastPoint = null;
  }
  /** Caches the first frame of the reference video under the mask canvas. */
  prepareVideoMask(canvas: HTMLCanvasElement, video: HTMLVideoElement): void {
    const width = canvas.width || 480;
    const height = canvas.height || 270;
    const layer = document.createElement("canvas");
    layer.width = width;
    layer.height = height;
    const layerCtx = layer.getContext("2d");
    if (layerCtx) {
      layerCtx.fillStyle = "#000";
      layerCtx.fillRect(0, 0, width, height);
    }
    const frame = document.createElement("canvas");
    frame.width = width;
    frame.height = height;
    const frameCtx = frame.getContext("2d");
    if (frameCtx && video.videoWidth > 0) {
      frameCtx.drawImage(video, 0, 0, width, height);
    }
    this.videoMaskLayer = layer;
    this.videoMaskFrame = frame;
    this.videoMask = null;
    this.paintVideoMask(canvas, layer);
  }
  /** Draws the cached frame and the painted area (in red) on the visible canvas. */
  private paintVideoMask(canvas: HTMLCanvasElement, layer: HTMLCanvasElement | null): void {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (this.videoMaskFrame) {
      ctx.drawImage(this.videoMaskFrame, 0, 0, canvas.width, canvas.height);
    }
    if (!layer) return;
    const tinted = document.createElement("canvas");
    tinted.width = layer.width;
    tinted.height = layer.height;
    const tintedCtx = tinted.getContext("2d");
    if (!tintedCtx) return;
    tintedCtx.drawImage(layer, 0, 0);
    tintedCtx.globalCompositeOperation = "source-in";
    tintedCtx.fillStyle = "#ff2d2d";
    tintedCtx.fillRect(0, 0, tinted.width, tinted.height);
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.drawImage(tinted, 0, 0, canvas.width, canvas.height);
    ctx.restore();
  }
  private maskPoint(canvas: HTMLCanvasElement, event: MouseEvent | TouchEvent): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect();
    const source = "touches" in event
      ? (event.touches[0] ?? event.changedTouches[0])
      : event;
    const clientX = source?.clientX ?? 0;
    const clientY = source?.clientY ?? 0;
    return {
      x: (clientX - rect.left) * (canvas.width / Math.max(1, rect.width)),
      y: (clientY - rect.top) * (canvas.height / Math.max(1, rect.height)),
    };
  }
  startVideoMaskDraw(canvas: HTMLCanvasElement, event: MouseEvent | TouchEvent): void {
    if (event.cancelable) event.preventDefault();
    this.maskDrawing = true;
    const point = this.maskPoint(canvas, event);
    this.maskLastPoint = point;
    this.drawMaskPoint(canvas, point, point);
  }
  continueVideoMaskDraw(canvas: HTMLCanvasElement, event: MouseEvent | TouchEvent): void {
    if (!this.maskDrawing) return;
    if (event.cancelable) event.preventDefault();
    const point = this.maskPoint(canvas, event);
    this.drawMaskPoint(canvas, this.maskLastPoint ?? point, point);
    this.maskLastPoint = point;
  }
  endVideoMaskDraw(event?: Event): void {
    if (!this.maskDrawing) return;
    if (event && event.cancelable) event.preventDefault();
    this.maskDrawing = false;
    this.maskLastPoint = null;
    if (this.videoMaskLayer) {
      this.videoMask = this.videoMaskLayer.toDataURL("image/png");
    }
    this.cdr.detectChanges();
  }
  private drawMaskPoint(
    canvas: HTMLCanvasElement,
    from: { x: number; y: number },
    to: { x: number; y: number },
  ): void {
    const layer = this.videoMaskLayer;
    if (!layer) return;
    const ctx = layer.getContext("2d");
    if (!ctx) return;
    ctx.strokeStyle = "#ffffff";
    ctx.fillStyle = "#ffffff";
    ctx.lineWidth = Math.max(8, canvas.width / 30);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(to.x, to.y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    this.paintVideoMask(canvas, layer);
  }
  clearVideoMask(canvas: HTMLCanvasElement): void {
    const layer = this.videoMaskLayer;
    if (!layer) return;
    const ctx = layer.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, layer.width, layer.height);
    }
    this.videoMask = null;
    this.paintVideoMask(canvas, layer);
    this.cdr.detectChanges();
  }
  /** Previous generated pictures in this chat, newest first. */
  generatedPicturesInChat(): { url: string; name: string }[] {
    const items: { url: string; name: string }[] = [];
    const seen = new Set<string>();
    for (let i = this.chatMessages.length - 1; i >= 0; i--) {
      const message = this.chatMessages[i];
      const url = this.imageUrlOf(message);
      if (!url || url.startsWith("data:") || seen.has(url)) continue;
      const html = String(message?.message ?? "");
      if (!message?.imageUrl && !/generated-picture|data-media-kind="image"/i.test(html)) continue;
      seen.add(url);
      items.push({ url, name: this.downloadName(url, "picture") });
    }
    return items;
  }
  /** Previous generated videos in this chat, newest first. */
  generatedVideosInChat(): { url: string; name: string }[] {
    const items: { url: string; name: string }[] = [];
    const seen = new Set<string>();
    for (let i = this.chatMessages.length - 1; i >= 0; i--) {
      const message = this.chatMessages[i];
      const url =
        message?.videoUrl ??
        this.decodeMarkerUrl(
          String(message?.message ?? ""),
          "video",
        );
      if (!url || url.startsWith("data:") || seen.has(url)) continue;
      seen.add(url);
      items.push({ url, name: this.downloadName(url, "video") });
    }
    return items;
  }
  /** Previous generated 3D models in this chat, newest first. */
  generatedModelsInChat(): { url: string; name: string }[] {
    const items: { url: string; name: string }[] = [];
    const seen = new Set<string>();
    for (let i = this.chatMessages.length - 1; i >= 0; i--) {
      const message = this.chatMessages[i];
      const url =
        message?.model3dUrl ??
        this.decodeMarkerUrl(
          String(message?.message ?? ""),
          "model3d",
        );
      if (!url || url.startsWith("data:") || seen.has(url)) continue;
      seen.add(url);
      items.push({ url, name: this.downloadName(url, "model3d") });
    }
    return items;
  }
  trackByUrl(_index: number, item: { url: string }): string {
    return item.url;
  }
  private decodeMarkerUrl(html: string, kind: string): string | null {
    const match = new RegExp(
      `data-media-kind="${kind}"[^>]*data-media-url="([^"]+)"`,
      "i",
    ).exec(html);
    if (!match?.[1]) return null;
    return match[1]
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  }
  /** Uses a previous chat picture as an advanced reference image. */
  selectPreviousPicture(url: string, name: string, target: "image" | "3d" | "videoImage"): void {
    void this.loadPreviousReference(url, name, target);
  }
  /** Uses a previous chat video as an advanced reference video. */
  selectPreviousVideo(url: string, name: string): void {
    void this.loadPreviousReference(url, name, "video");
  }
  private async loadPreviousReference(
    url: string,
    name: string,
    target: "image" | "video" | "3d" | "videoImage",
  ): Promise<void> {
    try {
      const dataUrl = await this.pictureUrlToDataUrl(url);
      if (!dataUrl) throw new Error("Could not read the previous file.");
      if (target === "image") {
        this.advancedImageReference = dataUrl;
        this.advancedImageReferenceName = name;
      } else if (target === "video") {
        this.advancedVideoReference = dataUrl;
        this.advancedVideoReferenceName = name;
        this.resetVideoMaskState();
      } else if (target === "videoImage") {
        this.advancedVideoImageReference = dataUrl;
        this.advancedVideoImageReferenceName = name;
      } else {
        this.advanced3DReference = dataUrl;
        this.advanced3DReferenceName = name;
      }
      this.cdr.detectChanges();
    } catch {
      this.parentRef?.showNotification("Could not use that previous file as a reference.");
    }
  }
  selectPreviousModel(url: string, name: string): void {
    this.advancedModelReference = url;
    this.advancedModelReferenceName = name;
    this.cdr.detectChanges();
  }
  removeAdvancedModelReference(): void {
    this.advancedModelReference = null;
    this.advancedModelReferenceName = "";
    this.cdr.detectChanges();
  }
  async sendChatMessage() {
    if (!this.parentRef) return alert("No parent ref?");
    if (this.isStreaming) return;
    const userText = this.userMessage.trim();
    if (!userText && !this.capturedImage) return;
    this.startLoading();
    this.pushMessage({
      sender: "You",
      message: userText,
      attachedImage: this.capturedImage ?? undefined,
    });
    const content: any[] = [
      { type: "text", text: userText || "Analyze this image" },
    ];
    if (this.capturedImage) {
      content.push({
        type: "image_url",
        image_url: { url: this.capturedImage },
      });
    }
    const messages = [
      ...this.chatMessageHistory.slice(-20),
      { role: "user", content },
    ];
    // The reply is streamed: an empty Host bubble takes the tokens as they
    // arrive, so the answer shows while the model still writes it.
    this.isStreaming = true;
    this.streamAbortController = new AbortController();
    this.pushMessage({ sender: this.hostName, message: "" });
    const liveMsg = this.chatMessages[this.chatMessages.length - 1];
    let acc = "";
    let lastRender = 0;
    try {
      const reply = await this.aiService.chatMessage(
        messages,
        [],
        this.textChatOptions(),
        (token) => {
          acc += token;
          // Repaint about every 40 ms, as the general reply does.
          const now = Date.now();
          if (now - lastRender < 40) return;
          lastRender = now;
          liveMsg.message = this.aiService.parseMessage(acc);
          this.cdr.detectChanges();
          const box = document.getElementsByClassName("chat-box")[0];
          if (box) box.scrollTop = box.scrollHeight;
        },
        this.streamAbortController.signal,
      );
      liveMsg.message = this.aiService.parseMessage(reply);
      this.chatMessageHistory.push({ role: "user", content });
      this.chatMessageHistory.push({ role: "assistant", content: reply });
      this.capturedImage = null;
      if (this.chatInput) this.chatInput.nativeElement.value = "";
      this.userMessage = "";
    } catch (error) {
      console.error("Chat AI error:", error);
      // A stop with no token yet leaves no bubble behind for the error note.
      if (!acc) {
        const index = this.chatMessages.indexOf(liveMsg);
        if (index >= 0) this.chatMessages.splice(index, 1);
      }
      this.parentRef.showNotification("Chat AI unavailable.");
      this.pushMessage({
        sender: "System",
        message: "Failed to reach the chat AI.",
      });
    } finally {
      this.isStreaming = false;
      this.streamAbortController = null;
      this.stopLoading();
    }
  }
  ngOnDestroy() {
    this.flushChatHistory();
    this.saveGenerationOptions();
    this.stopVideoCooldown();
    if (this.speechRecognitionComponent) {
      this.speechRecognitionComponent.stopListening();
    }
    this.streamAbortController?.abort();
    this.streamAbortController = null;
    this.stopPictureProgress();
    setTimeout(() => {
      this.stopTalking();
    }, 50);
  }
  sendMessage(skipClassifier = false) {
    if (!this.parentRef) return alert("No parent ref?");
    const inputValue = this.chatInput?.nativeElement?.value;
    if (typeof inputValue === "string") this.userMessage = inputValue.trim();
    if (this.preloadedMessage) this.preloadedMessage = undefined;
    if (this.isClassifying || this.isStreaming) return;
    void this.routeMessage(skipClassifier || this.skipClassifier);
  }
  /** Send text and get a text answer, without the picture classifier. */
  sendTextMessage(text: string, skipClassifier = true): void {
    const value = (text ?? "").trim();
    if (!value) return;
    this.userMessage = value;
    if (this.chatInput) this.chatInput.nativeElement.value = value;
    this.sendMessage(skipClassifier);
  }
  /** Ask the AI what the message wants, then take the right path. */
  private async routeMessage(skipClassifier = false): Promise<void> {
    const text = this.userMessage.trim();
    if (!text) {
      if (this.aiMode === "chat") this.sendChatMessage();
      else this.sendGeneralChatMessage();
      return;
    }
    if (skipClassifier) {
      this.sendChatMessage();
      return;
    }
    // Only a request that starts with "generate" can make media. Every other
    // message is a normal chat question, so it never reaches the classifier.
    if (!/^\s*generate\b/i.test(text)) {
      if (this.aiMode === "chat") this.sendChatMessage();
      else this.sendGeneralChatMessage();
      return;
    }
    const hasAttachedImage = !!(
      this.capturedImage || this.pickedImageUrl(this.selectedFile) || this.advancedImageReference
    );
    const lastVideoUrl = this.lastGeneratedVideoUrl();
    const mediaSources = {
      hasPicture: hasAttachedImage || !!this.lastGeneratedPictureUrl(),
      hasAttachedImage,
      hasVideo: !!(this.capturedVideo || this.advancedVideoReference || lastVideoUrl),
      hasModel3d: !!this.lastGeneratedModelUrl(),
      hasSong: this.lastGeneratedAudioKind() === "song",
      hasSound: this.lastGeneratedAudioKind() === "sound",
    };
    this.isClassifying = true;
    let intent: ChatIntent = "chat";
    let classifierFailed = false;
    try {
      const classified = await this.classifyPictureIntent(text, {
        ...mediaSources,
        recentVideo: !!lastVideoUrl,
        lastVideoPrompt: lastVideoUrl ? this.lastGeneratedVideoPrompt() : "",
      });
      if (classified === null) {
        classifierFailed = true;
        intent = this.pictureIntentFromRules(text, mediaSources);
      } else {
        intent = classified;
      }
    } finally {
      this.isClassifying = false;
      this.userEventService.insertUserEvent(this.parentRef?.user?.id ?? 0, "host_ai_"+intent, "Generated " + intent);
      // The classifier's promise can settle outside Angular's change pass.
      // Clear the checking label now instead of waiting for the next event.
      try {
        this.cdr.detectChanges();
      } catch {}
    }
    if (this.isStreaming) return;
    this.userMessage = text;
    this.chatInput.nativeElement.value = text;
    // A change request about the last video is a video edit, even when the
    // small classifier or the message misses the word "video".
    if (
      mediaSources.hasVideo &&
      (intent === "chat" || intent === "text-to-video") &&
      this.followUpVideoEditRequest(text)
    ) {
      intent = "video-to-video";
    }
    // Only the regex fallback resolves a follow-up edit, because it is the
    // only path that has to run without the classifier's answer.
    if (classifierFailed && !hasAttachedImage && intent === "chat") {
      // A follow-up instruction about the picture that was just made, such as
      // "make his jacket dark blue", edits that picture. The last generated
      // picture stands in for an uploaded picture.
      const lastModel = this.lastGeneratedModelUrl();
      if (lastModel && this.followUpModelEditRequest(text)) {
        void this.generate3DModel(text, lastModel);
        return;
      }
      const lastPicture = this.lastGeneratedPictureUrl();
      if (lastPicture && this.followUpEditRequest(text)) {
        void this.generatePicture(text, "edit", lastPicture);
        return;
      }
    }
    if (
      intent === "text-to-video" ||
      intent === "picture-to-video" ||
      intent === "video-to-video"
    ) {
      if (intent === "video-to-video") void this.generateVideo(text, true);
      else void this.generateVideo(text);
      return;
    }
    if (intent === "model3d-to-picture") {
      void this.generatePicture(text, "draw", undefined, this.lastGeneratedModelUrl());
      return;
    }
    if (intent === "text-to-model3d") {
      void this.generate3DModel(text);
      return;
    }
    if (intent === "model3d-to-model3d") {
      void this.generate3DModel(text, this.lastGeneratedModelUrl());
      return;
    }
    if (intent === "text-to-song" || intent === "song-to-song") {
      void this.generateSong(text);
      return;
    }
    if (intent === "text-to-sound" || intent === "sound-to-sound") {
      void this.generateSound(text);
      return;
    }
    if (intent === "text-to-picture") {
      void this.generatePicture(text, "draw");
      return;
    }
    if (intent === "picture-to-picture" || intent === "video-to-picture") {
      void this.generatePicture(text, "edit");
      return;
    }
    if (this.aiMode === "chat") this.sendChatMessage();
    else this.sendGeneralChatMessage();
  }
  /** One fast label from the AI; null lets the old word check run. */
  private async classifyPictureIntent(
    message: string,
    sources: { hasPicture: boolean; hasAttachedImage: boolean; hasVideo: boolean; hasModel3d: boolean; hasSong: boolean; hasSound: boolean; recentVideo?: boolean; lastVideoPrompt?: string },
  ): Promise<ChatIntent | null> {
    try {
      return await this.aiService.classifyMessage(
        message,
        sources.hasPicture,
        this.parentRef?.user?.id ?? 0,
        {
          attachedImage: sources.hasAttachedImage,
          video: sources.hasVideo,
          recentVideo: sources.recentVideo === true,
          lastVideoPrompt: sources.lastVideoPrompt || "",
          model3d: sources.hasModel3d,
          song: sources.hasSong,
          sound: sources.hasSound,
        },
      );
    } catch (error) {
      console.error(
        "AI message classification failed; using the old picture check.",
        error,
      );
      return null;
    }
  }
  private pictureIntentFromRules(
    message: string,
    sources: { hasPicture?: boolean; hasAttachedImage?: boolean; hasVideo?: boolean; hasModel3d?: boolean; hasSong?: boolean; hasSound?: boolean } = {},
  ): ChatIntent {
    const asks =
      /\b(generate|make|create|write|compose|produce|give me|play|sing|record|render|animate|film|change|edit|modify|alter|turn|convert|add|remove|put|replace|swap)\b/i.test(message);
    // A call for a moving picture is a video, even when the words name music too.
    const asksForVideo =
      /\b(video|animation|movie|film|animated clip|video clip|clip of)\b/i.test(message) && asks;
    if (asksForVideo) {
      const asksForPictureTarget =
        /\b(?:into|to|as)\s+(?:a\s+|an\s+|the\s+)?(?:picture|image|photo)\b/i.test(message) ||
        /\b(?:picture|image|photo)\b[\s\S]*?\bfrom\b[\s\S]*?\bvideo\b/i.test(message);
      if (asksForPictureTarget) return "video-to-picture";
      if (/\b(?:this|the|my|attached|current|last|that)\s+video\b/i.test(message)) {
        return "video-to-video";
      }
      if (/\b(?:this|the|my|attached|current|last|that)\s+(?:picture|image|photo)\b/i.test(message)) {
        return "picture-to-video";
      }
      return "text-to-video";
    }
    // A request to make a picture from a named 3D model uses the last model
    // as its reference, not the last picture.
    if (sources.hasModel3d &&
      /\b(?:3d|3-d|three[-\s]?d|three[-\s]?dimensional)\b[\s\S]*\bmodel\b[\s\S]*\b(?:picture|image|photo)\b/i.test(message)) {
      return "model3d-to-picture";
    }
    // A call for a 3D model, mesh or printable object goes to the 3D workflow,
    // unless the request names a picture of that model. "Generate a picture
    // of a 3D model" is a picture request, not a model request.
    const asksForPictureOf3DModel = this.asksForPictureOf3DModel(message);
    const asksFor3DModel = !asksForPictureOf3DModel &&
      ((/\b(?:3d|3-d|three[-\s]?d|three[-\s]?dimensional)\b/i.test(message) &&
        /\b(model|mesh|object|asset|statue|figure|printable|sculpt)\b/i.test(message) &&
        /\b(generate|make|create|build|sculpt|produce|design|render|give me|change|edit|modify|alter|add|remove|put|turn|convert)\b/i.test(message)) ||
      /\b(generate|make|create|build|sculpt|produce|design|render|change|edit|modify|alter|add|remove|put|turn|convert)\b(?:(?!\b(?:picture|image|photo|drawing|artwork|art|illustration|painting|sketch|portrait|cartoon|wallpaper|scene|landscape|poster|logo|banner|icon)\b)[\s\S])*?\b(model|mesh)\b/i.test(message));
    if (asksFor3DModel) {
      if (sources.hasModel3d && /\b(?:last|previous|this|that|my)\s+(?:3d\s+)?(?:model|mesh)\b/i.test(message)) {
        return "model3d-to-model3d";
      }
      return "text-to-model3d";
    }
    // A call for a song with words or music is a song, even when the words
    // name a picture too.
    const asksForSong =
      /\b(song|music|melody|tune|jingle|anthem|soundtrack|ballad|rap|lyrics)\b/i.test(message) && asks;
    if (asksForSong) {
      if (sources.hasSong && /\b(?:another|last|previous|this|that|my)\b[\s\S]*\b(?:song|music|melody|tune)\b/i.test(message)) {
        return "song-to-song";
      }
      return "text-to-song";
    }
    // A call for a sound effect, a noise or ambience goes to the sound model.
    const asksForSound =
      /\b(sound effects?|sfx|ambien(?:t|ce)|ambient noise|noise|soundscape|sounds?|audio clip)\b/i.test(message) && asks;
    if (asksForSound) {
      if (sources.hasSound && /\b(?:another|last|previous|this|that|my)\b[\s\S]*\b(?:sound|noise|effect)\b/i.test(message)) {
        return "sound-to-sound";
      }
      return "text-to-sound";
    }
    // "Swap out Pikachu for Charmander" with a video in the chat changes that
    // video, even when the message does not say "video".
    if (sources.hasVideo && this.followUpVideoEditRequest(message)) {
      return "video-to-video";
    }
    const legacy = this.pictureRequestFrom(message);
    if (!legacy) return "chat";
    if (/\b(?:this|the|my|attached|current|last|that)\s+video\b/i.test(message)) {
      return "video-to-picture";
    }
    return legacy.edit ? "picture-to-picture" : "text-to-picture";
  }
  /**
   * True when a message asks to change a video that is already in the chat:
   * "swap out Pikachu for Charmander", "use the last video to make it night".
   */
  private followUpVideoEditRequest(message: string): boolean {
    const text = (message || "").trim();
    if (!text) return false;
    // A request for a new video, picture, model, song or sound is not a video edit.
    if (
      /\b(?:generate|make|create|render|produce|animate|film)\s+(?:me\s+)?(?:a|an|another|new|short)\b[\s\S]*\b(?:video|clip|animation|movie|film)\b/i.test(text) ||
      /\b(?:picture|image|photo|drawing|artwork|3d|model|mesh|song|music|sound|sfx)\b/i.test(text)
    ) {
      return false;
    }
    const verb =
      "(?:swap|replace|recast|change|edit|modify|alter|transform|convert|restyle|recolou?r|repaint|turn|remove|delete|add|put|move|rotate|crop|blur|sharpen|brighten|darken|lighten|update|make)";
    const namesVideo = /\b(?:this|the|my|attached|current|last|that|previous|above)\s+(?:video|clip|animation|movie|film)\b/i.test(text);
    const startsWithEdit = new RegExp(
      `^(?:please\\s+|now\\s+|and\\s+|also\\s+|can\\s+you\\s+|could\\s+you\\s+|would\\s+you\\s+)?(?:use\\s+(?:the\\s+|that\\s+)?(?:last|previous|above)?\\s*(?:video|clip)\\s+to\\s+)?${verb}\\b`,
      "i",
    );
    if (/\b(?:swap|replace|recast)\b/i.test(text)) return true;
    return namesVideo && (startsWithEdit.test(text) || new RegExp(`\\b${verb}\\b`, "i").test(text));
  }
  /** True when the request asks for a picture that shows a 3D model. */
  private asksForPictureOf3DModel(message: string): boolean {
    const pictureWord = "picture|image|photo|drawing|artwork|art|illustration|painting|sketch|portrait|cartoon|wallpaper|scene|landscape|poster|logo|banner|icon";
    return new RegExp(
      `\\b(generate|make|create|build|sculpt|produce|design|render|give me)\\b` +
      `(?:(?!\\b(?:${pictureWord})\\b)[\\s\\S])*?\\b(?:${pictureWord})\\b` +
      `[\\s\\S]*?\\b(?:3d|3-d|three[-\\s]?d|three[-\\s]?dimensional)\\b` +
      `[\\s\\S]*?\\b(model|mesh|object|asset|statue|figure|printable|sculpt)\\b`,
      "i",
    ).test(message);
  }
  /**
   * The last picture Host AI made in this chat, from the picture in its
   * message. This is the picture a follow-up edit starts from.
   */
  private lastGeneratedPictureUrl(): string | null {
    for (let i = this.chatMessages.length - 1; i >= 0; i--) {
      const html = String(this.chatMessages[i]?.message ?? "");
      const match = /<img[^>]+src="([^"]+)"/i.exec(html);
      if (!match || !match[1]) continue;
      const url = match[1].replace(/&amp;/g, "&");
      if (url.startsWith("data:")) continue;
      return url;
    }
    return null;
  }
  /** The last 3D model made in this chat, from its message or hidden marker. */
  private lastGeneratedModelUrl(): string | null {
    for (let i = this.chatMessages.length - 1; i >= 0; i--) {
      const message = this.chatMessages[i];
      if (message?.model3dUrl) return message.model3dUrl;
      const html = String(message?.message ?? "");
      const match = /data-media-kind="model3d"[^>]*data-media-url="([^"]+)"/i.exec(html);
      if (match && match[1]) {
        return match[1].replace(/&amp;/g, "&").replace(/&quot;/g, '"');
      }
    }
    return null;
  }
  /** The prompt that made the last video in this chat. */
  private lastGeneratedVideoPrompt(): string {
    for (let i = this.chatMessages.length - 1; i >= 0; i--) {
      const message = this.chatMessages[i];
      const html = String(message?.message ?? "");
      if (!message?.videoUrl && !/data-media-kind="video"/i.test(html)) continue;
      for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
        const previous = this.chatMessages[j];
        if (previous?.sender !== "You") continue;
        const text = String(previous?.message ?? "")
          .replace(/<[^>]*>/g, " ")
          .replace(/&amp;/g, "&")
          .replace(/&quot;/g, '"')
          .replace(/\s+/g, " ")
          .trim();
        if (text) return text;
      }
      return "";
    }
    return "";
  }
  /** The last video made in this chat, from its message or hidden marker. */
  private lastGeneratedVideoUrl(): string | null {
    for (let i = this.chatMessages.length - 1; i >= 0; i--) {
      const message = this.chatMessages[i];
      if (message?.videoUrl) return message.videoUrl;
      const html = String(message?.message ?? "");
      const match = /data-media-kind="video"[^>]*data-media-url="([^"]+)"/i.exec(html);
      if (match && match[1]) {
        return match[1].replace(/&amp;/g, "&").replace(/&quot;/g, '"');
      }
    }
    return null;
  }
  /** The kind of the last song or sound made in this chat. */
  private lastGeneratedAudioKind(): "song" | "sound" | null {
    for (let i = this.chatMessages.length - 1; i >= 0; i--) {
      const message = this.chatMessages[i];
      const kind = String(message?.kind ?? "");
      if (kind !== "song" && kind !== "sound") continue;
      if (message?.audioUrl || /data-media-kind="audio"/i.test(String(message?.message ?? ""))) {
        return kind;
      }
    }
    return null;
  }
  /**
   * True when a message reads as an instruction to change the last 3D model:
   * "put a hat on the cow", "change the hat to red", "add a tail".
   */
  private followUpModelEditRequest(message: string): boolean {
    const text = (message || "").trim();
    if (!text) return false;
    if (this.pictureIntentFromRules(text) !== "chat") return false;
    const verb =
      "(?:put|add|remove|delete|change|make|turn|give|set|paint|recolou?r|replace|move|rotate|scale|attach|detach|edit|modify|alter|dress|pose)";
    const startsWithEdit = new RegExp(
      `^(?:please\\s+|now\\s+|and\\s+|also\\s+)*(?:can\\s+you\\s+|could\\s+you\\s+|would\\s+you\\s+)?(?:please\\s+)?${verb}\\b`,
      "i",
    );
    return startsWithEdit.test(text);
  }
  /**
   * True when a message reads as an instruction to change the last picture:
   * "make his jacket dark blue", "change the hat to red", "add a sword".
   * A request for a new picture, song, sound or video is not an edit.
   */
  private followUpEditRequest(message: string): boolean {
    const text = (message || "").trim();
    if (!text) return false;
    // Another kind of request (a picture, a song, a sound, a video) is not an edit.
    if (this.pictureIntentFromRules(text) !== "chat") return false;
    const namesPicture =
      /\b(picture|image|photo|drawing|graphic|illustration|artwork)\b/i.test(text);
    // A chat request for words, code or facts is not an edit of the picture.
    if (
      !namesPicture &&
      /\b(poem|story|essay|email|letter|joke|haiku|code|function|script|program|list|recipe|summary|plan|schedule|translation|answer|question|equation|sandwich)\b/i.test(text)
    ) {
      return false;
    }
    if (!namesPicture && /\bmake\s+me\s+(?:a|an|some)\b/i.test(text)) return false;
    // "Edit the picture to add a hat" is an edit even with no attachment.
    const legacy = this.pictureRequestFrom(text);
    if (legacy?.edit) return true;
    // A question that asks for an explanation is chat, not an edit.
    if (/^\s*(?:what|why|how|who|when|where|which|explain|tell|describe|summari[sz]e|write|translate)\b/i.test(text)) {
      return false;
    }
    const verb =
      "(?:make|change|turn|add|remove|delete|replace|swap|recolou?r|repaint|fix|adjust|modify|alter|edit|move|rotate|flip|crop|brighten|darken|lighten|blur|sharpen|give|put|set|paint|update|keep|hide|open|close|dress|pose|zoom)";
    const startsWithEdit = new RegExp(
      `^(?:please\\s+|now\\s+|and\\s+|also\\s+)*(?:can\\s+you\\s+|could\\s+you\\s+|would\\s+you\\s+)?(?:please\\s+)?${verb}\\b`,
      "i",
    );
    return startsWithEdit.test(text);
  }
  private sendGeneralChatMessage(): void {
    if (this.isStreaming) return;
    const parent = this.parentRef;
    if (!parent) return;
    const user = parent.user ?? new User(0);
    if (!this.userMessage.trim() && !this.selectedFile)
      return alert("No message sent");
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
    this.pushMessage({
      sender: "You",
      message: userText.replace("\n", "<br>"),
      attachedImage,
    });
    this.isStreaming = true;
    this.hasReceivedToken = false;
    this.streamAbortController = new AbortController();
    parent
      .getSessionToken()
      .then(async (sessionToken) => {
        const prompt =
          userText +
          this.engineeredText +
          JSON.stringify(this.savedMessageHistory) +
          ")";
        this.pushMessage({ sender: this.hostName, message: "" });
        const liveMsg = this.chatMessages[this.chatMessages.length - 1];
        let acc = "";
        let lastRender = 0;
        const renderThrottle = 40;
        const controller = this.streamAbortController;
        try {
          const fullReply = await this.aiService.sendMessageStream(
            user.id ?? 0,
            false,
            prompt,
            sessionToken,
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
            this.responseLength,
            this.selectedFile?.id,
            controller?.signal,
            this.textChatOptions(),
          );
          if (fullReply) {
            this.savedMessageHistory.push(fullReply);
            liveMsg.message = this.aiService.parseMessage(fullReply);
          } else if (acc) {
            liveMsg.message = this.aiService.parseMessage(acc);
            if (controller?.signal.aborted) {
              liveMsg.message +=
                ' <span class="ai-stopped-note">(stopped)</span>';
            }
          } else if (controller?.signal.aborted) {
            liveMsg.message =
              '<span class="ai-stopped-note">Response cancelled.</span>';
          } else {
            liveMsg.message = "No response from the AI.";
          }
          this.cdr.detectChanges();
          this.chatInput.nativeElement.value = "";
          this.chatInput.nativeElement.focus();
          this.savedMessageHistory.push(userText);
          this.userMessage = "";
          this.selectedFile = undefined;
          this.fileSelector?.removeAllFiles();
          this.isStreaming = false;
          this.streamAbortController = null;
          this.saveCurrentConversation();
          this.stopLoading();
        } catch (error: any) {
          console.error(error);
          const errorMsg =
            error?.reply ??
            error?.message ??
            (typeof error === "string" ? error : "");
          if (
            typeof errorMsg === "string" &&
            errorMsg.toLowerCase().includes("access denied")
          ) {
            this.parentRef?.showNotification("Access Denied");
            const idx = this.chatMessages.indexOf(liveMsg);
            if (idx >= 0) this.chatMessages.splice(idx, 1);
          } else {
            liveMsg.message = this.aiService.parseMessage(
              errorMsg || "Failed to reach the AI.",
            );
          }
          this.cdr.detectChanges();
          this.chatInput.nativeElement.value = "";
          setTimeout(() => {
            this.chatInput.nativeElement.focus();
          }, 50);
          this.savedMessageHistory.push(userText);
          this.userMessage = "";
          this.selectedFile = undefined;
          this.fileSelector?.removeAllFiles();
          this.isStreaming = false;
          this.streamAbortController = null;
          this.saveCurrentConversation();
          this.stopLoading();
        }
      })
      .catch(() => {
        console.error("Failed to get session token");
        this.isStreaming = false;
        this.streamAbortController = null;
        this.saveCurrentConversation();
        this.stopLoading();
        this.pushMessage({
          sender: "System",
          message: "Failed to reach the AI.",
        });
      });
  }
  /**
   * Fallback when the AI classifier is unavailable. The full words of a
   * drawing request, and whether it asks to change a picture at hand.
   */
  private pictureRequestFrom(
    message: string,
  ): { prompt: string; edit: boolean } | null {
    const original = (message || "").trim();
    if (!original) return null;
    const thisPicture =
      "(?:this|the|my)\\s+(?:picture|image|photo|drawing|selfie)";
    const verbs =
      "(?:generate|create|draw|paint|sketch|illustrate|render|make|design|edit|change|modify|alter|replace|remove|add|turn|redraw|rework|repaint|restyle|convert)";
    const nouns =
      "(?:picture|image|photo|drawing|artwork|art|illustration|painting|sketch|portrait|cartoon|wallpaper|scene|landscape|character|poster|logo|banner|icon)";
    const basePhrase = new RegExp(
      `\\b(?:use\\s+${thisPicture}\\s+to|turn\\s+${thisPicture}\\s+(?:into|to)|` +
        `(?:redraw|rework|repaint|restyle)\\s+${thisPicture}\\s+(?:as|into|to)|` +
        `make\\s+${thisPicture}\\b|convert\\s+${thisPicture}\\s+(?:to|into)|` +
        `edit\\s+${thisPicture}\\b|based\\s+on\\s+${thisPicture}\\b)`,
      "i",
    );
    const changesPicture = new RegExp(
      `\\b(?:edit|change|modify|alter|replace|remove|add|turn|make|redraw|rework|repaint|restyle|convert)\\b[\\s\\S]*\\b${thisPicture}\\b`,
      "i",
    );
    const namesDrawing = new RegExp(
      `\\b${verbs}\\b[\\s\\S]*\\b${nouns}\\b`,
      "i",
    );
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
    return url ? await this.pictureUrlToDataUrl(url) : null;
  }
  /** One served picture as a data URL, so the editor can take it as the base. */
  private async pictureUrlToDataUrl(url: string): Promise<string | null> {
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      const blob = await response.blob();
      return await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () =>
          resolve(typeof reader.result === "string" ? reader.result : null);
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
    const isImage =
      (file.fileType ?? "").toLowerCase().startsWith("image") ||
      /\.(png|jpe?g|webp|gif|bmp)$/.test(name);
    if (!isImage) return null;
    let folder = (file.directory ?? "").replace(/\\/g, "/");
    const cut = folder.toLowerCase().lastIndexOf("assets/uploads/");
    if (cut >= 0) folder = folder.slice(cut + "assets/uploads/".length);
    folder = folder.replace(/^\.?\/?/, "").replace(/\/+$/, "");
    const path =
      folder && folder !== "." ? `${folder}/${file.fileName}` : file.fileName;
    return `/assets/Uploads/${path.split("/").map(encodeURIComponent).join("/")}`;
  }
  /** Draws one picture on the server's GPU and shows it in the chat. */
  private async generatePicture(
    prompt: string,
    intent: "draw" | "edit",
    referenceImage?: string | null,
    referenceModelUrl?: string | null,
  ): Promise<void> {
    const parent = this.parentRef;
    if (!parent) return;
    if (this.isStreaming) return;
    const editRequest = intent === "edit";
    this.startLoading();
    const advancedReference = this.advancedImageReference;
    const attachedPicture = advancedReference ?? await this.basePicture();
    // An edit with no picture in the camera or the selector starts from the
    // last picture Host AI made in this chat. The server needs the file as a
    // data URL, not as a link.
    const referenceUrl = attachedPicture
      ? null
      : referenceImage ?? (editRequest ? this.lastGeneratedPictureUrl() : null);
    const referencePicture = referenceUrl
      ? await this.pictureUrlToDataUrl(referenceUrl)
      : null;
    const modelReference = referenceModelUrl ?? null;
    const baseImage = modelReference
      ? null
      : editRequest
        ? attachedPicture ?? referencePicture
        : advancedReference;
    if (editRequest && !baseImage && !modelReference) {
      this.stopLoading();
      this.pushMessage({
        sender: this.hostName,
        message:
          "To edit a picture, add one with Camera, Upload, or the file selector, or generate a picture first, then send the message again.",
      });
      this.cdr.detectChanges();
      return;
    }
    let averageMs = 0;
    const userId = parent.user?.id ?? 0;
    if (userId > 0) {
      try {
        const sessionToken = await parent.getSessionToken();
        if (sessionToken) {
          const estimate = await this.aiService.getImageGenerationEstimate(
            userId,
            sessionToken,
          );
          averageMs = estimate.averageMs;
        }
      } catch (error) {
        console.error("Could not load the picture time estimate.", error);
      }
    }
    if (averageMs <= 0) averageMs = this.averageImageGenerationMs();
    this.pushMessage({
      sender: "You",
      kind: "image",
      message: this.aiService.parseMessage(prompt),
      attachedImage: attachedPicture ?? (editRequest ? referenceUrl : null) ?? undefined,
      attachedLabel: advancedReference
        ? this.referenceLabel("Reference picture", this.advancedImageReferenceName)
        : undefined,
    });
    const imagePromptMsg = this.chatMessages[this.chatMessages.length - 1];
    this.pushMessage({
      sender: this.hostName,
      message: editRequest ? "Editing that picture…" : "Drawing that picture…",
    });
    const liveMsg = this.chatMessages[this.chatMessages.length - 1];
    const startedAt = Date.now();
    const progressId = this.newPictureProgressId();
    const imageOptions = { ...this.pictureOptions(), initModelUrl: modelReference ?? undefined };
    this.setGenerationRequestDetails(liveMsg, prompt, {
      UserId: userId, Message: prompt, InitImage: baseImage || null, ProgressId: progressId,
      Width: imageOptions.width, Height: imageOptions.height, Steps: imageOptions.steps,
      Cfg: imageOptions.cfg, Guidance: imageOptions.guidance, Denoise: imageOptions.denoise,
      Seed: imageOptions.seed, NegativePrompt: imageOptions.negativePrompt,
      Enhance: imageOptions.enhance, InitModelUrl: imageOptions.initModelUrl || null,
    });
    this.startPictureProgress(liveMsg, averageMs, startedAt, progressId);
    try {
      const reply = await this.aiService.generateImage(
        parent.user?.id ?? 0,
        prompt,
        baseImage,
        progressId,
        imageOptions,
      );
      const url: string | undefined = reply?.imageUrl ?? reply?.ImageUrl;
      if (!url) throw new Error("The picture server sent no picture.");
      const serverMs = Number(reply?.durationMs ?? reply?.DurationMs);
      const durationMs = serverMs > 0 ? serverMs : Date.now() - startedAt;
      imagePromptMsg.durationMs = Math.max(1, Math.round(durationMs));
      const promptUsed = (reply?.Prompt ?? reply?.prompt ?? prompt).trim();
      liveMsg.imageUrl = url;
      liveMsg.message = this.pictureMarkup(url, prompt, promptUsed, intent);
      this.savedMessageHistory.push(`[picture of ${prompt}]`); 
      if (advancedReference) {
        this.advancedImageReference = null;
        this.advancedImageReferenceName = "";
      } else if (attachedPicture) {
        this.capturedImage = null;
        this.selectedFile = undefined;
        this.fileSelector?.removeAllFiles();
      }
    } catch (error: any) {
      console.error("Picture generation failed:", error);
      if (liveMsg.pictureCancelled) {
        liveMsg.message = "Generation cancelled.";
      } else {
        const reason = typeof error?.message === "string" ? error.message : "";
        liveMsg.message = reason
          ? `I could not draw that picture. The picture server said: ${reason}`
          : "I could not draw that picture. The picture server did not answer.";
        parent.showNotification("Picture generation unavailable.");
      }
    } finally {
      this.finishPictureProgress(liveMsg);
    }
    this.chatInput.nativeElement.value = "";
    this.userMessage = "";
    this.cdr.detectChanges();
    this.chatInput.nativeElement.focus();
    this.saveCurrentConversation();
    this.stopLoading();
  }
  /** Makes one song on the server's music model and shows it in the chat. */
  private async generateSong(prompt: string): Promise<void> {
    const parent = this.parentRef;
    if (!parent) return;
    if (this.isStreaming) return;
    this.startLoading();
    const userId = parent.user?.id ?? 0;
    this.pushMessage({
      sender: "You",
      kind: "song",
      message: this.aiService.parseMessage(prompt),
    });
    this.pushMessage({
      sender: this.hostName,
      kind: "song",
      message: "Composing that song…",
    });
    const liveMsg = this.chatMessages[this.chatMessages.length - 1];
    const startedAt = Date.now();
    const progressId = this.newPictureProgressId();
    const songSeconds = this.songSeconds > 0
      ? Math.min(240, Math.max(10, Math.round(this.songSeconds)))
      : undefined;
    this.setGenerationRequestDetails(liveMsg, prompt, {
      UserId: userId, Message: prompt, ProgressId: progressId, Seconds: songSeconds,
    });
    this.startPictureProgress(liveMsg, 0, startedAt, progressId);
    try {
      const reply = await this.aiService.generateSong(userId, prompt, progressId, songSeconds);
      const url: string | undefined = reply?.songUrl ?? reply?.SongUrl;
      if (!url) throw new Error("The music server sent no song.");
      const seconds = Number(reply?.seconds) || 120;
      const promptUsed = (reply?.Prompt ?? reply?.prompt ?? prompt).trim();
      const lyrics = String(reply?.Lyrics ?? reply?.lyrics ?? "").trim();
      liveMsg.audioUrl = url;
      liveMsg.message =
        `<p>🎵 ${this.escapeHtml(prompt)}</p>` +
        `<p class="smallFont">${seconds} second song with words · style: ${this.escapeHtml(promptUsed)}</p>` +
        (lyrics ? `<pre class="songLyrics">${this.escapeHtml(lyrics)}</pre>` : "") +
        this.mediaMarker("audio", url);
      this.savedMessageHistory.push(`[song of ${prompt}]`);
    } catch (error: any) {
      console.error("Song generation failed:", error);
      if (liveMsg.pictureCancelled) {
        liveMsg.message = "Generation cancelled.";
      } else {
        const reason = typeof error?.message === "string" ? error.message : "";
        liveMsg.message = reason
          ? `I could not make that song. The music server said: ${this.escapeHtml(reason)}`
          : "I could not make that song. The music server did not answer.";
        parent.showNotification("Song generation unavailable.");
      }
    } finally {
      this.finishPictureProgress(liveMsg);
    }
    this.chatInput.nativeElement.value = "";
    this.userMessage = "";
    this.cdr.detectChanges();
    this.chatInput.nativeElement.focus();
    this.saveCurrentConversation();
    this.stopLoading();
  }
  /** Makes one sound effect or piece of ambience on the server's sound model. */
  private async generateSound(prompt: string): Promise<void> {
    const parent = this.parentRef;
    if (!parent) return;
    if (this.isStreaming) return;
    this.startLoading();
    const userId = parent.user?.id ?? 0;
    this.pushMessage({
      sender: "You",
      kind: "sound",
      message: this.aiService.parseMessage(prompt),
    });
    this.pushMessage({
      sender: this.hostName,
      kind: "sound",
      message: "Making that sound…",
    });
    const liveMsg = this.chatMessages[this.chatMessages.length - 1];
    const startedAt = Date.now();
    const progressId = this.newPictureProgressId();
    const soundSeconds = this.soundSeconds > 0
      ? Math.min(47, Math.max(5, Math.round(this.soundSeconds)))
      : undefined;
    this.setGenerationRequestDetails(liveMsg, prompt, {
      UserId: userId, Message: prompt, ProgressId: progressId, Seconds: soundSeconds,
    });
    this.startPictureProgress(liveMsg, 0, startedAt, progressId);
    try {
      const reply = await this.aiService.generateSound(userId, prompt, progressId, soundSeconds);
      const url: string | undefined = reply?.soundUrl ?? reply?.SoundUrl;
      if (!url) throw new Error("The sound server sent no sound.");
      const seconds = Number(reply?.seconds) || 45;
      const promptUsed = (reply?.Prompt ?? reply?.prompt ?? prompt).trim();
      liveMsg.audioUrl = url;
      liveMsg.message =
        `<p>🔊 ${this.escapeHtml(prompt)}</p>` +
        `<p class="smallFont">${seconds} second sound · made from: ${this.escapeHtml(promptUsed)}</p>` +
        this.mediaMarker("audio", url);
      this.savedMessageHistory.push(`[sound of ${prompt}]`);
    } catch (error: any) {
      console.error("Sound generation failed:", error);
      if (liveMsg.pictureCancelled) {
        liveMsg.message = "Generation cancelled.";
      } else {
        const reason = typeof error?.message === "string" ? error.message : "";
        liveMsg.message = reason
          ? `I could not make that sound. The sound server said: ${this.escapeHtml(reason)}`
          : "I could not make that sound. The sound server did not answer.";
        parent.showNotification("Sound generation unavailable.");
      }
    } finally {
      this.finishPictureProgress(liveMsg);
    }
    this.chatInput.nativeElement.value = "";
    this.userMessage = "";
    this.cdr.detectChanges();
    this.chatInput.nativeElement.focus();
    this.saveCurrentConversation();
    this.stopLoading();
  }
  /** Makes one short video on the server's video model and shows it in the chat. */
  private async generateVideo(prompt: string, useLastVideo = false): Promise<void> {
    const parent = this.parentRef;
    if (!parent) return;
    if (this.isStreaming) return;
    this.startLoading();
    const userId = parent.user?.id ?? 0;
    const lastVideoUrl =
      useLastVideo &&
      !this.advancedVideoReference &&
      !this.advancedVideoImageReference &&
      !this.capturedVideo
        ? this.lastGeneratedVideoUrl()
        : null;
    const lastVideoReference = lastVideoUrl
      ? await this.pictureUrlToDataUrl(lastVideoUrl)
      : null;
    if (lastVideoUrl && !lastVideoReference) {
      this.stopLoading();
      parent.showNotification("Could not read the last video.");
      return;
    }
    const referenceVideo =
      this.advancedVideoReference ??
      this.capturedVideo ??
      lastVideoReference;
    const referenceImage = this.advancedVideoImageReference;
    const attachedLabel = referenceImage && referenceVideo
      ? this.referenceLabel(
          "Reference video (motion) + picture (subject)",
          this.advancedVideoImageReferenceName || this.advancedVideoReferenceName,
        )
      : referenceImage
        ? this.referenceLabel(
            "Reference picture",
            referenceImage === this.advancedVideoImageReference
              ? this.advancedVideoImageReferenceName
              : "",
          )
        : referenceVideo
          ? this.referenceLabel(
              "Reference video",
              referenceVideo === this.advancedVideoReference
                ? this.advancedVideoReferenceName
                : referenceVideo === this.capturedVideo
                  ? this.capturedVideoName
                  : referenceVideo === lastVideoReference
                    ? "last generated video"
                    : "",
            )
          : undefined;
    this.pushMessage({
      sender: "You",
      kind: "video",
      message: this.aiService.parseMessage(prompt),
      attachedImage: referenceImage ?? undefined,
      attachedVideo: referenceVideo ?? undefined,
      attachedLabel,
    });
    this.pushMessage({
      sender: this.hostName,
      kind: "video",
      message: "Filming that video…",
    });
    const liveMsg = this.chatMessages[this.chatMessages.length - 1];
    const startedAt = Date.now();
    const progressId = this.newPictureProgressId();
    const videoOptions = this.videoOptions();
    if (!videoOptions.initVideo && !videoOptions.initImage && lastVideoReference) {
      videoOptions.initVideo = lastVideoReference;
    }
    if (this.videoSound) {
      videoOptions.sound = this.videoSoundPrompt.trim() || prompt;
    }
    if (this.videoMask && videoOptions.initVideo && videoOptions.initImage) {
      videoOptions.mask = this.videoMask;
    }
    this.setGenerationRequestDetails(liveMsg, prompt, {
      UserId: userId, Message: prompt, ProgressId: progressId, Seconds: videoOptions.seconds,
      Width: videoOptions.width, Height: videoOptions.height,
      InitVideo: videoOptions.initVideo, InitImage: videoOptions.initImage,
      NegativePrompt: videoOptions.negativePrompt, Seed: videoOptions.seed,
      Guidance: videoOptions.guidance, Steps: videoOptions.steps, Quality: videoOptions.quality,
      Denoise: videoOptions.denoise, Enhance: videoOptions.enhance,
      Mask: videoOptions.mask, Sound: videoOptions.sound,
    });
    this.startPictureProgress(liveMsg, 0, startedAt, progressId);
    try {
      const reply = await this.aiService.generateVideo(userId, prompt, progressId, videoOptions);
      const url: string | undefined = reply?.videoUrl ?? reply?.VideoUrl;
      if (!url) throw new Error("The video server sent no video.");
      const seconds = Number(reply?.seconds) || 5;
      const promptUsed = (reply?.Prompt ?? reply?.prompt ?? prompt).trim();
      const fromImage = reply?.imageToVideo === true || reply?.ImageToVideo === true;
      const fromVideo = reply?.videoToVideo === true || reply?.VideoToVideo === true;
      const parts = Number(reply?.parts ?? reply?.Parts) || 1;
      const hasSound = reply?.sound === true || reply?.Sound === true;
      const modelPrompt = String(reply?.Prompt ?? reply?.prompt ?? "").trim();
      if (modelPrompt) liveMsg.generationModelPrompt = modelPrompt;
      const replyParameters = reply?.parameters ?? reply?.Parameters;
      if (replyParameters && typeof replyParameters === "object") {
        liveMsg.generationModelParameters = this.generationParametersFromPayload(replyParameters as Record<string, unknown>);
      }
      const madeFrom = fromVideo && fromImage
        ? "your reference video and picture"
        : fromImage ? "your picture"
          : fromVideo ? "your reference video"
            : this.escapeHtml(promptUsed);
      liveMsg.videoUrl = url;
      liveMsg.message =
        `<p>🎬 ${this.escapeHtml(prompt)}</p>` +
        `<p class="smallFont">${seconds} second video${parts > 1 ? ` in ${parts} joined parts` : ""}${hasSound ? " with sound" : ""} · made from: ${madeFrom}</p>` +
        this.mediaMarker("video", url);
      this.savedMessageHistory.push(`[video of ${prompt}]`);
      if (this.advancedVideoReference) {
        this.advancedVideoReference = null;
        this.advancedVideoReferenceName = "";
      }
      if (this.advancedVideoImageReference) {
        this.advancedVideoImageReference = null;
        this.advancedVideoImageReferenceName = "";
      }
      if (this.capturedVideo) {
        this.capturedVideo = null;
        this.capturedVideoName = "";
      }
      this.resetVideoMaskState();
    } catch (error: any) {
      console.error("Video generation failed:", error);
      if (liveMsg.pictureCancelled) {
        liveMsg.message = "Generation cancelled.";
      } else {
        const reason = typeof error?.message === "string" ? error.message : "";
        liveMsg.message = reason
          ? `I could not make that video. The video server said: ${this.escapeHtml(reason)}`
          : "I could not make that video. The video server did not answer.";
        parent.showNotification("Video generation unavailable.");
      }
    } finally {
      this.finishPictureProgress(liveMsg);
    }
    this.chatInput.nativeElement.value = "";
    this.userMessage = "";
    this.cdr.detectChanges();
    this.chatInput.nativeElement.focus();
    this.saveCurrentConversation();
    this.stopLoading();
  }
  /** Builds one 3D model on the server and shows it in a turning viewer. */
  private async generate3DModel(prompt: string, referenceModelUrl?: string | null): Promise<void> {
    const parent = this.parentRef;
    if (!parent) return;
    if (this.isStreaming) return;
    this.startLoading();
    const userId = parent.user?.id ?? 0;
    const advancedReference = this.advanced3DReference;
    const referenceImage = referenceModelUrl
      ? null
      : advancedReference ?? await this.basePicture();
    const attachedLabel = referenceModelUrl
      ? this.referenceLabel(
          "Reference 3D model",
          referenceModelUrl === this.advancedModelReference
            ? this.advancedModelReferenceName
            : "",
        )
      : advancedReference
        ? this.referenceLabel("Reference picture", this.advanced3DReferenceName)
        : undefined;
    this.pushMessage({
      sender: "You",
      kind: "model3d",
      message: this.aiService.parseMessage(prompt),
      attachedImage: referenceImage ?? undefined,
      attachedModelUrl: referenceModelUrl ?? undefined,
      attachedLabel,
    });
    this.pushMessage({
      sender: this.hostName,
      kind: "model3d",
      message: referenceModelUrl
        ? "Building that 3D model from your last model…"
        : referenceImage
          ? "Building that 3D model from your picture…"
          : "Building that 3D model…",
    });
    const liveMsg = this.chatMessages[this.chatMessages.length - 1];
    const startedAt = Date.now();
    const progressId = this.newPictureProgressId();
    this.setGenerationRequestDetails(liveMsg, prompt, {
      UserId: userId, Message: prompt, ProgressId: progressId,
      InitImage: referenceImage || null, InitModelUrl: referenceModelUrl || null,
    });
    this.startPictureProgress(liveMsg, 0, startedAt, progressId);
    try {
      const reply = await this.aiService.generate3DModel(userId, prompt, progressId, referenceImage, referenceModelUrl);
      const url: string | undefined = reply?.modelUrl ?? reply?.ModelUrl;
      if (!url) throw new Error("The 3D server sent no model.");
      const promptUsed = (reply?.Prompt ?? reply?.prompt ?? prompt).trim();
      const format = String(reply?.format ?? reply?.Format ?? "glb").toLowerCase();
      const fromImage = reply?.fromImage === true || reply?.FromImage === true;
      const fromModel = reply?.fromModel === true || reply?.FromModel === true;
      liveMsg.model3dUrl = url;
      liveMsg.message =
        `<p>🧊 ${this.escapeHtml(prompt)}</p>` +
        `<p class="smallFont">3D model (${this.escapeHtml(format.toUpperCase())}) · made from: ${fromModel ? "your last 3D model" : fromImage ? "your picture" : this.escapeHtml(promptUsed)}</p>` +
        this.mediaMarker("model3d", url);
      this.savedMessageHistory.push(`[3D model of ${prompt}]`);
      if (referenceModelUrl) {
        this.advancedModelReference = null;
        this.advancedModelReferenceName = "";
      }
      if (advancedReference) {
        this.advanced3DReference = null;
        this.advanced3DReferenceName = "";
      } else if (referenceImage) {
        this.capturedImage = null;
        this.selectedFile = undefined;
        this.fileSelector?.removeAllFiles();
      }
    } catch (error: any) {
      console.error("3D model generation failed:", error);
      if (liveMsg.pictureCancelled) {
        liveMsg.message = "Generation cancelled.";
      } else {
        const reason = typeof error?.message === "string" ? error.message : "";
        liveMsg.message = reason
          ? `I could not make that 3D model. The 3D server said: ${this.escapeHtml(reason)}`
          : "I could not make that 3D model. The 3D server did not answer.";
        parent.showNotification("3D model generation unavailable.");
      }
    } finally {
      this.finishPictureProgress(liveMsg);
    }
    this.chatInput.nativeElement.value = "";
    this.userMessage = "";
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
        if (
          message.kind === "image" &&
          typeof message.durationMs === "number" &&
          message.durationMs > 0
        ) {
          recent.push(message);
        }
      }
    }
    const durations = recent
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
      .slice(0, 10)
      .map((message) => message.durationMs ?? 0);
    if (!durations.length) return 0;
    return Math.round(
      durations.reduce((sum, ms) => sum + ms, 0) / durations.length,
    );
  }
  /** Show the average while waiting, then switch to ComfyUI's real step percent. */
  /** Shows the prompt and every request payload value while the media loads. */
  private setGenerationRequestDetails(
    message: AIMessage,
    prompt: string,
    payload: Record<string, unknown>,
  ): void {
    message.generationPrompt = prompt;
    message.generationParameters = this.generationParametersFromPayload(payload);
  }
  private generationParametersFromPayload(payload: Record<string, unknown>): GenerationRequestParameter[] {
    const labels: Record<string, string> = {
      UserId: "User ID", ProgressId: "Progress ID", InitImage: "Init image",
      InitVideo: "Init video", InitModelUrl: "Init model URL", Width: "Width",
      Height: "Height", Steps: "Steps", Cfg: "CFG", Guidance: "Guidance",
      Denoise: "Denoise", Seed: "Seed", NegativePrompt: "Negative prompt",
      Enhance: "Rewrite prompt (Enhance)", Seconds: "Seconds",
      Mode: "Mode", Fps: "FPS", Frames: "Frames",
      ReferenceVideo: "Reference video", ReferenceImage: "Reference picture",
      Shift: "Shift", Sampler: "Sampler", Scheduler: "Scheduler",
      Quality: "Quality mode", PromptRewritten: "Prompt rewritten",
      EditStrength: "Edit strength", Parts: "Parts", Sound: "Sound", Mask: "Swap mask",
    };
    const parameters: GenerationRequestParameter[] = [];
    for (const [key, value] of Object.entries(payload)) {
      if (key === "Message" || value === undefined || value === null || value === "") continue;
      parameters.push({
        label: labels[key] ?? key,
        value: this.generationParameterValue(value),
      });
    }
    return parameters;
  }
  private generationParameterValue(value: unknown): string {
    if (typeof value === "string") {
      if (value.startsWith("data:")) {
        const mime = value.slice(5, value.indexOf(";") > 0 ? value.indexOf(";") : 20) || "file";
        const kb = Math.max(1, Math.round(value.length / 1024));
        return `embedded ${mime} (${kb} KB)`;
      }
      return value;
    }
    if (typeof value === "boolean") return value ? "true" : "false";
    return String(value);
  }
  private startPictureProgress(
    message: AIMessage,
    averageMs: number,
    startedAt: number,
    progressId: string,
  ): void {
    this.stopPictureProgress();
    message.pictureHasEstimate = averageMs > 0;
    message.pictureProgress = 0;
    message.pictureLive = false;
    message.pictureCancelled = false;
    this.activePictureProgressId = progressId;
    this.activePictureMessage = message;
    message.pictureProgressText =
      message.kind === "song"
        ? "Composing…"
        : message.kind === "sound"
          ? "Making sound…"
          : message.kind === "video"
            ? "Rendering video…"
            : message.kind === "model3d"
              ? "Building 3D model…"
              : "Drawing…";
    const run = ++this.pictureProgressRun;
    const update = () => {
      if (run !== this.pictureProgressRun) return;
      if (!message.pictureLive && message.pictureHasEstimate && averageMs > 0) {
        const elapsed = Date.now() - startedAt;
        message.pictureProgress = Math.min(
          95,
          Math.round((elapsed / averageMs) * 100),
        );
        const seconds = Math.max(0, Math.ceil((averageMs - elapsed) / 1000));
        message.pictureProgressText =
          seconds > 0
            ? `About ${seconds} second${seconds === 1 ? "" : "s"} left`
            : "Almost done";
      }
      this.cdr.detectChanges();
    };
    update();
    this.pictureProgressTimer = setInterval(update, 500);
    this.startPictureProgressPoll(message, progressId, run);
  }
  /** Poll the server's ComfyUI WebSocket step percent while the picture runs. */
  private startPictureProgressPoll(
    message: AIMessage,
    progressId: string,
    run: number,
  ): void {
    let inFlight = false;
    const poll = async () => {
      if (inFlight || run !== this.pictureProgressRun) return;
      inFlight = true;
      try {
        const progress = await this.aiService.getImageProgress(progressId);
        if (run !== this.pictureProgressRun) return;
        if (progress.stage === "Error" || progress.stage === "Interrupted")
          return;
        let detailsChanged = false;
        if (progress.prompt) {
          message.generationModelPrompt = progress.prompt;
          detailsChanged = true;
        }
        if (progress.parameters && typeof progress.parameters === "object") {
          message.generationModelParameters =
            this.generationParametersFromPayload(progress.parameters as Record<string, unknown>);
          detailsChanged = true;
        }
        if (!progress.done && this.isModelLoadingStage(progress.stage)) {
          message.pictureLive = true;
          // A new stage is not a new job. Keep the bar where it is; only show
          // the moving stripe while the run has not reported any progress yet.
          message.pictureHasEstimate = (message.pictureProgress ?? 0) > 0;
          message.pictureProgressText = progress.stage;
          this.cdr.detectChanges();
          return;
        }
        if (progress.done || progress.percent > 0) {
          const finishing = progress.done || progress.stage === "Finishing";
          message.pictureLive = true;
          message.pictureHasEstimate = true;
          message.pictureProgress = progress.done ? 100 : progress.percent;
          const verb =
            message.kind === "song"
              ? "Composing"
              : message.kind === "sound"
                ? "Making sound"
                : message.kind === "video"
                  ? "Rendering video"
                  : message.kind === "model3d"
                    ? "Building 3D model"
                    : "Drawing";
          message.pictureProgressText = finishing
            ? "Finishing…"
            : `${verb}… ${progress.percent}%`;
          this.cdr.detectChanges();
        } else if (detailsChanged) {
          this.cdr.detectChanges();
        }
      } catch {
      } finally {
        inFlight = false;
      }
    };
    this.pictureProgressPoll = setInterval(poll, 500);
    void poll();
  }
  /** A named stage from the server, such as "Loading high noise model…". */
  private isModelLoadingStage(stage: string): boolean {
    if (!stage) return false;
    return ![
      "Queued",
      "Preparing",
      "Sampling",
      "Finishing",
      "Done",
      "Error",
      "Interrupted",
    ].includes(stage);
  }
  /** A valid UUID for one progress slot; crypto is missing in some webviews. */
  private newPictureProgressId(): string {
    const cryptoApi = globalThis.crypto;
    if (cryptoApi && typeof cryptoApi.randomUUID === "function")
      return cryptoApi.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
      const random = Math.floor(Math.random() * 16);
      const value = char === "x" ? random : (random & 0x3) | 0x8;
      return value.toString(16);
    });
  }
  private finishPictureProgress(message: AIMessage): void {
    this.stopPictureProgress();
    message.pictureProgress = undefined;
    message.pictureHasEstimate = undefined;
    message.pictureLive = undefined;
    message.pictureCancelled = undefined;
    message.pictureProgressText = undefined;
    if (this.activePictureMessage === message) {
      this.activePictureMessage = null;
      this.activePictureProgressId = "";
    }
  }
  /** Stop a running picture, video, 3D, song or sound generation. */
  async cancelPictureGeneration(message: AIMessage) {
    if (!this.activePictureMessage || this.activePictureMessage !== message) return;
    const progressId = this.activePictureProgressId;
    if (!progressId || message.pictureCancelled) return;
    message.pictureCancelled = true;
    message.pictureProgressText = "Cancelling…";
    this.cdr.detectChanges();
    try {
      await this.aiService.cancelGeneration(progressId);
    } catch (error) {
      console.error("Could not cancel the generation.", error);
      message.pictureCancelled = false;
      message.pictureProgressText = "Could not cancel. Try again.";
      this.cdr.detectChanges();
    }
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
  private pictureMarkup(url: string, alt: string, sentPrompt: string, intent: "draw" | "edit"): string {
    const safeUrl = this.escapeHtml(url);
    const safeAlt = this.escapeHtml(alt);
    const image =
      `<a class="generated-picture-link" href="${safeUrl}" target="_blank">` +
      `<img class="generated-picture" src="${safeUrl}" alt="${safeAlt}"></a>` +
      this.mediaMarker("image", url);
    const sent = (sentPrompt ?? "").trim();
    if (!sent) return image;
    return (
      image +
      '<div class="generated-prompt"><span class="generated-prompt-label">Intent:</span>' +
      `${this.escapeHtml(intent)}</div>` +
      '<div class="generated-prompt"><span class="generated-prompt-label">Prompt used:</span>' +
      `${this.escapeHtml(sent)}</div>`
    );
  }
  /** Hidden marker in a message, so chat history can restore media after reload. */
  private mediaMarker(kind: "image" | "audio" | "video" | "model3d", url: string): string {
    return `<span class="chat-media-marker" data-media-kind="${kind}" data-media-url="${this.escapeHtml(url)}" hidden></span>`;
  }
  /** The picture shown in a generated picture message, for its Download button. */
  imageUrlOf(message: AIMessage): string | null {
    if (message.imageUrl) return message.imageUrl;
    const html = String(message.message ?? "");
    const match = /<img[^>]+src="([^"]+)"/i.exec(html);
    if (!match || !match[1] || match[1].startsWith("data:")) return null;
    return match[1].replace(/&amp;/g, "&").replace(/&quot;/g, '"');
  }
  /** A file name for a generated media Download button. */
  downloadName(url: string, fallback: string): string {
    try {
      const clean = String(url ?? "").split("?")[0].split("#")[0];
      const name = clean.substring(clean.lastIndexOf("/") + 1);
      if (name) return decodeURIComponent(name);
    } catch {}
    return `host-ai-${fallback}`;
  }
  /** Restore media URLs saved inside a message's hidden markers. */
  private withMediaFields(message: AIMessage): AIMessage {
    const html = String(message.message ?? "");
    const read = (kind: string): string | null => {
      const pattern = new RegExp(
        `data-media-kind="${kind}"[^>]*data-media-url="([^"]+)"`,
        "i",
      );
      const match = pattern.exec(html);
      if (!match || !match[1]) return null;
      return match[1]
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");
    };
    if (!message.audioUrl) message.audioUrl = read("audio") ?? undefined;
    if (!message.videoUrl) message.videoUrl = read("video") ?? undefined;
    if (!message.model3dUrl) message.model3dUrl = read("model3d") ?? undefined;
    if (!message.imageUrl) {
      message.imageUrl = read("image") ?? undefined;
      if (!message.imageUrl) {
        const match = /<img[^>]+src="([^"]+)"/i.exec(html);
        if (match && match[1] && !match[1].startsWith("data:")) {
          message.imageUrl = match[1].replace(/&amp;/g, "&");
        }
      }
    }
    return message;
  }
  private referenceLabel(kind: string, name: string): string {
    const clean = (name ?? "").trim();
    return clean ? `${kind} · ${clean}` : kind;
  }
  private escapeHtml(value: any): string {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  /** Interrupt the in-flight stream (used by the Cancel button). */
  cancelStream() {
    this.streamAbortController?.abort();
  }
  private voiceInterimTail = "";
  speechInterimEvent(transcript?: string) {
    this.applyVoiceText((transcript ?? "").trim(), true);
  }
  speechRecognitionEvent(transcript: string | undefined) {
    if (!transcript?.trim()) {
      this.voiceInterimTail = "";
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
    this.voiceInterimTail = interim ? spoken : "";
    input.value = text;
    this.userMessage = text;
    this.cdr.detectChanges();
  }
  private voiceWithoutInterim(value: string): string {
    if (!this.voiceInterimTail || !value.endsWith(this.voiceInterimTail))
      return value;
    return value.slice(0, -this.voiceInterimTail.length).replace(/\s+$/, "");
  }
  private voiceJoin(base: string, spoken: string): string {
    const separator = base && !base.endsWith(" ") ? " " : "";
    return base + separator + spoken;
  }
  generateImage() {
    return alert("Feature not yet available");
  }
  refreshScreen() {
    this.userMessage = this.chatInput.nativeElement.value;
  }
  handleKeyDown(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === "Enter") {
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
    chatInput.value = textBefore + text + textAfter;
    this.userMessage = chatInput.value;
    setTimeout(() => {
      chatInput.selectionStart = chatInput.selectionEnd =
        cursorPos + text.length;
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
    if (
      !this.activeConversationId ||
      !this.chatHistory.some(
        (conversation) => conversation.id === this.activeConversationId,
      )
    ) {
      this.beginConversation(message.sender === "You" ? message.message : "");
    }
    const outgoing = {
      ...message,
      createdAt:
        typeof message.createdAt === "number" ? message.createdAt : Date.now(),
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
    this.textToSpeech.speakMessage(message, {
      onEnd: () => {
        if (!this.startedTalking) return;
        this.startedTalking = false;
        this.cdr.detectChanges();
        if (listenAfter) {
          this.startListening();
        }
      },
    });
  }
  private startListening() {
    this.stopListening();
    setTimeout(() => {
      this.speechRecognitionComponent?.startListening((transcript: string) => {
        console.log("Transcript received:", transcript);
      });
    }, 1);
  }
  stopTalking() {
    this.startedTalking = false;
    this.cdr.detectChanges();
    this.textToSpeech.stopSpeaking();
    setTimeout(() => {
      this.speechRecognitionComponent?.stopListening();
    }, 10);
  }
  stopListening() {
    this.voiceInterimTail = "";
    this.startedTalking = false;
    this.cdr.detectChanges();
  }
  userWantsToStopVoice(message: string): boolean {
    const stopWords = [
      "cancel",
      "stop",
      "quit",
      "forget about it",
      "nevermind",
      "halt",
      "no",
      "pause",
      "end",
    ];
    const lowerMessage = message.toLowerCase();
    for (const phrase of stopWords) {
      if (lowerMessage === phrase) return true;
      if (lowerMessage.includes(phrase) && phrase.includes(" ")) return true;
    }
    const tokens = lowerMessage.split(/\b[\s,!.?;]+\b/);
    for (const token of tokens) {
      if (stopWords.includes(token)) return true;
    }
    return false;
  }
  userWantsToForgetHistory(message: string): boolean {
    const forgetKeywords = new Set([
      "forget",
      "erase",
      "clear",
      "delete",
      "remove",
      "reset",
      "wipe",
      "discard",
      "start over",
      "start fresh",
      "clean slate",
      "forget everything",
      "forget what i said",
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
      /make response length (\d+)/,
    ];
    for (const pattern of responseLengthPatterns) {
      const match = lowerMessage.match(pattern);
      if (match && match[1]) {
        const newLength = parseInt(match[1], 10);
        if (newLength >= 0 && newLength <= 1000) {
          this.responseLength = newLength === 0 ? undefined : newLength;
          this.parentRef?.showNotification(
            `Response length set to ${newLength === 0 ? "unlimited" : newLength}.`,
          );
          this.pushMessage({
            sender: "System",
            message: `Response length changed to ${newLength === 0 ? "unlimited" : newLength}.`,
          });
          return true;
        } else {
          this.parentRef?.showNotification(
            "Invalid response length. Please choose a number between 0 and 1000.",
          );
          this.pushMessage({
            sender: "System",
            message:
              "Invalid response length. Please choose a number between 0 and 1000.",
          });
          return true;
        }
      }
    }
    return false;
  }
  checkIfUserWantsToChangeResponseLengthToVerbose(message: string): boolean {
    const lowerMessage = message.toLowerCase().trim();
    const responseLengthPatterns = [
      /(?:^|\s)(?:go in )?detail(?:ed|s)?(?:$|\s)/,
      /(?:^|\s)more detail(?:s|ed)?(?:$|\s)/,
      /(?:^|\s)be verbose(?:$|\s)/,
      /(?:^|\s)elaborate(?:$|\s)/,
      /(?:^|\s)long(?:er)? response(?:$|\s)/,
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
      return "Burning the midnight oil 🌌";
    } else if (hour < 12) {
      return "Good morning ☀️";
    } else if (hour < 17) {
      return "Good afternoon 🌤️";
    } else if (hour < 21) {
      return "Good evening 🌇";
    } else {
      return "Good night 🌙";
    }
  }
  changeResponseLength(event: Event) {
    this.responseLength = parseInt((event.target as HTMLSelectElement).value);
    if (this.responseLength == 0 || !this.responseLength) {
      this.responseLength = undefined;
    }
  }
  showMenuPanel() {
    this.flushChatHistory();
    if (this.isMenuOpen) {
      this.closeMenuPanel();
      return;
    }
    this.advancedPanel = null;
    this.isMenuOpen = true;
    this.menuTab = "history";
    this.historySearch = "";
    if (this.parentRef) {
      this.parentRef.showOverlay();
    }
    this.cdr.detectChanges();
  }
  setMenuTab(tab: "general" | "history"): void {
    this.menuTab = tab;
  }
  updateHistorySearch(event: Event): void {
    this.historySearch = (event.target as HTMLInputElement).value;
    this.cdr.detectChanges();
  }
  get filteredChatHistory(): HostAiConversation[] {
    const query = this.historySearch.trim().toLowerCase();
    if (!query) return this.chatHistory;
    return this.chatHistory.filter((conversation) =>
      String(conversation.title ?? "")
        .toLowerCase()
        .includes(query),
    );
  }
  closeMenuPanel() {
    this.isMenuOpen = false;
    if (this.parentRef) {
      this.parentRef.closeOverlay();
    }
  }
  /** Close the menu and open the advanced options panel for one model type. */
  openAdvancedPanel(panel: AdvancedPanel): void {
    this.isMenuOpen = false;
    this.advancedPanel = panel;
    if (panel === "video" && this.videoSeconds > this.maxVideoSeconds) {
      this.videoSeconds = this.maxVideoSeconds;
    }
    if (this.parentRef) {
      this.parentRef.showOverlay();
    }
    this.cdr.detectChanges();
    if (panel === "video") void this.refreshVideoCooldown();
  }
  closeAdvancedPanel(): void {
    this.saveGenerationOptions();
    this.advancedPanel = null;
    this.stopVideoCooldown();
    if (this.parentRef) {
      this.parentRef.closeOverlay(false);
    }
  }
  /** Sends the advanced panel prompt straight to one workflow, skipping the classifier. */
  runAdvancedPanel(action: AdvancedAction): void {
    const prompt = this.advancedPrompt.trim();
    if (!prompt) {
      this.parentRef?.showNotification("Type a prompt first.");
      return;
    }
    if (this.isLoading || this.isStreaming || this.isClassifying) return;
    this.closeAdvancedPanel();
    this.advancedPrompt = "";
    switch (action) {
      case "image":
        void this.generatePicture(prompt, this.advancedImageReference ? "edit" : "draw");
        break;
      case "video":
        void this.generateVideo(prompt);
        break;
      case "3d":
        void this.generate3DModel(prompt, this.advancedModelReference);
        break;
      case "song":
        void this.generateSong(prompt);
        break;
      case "sound":
        void this.generateSound(prompt);
        break;
      case "text":
        this.sendTextMessage(prompt, true);
        break;
    }
  }
  get advancedPanelTitle(): string {
    switch (this.advancedPanel) {
      case "image":
        return "Advanced Picture Generation Options";
      case "video":
        return "Advanced Video Generation Options";
      case "3d":
        return "Advanced 3d Modeling Generation options";
      case "audio":
        return "Advanced Audio Generation Options";
      case "text":
        return "Advanced Text Generation Options";
      default:
        return "";
    }
  }
  /** Waits before the next video, for the advanced video panel. */
  private async refreshVideoCooldown(): Promise<void> {
    this.stopVideoCooldown();
    const requestId = this.videoCooldownRequest;
    if (this.advancedPanel !== "video") return;
    const userId = this.parentRef?.user?.id ?? 0;
    try {
      const reply = await this.aiService.getVideoCooldown(userId, this.videoSeconds);
      if (requestId !== this.videoCooldownRequest || this.advancedPanel !== "video") return;
      const remaining = Math.max(0, Math.round(Number(reply?.remainingSeconds) || 0));
      this.videoCooldownRemaining = remaining;
      this.videoCooldownUntil = Date.now() + remaining * 1000;
      if (remaining <= 0) {
        try { this.cdr.detectChanges(); } catch {}
        return;
      }
      this.videoCooldownTimer = setInterval(() => {
        const left = Math.ceil((this.videoCooldownUntil - Date.now()) / 1000);
        if (left <= 0) {
          this.videoCooldownRemaining = 0;
          this.stopVideoCooldown();
        } else {
          this.videoCooldownRemaining = left;
        }
        try { this.cdr.detectChanges(); } catch {}
      }, 500);
      try { this.cdr.detectChanges(); } catch {}
    } catch {
      // Keep the panel usable; the server still enforces the limit.
      this.videoCooldownRemaining = 0;
    }
  }
  private stopVideoCooldown(): void {
    this.videoCooldownRequest++;
    if (this.videoCooldownTimer) {
      clearInterval(this.videoCooldownTimer);
      this.videoCooldownTimer = null;
    }
    this.videoCooldownRemaining = 0;
  }
  get videoCooldownText(): string {
    const total = Math.max(0, this.videoCooldownRemaining);
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
  }
  resetAdvancedPanel(): void {
    this.advancedPrompt = "";
    switch (this.advancedPanel) {
      case "image":
        this.imageWidth = 0;
        this.imageHeight = 0;
        this.imageSteps = 0;
        this.imageCfg = 0;
        this.imageGuidance = 0;
        this.imageStrength = 100;
        this.imageSeed = 0;
        this.imageNegativePrompt = "";
        this.imageEnhance = true;
        this.advancedImageReference = null;
        this.advancedImageReferenceName = "";
        break;
      case "video":
        this.videoSeconds = 0;
        this.videoWidth = 0;
        this.videoHeight = 0;
        this.videoQuality = "fast";
        this.videoSteps = 0;
        this.videoGuidance = 0;
        this.videoStrength = 100;
        this.videoSeed = 0;
        this.videoNegativePrompt = "";
        this.videoEnhance = false;
        this.videoSound = false;
        this.videoSoundPrompt = "";
        this.advancedVideoReference = null;
        this.advancedVideoReferenceName = "";
        this.advancedVideoImageReference = null;
        this.advancedVideoImageReferenceName = "";
        this.resetVideoMaskState();
        break;
      case "3d":
        this.advanced3DReference = null;
        this.advanced3DReferenceName = "";
        this.advancedModelReference = null;
        this.advancedModelReferenceName = "";
        break;
      case "audio":
        this.songSeconds = 0;
        this.soundSeconds = 0;
        break;
      case "text":
        this.textModel = "";
        this.textTemperature = null;
        this.textTopP = null;
        this.textMaxTokens = null;
        this.textSeed = 0;
        break;
    }
    this.saveGenerationOptions();
    if (this.advancedPanel === "video") void this.refreshVideoCooldown();
  }
  /** Store the advanced generation values in this browser. */
  saveGenerationOptions(): void {
    const options = {
      imageWidth: this.imageWidth,
      imageHeight: this.imageHeight,
      imageSteps: this.imageSteps,
      imageCfg: this.imageCfg,
      imageGuidance: this.imageGuidance,
      imageStrength: this.imageStrength,
      imageSeed: this.imageSeed,
      imageNegativePrompt: this.imageNegativePrompt,
      imageEnhance: this.imageEnhance,
      videoSeconds: this.videoSeconds,
      videoWidth: this.videoWidth,
      videoHeight: this.videoHeight,
      videoQuality: this.videoQuality,
      videoSteps: this.videoSteps,
      videoGuidance: this.videoGuidance,
      videoStrength: this.videoStrength,
      videoSeed: this.videoSeed,
      videoNegativePrompt: this.videoNegativePrompt,
      videoEnhance: this.videoEnhance,
      videoSound: this.videoSound,
      videoSoundPrompt: this.videoSoundPrompt,
      songSeconds: this.songSeconds,
      soundSeconds: this.soundSeconds,
      textModel: this.textModel,
      textTemperature: this.textTemperature,
      textTopP: this.textTopP,
      textMaxTokens: this.textMaxTokens,
      textSeed: this.textSeed,
    };
    try {
      localStorage.setItem(
        this.generationOptionsKey(),
        JSON.stringify(options),
      );
    } catch {}
  }
  private loadGenerationOptions(): void {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(this.generationOptionsKey());
    } catch {
      return;
    }
    if (!raw) return;
    try {
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object") return;
      const numberValue = (value: any, fallback: number): number => {
        if (value === null || value === undefined || value === "") return fallback;
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : fallback;
      };
      const optionalNumber = (value: any): number | null => {
        if (value === null || value === undefined || value === "") return null;
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
      };
      this.imageWidth = numberValue(saved.imageWidth, this.imageWidth);
      this.imageHeight = numberValue(saved.imageHeight, this.imageHeight);
      this.imageSteps = numberValue(saved.imageSteps, this.imageSteps);
      this.imageCfg = numberValue(saved.imageCfg, this.imageCfg);
      this.imageGuidance = numberValue(saved.imageGuidance, this.imageGuidance);
      this.imageStrength = numberValue(saved.imageStrength, this.imageStrength);
      this.imageSeed = numberValue(saved.imageSeed, this.imageSeed);
      this.imageNegativePrompt =
        typeof saved.imageNegativePrompt === "string"
          ? saved.imageNegativePrompt
          : this.imageNegativePrompt;
      this.imageEnhance =
        typeof saved.imageEnhance === "boolean"
          ? saved.imageEnhance
          : this.imageEnhance;
      this.videoSeconds = numberValue(saved.videoSeconds, this.videoSeconds);
      this.videoWidth = numberValue(saved.videoWidth, this.videoWidth);
      this.videoHeight = numberValue(saved.videoHeight, this.videoHeight);
      this.videoQuality = saved.videoQuality === "quality" ? "quality" : "fast";
      this.videoSteps = numberValue(saved.videoSteps, this.videoSteps);
      this.videoGuidance = numberValue(saved.videoGuidance, this.videoGuidance);
      this.videoStrength = numberValue(saved.videoStrength, this.videoStrength);
      this.videoSeed = numberValue(saved.videoSeed, this.videoSeed);
      this.videoNegativePrompt =
        typeof saved.videoNegativePrompt === "string"
          ? saved.videoNegativePrompt
          : this.videoNegativePrompt;
      this.videoEnhance = saved.videoEnhance === true;
      this.videoSound = saved.videoSound === true;
      this.videoSoundPrompt =
        typeof saved.videoSoundPrompt === "string"
          ? saved.videoSoundPrompt
          : this.videoSoundPrompt;
      this.songSeconds = numberValue(saved.songSeconds, this.songSeconds);
      this.soundSeconds = numberValue(saved.soundSeconds, this.soundSeconds);
      this.textModel =
        typeof saved.textModel === "string" ? saved.textModel : this.textModel;
      this.textTemperature = optionalNumber(saved.textTemperature);
      this.textTopP = optionalNumber(saved.textTopP);
      this.textMaxTokens = optionalNumber(saved.textMaxTokens);
      this.textSeed = numberValue(saved.textSeed, this.textSeed);
    } catch {}
  }
  private generationOptionsKey(): string {
    return `hostAi.generationOptions.v1.${this.parentRef?.user?.id ?? 0}`;
  }
  toOptionalNumber(value: any): number | null {
    if (value === null || value === undefined || value === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  private roundClamped(value: number, min: number, max: number, step: number): number {
    const clamped = Math.min(max, Math.max(min, value));
    return Math.min(max, Math.max(min, Math.round(clamped / step) * step));
  }
  private pictureOptions(): HostAiImageOptions {
    const options: HostAiImageOptions = { enhance: this.imageEnhance };
    if (this.imageWidth > 0) options.width = this.roundClamped(this.imageWidth, 256, 1536, 64);
    if (this.imageHeight > 0) options.height = this.roundClamped(this.imageHeight, 256, 1536, 64);
    if (this.imageSteps > 0) options.steps = Math.min(60, Math.max(1, Math.round(this.imageSteps)));
    if (this.imageCfg > 0) options.cfg = Math.min(20, Math.max(0.1, this.imageCfg));
    if (this.imageGuidance > 0) options.guidance = Math.min(10, Math.max(0.1, this.imageGuidance));
    if (this.imageStrength < 100) {
      options.denoise = Math.min(1, Math.max(0.05, this.imageStrength / 100));
    }
    if (this.imageSeed > 0) options.seed = Math.round(this.imageSeed);
    const negativePrompt = this.imageNegativePrompt.trim();
    if (negativePrompt) options.negativePrompt = negativePrompt;
    return options;
  }
  /** A guest has no account: the server caps guest videos at 8 seconds. */
  get isAnonymousUser(): boolean {
    return (this.parentRef?.user?.id ?? 0) <= 0;
  }
  get maxVideoSeconds(): number {
    return this.isAnonymousUser ? 8 : 32;
  }
  setVideoSeconds(value: string | number): void {
    const parsed = Math.max(0, Math.floor(Number(value) || 0));
    const wasLong = this.videoSeconds > 8;
    this.videoSeconds = Math.min(this.maxVideoSeconds, parsed);
    if (this.advancedPanel === "video" && wasLong !== (this.videoSeconds > 8)) {
      void this.refreshVideoCooldown();
    }
  }
  private videoOptions(): HostAiVideoOptions {
    const options: HostAiVideoOptions = {};
    if (this.videoSeconds > 0) {
      options.seconds = Math.min(this.maxVideoSeconds, Math.max(1, Math.round(this.videoSeconds)));
    }
    if (this.videoWidth > 0) options.width = this.roundClamped(this.videoWidth, 256, 1280, 16);
    if (this.videoHeight > 0) options.height = this.roundClamped(this.videoHeight, 256, 1280, 16);
    // A video and a picture may go together: the video guides the motion and
    // the picture is the new subject reference.
    if (this.advancedVideoReference) options.initVideo = this.advancedVideoReference;
    else if (this.capturedVideo) options.initVideo = this.capturedVideo;
    if (this.advancedVideoImageReference) options.initImage = this.advancedVideoImageReference;
    if (this.videoSteps > 0) options.steps = Math.min(60, Math.max(1, Math.round(this.videoSteps)));
    if (this.videoGuidance > 0) options.guidance = Math.min(20, Math.max(0.1, this.videoGuidance));
    if (this.videoQuality === "quality") options.quality = "quality";
    if (this.videoStrength < 100) {
      options.denoise = Math.min(1, Math.max(0.05, this.videoStrength / 100));
    }
    if (this.videoSeed > 0) options.seed = Math.round(this.videoSeed);
    const negativePrompt = this.videoNegativePrompt.trim();
    if (negativePrompt) options.negativePrompt = negativePrompt;
    if (this.videoEnhance) options.enhance = true;
    return options;
  }
  private textChatOptions(): HostAiChatOptions {
    const options: HostAiChatOptions = {};
    const model = this.textModel.trim();
    if (model) options.model = model;
    if (this.textTemperature !== null) {
      options.temperature = Math.min(2, Math.max(0, this.textTemperature));
    }
    if (this.textTopP !== null) {
      options.topP = Math.min(1, Math.max(0, this.textTopP));
    }
    if (this.textMaxTokens !== null) {
      options.maxTokens = Math.min(8192, Math.max(1, Math.round(this.textMaxTokens)));
    }
    if (this.textSeed > 0) options.seed = Math.round(this.textSeed);
    return options;
  }
  async deleteAllChats(): Promise<void> {
    if (this.isLoading || this.isStreaming) {
      this.parentRef?.showNotification(
        "Wait for the current answer to finish.",
      );
      return;
    }
    if (!confirm("Delete all chats? This cannot be undone.")) return;
    if (this.pendingServerSave) {
      try {
        await this.pendingServerSave;
      } catch {}
    }
    const userId = this.parentRef?.user?.id ?? 0;
    if (userId > 0) {
      try {
        const sessionToken = await this.parentRef?.getSessionToken();
        if (!sessionToken) {
          this.parentRef?.showNotification(
            "Could not delete the chats. Please sign in again.",
          );
          return;
        }
        await this.aiService.deleteAllChats(userId, sessionToken);
      } catch (error) {
        console.error("Could not delete all chats from the server.", error);
        this.parentRef?.showNotification(
          "Could not delete the saved chats. Nothing was removed.",
        );
        return;
      }
    }
    this.chatHistory = [];
    this.activeConversationId = null;
    this.chatMessages = [];
    this.savedMessageHistory = [];
    this.chatMessageHistory = [];
    this.userMessage = "";
    if (this.chatInput) this.chatInput.nativeElement.value = "";
    this.clearLocalChatHistory();
    this.cdr.detectChanges();
    this.parentRef?.showNotification("All chats deleted.");
    this.closeMenuPanel();
  }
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
      const remoteById = new Map(remote.map((chat) => [chat.id, chat]));
      const toSave = local.filter((chat) => {
        const saved = remoteById.get(chat.id);
        return !saved || chat.updatedAt > saved.updatedAt;
      });
      if (toSave.length) {
        await this.aiService.syncChats(
          userId,
          toSave.map((chat) => this.toServerChat(chat)),
          sessionToken,
        );
      }
      this.clearLocalChatHistory();
    } catch (error) {
      console.error("Could not load the server chat history.", error);
      this.parentRef?.showNotification(
        "Could not load saved chats. This browser keeps a copy.",
      );
    }
  }
  private mergeChats(
    local: HostAiConversation[],
    remote: HostAiStoredChat[],
  ): HostAiConversation[] {
    const byId = new Map<string, HostAiConversation>();
    for (const chat of local) byId.set(chat.id, chat);
    for (const row of remote) {
      const saved = this.conversationFromServerChat(row);
      const current = byId.get(saved.id);
      if (!current || saved.updatedAt >= current.updatedAt)
        byId.set(saved.id, saved);
    }
    return [...byId.values()]
      .sort(
        (a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt),
      )
      .slice(0, 20);
  }
  private conversationFromServerChat(
    row: HostAiStoredChat,
  ): HostAiConversation {
    const createdAt = Number(row.createdAt) || Date.now();
    const updatedAt = Number(row.updatedAt) || createdAt;
    const messages: AIMessage[] = (row.messages ?? [])
      .filter((message) => message && typeof message.content === "string")
      .map((message) => this.withMediaFields({
        sender:
          message.role === "user"
            ? "You"
            : message.role === "system"
              ? "System"
              : this.hostName,
        message: message.content,
        kind: message.kind === "image" ? "image" : "text",
        durationMs: Number(message.durationMs) || undefined,
        createdAt: Number(message.createdAt) || undefined,
      }));
    return {
      id: row.id,
      title:
        row.title ||
        this.conversationTitle(
          messages.find((message) => message.sender === "You")?.message ?? "",
        ),
      createdAt,
      updatedAt,
      messages,
      memory: Array.isArray(row.memory)
        ? row.memory.map((item) => String(item))
        : [],
      chat: Array.isArray(row.chat) ? row.chat : [],
    };
  }
  private toServerChat(conversation: HostAiConversation): HostAiStoredChat {
    return {
      id: conversation.id,
      title: conversation.title,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt,
      messages: conversation.messages.map((message) => ({
        role:
          message.sender === "You"
            ? "user"
            : message.sender === "System"
              ? "system"
              : "assistant",
        kind: message.kind === "image" ? "image" : "text",
        content: this.storableMessage(message.message),
        durationMs: message.durationMs ?? undefined,
        createdAt: message.createdAt ?? conversation.createdAt,
      })),
      memory: (conversation.memory ?? []).map((entry) =>
        this.storableMessage(entry),
      ),
      chat: this.storableChat(conversation.chat),
    };
  }
  private storableChat(chat: { role: string; content: any }[]): any[] {
    return (chat ?? []).map((entry) => ({
      role: entry.role,
      content: Array.isArray(entry.content)
        ? entry.content.map((part) =>
            part?.type === "image_url"
              ? { type: "text", text: "[picture]" }
              : part,
          )
        : entry.content,
    }));
  }
  private localHistoryKeys(): string[] {
    const key = this.historyKey();
    return [
      ...new Set([
        key,
        "hostAi.chatHistory.v1.0",
        "hostAi.chatHistory.v1",
        "hostAi.chatHistory",
      ]),
    ];
  }
  private clearLocalChatHistory(): void {
    for (const storageKey of this.localHistoryKeys()) {
      try {
        localStorage.removeItem(storageKey);
      } catch {}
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
      .sort(
        (a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt),
      )
      .slice(0, 20);
    if (migrated && this.chatHistory.length) {
      if (this.persistLocalChatHistory()) {
        for (const storageKey of keys) {
          if (storageKey === key) continue;
          try {
            localStorage.removeItem(storageKey);
          } catch {}
        }
      }
    }
  }
  /** Turn a stored value into conversations, including the older shapes. */
  private normalizeStoredHistory(value: any): HostAiConversation[] {
    if (!value) return [];
    if (
      Array.isArray(value) &&
      value.length &&
      value.every(
        (item: any) =>
          item &&
          typeof item === "object" &&
          typeof item.sender === "string" &&
          "message" in item,
      )
    ) {
      return [this.makeConversation(value)];
    }
    const entries = Array.isArray(value) ? value : [value];
    const conversations: HostAiConversation[] = [];
    for (const entry of entries) {
      if (!entry || typeof entry !== "object") continue;
      let messages: AIMessage[] = Array.isArray(entry.messages)
        ? entry.messages
            .filter(
              (message: any) =>
                message &&
                typeof message === "object" &&
                "sender" in message &&
                "message" in message,
            )
            .map((message: any) => this.withMediaFields({
              sender: String(message.sender),
              message:
                typeof message.message === "string"
                  ? message.message
                  : String(message.message ?? ""),
              kind: message.kind === "image" ? "image" : "text",
              durationMs:
                typeof message.durationMs === "number"
                  ? message.durationMs
                  : undefined,
              createdAt:
                typeof message.createdAt === "number"
                  ? message.createdAt
                  : undefined,
            }))
        : [];
      if (
        !messages.length &&
        typeof entry.sender === "string" &&
        "message" in entry
      ) {
        messages = [
          this.withMediaFields({
            sender: String(entry.sender),
            message:
              typeof entry.message === "string"
                ? entry.message
                : String(entry.message ?? ""),
            kind: entry.kind === "image" ? "image" : "text",
            durationMs:
              typeof entry.durationMs === "number"
                ? entry.durationMs
                : undefined,
            createdAt:
              typeof entry.createdAt === "number" ? entry.createdAt : undefined,
          }),
        ];
      }
      if (!messages.length) continue;
      conversations.push(this.makeConversation(messages, entry));
    }
    return conversations;
  }
  private makeConversation(
    messages: AIMessage[],
    entry: any = {},
  ): HostAiConversation {
    const now = Date.now();
    const createdAt =
      typeof entry.createdAt === "number" ? entry.createdAt : now;
    const updatedAt =
      typeof entry.updatedAt === "number" ? entry.updatedAt : createdAt;
    const firstUser = messages.find((message) => message.sender === "You");
    const storedTitle =
      typeof entry.title === "string" ? entry.title.trim() : "";
    const title =
      storedTitle && storedTitle !== "New chat"
        ? storedTitle
        : this.conversationTitle(firstUser?.message ?? "");
    return {
      id:
        typeof entry.id === "string" && entry.id
          ? entry.id
          : `chat-${createdAt}-${Math.random().toString(36).slice(2, 8)}`,
      title,
      createdAt,
      updatedAt,
      messages,
      memory: Array.isArray(entry.memory)
        ? entry.memory.map((item: any) => String(item))
        : [],
      chat: Array.isArray(entry.chat) ? entry.chat : [],
    };
  }
  /** A short name for a chat, taken from its first words. */
  conversationTitle(text: any): string {
    const clean = String(text ?? "")
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!clean) return "New chat";
    return clean.length > 48 ? `${clean.slice(0, 48)}…` : clean;
  }
  conversationDate(conversation: HostAiConversation): string {
    const time = conversation.updatedAt || conversation.createdAt;
    return time
      ? new Date(time).toLocaleString(undefined, {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })
      : "";
  }
  private beginConversation(firstText?: string): void {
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
      chat: [],
    });
    if (this.chatHistory.length > 20) this.chatHistory.length = 20;
  }
  /** Keep the tab's copy of the chat in step with the conversation on screen. */
  private saveCurrentConversation(): void {
    if (!this.activeConversationId) return;
    if (!this.chatMessages.length) return;
    const conversation = this.chatHistory.find(
      (item) => item.id === this.activeConversationId,
    );
    if (!conversation) return;
    conversation.messages = this.chatMessages.map((message) => ({
      ...message,
    }));
    conversation.memory = [...this.savedMessageHistory];
    conversation.chat = this.chatMessageHistory.map((message) => ({
      ...message,
    }));
    conversation.updatedAt = Date.now();
    if (conversation.title === "New chat") {
      const first = conversation.messages.find(
        (message) => message.sender === "You",
      );
      if (first) conversation.title = this.conversationTitle(first.message);
    }
    this.chatHistory = [
      conversation,
      ...this.chatHistory.filter((item) => item.id !== conversation.id),
    ];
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
    const conversation = this.chatHistory.find(
      (chat) => chat.id === this.activeConversationId,
    );
    if (!conversation) return;
    try {
      const sessionToken = await this.parentRef?.getSessionToken();
      if (!sessionToken) return;
      await this.aiService.syncChats(
        userId,
        [this.toServerChat(conversation)],
        sessionToken,
      );
    } catch (error) {
      console.error("Could not save the chat to the server.", error);
      this.persistLocalChatHistory();
    }
  }
  private persistLocalChatHistory(): boolean {
    try {
      const stored = this.chatHistory.slice(0, 20).map((conversation) => ({
        ...conversation,
        messages: conversation.messages.map((message) => ({
          sender: message.sender,
          message: this.storableMessage(message.message),
          kind: message.kind === "image" ? "image" : "text",
          durationMs: message.durationMs ?? undefined,
          createdAt: message.createdAt ?? conversation.createdAt,
        })),
        chat: this.storableChat(conversation.chat),
        memory: conversation.memory.map((entry) => this.storableMessage(entry)),
      }));
      localStorage.setItem(this.historyKey(), JSON.stringify(stored));
      return true;
    } catch {
      return false;
    }
  }
  /** A message as it goes to storage: pictures from the camera stay out of it. */
  private storableMessage(message: any): string {
    let text = typeof message === "string" ? message : String(message ?? "");
    text = text.replace(/<img[^>]*src="data:[^"]*"[^>]*>/gi, "[picture]");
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
      this.parentRef?.showNotification("Stop the current answer first.");
      return;
    }
    this.flushChatHistory();
    const conversation = this.chatHistory.find((item) => item.id === id);
    if (!conversation) return;
    this.activeConversationId = conversation.id;
    this.chatMessages = conversation.messages.map((message) => ({
      ...message,
    }));
    this.savedMessageHistory = [...(conversation.memory ?? [])];
    this.chatMessageHistory = (conversation.chat ?? []).map((message) => ({
      ...message,
    }));
    this.userMessage = "";
    if (this.chatInput) this.chatInput.nativeElement.value = "";
    if (this.isMenuOpen) this.closeMenuPanel();
    this.cdr.detectChanges();
    this.scrollChatToBottom();
  }
  startNewChat(): void {
    if (this.isStreaming) {
      this.parentRef?.showNotification("Stop the current answer first.");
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
    this.chatMessageHistory = [];
    this.userMessage = "";
    this.capturedImage = null;
    this.capturedVideo = null;
    this.capturedVideoName = "";
    this.selectedFile = undefined;
    this.fileSelector?.removeAllFiles();
    if (this.chatInput) this.chatInput.nativeElement.value = "";
  }
  deleteConversation(id: string, event?: Event): void {
    event?.stopPropagation();
    if (this.isStreaming && id === this.activeConversationId) {
      this.parentRef?.showNotification("Stop the current answer first.");
      return;
    }
    this.chatHistory = this.chatHistory.filter(
      (conversation) => conversation.id !== id,
    );
    if (id === this.activeConversationId) {
      this.activeConversationId = null;
      this.chatMessages = [];
      this.savedMessageHistory = [];
      this.chatMessageHistory = [];
      this.userMessage = "";
      if (this.chatInput) this.chatInput.nativeElement.value = "";
    }
    if ((this.parentRef?.user?.id ?? 0) > 0) {
      void this.deleteChatOnServer(id);
    }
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
      console.error("Could not delete the chat from the server.", error);
      this.parentRef?.showNotification(
        "Could not delete the saved chat. It may come back.",
      );
    }
  }
  private scrollChatToBottom(): void {
    setTimeout(() => {
      const target = document.getElementsByClassName("chat-box")[0] as
        | HTMLElement
        | undefined;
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
    this.speakMessage(this.chatInput.nativeElement.value ?? "", false);
  }
  async selectFile(files: FileEntry[]) {
    this.selectedFile = files.flatMap((fileArray) => fileArray)[0];
  }
  /** True when a Host message is finished and can receive a rating. */
  canRateMessage(message: AIMessage | null | undefined): boolean {
    if (!message || message.sender !== this.hostName || this.isStreaming) return false;
    if (message.pictureProgress !== undefined) return false;
    return this.hostAiFeedbackText(message).length > 0;
  }
  private hostAiFeedbackText(message: AIMessage | null | undefined): string {
    return String(message?.message ?? "")
      .replace(/<[^>]*>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/\s+/g, " ")
      .trim();
  }
  feedbackMessagePreview(message: AIMessage | null | undefined): string {
    const text = this.hostAiFeedbackText(message);
    return text.length > 220 ? `${text.slice(0, 220)}…` : text;
  }
  /** Opens the comment popup for a thumbs up or thumbs down click. */
  openHostAiFeedback(message: AIMessage, rating: 'up' | 'down'): void {
    if (!message || (rating !== 'up' && rating !== 'down')) return;
    this.feedbackMessage = message;
    this.feedbackRating = rating;
    this.feedbackComment = "";
    this.feedbackError = "";
    this.cdr.detectChanges();
  }
  closeHostAiFeedback(): void {
    if (this.feedbackSubmitting) return;
    this.feedbackMessage = null;
    this.feedbackRating = null;
    this.feedbackComment = "";
    this.feedbackError = "";
  }
  async submitHostAiFeedback(): Promise<void> {
    if (!this.feedbackMessage || !this.feedbackRating || this.feedbackSubmitting) return;
    const message = this.feedbackMessage;
    const rating = this.feedbackRating;
    const comment = this.feedbackComment.trim();
    this.feedbackSubmitting = true;
    this.feedbackError = "";
    try {
      const userId = this.parentRef?.user?.id ?? 0;
      const sessionToken = (await this.parentRef?.getSessionToken?.()) ?? '';
      const ok = await this.aiService.submitHostAiFeedback(
        userId,
        rating,
        comment,
        sessionToken,
        this.hostAiFeedbackText(message).slice(0, 8000),
        this.activeConversationId ?? undefined,
      );
      if (!ok) {
        this.feedbackError = "Could not send your feedback. Please try again.";
        return;
      }
      message.feedbackRating = rating;
      this.feedbackMessage = null;
      this.feedbackRating = null;
      this.feedbackComment = "";
      this.parentRef?.showNotification?.("Thank you for your feedback.");
    } catch (error) {
      console.error("Could not save HostAI feedback:", error);
      this.feedbackError = "Could not send your feedback. Please try again.";
    } finally {
      this.feedbackSubmitting = false;
      this.cdr.detectChanges();
    }
  }
  showHelpPopup() {
    this.isShowingHelpPopup = true;
    this.parentRef?.showOverlay();
  }
  closeHelpPopup() {
    this.isShowingHelpPopup = false;
    this.parentRef?.closeOverlay();
  }
  useHelpExample(text: string): void {
    this.closeHelpPopup();
    this.userMessage = text;
    if (this.chatInput) {
      this.chatInput.nativeElement.value = text;
      this.chatInput.nativeElement.focus();
    }
    this.cdr.detectChanges();
  }
}