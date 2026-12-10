import { describe, expect, it } from 'vitest';
import type { ExtractedFact } from '../../shared/types.js';
import { QuoteLocator, resolveSynthesis } from '../src/analysis/provenance.js';
import type { StoredChunk } from '../src/db/documentRepository.js';

const chunk = (id: string, text: string): StoredChunk => ({
  id,
  documentId: 'doc-a',
  index: Number(id.slice(1)) - 1,
  page: 1,
  startOffset: 0,
  endOffset: text.length,
  text,
});

const fact = (id: string, documentId: string, value: string): ExtractedFact => ({
  id,
  documentId,
  key: 'Revenue',
  canonicalKey: 'revenue',
  value,
  normalizedValue: value,
  category: 'financial',
  origin: 'extracted',
  source: { documentId, documentName: documentId, chunkId: null, page: null, quote: value, verified: true },
});

describe('QuoteLocator', () => {
  const chunks = [chunk('c1', 'Company name: Mercer Logistics Ltd'), chunk('c2', 'Annual   revenue:\n£1,250,000')];
  const locator = new QuoteLocator(chunks);

  it('verifies a quote in the cited chunk, tolerant to whitespace and case', () => {
    expect(locator.locate('annual revenue: £1,250,000', chunks[1])).toEqual({ chunk: chunks[1], verified: true });
  });

  it('relocates a quote when the wrong chunk was cited', () => {
    expect(locator.locate('Mercer Logistics Ltd', chunks[1])).toEqual({ chunk: chunks[0], verified: true });
  });

  it('flags quotes that do not exist in the document', () => {
    expect(locator.locate('Revenue: £9,999,999', chunks[1])).toEqual({ chunk: chunks[1], verified: false });
  });
});

describe('resolveSynthesis (provenance gate)', () => {
  const facts = new Map([
    ['F1', fact('F1', 'doc-a', '£1,250,000')],
    ['F2', fact('F2', 'doc-b', 'GBP 1,185,000')],
  ]);
  const documents = [
    { ref: 'D1', id: 'doc-a', name: 'Application' },
    { ref: 'D2', id: 'doc-b', name: 'Accounts' },
  ];

  it('drops findings with fabricated citations and derives documents from facts', () => {
    const resolved = resolveSynthesis(
      {
        summary: { text: 'Revenue conflicts.', factRefs: ['F1', 'F2', 'F99'] },
        comparisonRows: [
          { attribute: 'Revenue', factRefs: ['F1', 'F2'], assessment: 'inconsistent', note: 'Mismatch' },
          { attribute: 'Ghost', factRefs: ['F42'], assessment: 'consistent', note: 'Invented' },
        ],
        discrepancies: [
          { title: 'Revenue mismatch', description: 'x', severity: 'high', factRefs: ['f1', 'F2'] },
          { title: 'Invented issue', description: 'y', severity: 'high', factRefs: ['F77'] },
        ],
        missingInformation: [
          { item: 'Director', description: 'z', missingFromDocumentRefs: ['D2', 'D9'], presentInDocumentRefs: ['D1'], factRefs: [] },
          { item: 'Nowhere', description: 'z', missingFromDocumentRefs: ['D9'], presentInDocumentRefs: [], factRefs: [] },
        ],
        insights: [{ statement: 'Unsupported claim', factRefs: [] }],
      },
      { facts, documents },
    );

    expect(resolved.comparison.rows).toHaveLength(1);
    expect(resolved.comparison.rows[0]?.cells).toEqual([
      { documentId: 'doc-a', facts: [{ factId: 'F1', value: '£1,250,000' }] },
      { documentId: 'doc-b', facts: [{ factId: 'F2', value: 'GBP 1,185,000' }] },
    ]);
    expect(resolved.discrepancies).toHaveLength(1);
    expect(resolved.discrepancies[0]).toMatchObject({ factIds: ['F1', 'F2'], documentIds: ['doc-a', 'doc-b'] });
    expect(resolved.missingInformation).toEqual([
      expect.objectContaining({ item: 'Director', missingFromDocumentIds: ['doc-b'], presentInDocumentIds: ['doc-a'] }),
    ]);
    expect(resolved.insights).toHaveLength(0);
    expect(resolved.summary.factIds).toEqual(['F1', 'F2']);
    expect(resolved.warnings.join(' ')).toMatch(/discarded/);
  });

  it('downgrades a single-document row to single_source', () => {
    const resolved = resolveSynthesis(
      {
        summary: { text: '', factRefs: [] },
        comparisonRows: [{ attribute: 'Revenue', factRefs: ['F1'], assessment: 'consistent', note: '' }],
        discrepancies: [],
        missingInformation: [],
        insights: [],
      },
      { facts, documents },
    );
    expect(resolved.comparison.rows[0]?.assessment).toBe('single_source');
  });
});
