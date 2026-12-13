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

  it('leaves a table inside a code block as code', () => {
    const html = service.parseMessage(
      '```\n| Aspect | Status |\n| --- | --- |\n| Past | Warm |\n```',
    );

    expect(html).not.toContain('<table');
    expect(html).toContain('<pre><code');
  });
});
