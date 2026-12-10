import { createHash, randomUUID } from 'node:crypto';
import type { DocumentSummary, UploadRejection, UploadResponse } from '../../../shared/types.js';
import type { DocumentRepository } from '../db/documentRepository.js';
import { errorMessage } from '../http/errors.js';
import { mapSettledWithConcurrency } from '../utils/concurrency.js';
import type { Logger } from '../utils/logger.js';
import { normalizeExtractedText, sanitizeFileName } from '../utils/text.js';
import { chunkPages } from './chunker.js';
import type { ExtractorRegistry } from './extractors/registry.js';
import { ExtractionError, type ExtractedPage } from './extractors/types.js';
import { validateFile, type IncomingFile } from './fileValidator.js';

export interface DocumentServiceOptions {
  maxFileSizeBytes: number;
  maxDocumentChars: number;
  chunkSizeChars: number;
}

const INGEST_CONCURRENCY = 3;

/**
 * Ingestion pipeline: validate -> extract -> normalise -> (truncate) -> chunk -> persist.
 * Each stage is independent and each file is processed in isolation, so one
 * bad file never affects the others in the same upload.
 */
export class DocumentService {
  constructor(
    private readonly repository: DocumentRepository,
    private readonly extractors: ExtractorRegistry,
    private readonly options: DocumentServiceOptions,
    private readonly logger: Logger,
  ) {}

  async ingest(files: readonly IncomingFile[]): Promise<UploadResponse> {
    const outcomes = await mapSettledWithConcurrency(files, INGEST_CONCURRENCY, (file) => this.ingestOne(file));

    const documents: DocumentSummary[] = [];
    const rejected: UploadRejection[] = [];
    outcomes.forEach((outcome, i) => {
      if (outcome.ok) {
        if ('rejection' in outcome.value) rejected.push(outcome.value.rejection);
        else documents.push(outcome.value.document);
      } else {
        // Unexpected failure (e.g. database); never leak internals to the client.
        this.logger.error('Unexpected ingestion failure', { error: errorMessage(outcome.error) });
        rejected.push({
          fileName: sanitizeFileName(files[i]?.originalName ?? 'unknown'),
          code: 'INVALID_ENCODING',
          message: 'The file could not be processed due to an internal error.',
        });
      }
    });
    return { documents, rejected };
  }

  private async ingestOne(
    file: IncomingFile,
  ): Promise<{ document: DocumentSummary } | { rejection: UploadRejection }> {
    const originalName = sanitizeFileName(file.originalName);
    const validation = validateFile({ ...file, originalName }, this.options.maxFileSizeBytes);
    if (!validation.ok) {
      this.logger.info('Upload rejected', { code: validation.code, sizeBytes: file.buffer.length });
      return { rejection: { fileName: originalName, code: validation.code, message: validation.message } };
    }

    const id = randomUUID();
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const base = {
      id,
      originalName,
      format: validation.format,
      mimeType: validation.mimeType,
      sizeBytes: file.buffer.length,
      sha256,
      createdAt: new Date().toISOString(),
    };

    try {
      const extractor = this.extractors.get(validation.format);
      const extraction = await extractor.extract({
        buffer: file.buffer,
        mimeType: validation.mimeType,
        ...(validation.text !== undefined ? { text: validation.text } : {}),
      });
      const warnings = [...extraction.warnings];

      // Normalise each page independently and enforce the per-document size budget.
      let remaining = this.options.maxDocumentChars;
      let truncated = false;
      const pages: ExtractedPage[] = [];
      for (const page of extraction.pages) {
        if (remaining <= 0) {
          truncated = true;
          break;
        }
        let text = normalizeExtractedText(page.text);
        if (text.length > remaining) {
          text = text.slice(0, remaining);
          truncated = true;
        }
        remaining -= text.length;
        if (text) pages.push({ page: page.page, text });
      }
      if (truncated) {
        warnings.push(
          `Document exceeds ${this.options.maxDocumentChars.toLocaleString('en-GB')} characters; the remainder was not processed.`,
        );
      }

      const { fullText, chunks } = chunkPages(pages, this.options.chunkSizeChars);
      if (chunks.length === 0) throw new ExtractionError('No text content could be extracted from the document.');

      const duplicate = this.repository.findDuplicate(sha256, id);
      if (duplicate) warnings.push(`Identical content was already uploaded as "${duplicate.originalName}".`);

      const document = this.repository.create({
        ...base,
        status: 'ready',
        error: null,
        warnings,
        charCount: fullText.length,
        pageCount: extraction.pageCount,
        truncated,
        chunks: chunks.map((c) => ({ ...c, id: randomUUID() })),
      });
      this.logger.info('Document ingested', { documentId: id, format: base.format, chunks: chunks.length });
      return { document };
    } catch (error) {
      // Unreadable content: keep a metadata-only record so the user sees why it failed.
      const message = error instanceof ExtractionError ? error.message : 'The document could not be read.';
      if (!(error instanceof ExtractionError)) {
        this.logger.warn('Extractor crashed', { documentId: id, format: base.format, error: errorMessage(error) });
      }
      const document = this.repository.create({
        ...base,
        status: 'failed',
        error: message,
        warnings: [],
        charCount: 0,
        pageCount: null,
        truncated: false,
        chunks: [],
      });
      return { document };
    }
  }
}
