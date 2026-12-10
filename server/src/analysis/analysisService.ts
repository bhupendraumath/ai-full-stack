import { randomUUID } from 'node:crypto';
import type {
  AnalysisListItem,
  AnalysisRecord,
  AnalysisResult,
  CreateAnalysisRequest,
  DocumentInsight,
  DocumentSummary,
  ExtractedFact,
} from '../../../shared/types.js';
import type { AnalysisRepository } from '../db/analysisRepository.js';
import type { DocumentRepository, StoredChunk } from '../db/documentRepository.js';
import { AppError, errorMessage } from '../http/errors.js';
import { mapSettledWithConcurrency } from '../utils/concurrency.js';
import type { Logger } from '../utils/logger.js';
import { truncate } from '../utils/text.js';
import { inferCategory, normalizeValue, toCanonicalKey } from './normalization.js';
import { QuoteLocator, resolveSynthesis } from './provenance.js';
import { ProviderError, type AnalysisProvider, type FactForSynthesis } from './providers/types.js';
import type { RawDocumentExtraction } from './schemas.js';

export interface AnalysisServiceOptions {
  concurrency: number;
  maxCharsPerRequest: number;
  maxDocumentsPerAnalysis: number;
}

interface PreparedDocument {
  ref: string;
  summary: DocumentSummary;
  chunks: StoredChunk[];
}

interface DocumentOutcome {
  doc: PreparedDocument;
  extraction: RawDocumentExtraction | null;
  error: string | null;
}

/**
 * Orchestrates the two-stage analysis:
 *   1. Per-document extraction (documents analysed independently, in parallel,
 *      large documents split into bounded parts) -> verified, provenance-carrying facts.
 *   2. Cross-document synthesis over the fact sheet only (never one merged blob of text).
 * Runs in the background; clients poll the analysis record for status.
 */
export class AnalysisService {
  private readonly inFlight = new Set<Promise<void>>();

  constructor(
    private readonly documents: DocumentRepository,
    private readonly analyses: AnalysisRepository,
    private readonly provider: AnalysisProvider,
    private readonly options: AnalysisServiceOptions,
    private readonly logger: Logger,
  ) {}

  /** Validates input, records the analysis and starts it. Resolves once the record exists. */
  start(request: CreateAnalysisRequest): { record: AnalysisRecord; completion: Promise<void> } {
    const documentIds = [...new Set(request.documentIds)];
    if (documentIds.length === 0) throw AppError.badRequest('Select at least one document.');
    if (documentIds.length > this.options.maxDocumentsPerAnalysis) {
      throw AppError.badRequest(`A single analysis supports at most ${this.options.maxDocumentsPerAnalysis} documents.`);
    }

    const prepared: PreparedDocument[] = [];
    const problems: Array<{ documentId: string; reason: string }> = [];
    documentIds.forEach((id) => {
      const summary = this.documents.findById(id);
      if (!summary) problems.push({ documentId: id, reason: 'Document not found.' });
      else if (summary.status !== 'ready') problems.push({ documentId: id, reason: `"${summary.originalName}" could not be read and cannot be analysed.` });
      else prepared.push({ ref: `D${prepared.length + 1}`, summary, chunks: [] });
    });
    if (problems.length > 0) {
      throw AppError.unprocessable('DOCUMENTS_NOT_ANALYSABLE', problems.map((p) => p.reason).join(' '), problems);
    }

    const id = randomUUID();
    this.analyses.create({
      id,
      instruction: request.instruction,
      provider: this.provider.name,
      model: this.provider.model,
      createdAt: new Date().toISOString(),
      documents: prepared.map((d) => ({ documentId: d.summary.id, documentName: d.summary.originalName })),
    });

    const completion = this.run(id, request.instruction, prepared);
    this.inFlight.add(completion);
    void completion.finally(() => this.inFlight.delete(completion));

    const record = this.analyses.findById(id);
    if (!record) throw new Error('Analysis record was not persisted');
    return { record, completion };
  }

