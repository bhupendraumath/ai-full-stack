import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AnalysisRecord, DocumentSummary, UploadResponse } from '../../shared/types.js';
import { createAppContainer, type AppContainer } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/utils/logger.js';

const SAMPLES = fileURLToPath(new URL('../../samples/', import.meta.url));
const sample = (path: string) => readFileSync(resolve(SAMPLES, path));

let container: AppContainer;

beforeAll(() => {
  container = createAppContainer(loadConfig({ ...process.env, NODE_ENV: 'test', DATABASE_PATH: ':memory:' }), {
    logger: createLogger('silent'),
  });
});

afterAll(async () => {
  await container.shutdown();
});

async function upload(files: Array<[string, string]>): Promise<request.Response> {
  let req = request(container.app).post('/api/documents');
  for (const [path, name] of files) req = req.attach('files', sample(path), name);
  return req;
}

async function runAnalysis(instruction: string, documentIds: string[]): Promise<AnalysisRecord> {
  const started = await request(container.app).post('/api/analyses').send({ instruction, documentIds });
  expect(started.status).toBe(202);
  const id = (started.body as { analysis: AnalysisRecord }).analysis.id;
  await container.analysisService.drain();
  const finished = await request(container.app).get(`/api/analyses/${id}`);
  expect(finished.status).toBe(200);
  return (finished.body as { analysis: AnalysisRecord }).analysis;
}

describe('document upload', () => {
  it('accepts valid files and reports invalid ones individually', async () => {
    const res = await upload([
      ['application-review/01_application_form.txt', '01_application_form.txt'],
      ['invalid/fake_scan.pdf', 'fake_scan.pdf'],
      ['invalid/empty.txt', 'empty.txt'],
      ['invalid/unsupported_spreadsheet.xlsx', 'unsupported_spreadsheet.xlsx'],
      ['invalid/binary_data.txt', 'binary_data.txt'],
      ['invalid/corrupted.pdf', 'corrupted.pdf'],
    ]);

    expect(res.status).toBe(201);
    const body = res.body as UploadResponse;
    const codes = Object.fromEntries(body.rejected.map((r) => [r.fileName, r.code]));
    expect(codes).toEqual({
      'fake_scan.pdf': 'CONTENT_MISMATCH',
      'empty.txt': 'EMPTY_FILE',
      'unsupported_spreadsheet.xlsx': 'UNSUPPORTED_TYPE',
      'binary_data.txt': 'INVALID_ENCODING',
    });

    const byName = Object.fromEntries(body.documents.map((d) => [d.originalName, d]));
    expect(byName['01_application_form.txt']).toMatchObject({ status: 'ready', format: 'text' });
    expect(byName['corrupted.pdf']).toMatchObject({ status: 'failed' });
    expect(byName['corrupted.pdf']?.error).toMatch(/PDF/);
  });

  it('returns 422 when every file is rejected and 400 when no file is sent', async () => {
    const allBad = await upload([['invalid/empty.txt', 'empty.txt']]);
    expect(allBad.status).toBe(422);

    const none = await request(container.app).post('/api/documents');
    expect(none.status).toBe(400);
    expect(none.body.error.code).toBe('BAD_REQUEST');
  });

  it('extracts PDFs page by page', async () => {
    const res = await upload([['application-review/03_trade_licence.pdf', '03_trade_licence.pdf']]);
    const doc = (res.body as UploadResponse).documents[0] as DocumentSummary;
    expect(doc).toMatchObject({ status: 'ready', format: 'pdf', pageCount: 2 });

    const detail = await request(container.app).get(`/api/documents/${doc.id}`);
    const pages = new Set((detail.body.document.chunks as Array<{ page: number }>).map((c) => c.page));
    expect([...pages].sort()).toEqual([1, 2]);
  });
});

