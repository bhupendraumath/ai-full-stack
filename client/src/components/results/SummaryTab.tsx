import type { AnalysisResult } from '../../../../shared/types';
import { summaryToMarkdown } from '../../utils/exportMarkdown';
import { CopyButton, EmptyState, OriginBadge } from '../common';
import { SourceChips } from './SourceChips';

export function SummaryTab({ result }: { result: AnalysisResult }) {
  return (
    <section className="tab-section">
      <header className="section-head">
        <h3>Consolidated summary</h3>
        <OriginBadge origin="ai_interpretation" />
        <span className="spacer" />
        <CopyButton getText={() => summaryToMarkdown(result)} />
      </header>
      <p className="summary-text">{result.summary.text}</p>
      <SourceChips factIds={result.summary.factIds} />

      <h3 className="subhead">Insights</h3>
      {result.insights.length === 0 ? (
        <EmptyState>No additional insights.</EmptyState>
      ) : (
        <ul className="finding-list">
          {result.insights.map((insight) => (
            <li key={insight.id} className="finding">
              <p>{insight.statement}</p>
              <SourceChips factIds={insight.factIds} />
            </li>
          ))}
        </ul>
      )}

      <h3 className="subhead">Per-document analysis</h3>
      <div className="doc-insights">
        {result.documents.map((doc) => (
          <article key={doc.documentId} className={`doc-insight${doc.error ? ' doc-insight-failed' : ''}`}>
            <h4>{doc.documentName}</h4>
            <p className="muted">
              {doc.documentType} · {doc.factCount} fact{doc.factCount === 1 ? '' : 's'} extracted
            </p>
            {doc.error ? <p className="error-text">{doc.error}</p> : <p>{doc.summary}</p>}
          </article>
        ))}
      </div>
    </section>
  );
}
