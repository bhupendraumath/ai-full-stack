import { useMemo, useState } from 'react';
import type { AnalysisResult, Assessment } from '../../../../shared/types';
import { comparisonToMarkdown } from '../../utils/exportMarkdown';
import { ASSESSMENT_LABELS } from '../../utils/format';
import { CopyButton, EmptyState, OriginBadge } from '../common';
import { useResultContext } from './ResultContext';

type Filter = 'all' | 'issues';

export function ComparisonTab({ result }: { result: AnalysisResult }) {
  const { factsById, openSource } = useResultContext();
  const [filter, setFilter] = useState<Filter>('all');
  const { columns } = result.comparison;

  const rows = useMemo(
    () =>
      filter === 'all'
        ? result.comparison.rows
        : result.comparison.rows.filter((r) => r.assessment === 'inconsistent' || r.assessment === 'partial'),
    [filter, result.comparison.rows],
  );

  return (
    <section className="tab-section">
      <header className="section-head">
        <h3>Structured comparison</h3>
        <span className="legend">
          Cells: <OriginBadge origin="extracted" /> · Assessment: <OriginBadge origin="ai_interpretation" />
        </span>
        <span className="spacer" />
        <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} aria-label="Filter rows" className="select-sm">
          <option value="all">All attributes</option>
          <option value="issues">Only conflicts</option>
        </select>
        <CopyButton getText={() => comparisonToMarkdown(result)} label="Copy table" />
      </header>

      {rows.length === 0 ? (
        <EmptyState>{filter === 'all' ? 'No comparable attributes were found.' : 'No conflicting attributes.'}</EmptyState>
      ) : (
        <div className="table-scroll">
          <table className="comparison-table">
            <thead>
              <tr>
                <th scope="col">Attribute</th>
                {columns.map((c) => (
                  <th scope="col" key={c.documentId}>
                    {c.documentName}
                  </th>
                ))}
                <th scope="col">Assessment</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className={`row-${row.assessment}`}>
                  <th scope="row">{row.attribute}</th>
                  {row.cells.map((cell) => (
                    <td key={cell.documentId}>
                      {cell.facts.length === 0 ? (
                        <span className="muted">—</span>
                      ) : (
                        cell.facts.map((f) => {
                          const fact = factsById.get(f.factId);
                          return (
                            <button
                              key={f.factId}
                              type="button"
                              className={`cell-value${fact && !fact.source.verified ? ' cell-unverified' : ''}`}
                              onClick={() => fact && openSource(fact)}
                              title={fact ? `“${fact.source.quote}”${fact.source.page !== null ? ` (page ${fact.source.page})` : ''}` : undefined}
                            >
                              {f.value}
                              <span className="source-id">{f.factId}</span>
                            </button>
                          );
                        })
                      )}
                    </td>
                  ))}
                  <td>
                    <AssessmentPill assessment={row.assessment} />
                    {row.note && <div className="note">{row.note}</div>}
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

export function AssessmentPill({ assessment }: { assessment: Assessment }) {
  return <span className={`pill pill-${assessment}`}>{ASSESSMENT_LABELS[assessment]}</span>;
}
