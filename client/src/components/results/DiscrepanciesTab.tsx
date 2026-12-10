import type { AnalysisResult } from '../../../../shared/types';
import { discrepanciesToMarkdown } from '../../utils/exportMarkdown';
import { SEVERITY_LABELS } from '../../utils/format';
import { CopyButton, EmptyState, OriginBadge } from '../common';
import { DocumentChips, SourceChips } from './SourceChips';

export function DiscrepanciesTab({ result }: { result: AnalysisResult }) {
  return (
    <section className="tab-section">
      <header className="section-head">
        <h3>Discrepancies</h3>
        <OriginBadge origin="ai_interpretation" />
        <span className="spacer" />
        <CopyButton getText={() => discrepanciesToMarkdown(result)} />
      </header>
      {result.discrepancies.length === 0 ? (
        <EmptyState>No discrepancies were found between the documents.</EmptyState>
      ) : (
        <ul className="finding-list">
          {result.discrepancies.map((d) => (
            <li key={d.id} className={`finding finding-${d.severity}`}>
              <div className="finding-head">
                <span className={`severity severity-${d.severity}`}>{SEVERITY_LABELS[d.severity]}</span>
                <strong>{d.title}</strong>
              </div>
              <p>{d.description}</p>
              <div className="finding-meta">
                Documents: <DocumentChips documentIds={d.documentIds} />
              </div>
              <SourceChips factIds={d.factIds} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
