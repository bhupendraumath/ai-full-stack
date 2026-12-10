import type { DocumentFormat } from '../../../../shared/constants.js';

/** A logical page of text. `page` is null for formats without pages (txt, csv, docx). */
export interface ExtractedPage {
  page: number | null;
  text: string;
}

export interface ExtractionOutput {
  pages: ExtractedPage[];
  pageCount: number | null;
  warnings: string[];
}

export interface ExtractionInput {
  buffer: Buffer;
  mimeType: string;
  /** Pre-decoded text for text-based formats (already validated as text). */
  text?: string;
}

/** Thrown when content cannot be extracted; the message is shown to the user. */
export class ExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExtractionError';
  }
}

export interface Extractor {
  readonly formats: readonly DocumentFormat[];
  extract(input: ExtractionInput): Promise<ExtractionOutput>;
}
