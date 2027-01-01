import { Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { ChildComponent } from '../child.component';
import { DiaryEntry } from '../../services/datacontracts/diary/diary-entry';
import { DiaryService } from '../../services/diary.service';
import { AiChatMessage, AiService } from '../../services/ai.service';
import { TextToSpeechService } from '../../services/text-to-speech.service';
import { MediaSelectorComponent } from '../media-selector/media-selector.component';
import { FileEntry } from '../../services/datacontracts/file/file-entry';

type VoiceTarget = 'entry' | 'question';

@Component({
  selector: 'app-diary',
  templateUrl: './diary.component.html',
  styleUrl: './diary.component.css',
  standalone: false,
})
export class DiaryComponent extends ChildComponent implements OnInit, OnDestroy {
  @ViewChild('entryInput') entryInput!: ElementRef<HTMLTextAreaElement>;
  @ViewChild('aiQuestionInput') aiQuestionInput!: ElementRef<HTMLTextAreaElement>;
  @ViewChild('searchInput') searchInput!: ElementRef<HTMLInputElement>;
  @ViewChild('mediaSelector') mediaSelector?: MediaSelectorComponent;

  entries: DiaryEntry[] = [];
  isLoadingEntries = false;
  isSaving = false;

  editingEntryId?: number;
  editingEntryDate?: Date;
  selectedFiles: FileEntry[] = [];

  selectedIds = new Set<number>();

  aiConversation: Array<{ question: string; answer: string; note?: string }> = [];
  isAskingAi = false;
  aiStatus = '';
  private aiHistory: AiChatMessage[] = [];
  private lastContextNote = '';

  /** Which button is reading aloud right now ("entry-<id>", "draft", "answer"). */
  speakingKey?: string;

  private readonly voiceInterimTails: Record<VoiceTarget, string> = { entry: '', question: '' };
  private readonly attachmentTextCache = new Map<
    number,
    { name: string; text: string; truncated: boolean } | null
  >();
  private static readonly TEXT_EXTENSIONS = new Set([
    'txt', 'text', 'md', 'markdown', 'csv', 'tsv', 'json', 'log', 'xml',
    'yaml', 'yml', 'ini', 'cfg', 'conf', 'html', 'htm', 'js', 'ts', 'py',
    'css', 'sql', 'rtf',
  ]);
  private static readonly MAX_FILE_CHARS = 12000;
  private static readonly MAX_CONTEXT_CHARS = 60000;

  constructor(
    private diaryService: DiaryService,
    private aiService: AiService,
    private tts: TextToSpeechService,
  ) {
    super();
  }

  ngOnInit() {
    void this.getEntries();
  }

  ngOnDestroy() {
    this.tts.stopSpeaking();
    this.speakingKey = undefined;
  }

  // ─── Entries ───

  async getEntries() {
    const userId = this.parentRef?.user?.id;
    if (!userId) {
      this.entries = [];
      return;
    }
    this.isLoadingEntries = true;
    try {
      const search = this.searchInput?.nativeElement?.value?.trim() || undefined;
      this.entries = await this.diaryService.getEntries(userId, search);
      const existing = new Set(this.entries.map((e) => e.id));
      this.selectedIds = new Set([...this.selectedIds].filter((id) => existing.has(id)));
    } finally {
      this.isLoadingEntries = false;
    }
  }

  async search() {
    await this.getEntries();
  }

  async clearSearch() {
    if (this.searchInput?.nativeElement) {
      this.searchInput.nativeElement.value = '';
    }
    await this.getEntries();
  }

  async saveEntry() {
    const userId = this.parentRef?.user?.id;
    if (!userId) {
      this.parentRef?.showNotification?.('You must be logged in to keep a diary.');
      return;
    }
    const text = (this.entryInput?.nativeElement?.value ?? '').trim();
    if (!text) {
      this.parentRef?.showNotification?.('Write something first.');
      return;
    }
    const fileIds = (this.selectedFiles ?? []).map((f) => f.id).filter((id) => id > 0);
    this.isSaving = true;
    try {
      if (this.editingEntryId) {
        const ok = await this.diaryService.updateEntry(this.editingEntryId, userId, text, fileIds);
        if (!ok) {
          this.parentRef?.showNotification?.('Could not update the entry.');
          return;
        }
        this.parentRef?.showNotification?.('Entry updated.');
      } else {
        const id = await this.diaryService.createEntry(userId, text, fileIds);
        if (!id) {
          this.parentRef?.showNotification?.('Could not save the entry.');
          return;
        }
        this.parentRef?.showNotification?.('Entry saved.');
      }
      this.resetComposer();
      await this.getEntries();
    } finally {
      this.isSaving = false;
    }
  }

  editEntry(entry: DiaryEntry) {
    this.editingEntryId = entry.id;
    this.editingEntryDate = entry.date;
    this.voiceInterimTails.entry = '';
    this.selectedFiles = (entry.fileIds ?? []).filter((id) => id > 0).map((id) => new FileEntry(id));
    setTimeout(() => {
      const el = this.entryInput?.nativeElement;
      if (!el) return;
      el.value = entry.entry ?? '';
      this.autoGrow(el);
      el.focus();
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  cancelEdit() {
    this.resetComposer();
  }

  private resetComposer() {
    this.editingEntryId = undefined;
    this.editingEntryDate = undefined;
    this.selectedFiles = [];
    this.mediaSelector?.removeAllFiles();
    this.voiceInterimTails.entry = '';
    const el = this.entryInput?.nativeElement;
    if (el) {
      el.value = '';
      this.autoGrow(el);
    }
  }

  async deleteEntry(entry: DiaryEntry) {
    const userId = this.parentRef?.user?.id;
    if (!userId || !entry?.id) return;
    if (!confirm('Delete this diary entry?')) return;
    const ok = await this.diaryService.deleteEntry(entry.id, userId);
    if (!ok) {
      this.parentRef?.showNotification?.('Could not delete the entry.');
      return;
    }
    this.entries = this.entries.filter((e) => e.id !== entry.id);
    if (this.selectedIds.has(entry.id)) {
      const next = new Set(this.selectedIds);
      next.delete(entry.id);
      this.selectedIds = next;
    }
    if (this.speakingKey === `entry-${entry.id}`) {
      this.tts.stopSpeaking();
      this.speakingKey = undefined;
    }
    if (this.editingEntryId === entry.id) {
      this.resetComposer();
    }
    this.parentRef?.showNotification?.('Entry deleted.');
  }

  // ─── Composer helpers ───

  onEntryInput(event: Event) {
    this.autoGrow(event.target as HTMLTextAreaElement | null);
  }

  autoGrow(el: HTMLTextAreaElement | null) {
    if (!el) return;
    const MAX = 320;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, MAX) + 'px';
    el.style.overflowY = el.scrollHeight > MAX ? 'auto' : 'hidden';
  }

  onAttachmentsSelected(files: FileEntry[]) {
    this.selectedFiles = [...(files ?? [])];
  }

  // ─── Selection for AI questions ───

  isSelected(entry: DiaryEntry): boolean {
    return this.selectedIds.has(entry.id);
  }

  toggleSelect(entry: DiaryEntry) {
    const next = new Set(this.selectedIds);
    if (next.has(entry.id)) {
      next.delete(entry.id);
    } else {
      next.add(entry.id);
    }
    this.selectedIds = next;
  }

  selectAll() {
    this.selectedIds = new Set(this.entries.map((e) => e.id));
  }

  clearSelection() {
    this.selectedIds = new Set<number>();
  }

  get selectedEntries(): DiaryEntry[] {
    return this.entries.filter((e) => this.selectedIds.has(e.id));
  }

  get aiScopeText(): string {
    const total = this.entries.length;
    const selected = this.selectedEntries.length;
    if (total === 0) return 'No entries yet.';
    if (selected === 0) {
      return `No entries selected, so the AI will read all ${total} ${total === 1 ? 'entry' : 'entries'}.`;
    }
    if (selected === total) {
      return `All ${total} ${total === 1 ? 'entry' : 'entries'} selected.`;
    }
    const rest = total - selected;
    return `${selected} selected ${selected === 1 ? 'entry' : 'entries'} will be sent to the AI, not the other ${rest}.`;
  }

  // ─── AI questions ───

  onAiKeydown(event: KeyboardEvent) {
    if (event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault();
    void this.askAi();
  }

  async askAi() {
    if (this.isAskingAi) return;
    const inputEl = this.aiQuestionInput?.nativeElement;
    const question = (inputEl?.value ?? '').trim();
    if (!question) {
      this.parentRef?.showNotification?.('Type a question first.');
      return;
    }
    if (this.entries.length === 0) {
      this.parentRef?.showNotification?.('No diary entries to ask about yet.');
      return;
    }
    this.isAskingAi = true;
    this.aiStatus = 'Reading your entries...';
    try {
      const scope = this.selectedEntries.length > 0 ? this.selectedEntries : this.entries;
      const context = await this.buildDiaryContext(scope);
      this.aiStatus = 'Thinking...';
      const system = this.buildSystemPrompt(context);
      const answer = await this.aiService.chatMessage(question, [...this.aiHistory], { system });
      this.aiHistory.push({ role: 'user', content: question }, { role: 'assistant', content: answer });
      this.aiConversation.push({ question, answer, note: this.lastContextNote });
      this.parentRef?.closeOverlay?.();
      if (inputEl) inputEl.value = '';
    } catch (err) {
      console.error('Diary AI question failed:', err);
      this.parentRef?.showNotification?.('The AI did not answer. Try again.');
    } finally {
      this.isAskingAi = false;
      this.aiStatus = '';
    }
  }

  clearAiConversation() {
    this.aiConversation = [];
    this.aiHistory = [];
    this.lastContextNote = '';
    if (this.speakingKey === 'answer') {
      this.tts.stopSpeaking();
      this.speakingKey = undefined;
    }
  }

  private buildSystemPrompt(context: string): string {
    return [
      'You are the Diary assistant inside BugHosted.',
      'The user keeps short diary entries. Answer the question using the diary entries and attached file text below.',
      'Each entry is marked with its id and date in square brackets.',
      'Use only facts that are in the entries or the attached files. If the answer is not there, say so clearly.',
      'You may count, summarise, compare dates and find patterns across the entries.',
      'Keep answers clear and short unless the user asks for more detail.',
      `Today is ${new Date().toLocaleDateString()}.`,
      '',
      context,
    ].join('\n');
  }

  private async buildDiaryContext(entries: DiaryEntry[]): Promise<string> {
    const blocks: string[] = [];
    let read = 0;
    let skipped = 0;
    for (const entry of entries) {
      const dateLabel = entry.date ? entry.date.toLocaleString() : 'unknown date';
      let block = `[Entry #${entry.id} - ${dateLabel}]\n${(entry.entry ?? '').trim()}`;
      for (const fileId of entry.fileIds ?? []) {
        if (!fileId || fileId <= 0) continue;
        const file = await this.getAttachmentText(fileId);
        if (!file) {
          skipped++;
          continue;
        }
        read++;
        block += `\n[Attached text file: ${file.name}${file.truncated ? ' (shortened)' : ''}]\n${file.text}`;
      }
      blocks.push(block);
    }
    let context = blocks.join('\n\n');
    const max = DiaryComponent.MAX_CONTEXT_CHARS;
    if (context.length > max) {
      context = context.slice(0, max) + '\n...(the rest was cut to fit the AI context)';
    }
    const parts: string[] = [];
    if (read > 0) {
      parts.push(`Read ${read} attached text file${read === 1 ? '' : 's'}`);
    }
    if (skipped > 0) {
      parts.push(`skipped ${skipped} attachment${skipped === 1 ? '' : 's'} that ${skipped === 1 ? 'is' : 'are'} not text`);
    }
    this.lastContextNote = parts.length ? `AI context: ${parts.join(', ')}.` : '';
    return context;
  }

  private async getAttachmentText(fileId: number) {
    if (this.attachmentTextCache.has(fileId)) {
      return this.attachmentTextCache.get(fileId) ?? null;
    }
    const result = await this.fetchAttachmentText(fileId);
    this.attachmentTextCache.set(fileId, result);
    return result;
  }

  private async fetchAttachmentText(
    fileId: number,
  ): Promise<{ name: string; text: string; truncated: boolean } | null> {
    try {
      const response = await fetch(`/file/getfilebyid/${encodeURIComponent(fileId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.parentRef?.user?.id ?? 0),
      });
      if (!response.ok) return null;
      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      const name = this.attachmentName(response, fileId);
      const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
      const isText =
        contentType.startsWith('text/') ||
        contentType.includes('json') ||
        contentType.includes('xml') ||
        DiaryComponent.TEXT_EXTENSIONS.has(ext);
      if (!isText) return null;
      const raw = await response.text();
      const text = raw.trim();
      if (!text) return null;
      const limit = DiaryComponent.MAX_FILE_CHARS;
      if (text.length > limit) {
        return { name, text: text.slice(0, limit), truncated: true };
      }
      return { name, text, truncated: false };
    } catch (err) {
      console.error(`Failed to read attachment ${fileId}:`, err);
      return null;
    }
  }

  private attachmentName(response: Response, fileId: number): string {
    const disposition = response.headers.get('content-disposition') ?? '';
    const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
    if (match && match[1]) {
      try {
        return decodeURIComponent(match[1]);
      } catch {
        return match[1];
      }
    }
    return `File ${fileId}`;
  }

  // ─── Text to speech ───

  speakText(key: string, text?: string) {
    if (this.speakingKey === key) {
      this.tts.stopSpeaking();
      this.speakingKey = undefined;
      return;
    }
    const clean = (text ?? '').trim();
    if (!clean) {
      this.parentRef?.showNotification?.('Nothing to read aloud.');
      return;
    }
    this.tts.stopSpeaking();
    this.speakingKey = key;
    this.tts.speakMessage(clean, {
      onEnd: () => {
        if (this.speakingKey === key) {
          this.speakingKey = undefined;
        }
      },
    });
  }

  isSpeaking(key: string): boolean {
    return this.speakingKey === key;
  }

  speakDraft() {
    this.speakText('draft', this.entryInput?.nativeElement?.value ?? '');
  }

  // ─── Speech to text ───

  onVoiceInput(text: string | undefined, target: VoiceTarget) {
    this.applyVoice(text, target, false);
  }

  onVoiceInterim(text: string | undefined, target: VoiceTarget) {
    this.applyVoice(text, target, true);
  }

  onVoiceStopped(target: VoiceTarget) {
    this.voiceInterimTails[target] = '';
  }

  private applyVoice(text: string | undefined, target: VoiceTarget, interim: boolean) {
    const el = target === 'question' ? this.aiQuestionInput?.nativeElement : this.entryInput?.nativeElement;
    if (!el) return;
    const base = this.voiceWithoutInterim(el.value, target);
    const spoken = (text ?? '').trim();
    this.voiceInterimTails[target] = interim ? spoken : '';
    el.value = spoken ? this.voiceJoin(base, spoken) : base;
    el.focus();
    if (target === 'entry') this.autoGrow(el);
  }

  private voiceWithoutInterim(value: string, target: VoiceTarget): string {
    const tail = this.voiceInterimTails[target];
    if (!tail || !value.endsWith(tail)) return value;
    return value.slice(0, -tail.length).replace(/\s+$/, '');
  }

  private voiceJoin(base: string, spoken: string): string {
    const separator = base && !base.endsWith(' ') ? ' ' : '';
    return base + separator + spoken;
  }
}
