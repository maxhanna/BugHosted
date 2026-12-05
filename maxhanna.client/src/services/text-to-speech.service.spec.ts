import { TextToSpeechService } from "./text-to-speech.service";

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
