import { describe, expect, it } from 'vitest';

import { buildOfflineGalleryHtml, escapeHtmlText } from './offline-html';

describe('offline HTML gallery generator', () => {
  it('escapes HTML special characters to prevent injection', () => {
    expect(escapeHtmlText('<script>"A & B\'s"</script>')).toBe(
      '&lt;script&gt;&quot;A &amp; B&#39;s&quot;&lt;/script&gt;',
    );
  });

  it('builds a standalone HTML gallery with studio branding, chapter filters, and safe escaping', () => {
    const html = buildOfflineGalleryHtml('Patil <Wedding>', 'Lens & Light Studio', [
      { filename: '01_haldi.jpg', relativePath: 'photos/01_haldi.jpg', chapterName: 'Haldi' },
      {
        filename: '02_reception.jpg',
        relativePath: 'photos/02_reception.jpg',
        chapterName: 'Reception',
      },
    ]);

    expect(html).toContain('<!doctype html>');
    expect(html).toContain('Patil &lt;Wedding&gt;');
    expect(html).toContain('Lens &amp; Light Studio');
    expect(html).toContain('data-ch="Haldi"');
    expect(html).toContain('data-ch="Reception"');
    expect(html).toContain('href="photos/01_haldi.jpg" download="01_haldi.jpg"');
  });

  it('omits chapter navigation when entries have no chapter names', () => {
    const html = buildOfflineGalleryHtml('Simple Gallery', null, [
      { filename: 'a.jpg', relativePath: 'photos/a.jpg' },
    ]);
    expect(html).not.toContain('<nav class="chapters">');
    expect(html).not.toContain('class="studio"');
  });
});
