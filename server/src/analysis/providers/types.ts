import type { DocumentFormat } from '../../../../shared/constants.js';
import type { FactCategory } from '../../../../shared/types.js';
import type { RawDocumentExtraction, RawSynthesis } from '../schemas.js';

/**
 * Providers never see database ids. Documents are referred to by short refs
 * ("D1"), chunks by "C1" (per document) and facts by "F1". The service maps
 * refs back to ids and rejects any ref it did not issue, so a model cannot
 * fabricate provenance.
 */

export interface ChunkForExtraction {
  ref: string;
  page: number | null;
  text: string;
}

export interface DocumentForExtraction {
  ref: string;
  name: string;
  format: DocumentFormat;
  chunks: ChunkForExtraction[];
  /** For documents larger than one request, which part this call covers. */
  part: { index: number; total: number };
}

export interface ExtractionRequest {
  instruction: string;
  document: DocumentForExtraction;
}

export interface FactForSynthesis {
  ref: string;
  documentRef: string;
  key: string;
  canonicalKey: string;
  value: string;
  normalizedValue: string;
  category: FactCategory;
  verified: boolean;
}

export interface DocumentForSynthesis {
  ref: string;
  name: string;
  documentType: string;
  summary: string;
}

export interface SynthesisRequest {
  instruction: string;
  documents: DocumentForSynthesis[];
  facts: FactForSynthesis[];
}

export interface AnalysisProvider {
  readonly name: string;
  readonly model: string | null;
  /** Stage 1: analyse ONE document (or one part of it) in isolation. */
  extractDocument(request: ExtractionRequest): Promise<RawDocumentExtraction>;
  /** Stage 2: reason across documents using only the extracted, referenced facts. */
  synthesize(request: SynthesisRequest): Promise<RawSynthesis>;
}

/** Error whose message is safe to show to end users. */
export class ProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProviderError';
  }
}