  get(id: string): AnalysisRecord | null {
    return this.analyses.findById(id);
  }

  list(): AnalysisListItem[] {
    return this.analyses.list();
  }

  /** Waits for running analyses (used for graceful shutdown and tests). */
  async drain(): Promise<void> {
    await Promise.allSettled([...this.inFlight]);
  }

  private async run(id: string, instruction: string, docs: PreparedDocument[]): Promise<void> {
    const startedAt = Date.now();
    try {
      // Chunks are loaded here (not in start) to keep the HTTP response fast.
      for (const doc of docs) doc.chunks = this.documents.getChunks(doc.summary.id);

      this.analyses.setStage(id, 'extracting');
      const outcomes = await this.extractAll(instruction, docs);

      const succeeded = outcomes.filter((o) => o.extraction !== null);
      if (succeeded.length === 0) {
        const reasons = outcomes.map((o) => o.error).filter(Boolean).join(' ');
        throw new ProviderError(`No document could be analysed. ${reasons}`.trim());
      }

      const { facts, insights, warnings } = this.buildFacts(outcomes);

      this.analyses.setStage(id, 'synthesizing');
      const factsForSynthesis: FactForSynthesis[] = facts.map((f) => ({
        ref: f.id,
        documentRef: succeeded.find((o) => o.doc.summary.id === f.documentId)?.doc.ref ?? '',
        key: f.key,
        canonicalKey: f.canonicalKey,
        value: f.value,
        normalizedValue: f.normalizedValue,
        category: f.category,
        verified: f.source.verified,
      }));

      const raw = await this.provider.synthesize({
        instruction,
        documents: succeeded.map((o) => ({
          ref: o.doc.ref,
          name: o.doc.summary.originalName,
          documentType: o.extraction?.documentType ?? 'Document',
          summary: o.extraction?.summary ?? '',
        })),
        facts: factsForSynthesis,
      });

      const resolved = resolveSynthesis(raw, {
        facts: new Map(facts.map((f) => [f.id, f])),
        documents: succeeded.map((o) => ({ ref: o.doc.ref, id: o.doc.summary.id, name: o.doc.summary.originalName })),
      });

      const result: AnalysisResult = {
        summary: resolved.summary,
        comparison: resolved.comparison,
        discrepancies: resolved.discrepancies,
        missingInformation: resolved.missingInformation,
        insights: resolved.insights,
        facts,
        documents: insights,
        warnings: [...warnings, ...resolved.warnings],
      };

      this.analyses.complete(id, result, Date.now() - startedAt, this.provider.model);
      this.logger.info('Analysis completed', {
        analysisId: id,
        documents: docs.length,
        facts: facts.length,
        discrepancies: result.discrepancies.length,
        durationMs: Date.now() - startedAt,
      });
    } catch (error) {
      const message =
        error instanceof ProviderError || error instanceof AppError
          ? error.message
          : 'The analysis failed due to an internal error.';
      this.logger.error('Analysis failed', { analysisId: id, error: errorMessage(error) });
      this.analyses.fail(id, message, Date.now() - startedAt);
    }
  }

  /** Stage 1: each document independently; large documents in bounded parts. */
  private async extractAll(instruction: string, docs: PreparedDocument[]): Promise<DocumentOutcome[]> {
    const settled = await mapSettledWithConcurrency(docs, this.options.concurrency, async (doc) => {
      const parts = this.partition(doc.chunks);
      const merged: RawDocumentExtraction = { documentType: '', summary: '', facts: [] };
      const summaries: string[] = [];
      for (let i = 0; i < parts.length; i += 1) {
        const part = parts[i] ?? [];
        const extraction = await this.provider.extractDocument({
          instruction,
          document: {
            ref: doc.ref,
            name: doc.summary.originalName,
            format: doc.summary.format,
            part: { index: i + 1, total: parts.length },
            chunks: part.map((c) => ({ ref: `C${c.index + 1}`, page: c.page, text: c.text })),
          },
        });
        if (!merged.documentType) merged.documentType = extraction.documentType;
        if (extraction.summary) summaries.push(extraction.summary);
        merged.facts.push(...extraction.facts);
      }
      merged.summary = truncate(summaries.join(' '), 1200);
      return merged;
    });

    return settled.map((outcome, index) => {
      const doc = docs[index] as PreparedDocument;
      if (outcome.ok) return { doc, extraction: outcome.value, error: null };
      const reason = outcome.error instanceof ProviderError ? outcome.error.message : 'Unexpected error during analysis.';
      this.logger.warn('Document analysis failed', { documentId: doc.summary.id, error: errorMessage(outcome.error) });
      return { doc, extraction: null, error: `"${doc.summary.originalName}": ${reason}` };
    });
  }

