import type { ExtractedPage } from './extractors/types.js';

export interface TextChunk {
  index: number;
  page: number | null;
  /** Offsets into `fullText`; invariant: fullText.slice(startOffset, endOffset) === text. */
  startOffset: number;
  endOffset: number;
  text: string;
}

export interface ChunkedDocument {
  fullText: string;
  chunks: TextChunk[];
}

const PAGE_SEPARATOR = '\n\n';

/** Finds the best break position in text[from, to), preferring paragraph > line > sentence > word. */
function findBreak(text: string, from: number, to: number): number {
  // Only break in the second half of the window so chunks stay reasonably sized.
  const minBreak = from + Math.floor((to - from) / 2);

  const paragraph = text.lastIndexOf('\n\n', to - 2);
  if (paragraph >= minBreak) return paragraph + 2;

  const line = text.lastIndexOf('\n', to - 1);
  if (line >= minBreak) return line + 1;

  for (let i = to - 1; i >= minBreak; i -= 1) {
    const ch = text[i];
    if ((ch === '.' || ch === '!' || ch === '?' || ch === ';') && /\s/.test(text[i + 1] ?? '')) return i + 1;
  }
  for (let i = to - 1; i >= minBreak; i -= 1) {
    if (/\s/.test(text[i] ?? '')) return i + 1;
  }
  return to;
}

/**
 * Splits page texts into bounded chunks that never cross page boundaries, so
 * each chunk (and every fact quoted from it) maps to a single page.
 */
export function chunkPages(pages: readonly ExtractedPage[], maxChunkChars: number): ChunkedDocument {
  const chunks: TextChunk[] = [];
  let fullText = '';

  for (const page of pages) {
    if (!page.text) continue;
    if (fullText.length > 0) fullText += PAGE_SEPARATOR;
    const base = fullText.length;
    const text = page.text;
    fullText += text;

    let pos = 0;
    while (pos < text.length) {
      // Skip leading whitespace so chunks start on content.
      while (pos < text.length && /\s/.test(text[pos] ?? '')) pos += 1;
      if (pos >= text.length) break;

      const hardEnd = Math.min(pos + maxChunkChars, text.length);
      const end = hardEnd < text.length ? findBreak(text, pos, hardEnd) : hardEnd;

      let trimmedEnd = end;
      while (trimmedEnd > pos && /\s/.test(text[trimmedEnd - 1] ?? '')) trimmedEnd -= 1;

      if (trimmedEnd > pos) {
        chunks.push({
          index: chunks.length,
          page: page.page,
          startOffset: base + pos,
          endOffset: base + trimmedEnd,
          text: text.slice(pos, trimmedEnd),
        });
      }
      pos = Math.max(end, pos + 1);
    }
  }

  return { fullText, chunks };
}
