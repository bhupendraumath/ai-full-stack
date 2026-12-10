import type { ExtractedFact } from '../../../../shared/types';
import { useResultContext } from './ResultContext';

function label(fact: ExtractedFact): string {
  return `${fact.source.documentName}${fact.source.page !== null ? ` · p.${fact.source.page}` : ''}`;
}

/** One chip per cited fact: shows the document (and page) and opens the exact quote. */
export function SourceChips({ factIds, compact = false }: { factIds: readonly string[]; compact?: boolean }) {
  const { factsById, openSource } = useResultContext();
  const facts = factIds.map((id) => factsById.get(id)).filter((f): f is ExtractedFact => Boolean(f));
  if (facts.length === 0) return null;

  return (
    <div className="sources" aria-label="Sources">
      {!compact && <span className="sources-label">Sources:</span>}
      {facts.map((fact) => (
        <button
          key={fact.id}
          type="button"
          className={`source-chip${fact.source.verified ? '' : ' source-chip-unverified'}`}
          onClick={() => openSource(fact)}
          title={`${fact.key}: ${fact.value}\n“${fact.source.quote}”${fact.source.verified ? '' : '\n(quote not found verbatim in source)'}`}
        >
          <span className="source-id">{fact.id}</span>
          {label(fact)}
          {!fact.source.verified && <span aria-label="unverified"> ⚠</span>}
        </button>
      ))}
    </div>
  );
}

export function DocumentChips({ documentIds }: { documentIds: readonly string[] }) {
  const { documentName } = useResultContext();
  return (
    <span className="doc-chips">
      {documentIds.map((id) => (
        <span key={id} className="doc-chip">
          {documentName(id)}
        </span>
      ))}
    </span>
  );
}
