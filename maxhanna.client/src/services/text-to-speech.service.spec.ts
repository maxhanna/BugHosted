import { TextToSpeechService, plainTextForSpeech, preferredSpeechVoice, splitSpeechSegments } from "./text-to-speech.service";

describe("TextToSpeechService", () => {
  it("gives every speaker a seat of their own", () => {
    const service = new TextToSpeechService();

    const akara = service.speakerSeat("akara");
    const fara = service.speakerSeat("fara");
    const malah = service.speakerSeat("malah");

    // Seats are handed out in the order speakers are first heard.
    expect(akara.index).toBe(0);
    expect(fara.index).toBe(1);
    expect(malah.index).toBe(2);
    // Different voices where the browser has them, different pitch and pace
    // where it does not.
    expect(new Set([akara.pitch, fara.pitch, malah.pitch]).size).toBe(3);
    expect(new Set([akara.rate, fara.rate, malah.rate]).size).toBe(3);
    // The same speaker keeps the same seat every time.
    expect(service.speakerSeat("akara")).toBe(akara);
  });

  it("prefers a remote Google voice over installed voices", () => {
    const voices = [
      { name: 'Microsoft Zira', localService: true },
      { name: 'Google UK English Female', localService: false },
      { name: 'Google US English', localService: false },
    ] as SpeechSynthesisVoice[];
    expect(preferredSpeechVoice(voices)?.name).toBe('Google US English');
    expect(preferredSpeechVoice([voices[1], voices[0]])?.name).toBe('Google UK English Female');
    expect(preferredSpeechVoice([voices[0]])?.name).toBe('Microsoft Zira');
  });

  it("speaks one sentence at a time", () => {
    const segments = splitSpeechSegments('First sentence. Second sentence! Third sentence?');
    expect(segments).toEqual(['First sentence.', 'Second sentence!', 'Third sentence?']);
    expect(splitSpeechSegments('A'.repeat(260)).length).toBeGreaterThan(1);
  });

  it("reads the words from a markdown answer, not its quote marks", () => {
    const answer = 'You have written one entry so far:\n\n*   [1/1/2027]: “Happy New Year!”';
    const spoken = plainTextForSpeech(answer);
    expect(spoken).toContain('You have written one entry so far');
    expect(spoken).toContain('[1/1/2027]');
    expect(spoken).toContain('Happy New Year!');
    expect(spoken).not.toContain('*');
    expect(spoken).not.toContain('“');
    expect(spoken).not.toMatch(/"|quote/i);
    expect(plainTextForSpeech('<blockquote><b>Bold</b> &amp; clear</blockquote>')).toBe('Bold & clear');
    expect(plainTextForSpeech('[link](https://example.com) and ![alt](x.png)')).toBe('link and alt');
  });

  it("keeps its settings inside what a voice can do", () => {
    const service = new TextToSpeechService();
    for (let index = 0; index < 20; index += 1) {
      const seat = service.speakerSeat(`speaker-${index}`);
      expect(seat.pitch).toBeGreaterThanOrEqual(0.5);
      expect(seat.pitch).toBeLessThanOrEqual(1.8);
      expect(seat.rate).toBeGreaterThanOrEqual(0.5);
      expect(seat.rate).toBeLessThanOrEqual(1.8);
    }
  });
});
