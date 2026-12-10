import { decodeTextBuffer } from '../fileValidator.js';
import { ExtractionError, type ExtractionInput, type ExtractionOutput, type Extractor } from './types.js';

/** Plain text and Markdown: content is used as-is (Markdown syntax is harmless to analysis). */
export const textExtractor: Extractor = {
  formats: ['text', 'markdown'],
  async extract(input: ExtractionInput): Promise<ExtractionOutput> {
    const text = input.text ?? decodeTextBuffer(input.buffer);
    if (text === null) throw new ExtractionError('File is not readable UTF-8 text.');
    return { pages: [{ page: null, text }], pageCount: null, warnings: [] };
  },
};
