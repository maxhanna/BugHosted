import { AiService } from './ai.service';

describe('AiService', () => {
  const service = new AiService();

  it('renders a markdown table as an HTML table', () => {
    const html = service.parseMessage(
      '| Aspect | Status |\n| :--- | ---: |\n| Past | **Warm** |',
    );

    expect(html).toContain('<table class="ai-markdown-table">');
    expect(html).toContain('<th>Aspect</th>');
    expect(html).toContain('<th style="text-align:right">Status</th>');
    expect(html).toContain('<td>Past</td>');
    expect(html).toContain('<td style="text-align:right"><b>Warm</b></td>');
  });

  it('sends a reference picture to the video endpoint', async () => {
    const fetchSpy = spyOn(window, 'fetch').and.resolveTo(
      new Response(JSON.stringify({ videoUrl: '/assets/Uploads/Generated/video-1.mp4' }), { status: 200 }),
    );
    await service.generateVideo(7, 'make it move', 'progress-1', {
      initImage: 'data:image/png;base64,abc',
    });
    const init = fetchSpy.calls.mostRecent().args[1] as RequestInit;
    const body = JSON.parse(String(init.body));
    expect(body.InitImage).toBe('data:image/png;base64,abc');
    expect(body.InitVideo).toBeUndefined();
  });

  it('sends video prompt options, mask, sound and both references', async () => {
    const fetchSpy = spyOn(window, 'fetch').and.resolveTo(
      new Response(JSON.stringify({ videoUrl: '/assets/Uploads/Generated/video-2.mp4' }), { status: 200 }),
    );
    await service.generateVideo(7, 'swap pikachu for charmander', 'progress-2', {
      seconds: 12,
      initVideo: 'data:video/mp4;base64,vid',
      initImage: 'data:image/png;base64,img',
      negativePrompt: 'blurry',
      seed: 42,
      guidance: 1.5,
      steps: 8,
      quality: 'quality',
      denoise: 0.6,
      enhance: true,
      mask: 'data:image/png;base64,mask',
      sound: 'wind',
    });
    const init = fetchSpy.calls.mostRecent().args[1] as RequestInit;
    const body = JSON.parse(String(init.body));
    expect(body.Seconds).toBe(12);
    expect(body.InitVideo).toBe('data:video/mp4;base64,vid');
    expect(body.InitImage).toBe('data:image/png;base64,img');
    expect(body.NegativePrompt).toBe('blurry');
    expect(body.Seed).toBe(42);
    expect(body.Guidance).toBe(1.5);
    expect(body.Steps).toBe(8);
    expect(body.Quality).toBe('quality');
    expect(body.Denoise).toBe(0.6);
    expect(body.Enhance).toBeTrue();
    expect(body.Mask).toBe('data:image/png;base64,mask');
    expect(body.Sound).toBe('wind');
  });

  it('streams a town NPC reply from the NPC chat endpoint', async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(
          'event: token\ndata: {"text":"Well "}\n\nevent: token\ndata: {"text":"met."}\n\nevent: done\ndata: {"reply":"Well met."}\n\n',
        ));
        controller.close();
      },
    });
    const fetchSpy = spyOn(window, 'fetch').and.resolveTo(new Response(body, { status: 200 }));
    const tokens: string[] = [];
    const reply = await service.npcChatStream({
      userId: 0, npc: 'Akara', slug: 'akara', act: 1, area: 'Rogue Encampment',
      difficulty: 'normal', playerName: 'Hero', playerClass: 'Amazon', playerLevel: 1,
      playerHealthPercent: 100, completedQuests: [], openQuests: [], message: 'Hello',
    }, (token) => tokens.push(token), 'session-token');
    expect(tokens).toEqual(['Well ', 'met.']);
    expect(reply).toBe('Well met.');
    const [url, init] = fetchSpy.calls.mostRecent().args as [string, RequestInit];
    expect(url).toBe('/ai/npcchatstream');
    expect((init.headers as Record<string, string>)['Encrypted-UserId']).toBe('session-token');
    expect(JSON.parse(String(init.body)).message).toBe('Hello');
  });

  it('leaves a table inside a code block as code', () => {
    const html = service.parseMessage(
      '```\n| Aspect | Status |\n| --- | --- |\n| Past | Warm |\n```',
    );

    expect(html).not.toContain('<table');
    expect(html).toContain('<pre><code');
  });
});