describe('multi-document analysis', () => {
  it('finds cross-document discrepancies, each traceable to its source documents', async () => {
    const res = await upload([
      ['application-review/01_application_form.txt', 'application_form.txt'],
      ['application-review/02_company_registration.pdf', 'company_registration.pdf'],
      ['application-review/03_trade_licence.pdf', 'trade_licence.pdf'],
      ['application-review/04_financial_summary.csv', 'financial_summary.csv'],
    ]);
    const docs = (res.body as UploadResponse).documents;
    expect(docs.every((d) => d.status === 'ready')).toBe(true);

    const analysis = await runAnalysis(
      'Identify inconsistencies between the application form and supporting documents.',
      docs.map((d) => d.id),
    );
    expect(analysis.status).toBe('completed');
    const result = analysis.result;
    if (!result) throw new Error('expected a result');

    const titles = result.discrepancies.map((d) => d.title).join(' | ');
    expect(titles).toMatch(/Licence number/);
    expect(titles).toMatch(/Revenue/);
    expect(titles).toMatch(/Address/);
    expect(titles).toMatch(/Person name/);
    expect(titles).toMatch(/expired/i);

    // Provenance: every finding cites existing facts whose quotes were verified in the source text.
    const factsById = new Map(result.facts.map((f) => [f.id, f]));
    const docIds = new Set(docs.map((d) => d.id));
    for (const discrepancy of result.discrepancies) {
      expect(discrepancy.factIds.length).toBeGreaterThan(0);
      for (const factId of discrepancy.factIds) {
        const fact = factsById.get(factId);
        expect(fact).toBeDefined();
        expect(fact?.source.verified).toBe(true);
        expect(docIds.has(fact?.documentId ?? '')).toBe(true);
      }
      expect(discrepancy.documentIds).toEqual([...new Set(discrepancy.factIds.map((id) => factsById.get(id)?.documentId))].sort(
        (a, b) => docs.findIndex((d) => d.id === a) - docs.findIndex((d) => d.id === b),
      ));
    }

    const licenceRow = result.comparison.rows.find((r) => r.canonicalKey === 'licence_number');
    expect(licenceRow?.assessment).toBe('inconsistent');
    const licenceValues = licenceRow?.cells.flatMap((c) => c.facts.map((f) => f.value));
    expect(licenceValues).toEqual(expect.arrayContaining(['TL-2024-55871', 'TL-2024-55817']));

    // Facts from the PDF cite the correct page.
    const conditionFact = result.facts.find((f) => f.category === 'obligation' && f.source.documentName === 'trade_licence.pdf');
    expect(conditionFact?.source.page).toBe(2);
  });

  it('compares different companies without reporting their differences as discrepancies', async () => {
    const res = await upload([
      ['company-comparison/aurora_botanics_annual_summary.md', 'aurora.md'],
      ['company-comparison/bluefin_marine_financials.csv', 'bluefin.csv'],
    ]);
    const ids = (res.body as UploadResponse).documents.map((d) => d.id);
    const analysis = await runAnalysis('Compare the financial position of the companies represented in the documents.', ids);
    const result = analysis.result;
    if (!result) throw new Error('expected a result');

    expect(result.discrepancies).toHaveLength(0);
    const revenueRow = result.comparison.rows.find((r) => r.canonicalKey === 'revenue');
    expect(revenueRow?.assessment).toBe('informational');
    expect(result.insights.map((i) => i.statement).join(' ')).toMatch(/net profit margin/);
  });

  it('validates analysis input', async () => {
    const bad = await request(container.app).post('/api/analyses').send({ instruction: 'hi', documentIds: [] });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');

    const unknown = await request(container.app)
      .post('/api/analyses')
      .send({ instruction: 'Compare everything please', documentIds: ['3f1c5c1e-8a8a-4c2e-9b1a-1f6f4f0c2b7d'] });
    expect(unknown.status).toBe(422);
    expect(unknown.body.error.code).toBe('DOCUMENTS_NOT_ANALYSABLE');
  });
});
