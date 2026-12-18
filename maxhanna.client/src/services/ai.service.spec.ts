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

  it('leaves a table inside a code block as code', () => {
    const html = service.parseMessage(
      '```\n| Aspect | Status |\n| --- | --- |\n| Past | Warm |\n```',
    );

    expect(html).not.toContain('<table');
    expect(html).toContain('<pre><code');
  });
});
