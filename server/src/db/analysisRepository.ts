import { randomUUID } from 'node:crypto';
import type {
  AnalysisDocumentRef,
  AnalysisListItem,
  AnalysisRecord,
  AnalysisResult,
  AnalysisStage,
  AnalysisStatus,
  ExtractedFact,
} from '../../../shared/types.js';
import type { Db } from './connection.js';

interface AnalysisRow {
  id: string;
  instruction: string;
  status: AnalysisStatus;
  stage: AnalysisStage;
  provider: string;
  model: string | null;
  error: string | null;
  result_json: string | null;
  created_at: string;
  completed_at: string | null;
  duration_ms: number | null;
}

interface AnalysisDocumentRow {
  analysis_id: string;
  document_id: string;
  document_name: string;
}

export interface NewAnalysis {
  id: string;
  instruction: string;
  provider: string;
  model: string | null;
  createdAt: string;
  documents: AnalysisDocumentRef[];
}

export class AnalysisRepository {
  private readonly insertStmt;
  private readonly insertDocStmt;
  private readonly getStmt;
  private readonly listStmt;
  private readonly docsStmt;
  private readonly docsForManyStmt;
  private readonly stageStmt;
  private readonly completeStmt;
  private readonly failStmt;
  private readonly insertFactStmt;
  private readonly interruptStmt;

  constructor(private readonly db: Db) {
    this.insertStmt = db.prepare(`
      INSERT INTO analyses (id, instruction, status, stage, provider, model, created_at)
      VALUES (@id, @instruction, 'running', 'queued', @provider, @model, @createdAt)`);
    this.insertDocStmt = db.prepare(`
      INSERT INTO analysis_documents (analysis_id, document_id, document_name, position)
      VALUES (?, ?, ?, ?)`);
    this.getStmt = db.prepare<[string], AnalysisRow>('SELECT * FROM analyses WHERE id = ?');
    this.listStmt = db.prepare<[number], AnalysisRow>(
      'SELECT id, instruction, status, stage, provider, model, error, NULL AS result_json, created_at, completed_at, duration_ms FROM analyses ORDER BY created_at DESC, rowid DESC LIMIT ?',
    );
    this.docsStmt = db.prepare<[string], AnalysisDocumentRow>(
      'SELECT analysis_id, document_id, document_name FROM analysis_documents WHERE analysis_id = ? ORDER BY position',
    );
    this.docsForManyStmt = db.prepare<[string], AnalysisDocumentRow>(
      'SELECT analysis_id, document_id, document_name FROM analysis_documents WHERE analysis_id IN (SELECT value FROM json_each(?)) ORDER BY position',
    );
    this.stageStmt = db.prepare<[AnalysisStage, string]>("UPDATE analyses SET stage = ? WHERE id = ? AND status = 'running'");
    this.completeStmt = db.prepare(`
      UPDATE analyses SET status = 'completed', stage = 'done', result_json = @resultJson,
        completed_at = @completedAt, duration_ms = @durationMs, model = COALESCE(@model, model)
      WHERE id = @id`);
    this.failStmt = db.prepare(`
      UPDATE analyses SET status = 'failed', stage = 'done', error = @error,
        completed_at = @completedAt, duration_ms = @durationMs
      WHERE id = @id`);
    this.insertFactStmt = db.prepare(`
      INSERT INTO extracted_facts (id, analysis_id, fact_ref, document_id, chunk_id, page, fact_key,
        canonical_key, value, normalized_value, category, quote, verified)
      VALUES (@id, @analysisId, @factRef, @documentId, @chunkId, @page, @key,
        @canonicalKey, @value, @normalizedValue, @category, @quote, @verified)`);
    this.interruptStmt = db.prepare(`
      UPDATE analyses SET status = 'failed', stage = 'done',
        error = 'Interrupted: the server restarted before the analysis finished.', completed_at = ?
      WHERE status = 'running'`);
  }

  create(analysis: NewAnalysis): void {
    const tx = this.db.transaction((a: NewAnalysis) => {
      this.insertStmt.run({ id: a.id, instruction: a.instruction, provider: a.provider, model: a.model, createdAt: a.createdAt });
      a.documents.forEach((doc, position) => this.insertDocStmt.run(a.id, doc.documentId, doc.documentName, position));
    });
    tx(analysis);
  }

  setStage(id: string, stage: AnalysisStage): void {
    this.stageStmt.run(stage, id);
  }

  complete(id: string, result: AnalysisResult, durationMs: number, model: string | null): void {
    const tx = this.db.transaction(() => {
      for (const fact of result.facts) this.insertFact(id, fact);
      this.completeStmt.run({
        id,
        resultJson: JSON.stringify(result),
        completedAt: new Date().toISOString(),
        durationMs,
        model,
      });
    });
    tx();
  }

  fail(id: string, error: string, durationMs: number): void {
    this.failStmt.run({ id, error, completedAt: new Date().toISOString(), durationMs });
  }

  /** Marks analyses left "running" by a previous process as failed. */
  markInterrupted(): number {
    return this.interruptStmt.run(new Date().toISOString()).changes;
  }

  findById(id: string): AnalysisRecord | null {
    const row = this.getStmt.get(id);
    if (!row) return null;
    const documents = this.docsStmt.all(id).map((d) => ({ documentId: d.document_id, documentName: d.document_name }));
    return {
      ...this.toListItem(row, documents),
      result: row.result_json ? (JSON.parse(row.result_json) as AnalysisResult) : null,
    };
  }

  list(limit = 50): AnalysisListItem[] {
    const rows = this.listStmt.all(limit);
    if (rows.length === 0) return [];
    const byAnalysis = new Map<string, AnalysisDocumentRef[]>();
    for (const d of this.docsForManyStmt.all(JSON.stringify(rows.map((r) => r.id)))) {
      const list = byAnalysis.get(d.analysis_id) ?? [];
      list.push({ documentId: d.document_id, documentName: d.document_name });
      byAnalysis.set(d.analysis_id, list);
    }
    return rows.map((row) => this.toListItem(row, byAnalysis.get(row.id) ?? []));
  }

  private insertFact(analysisId: string, fact: ExtractedFact): void {
    this.insertFactStmt.run({
      id: randomUUID(),
      analysisId,
      factRef: fact.id,
      documentId: fact.documentId,
      chunkId: fact.source.chunkId,
      page: fact.source.page,
      key: fact.key,
      canonicalKey: fact.canonicalKey,
      value: fact.value,
      normalizedValue: fact.normalizedValue,
      category: fact.category,
      quote: fact.source.quote,
      verified: fact.source.verified ? 1 : 0,
    });
  }

  private toListItem(row: AnalysisRow, documents: AnalysisDocumentRef[]): AnalysisListItem {
    return {
      id: row.id,
      instruction: row.instruction,
      status: row.status,
      stage: row.stage,
      provider: row.provider,
      model: row.model,
      documents,
      createdAt: row.created_at,
      completedAt: row.completed_at,
      durationMs: row.duration_ms,
      error: row.error,
    };
  }
}
