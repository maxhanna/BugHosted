import { Component, EventEmitter, Input, Output } from '@angular/core';
import { Injectable, NgZone } from '@angular/core'; 

@Component({
  selector: "app-speech-recognition",
  standalone: false,
  templateUrl: "./speech-recognition.component.html",
  styleUrl: "./speech-recognition.component.css",
})
export class SpeechRecognitionComponent {
  recognition: any;
  isListening = false;
  lastSpokenMessages: { message: string }[] = [];
  readonly MAX_HISTORY = 8;
  speechRecognitionUnavailable = false;

  @Input() disabled = false;
  // Inline style applied to the mic/stop buttons, so each consumer controls the
  // button's appearance (size, colour, spacing) instead of this component
  // hardcoding it.
  @Input() buttonStyle = "";
  // Keep the microphone open across utterances. Defaults to false because the
  // Web Speech API has no raw audio access — leaving it continuous makes the
  // mic pick up the assistant's own speech unless the host stops it in time.
  @Input() continuous = false;
  // Convert spoken punctuation ("comma", "period", "question mark", ...) into
  // marks. Off by default so voice-command hosts (chat, weaver) keep plain text.
  @Input() punctuation = false;
  @Input() startButtonIcon = "🎤";
  @Input() startButtonText = "";
  // Fired on every recognition update with the live partial transcript, so
  // consumers can show words appearing as the user speaks instead of waiting
  // for a finalized chunk.
  @Output() speechInterimEvent = new EventEmitter<string>();
  @Output() speechRecognitionEvent = new EventEmitter<string | undefined>();
  @Output() speechRecognitionStopListeningEvent = new EventEmitter<void>();
  @Output() speechRecognitionNotSupportedEvent = new EventEmitter<boolean>();
  constructor(private zone: NgZone) {
    const SpeechRecognitionConstructor =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;

    if (SpeechRecognitionConstructor) {
      this.recognition = new SpeechRecognitionConstructor();
      this.recognition.lang = "en-US";
      this.recognition.interimResults = true; // Enable interim results for better sentence detection
      this.recognition.maxAlternatives = 1;
      this.speechRecognitionNotSupportedEvent.emit(false);
    } else {
      this.speechRecognitionNotSupportedEvent.emit(true);
      this.speechRecognitionUnavailable = true;
    }
  }
  onResult(transcript: string) {
    // console.log('Recognized text: ', transcript);
  }
  // The session that is open now, kept so the same result handler can answer a
  // restarted session when the browser ends one on its own.
  private resultHandler: ((transcript: string) => void) | null = null;
  private stopRequested = false;
  private restartTimer?: ReturnType<typeof setTimeout>;
  // How many times in a row the session has been reopened on its own; a mic
  // that keeps failing is left closed instead of retried forever.
  private restartAttempts = 0;
  /** Chrome's pause for breath must not end dictation: how soon to reopen the mic. */
  private readonly RESTART_DELAY_MS = 300;
  /**
   * Turn spoken punctuation words into marks. The Web Speech API does not
   * insert punctuation itself, so this handles phrases like "comma", "period",
   * "question mark", "exclamation mark", "colon", "new line" and quotes.
   */
  applyPunctuation(input: string): string {
    let text = input;
    // Multi-word phrases first, longest first, so "full stop" is not read as
    // the word "stop".
    text = text.replace(/\bnew\s+paragraph\b/gi, "\n\n");
    text = text.replace(/\bnew\s+line\b/gi, "\n");
    text = text.replace(/\bexclamation\s+(?:mark|point)\b/gi, "!");
    text = text.replace(/\bquestion\s+mark\b/gi, "?");
    text = text.replace(/\bfull\s+stop\b/gi, ".");
    text = text.replace(/\bsemi[\s-]?colon\b/gi, ";");
    text = text.replace(
      /\b(?:open|left)\s+(?:paren|parenthesis|bracket)\b/gi,
      "(",
    );
    text = text.replace(
      /\b(?:close|right)\s+(?:paren|parenthesis|bracket)\b/gi,
      ")",
    );
    text = text.replace(/\bopen\s+quote\b/gi, "“");
    text = text.replace(/\bclose\s+quote\b/gi, "”");
    // Single-word commands.
    text = text.replace(/\bcomma\b/gi, ",");
    text = text.replace(/\bperiod\b/gi, ".");
    text = text.replace(/\bcolon\b/gi, ":");
    text = text.replace(/\bsemicolon\b/gi, ";");

    // No space before punctuation; one space after it when a word follows.
    text = text.replace(/[ \t]+([,.;:!?])/g, "$1");
    text = text.replace(/([,.;:!?])(?=[^\s\n.,;:!?)\]”’])/g, "$1 ");
    text = text.replace(/\n[ \t]+/g, "\n");
    text = text.replace(/[ \t]+\n/g, "\n");
    text = text.replace(/[ \t]{2,}/g, " ");
    return text.trim();
  }

  startListening(onResult: (transcript: string) => void) {
    if (this.isListening) return;

    this.isListening = true;
    this.stopRequested = false;
    this.restartAttempts = 0;
    this.resultHandler = onResult;
    this.beginSession();
  }
  /** Reopen the mic after a short pause, unless the speaker closed it. */
  private scheduleRestart() {
    this.restartTimer = setTimeout(() => {
      this.restartTimer = undefined;
      if (!this.isListening || this.stopRequested) return;
      if (this.restartAttempts >= 20) {
        this.isListening = false;
        return;
      }
      this.restartAttempts += 1;
      this.beginSession();
    }, this.RESTART_DELAY_MS);
  }
  /**
   * Open one recognition session. A continuous mic is reopened after the
   * browser closes it on a pause, so the speaker never has to press the button
   * again; each session answers with the same handler, so the words keep
   * landing in the same note.
   */
  private beginSession() {
    if (!this.recognition) return;
    const onResult = this.resultHandler ?? (() => undefined);
    this.recognition.continuous = this.continuous;
    this.recognition.interimResults = true;

    this.recognition.onresult = (event: any) => {
      let interimTranscript = "";
      const finalSegments: string[] = [];

      // Only process results that are new since the last event, so finalized
      // utterances are emitted exactly once and interim text never duplicates.
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = (result[0]?.transcript ?? "").trim();
        if (!text) continue;
        if (result.isFinal) {
          finalSegments.push(text);
        } else {
          interimTranscript += (interimTranscript ? " " : "") + text;
        }
      }

      this.zone.run(() => {
        // Stream the live partial so words appear as they're spoken, instead of
        // the whole phrase popping in when the recognizer finalizes a chunk.
        const interim = interimTranscript.trim();
        if (interim) {
          this.speechInterimEvent.emit(
            this.punctuation ? this.applyPunctuation(interim) : interim,
          );
        }

        for (const finalText of finalSegments) {
          const output = this.punctuation
            ? this.applyPunctuation(finalText)
            : finalText;
          this.speechRecognitionEvent.emit(output);
          onResult(output);
          this.lastSpokenMessages.push({ message: output.toLowerCase() });
          if (this.lastSpokenMessages.length > this.MAX_HISTORY) {
            this.lastSpokenMessages.shift();
          }
        }
      });
    };
    this.recognition.onend = () => {
      this.zone.run(() => {
        if (this.isListening && this.continuous && !this.stopRequested) {
          // A pause ended the browser's session, not the speaker's turn.
          this.scheduleRestart();
          return;
        }
        this.isListening = false;
      });
    };

    this.recognition.onerror = (event: any) => {
      console.error("Speech recognition error:", event.error);
      // A pause that heard no words is not a failure: the end handler reopens
      // the session. Only a real error closes the mic.
      if (
        this.continuous &&
        (event.error === "no-speech" || event.error === "aborted")
      )
        return;
      this.zone.run(() => {
        this.isListening = false;
        this.speechRecognitionEvent.emit();
      });
    };

    try {
      this.recognition.start();
    } catch {
      // The engine is still closing its last session: try again shortly.
      if (this.isListening && this.continuous) this.scheduleRestart();
    }
  }

  stopListening() {
    this.stopRequested = true;
    if (this.restartTimer !== undefined) {
      clearTimeout(this.restartTimer);
      this.restartTimer = undefined;
    }
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Already stopped by the browser.
      }
    }
    this.isListening = false;
    this.lastSpokenMessages = [];
    this.speechRecognitionStopListeningEvent.emit();
  }
}
