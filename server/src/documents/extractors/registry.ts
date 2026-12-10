import type { DocumentFormat } from '../../../../shared/constants.js';
import type { Extractor } from './types.js';

/** Maps each format to exactly one extractor. Adding a format = adding an Extractor. */
export class ExtractorRegistry {
  private readonly byFormat = new Map<DocumentFormat, Extractor>();

  constructor(extractors: readonly Extractor[]) {
    for (const extractor of extractors) {
      for (const format of extractor.formats) {
        if (this.byFormat.has(format)) throw new Error(`Duplicate extractor for format "${format}"`);
        this.byFormat.set(format, extractor);
      }
    }
  }

  get(format: DocumentFormat): Extractor {
    const extractor = this.byFormat.get(format);
    if (!extractor) throw new Error(`No extractor registered for format "${format}"`);
    return extractor;
  }
}
