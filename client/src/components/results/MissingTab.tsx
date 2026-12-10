import type { AnalysisResult } from '../../../../shared/types';
import { missingToMarkdown } from '../../utils/exportMarkdown';
import { CopyButton, EmptyState, OriginBadge } from '../common';
import { DocumentChips, SourceChips } from './SourceChips';

export function MissingTab({ result }: { result: AnalysisResult }) {
  return (
    <section className="tab-section">
      <header className="section-head">
        <h3>Missing-information report</h3>
        <OriginBadge origin="ai_interpretation" />
        <span className="spacer" />
        <CopyButton getText={() => missingToMarkdown(result)} />
      </header>
      {result.missingInformation.length === 0 ? (
        <EmptyState>Nothing was identified as missing.</EmptyState>
      ) : (
        <ul className="finding-list">
          {result.missingInformation.map((m) => (
            <li key={m.id} className="finding">
              <div className="finding-head">
                <strong>{m.item}</strong>
              </div>
              <p>{m.description}</p>
              <div className="finding-meta">
                Missing from: <DocumentChips documentIds={m.missingFromDocumentIds} />
              </div>
              {m.presentInDocumentIds.length > 0 && (
                <div className="finding-meta">
                  Present in: <DocumentChips documentIds={m.presentInDocumentIds} />
                </div>
              )}
              <SourceChips factIds={m.factIds} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
