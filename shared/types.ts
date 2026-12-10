/**
 * API contract shared by server and client.
 *
 * Design rule: anything a document *says* is an `ExtractedFact` (origin
 * "extracted") and always carries a `SourceRef` back to the exact chunk/page
 * and quote. Anything the system *concludes* (comparisons, discrepancies,
 * summaries) has origin "ai_interpretation" and must cite fact ids, so every
 * finding is traceable to the documents that support it.
 */
import type { DocumentFormat } from './constants.js';

export type { DocumentFormat } from './constants.js';

/* ------------------------------------------------------------------ */
/* Documents                                                           */
/* ------------------------------------------------------------------ */

export type DocumentStatus = 'ready' | 'failed';

export interface DocumentSummary {
  id: string;
  originalName: string;
  format: DocumentFormat;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  status: DocumentStatus;
  /** Human-readable reason when status is "failed". */
  error: string | null;
  warnings: string[];
  charCount: number;
  pageCount: number | null;
  chunkCount: number;
  truncated: boolean;
  createdAt: string;
}

export interface DocumentChunkView {
  id: string;
  index: number;
  page: number | null;
  startOffset: number;
  endOffset: number;
  text: string;
}

export interface DocumentDetail extends DocumentSummary {
  chunks: DocumentChunkView[];
}

export type UploadRejectionCode =
  | 'UNSUPPORTED_TYPE'
  | 'CONTENT_MISMATCH'
  | 'EMPTY_FILE'
  | 'FILE_TOO_LARGE'
  | 'INVALID_ENCODING';

export interface UploadRejection {
  fileName: string;
  code: UploadRejectionCode;
  message: string;
}

export interface UploadResponse {
  /** Accepted files. Some may have status "failed" if content could not be extracted. */
  documents: DocumentSummary[];
  /** Files rejected before processing (never stored). */
  rejected: UploadRejection[];
}

/* ------------------------------------------------------------------ */
/* Provenance & facts                                                  */
/* ------------------------------------------------------------------ */

export type Origin = 'extracted' | 'ai_interpretation';

export const FACT_CATEGORIES = [
  'identity',
  'organisation',
  'address',
  'date',
  'financial',
  'licence',
  'obligation',
  'contact',
  'other',
] as const;
export type FactCategory = (typeof FACT_CATEGORIES)[number];

export interface SourceRef {
  documentId: string;
  documentName: string;
  chunkId: string | null;
  page: number | null;
  /** Verbatim text from the document supporting the fact. */
  quote: string;
  /** True when the quote was found verbatim (whitespace/case-insensitive) in the cited source. */
  verified: boolean;
}

export interface ExtractedFact {
  /** Stable within one analysis, e.g. "F7". */
  id: string;
  documentId: string;
  key: string;
  /** Normalised attribute used to align facts across documents, e.g. "licence_number". */
  canonicalKey: string;
  value: string;
  /** Normalised value used for comparison (ISO dates, plain numbers, lower-case names). */
  normalizedValue: string;
  category: FactCategory;
  source: SourceRef;
  origin: 'extracted';
}

/* ------------------------------------------------------------------ */
/* Analysis output                                                     */
/* ------------------------------------------------------------------ */

export interface DocumentInsight {
  documentId: string;
  documentName: string;
  documentType: string;
  summary: string;
  factCount: number;
  /** Set when per-document analysis failed; the document is excluded from synthesis. */
  error: string | null;
  origin: 'ai_interpretation';
}

/**
 * consistent     – same entity, values agree
 * inconsistent   – same entity, values conflict
 * partial        – values overlap but are not identical (e.g. missing middle name)
 * single_source  – only one document states this attribute
 * informational  – different entities compared side by side; differences are expected
 */
export const ASSESSMENTS = ['consistent', 'inconsistent', 'partial', 'single_source', 'informational'] as const;
export type Assessment = (typeof ASSESSMENTS)[number];

export interface ComparisonCell {
  documentId: string;
  /** Extracted facts for this attribute in this document (values are verbatim, never AI-written). */
  facts: Array<{ factId: string; value: string }>;
}

export interface ComparisonRow {
  id: string;
  attribute: string;
  canonicalKey: string | null;
  assessment: Assessment;
  /** AI interpretation of the row. */
  note: string;
  cells: ComparisonCell[];
}

export interface ComparisonTable {
  columns: Array<{ documentId: string; documentName: string }>;
  rows: ComparisonRow[];
}

export const SEVERITIES = ['high', 'medium', 'low'] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface Discrepancy {
  id: string;
  title: string;
  description: string;
  severity: Severity;
  factIds: string[];
  documentIds: string[];
  origin: 'ai_interpretation';
}

export interface MissingInformationItem {
  id: string;
  item: string;
  description: string;
  missingFromDocumentIds: string[];
  /** Documents that do contain the information (evidence it was expected). */
  presentInDocumentIds: string[];
  factIds: string[];
  origin: 'ai_interpretation';
}

export interface Insight {
  id: string;
  statement: string;
  factIds: string[];
  documentIds: string[];
  origin: 'ai_interpretation';
}

export interface ConsolidatedSummary {
  text: string;
  factIds: string[];
  documentIds: string[];
  origin: 'ai_interpretation';
}

export interface AnalysisResult {
  summary: ConsolidatedSummary;
  comparison: ComparisonTable;
  discrepancies: Discrepancy[];
  missingInformation: MissingInformationItem[];
  insights: Insight[];
  facts: ExtractedFact[];
  documents: DocumentInsight[];
  /** Pipeline notices: dropped uncited findings, unverified quotes, failed documents, etc. */
  warnings: string[];
}

export type AnalysisStatus = 'running' | 'completed' | 'failed';
export type AnalysisStage = 'queued' | 'extracting' | 'synthesizing' | 'done';

export interface AnalysisDocumentRef {
  documentId: string;
  documentName: string;
}

export interface AnalysisListItem {
  id: string;
  instruction: string;
  status: AnalysisStatus;
  stage: AnalysisStage;
  provider: string;
  model: string | null;
  documents: AnalysisDocumentRef[];
  createdAt: string;
  completedAt: string | null;
  durationMs: number | null;
  error: string | null;
}

export interface AnalysisRecord extends AnalysisListItem {
  result: AnalysisResult | null;
}

export interface CreateAnalysisRequest {
  instruction: string;
  documentIds: string[];
}

/* ------------------------------------------------------------------ */
/* Errors & misc                                                       */
/* ------------------------------------------------------------------ */

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface HealthResponse {
  status: 'ok';
  provider: string;
  model: string | null;
  ocrEnabled: boolean;
  version: string;
}
