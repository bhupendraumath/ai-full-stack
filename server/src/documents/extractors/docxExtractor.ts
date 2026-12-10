import mammoth from 'mammoth';
import { ExtractionError, type ExtractionInput, type ExtractionOutput, type Extractor } from './types.js';

export const docxExtractor: Extractor = {
  formats: ['docx'],
  async extract(input: ExtractionInput): Promise<ExtractionOutput> {
    try {
      const result = await mammoth.extractRawText({ buffer: input.buffer });
      const warnings = result.messages
        .filter((m) => m.type === 'warning')
        .slice(0, 5)
        .map((m) => `DOCX: ${m.message}`);
      if (!result.value.trim()) throw new ExtractionError('Word document contains no text.');
      return { pages: [{ page: null, text: result.value }], pageCount: null, warnings };
    } catch (error) {
      if (error instanceof ExtractionError) throw error;
      throw new ExtractionError('Word document is corrupted or could not be read.');
    }
  },
};
