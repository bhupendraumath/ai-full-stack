import { describe, expect, it } from 'vitest';
import { chunkPages } from '../src/documents/chunker.js';

describe('chunkPages', () => {
  it('keeps exact offsets into the full text (provenance invariant)', () => {
    const paragraph = 'Licence number: TL-2024-55871. The holder must keep records.\n';
    const pages = [
      { page: 1, text: paragraph.repeat(40) },
      { page: 2, text: `\n  ${paragraph.repeat(25)}` },
    ];
    const { fullText, chunks } = chunkPages(pages, 500);

    expect(chunks.length).toBeGreaterThan(4);
    for (const chunk of chunks) {
      expect(fullText.slice(chunk.startOffset, chunk.endOffset)).toBe(chunk.text);
      expect(chunk.text.length).toBeLessThanOrEqual(500);
      expect(chunk.text).toBe(chunk.text.trim());
    }
    chunks.forEach((chunk, i) => expect(chunk.index).toBe(i));
  });

  it('never lets a chunk span two pages', () => {
    const { chunks } = chunkPages(
      [
        { page: 1, text: 'Page one content.' },
        { page: 2, text: 'Page two content.' },
      ],
      10_000,
    );
    expect(chunks.map((c) => [c.page, c.text])).toEqual([
      [1, 'Page one content.'],
      [2, 'Page two content.'],
    ]);
  });

  it('prefers breaking on line boundaries', () => {
    const text = Array.from({ length: 30 }, (_, i) => `Line ${i}: value ${i}`).join('\n');
    const { chunks } = chunkPages([{ page: null, text }], 120);
    for (const chunk of chunks) expect(chunk.text.startsWith('Line ')).toBe(true);
  });

  it('hard-splits text without any whitespace', () => {
    const { chunks } = chunkPages([{ page: null, text: 'x'.repeat(2500) }], 1000);
    expect(chunks.map((c) => c.text.length)).toEqual([1000, 1000, 500]);
  });
});
