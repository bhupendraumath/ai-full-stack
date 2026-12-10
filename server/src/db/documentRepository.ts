import type { DocumentChunkView, DocumentDetail, DocumentFormat, DocumentStatus, DocumentSummary } from '../../../shared/types.js';
import type { Db } from './connection.js';

interface DocumentRow {
  id: string;
  original_name: string;
  format: DocumentFormat;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  status: DocumentStatus;
  error: string | null;
  warnings_json: string;
  char_count: number;
  page_count: number | null;
  chunk_count: number;
  truncated: 0 | 1;
  created_at: string;
}

interface ChunkRow {
  id: string;
  document_id: string;
  chunk_index: number;
  page: number | null;
  start_offset: number;
  end_offset: number;
  text: string;
}

export interface NewChunk {
  id: string;
  index: number;
  page: number | null;
  startOffset: number;
  endOffset: number;
  text: string;
}

export interface NewDocument {
  id: string;
  originalName: string;
  format: DocumentFormat;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  status: DocumentStatus;
  error: string | null;
  warnings: string[];
  charCount: number;
  pageCount: number | null;
  truncated: boolean;
  createdAt: string;
  chunks: NewChunk[];
}

/** Chunk with the owning document id, as consumed by the analysis pipeline. */
export interface StoredChunk extends DocumentChunkView {
  documentId: string;
}

function parseWarnings(json: string): string[] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function toSummary(row: DocumentRow): DocumentSummary {
  return {
    id: row.id,
    originalName: row.original_name,
    format: row.format,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    status: row.status,
    error: row.error,
    warnings: parseWarnings(row.warnings_json),
    charCount: row.char_count,
    pageCount: row.page_count,
    chunkCount: row.chunk_count,
    truncated: row.truncated === 1,
    createdAt: row.created_at,
  };
}

function toChunk(row: ChunkRow): StoredChunk {
  return {
    id: row.id,
    documentId: row.document_id,
    index: row.chunk_index,
    page: row.page,
    startOffset: row.start_offset,
    endOffset: row.end_offset,
    text: row.text,
  };
}

export class DocumentRepository {
  private readonly insertDocumentStmt;
  private readonly insertChunkStmt;
  private readonly getByIdStmt;
  private readonly listStmt;
  private readonly chunksStmt;
  private readonly deleteStmt;
  private readonly findReadyByHashStmt;

  constructor(private readonly db: Db) {
    this.insertDocumentStmt = db.prepare(`
      INSERT INTO documents (id, original_name, format, mime_type, size_bytes, sha256, status, error,
        warnings_json, char_count, page_count, chunk_count, truncated, created_at)
      VALUES (@id, @originalName, @format, @mimeType, @sizeBytes, @sha256, @status, @error,
        @warningsJson, @charCount, @pageCount, @chunkCount, @truncated, @createdAt)`);
    this.insertChunkStmt = db.prepare(`
      INSERT INTO document_chunks (id, document_id, chunk_index, page, start_offset, end_offset, text)
      VALUES (@id, @documentId, @index, @page, @startOffset, @endOffset, @text)`);
    this.getByIdStmt = db.prepare<[string], DocumentRow>('SELECT * FROM documents WHERE id = ?');
    this.listStmt = db.prepare<[number], DocumentRow>('SELECT * FROM documents ORDER BY created_at DESC, rowid DESC LIMIT ?');
    this.chunksStmt = db.prepare<[string], ChunkRow>('SELECT * FROM document_chunks WHERE document_id = ? ORDER BY chunk_index');
    this.deleteStmt = db.prepare<[string]>('DELETE FROM documents WHERE id = ?');
    this.findReadyByHashStmt = db.prepare<[string, string], DocumentRow>(
      "SELECT * FROM documents WHERE sha256 = ? AND status = 'ready' AND id <> ? ORDER BY created_at LIMIT 1",
    );
  }

  /** Inserts a document and all its chunks atomically. */
  create(doc: NewDocument): DocumentSummary {
    const tx = this.db.transaction((d: NewDocument) => {
      this.insertDocumentStmt.run({
        id: d.id,
        originalName: d.originalName,
        format: d.format,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        sha256: d.sha256,
        status: d.status,
        error: d.error,
        warningsJson: JSON.stringify(d.warnings),
        charCount: d.charCount,
        pageCount: d.pageCount,
        chunkCount: d.chunks.length,
        truncated: d.truncated ? 1 : 0,
        createdAt: d.createdAt,
      });
      for (const chunk of d.chunks) {
        this.insertChunkStmt.run({ ...chunk, documentId: d.id });
      }
    });
    tx(doc);
    const created = this.findById(doc.id);
    if (!created) throw new Error(`Document ${doc.id} was not persisted`);
    return created;
  }

  findById(id: string): DocumentSummary | null {
    const row = this.getByIdStmt.get(id);
    return row ? toSummary(row) : null;
  }

  findDetail(id: string): DocumentDetail | null {
    const summary = this.findById(id);
    if (!summary) return null;
    const chunks = this.getChunks(id).map(({ documentId: _documentId, ...chunk }) => chunk);
    return { ...summary, chunks };
  }

  findDuplicate(sha256: string, excludeId: string): DocumentSummary | null {
    const row = this.findReadyByHashStmt.get(sha256, excludeId);
    return row ? toSummary(row) : null;
  }

  list(limit = 200): DocumentSummary[] {
    return this.listStmt.all(limit).map(toSummary);
  }

  getChunks(documentId: string): StoredChunk[] {
    return this.chunksStmt.all(documentId).map(toChunk);
  }

  delete(id: string): boolean {
    return this.deleteStmt.run(id).changes > 0;
  }
}
