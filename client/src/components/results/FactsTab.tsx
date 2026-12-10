import { useMemo, useState } from 'react';
import { FACT_CATEGORIES, type AnalysisResult, type FactCategory } from '../../../../shared/types';
import { factsToMarkdown } from '../../utils/exportMarkdown';
import { CATEGORY_LABELS } from '../../utils/format';
import { CopyButton, EmptyState, OriginBadge } from '../common';
import { useResultContext } from './ResultContext';

export function FactsTab({ result }: { result: AnalysisResult }) {
  const { openSource } = useResultContext();
  const [category, setCategory] = useState<FactCategory | 'all'>('all');
  const [documentId, setDocumentId] = useState<string>('all');
  const [query, setQuery] = useState('');

  const facts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return result.facts.filter(
      (f) =>
        (category === 'all' || f.category === category) &&
        (documentId === 'all' || f.documentId === documentId) &&
        (!q || `${f.key} ${f.value}`.toLowerCase().includes(q)),
    );
  }, [result.facts, category, documentId, query]);

  const unverified = result.facts.filter((f) => !f.source.verified).length;

  return (
    <section className="tab-section">
      <header className="section-head">
        <h3>Key-value extraction</h3>
        <OriginBadge origin="extracted" />
        <span className="spacer" />
        <CopyButton getText={() => factsToMarkdown(result)} />
      </header>
      <p className="muted">
        {result.facts.length} facts, each quoted verbatim from its source{unverified > 0 ? ` (${unverified} flagged ⚠ as unverified)` : ''}. Click a row to
        open the source.
      </p>
      <div className="filters">
        <input type="search" placeholder="Search key or value…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search facts" />
        <select value={category} onChange={(e) => setCategory(e.target.value as FactCategory | 'all')} aria-label="Filter by category">
          <option value="all">All categories</option>
          {FACT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
        <select value={documentId} onChange={(e) => setDocumentId(e.target.value)} aria-label="Filter by document">
          <option value="all">All documents</option>
          {result.documents.map((d) => (
            <option key={d.documentId} value={d.documentId}>
              {d.documentName}
            </option>
          ))}
        </select>
      </div>

      {facts.length === 0 ? (
        <EmptyState>No facts match the filters.</EmptyState>
      ) : (
        <div className="table-scroll">
          <table className="facts-table">
            <thead>
              <tr>
                <th scope="col">Id</th>
                <th scope="col">Document</th>
                <th scope="col">Category</th>
                <th scope="col">Key</th>
                <th scope="col">Value</th>
                <th scope="col">Source quote</th>
              </tr>
            </thead>
            <tbody>
              {facts.map((f) => (
                <tr
                  key={f.id}
                  className="clickable"
                  tabIndex={0}
                  onClick={() => openSource(f)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openSource(f);
                    }
                  }}
                >
                  <td className="mono">{f.id}</td>
                  <td>
                    {f.source.documentName}
                    {f.source.page !== null && <span className="muted"> · p.{f.source.page}</span>}
                  </td>
                  <td>
                    <span className={`cat cat-${f.category}`}>{CATEGORY_LABELS[f.category]}</span>
                  </td>
                  <td>{f.key}</td>
                  <td className="value">{f.value}</td>
                  <td className="quote">
                    “{f.source.quote}”{!f.source.verified && <span className="warn-icon" title="Quote not found verbatim in source"> ⚠</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