  /** Groups consecutive chunks so each provider call stays within the character budget. */
  private partition(chunks: StoredChunk[]): StoredChunk[][] {
    const parts: StoredChunk[][] = [];
    let current: StoredChunk[] = [];
    let size = 0;
    for (const chunk of chunks) {
      if (current.length > 0 && size + chunk.text.length > this.options.maxCharsPerRequest) {
        parts.push(current);
        current = [];
        size = 0;
      }
      current.push(chunk);
      size += chunk.text.length;
    }
    if (current.length > 0) parts.push(current);
    return parts;
  }

  /** Converts raw provider facts into verified ExtractedFacts with stable ids. */
  private buildFacts(outcomes: DocumentOutcome[]): { facts: ExtractedFact[]; insights: DocumentInsight[]; warnings: string[] } {
    const facts: ExtractedFact[] = [];
    const insights: DocumentInsight[] = [];
    const warnings: string[] = [];
    let unverified = 0;

    for (const { doc, extraction, error } of outcomes) {
      if (!extraction) {
        insights.push({
          documentId: doc.summary.id,
          documentName: doc.summary.originalName,
          documentType: 'Unknown',
          summary: '',
          factCount: 0,
          error,
          origin: 'ai_interpretation',
        });
        if (error) warnings.push(`${error} It was excluded from the cross-document analysis.`);
        continue;
      }

      const chunkByRef = new Map(doc.chunks.map((c) => [`C${c.index + 1}`, c]));
      const locator = new QuoteLocator(doc.chunks);
      const seen = new Set<string>();
      let count = 0;

      for (const raw of extraction.facts) {
        const key = raw.key.trim();
        const value = raw.value.trim();
        if (!key || !value) continue;

        const { canonicalKey } = toCanonicalKey(key);
        const category = raw.category === 'other' ? inferCategory(canonicalKey, value) : raw.category;
        const normalizedValue = normalizeValue(canonicalKey, category, value);
        const signature = `${canonicalKey}|${normalizedValue}`;
        if (seen.has(signature)) continue; // duplicate across parts of the same document
        seen.add(signature);

        const located = locator.locate(raw.quote, chunkByRef.get(raw.chunkRef.trim().toUpperCase()));
        if (!located.verified) unverified += 1;

        facts.push({
          id: `F${facts.length + 1}`,
          documentId: doc.summary.id,
          key,
          canonicalKey,
          value,
          normalizedValue,
          category,
          source: {
            documentId: doc.summary.id,
            documentName: doc.summary.originalName,
            chunkId: located.chunk?.id ?? null,
            page: located.chunk?.page ?? null,
            quote: truncate(raw.quote.trim(), 500),
            verified: located.verified,
          },
          origin: 'extracted',
        });
        count += 1;
      }

      insights.push({
        documentId: doc.summary.id,
        documentName: doc.summary.originalName,
        documentType: extraction.documentType || 'Document',
        summary: extraction.summary,
        factCount: count,
        error: null,
        origin: 'ai_interpretation',
      });
      if (count === 0) warnings.push(`No facts could be extracted from "${doc.summary.originalName}".`);
    }

    if (unverified > 0) {
      warnings.push(`${unverified} extracted fact(s) could not be matched verbatim to their source text and are marked unverified.`);
    }
    return { facts, insights, warnings };
  }
}
