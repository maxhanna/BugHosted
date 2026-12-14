// user.service.ts
import { Injectable } from '@angular/core';

/** Which kind of voice a speaker should sound like. */
export type VoiceGender = 'male' | 'female';

/** How one line is read aloud. */
export interface SpeechOptions {
  /**
   * A speaker's key. Every key keeps its own seat on the voice list, so a
   * character sounds the same every time they talk.
   */
  speaker?: string;
  /** A man or a woman's voice, chosen by the voice names the browser gives. */
  gender?: VoiceGender;
  /** A voice name, or the start of one, to use instead of the speaker's seat. */
  voice?: string;
  pitch?: number;
  rate?: number;
  volume?: number;
  lang?: string;
}

/** One speaker's place on the voice list: which voice, and how it is delivered. */
export interface SpeakerSeat {
  readonly index: number;
  /** Filled once the browser publishes its list; null while there is none. */
  voice: SpeechSynthesisVoice | null;
  readonly pitch: number;
  readonly rate: number;
  /** The kind of voice the speaker must have, when their sex is known. */
  readonly gender?: VoiceGender;
}

@Injectable({
  providedIn: 'root'
})
export class TextToSpeechService {
  isSpeaking = false;
  /** Every voice the browser has announced. */
  private loadedVoices: SpeechSynthesisVoice[] = [];
  /** The seats handed out so far, by speaker key. */
  private readonly seats = new Map<string, SpeakerSeat>();
  /** Bumped on every start and stop, so an abandoned line goes quiet. */
  private speechToken = 0;

  constructor() {
    this.listenForVoices();
  }

  /**
   * The voices the browser offers, English ones first. A page's list often
   * arrives after the first call, so it is read fresh every time.
   */
  availableVoices(): readonly SpeechSynthesisVoice[] {
    this.refreshVoices();
    const english = this.loadedVoices.filter((voice) => (voice.lang ?? '').toLowerCase().startsWith('en'));
    return english.length ? english : this.loadedVoices;
  }

  /**
   * The seat a speaker keeps: its own voice while the list still has a free
   * one, and failing that its own pitch and pace, so two speakers never sound
   * alike even on a machine with a single voice installed.
   */
  speakerSeat(speaker: string, gender?: VoiceGender): SpeakerSeat {
    const existing = this.seats.get(speaker);
    if (existing) return existing;
    const index = this.seats.size;
    const seat: SpeakerSeat = {
      index,
      gender,
      voice: this.voiceAt(index, gender),
      // A step of pitch and pace per seat. Past the end of the list the voice
      // is shared, and the taller steps keep those seats apart too.
      pitch: clampSetting(0.92 + (index % 5) * 0.06 - Math.floor(index / 5) * 0.05),
      rate: clampSetting(1.06 - (index % 4) * 0.05),
    };
    this.seats.set(speaker, seat);
    return seat;
  }

