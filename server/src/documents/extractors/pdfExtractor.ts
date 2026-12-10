import { extractText, getDocumentProxy } from 'unpdf';
import { ExtractionError, type ExtractionInput, type ExtractionOutput, type Extractor } from './types.js';

const MAX_PAGES = 500;

/** Extracts text page by page so every fact can cite its page number. */
export const pdfExtractor: Extractor = {
  formats: ['pdf'],
  async extract(input: ExtractionInput): Promise<ExtractionOutput> {
    let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
    try {
      // Copy into a fresh Uint8Array: pdf.js may transfer/detach the buffer it is given.
      pdf = await getDocumentProxy(new Uint8Array(input.buffer), {
        useSystemFonts: false,
        // Errors only: font-rendering warnings are irrelevant to text extraction.
        verbosity: 0,
        stopAtErrors: false,
      });
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      if (name === 'PasswordException') throw new ExtractionError('PDF is password-protected.');
      throw new ExtractionError('PDF is corrupted or could not be opened.');
    }

    try {
      const warnings: string[] = [];
      if (pdf.numPages > MAX_PAGES) {
        warnings.push(`PDF has ${pdf.numPages} pages; only the first ${MAX_PAGES} were processed.`);
      }
      const pageNumbers = Array.from({ length: Math.min(pdf.numPages, MAX_PAGES) }, (_, i) => i + 1);
      const { text } = await extractText(pdf, { mergePages: false, pages: pageNumbers });

      const pages = text.map((pageText, index) => ({ page: pageNumbers[index] ?? index + 1, text: pageText }));
      const total = pages.reduce((sum, p) => sum + p.text.trim().length, 0);
      if (total === 0) {
        throw new ExtractionError(
          'PDF contains no extractable text (it may be a scanned image). Upload the pages as PNG/JPEG to use OCR.',
        );
      }
      const empty = pages.filter((p) => p.text.trim().length === 0).length;
      if (empty > 0) warnings.push(`${empty} page(s) contained no extractable text (possibly scanned images).`);
      return { pages, pageCount: pdf.numPages, warnings };
    } catch (error) {
      if (error instanceof ExtractionError) throw error;
      throw new ExtractionError('Text could not be extracted from this PDF.');
    } finally {
      // Releases the document and its worker-side resources.
      await pdf.loadingTask.destroy().catch(() => undefined);
    }
  },
};