  speakMessage(message?: string, options: SpeechOptions = {}) {
    if (!message) return;
    if (!('speechSynthesis' in window)) {
      console.log("Speech synthesis is NOT supported in this browser.");
      return;
    }
    this.stopSpeaking();
    const token = ++this.speechToken;
    this.isSpeaking = true;

    let cleanMessage = message.replace(/<\/?[^>]+(>|$)/g, "").replace(/[^ -~]/g, "");
    // "e.g.", "eg." and "ex." are read out loud as the word "example".
    cleanMessage = cleanMessage.replace(/(e\.g\.|eg\.|ex\.)/gi, "example");
    // Parentheses are a note to the eye, not to the ear.
    cleanMessage = cleanMessage.replace(/\(.*?\)/g, '');

    // Split the message into segments at the punctuation that ends a breath,
    // so one long line is spoken as a run of short utterances.
    const segments: string[] = [];
    const regex = /[^,;:\-\.]+[,:;\-\.]*/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(cleanMessage)) !== null) {
      const segment = match[0].trim();
      if (segment) segments.push(segment);
    }
    if (!segments.length) {
      this.isSpeaking = false;
      return;
    }

    const seat = options.speaker ? this.speakerSeat(options.speaker, options.gender) : null;
    // The voices can land after the seat was taken: fill the voice in now, from
    // the same half of the list, so a man never answers in a woman's voice.
    if (seat && !seat.voice) seat.voice = this.voiceAt(seat.index, seat.gender);
    const voice = (options.voice ? this.findVoice(options.voice) : null)
      ?? seat?.voice
      ?? this.preferredVoice();
    const pitch = options.pitch ?? seat?.pitch ?? 0.8;
    const rate = options.rate ?? seat?.rate ?? 1.2;

    const speakSegments = (index: number) => {
      if (token !== this.speechToken) return;
      if (index >= segments.length) {
        this.isSpeaking = false;
        return;
      }
      const utterance = new SpeechSynthesisUtterance(segments[index]);
      utterance.lang = options.lang ?? 'en-US';
      utterance.pitch = pitch;
      utterance.rate = rate;
      utterance.volume = options.volume ?? 1;
      if (voice) utterance.voice = voice;
      utterance.onend = () => {
        if (token !== this.speechToken) return;
        setTimeout(() => speakSegments(index + 1), 0);
      };
      utterance.onerror = () => {
        if (token === this.speechToken) this.isSpeaking = false;
      };
      window.speechSynthesis.speak(utterance);
    };
    speakSegments(0);
  }

  stopSpeaking() {
    this.speechToken += 1;
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      this.isSpeaking = false;
    }
  }

  /** Chrome publishes its voices after the first call: pick them up as they land. */
  private listenForVoices(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    this.refreshVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', () => this.refreshVoices());
  }

  private refreshVoices(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const voices = window.speechSynthesis.getVoices();
    if (voices?.length) this.loadedVoices = voices;
  }

  private voiceAt(index: number, gender?: VoiceGender): SpeechSynthesisVoice | null {
    const pool = this.availableVoices();
    if (gender) {
      // Only the voices whose name marks them as that sex. A browser that
      // publishes no such name keeps its plain list, so a line is never lost.
      const matching = pool.filter((voice) => voiceGenderOf(voice) === gender);
      if (matching.length) return matching[index % matching.length];
    }
    return pool.length ? pool[index % pool.length] : null;
  }

  private findVoice(name: string): SpeechSynthesisVoice | null {
    const wanted = name.trim().toLowerCase();
    if (!wanted) return null;
    const pool = this.availableVoices();
    return pool.find((voice) => voice.name.toLowerCase() === wanted)
      ?? pool.find((voice) => voice.name.toLowerCase().includes(wanted))
      ?? null;
  }

  /** The old default: a natural-sounding installed voice, else the first one. */
  private preferredVoice(): SpeechSynthesisVoice | undefined {
    const pool = this.availableVoices();
    return pool.find((voice) => /mark|zira|microsoft/i.test(voice.name)) ?? pool[0] ?? undefined;
  }
}

function clampSetting(value: number): number {
  return Math.min(1.8, Math.max(0.5, Math.round(value * 100) / 100));
}

/**
 * The voice names that carry a sex, as browsers write them: "Microsoft David",
 * "Google UK English Female", "Samantha", and so on. A name that says
 * "female" is read first, because it also holds the word "male".
 */
const FEMALE_VOICE_NAME = /(female|zira|hazel|susan|samantha|victoria|karen|moira|tessa|fiona|jenny|aria|michelle|sonia|emma|libby|natasha|clara|olivia|catherine|linda|heather|jane|sara|allison|ava|nicky)/i;
const MALE_VOICE_NAME = /(male|david|mark|george|guy|james|ryan|alex|daniel|fred|tom|aaron|arthur|oliver|rishi|gordon|william|paul|peter|eric|davis|sean|richard)/i;

/** The sex a voice's name states, or null when the name states none. */
export function voiceGenderOf(voice: SpeechSynthesisVoice): VoiceGender | null {
  const name = (voice?.name ?? '').toLowerCase();
  if (!name) return null;
  if (FEMALE_VOICE_NAME.test(name)) return 'female';
  if (MALE_VOICE_NAME.test(name)) return 'male';
  return null;
}
