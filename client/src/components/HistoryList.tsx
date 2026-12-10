import type { AnalysisListItem } from '../../../shared/types';
import { formatDateTime } from '../utils/format';
import { EmptyState } from './common';

interface Props {
  analyses: AnalysisListItem[];
  activeId: string | null;
  onOpen: (id: string) => void;
}

export function HistoryList({ analyses, activeId, onOpen }: Props) {
  return (
    <div className="panel">
      <h2 className="panel-title">History</h2>
      {analyses.length === 0 ? (
        <EmptyState>Past analyses will appear here.</EmptyState>
      ) : (
        <ul className="history">
          {analyses.slice(0, 15).map((a) => (
            <li key={a.id}>
              <button type="button" className={`history-item${a.id === activeId ? ' history-active' : ''}`} onClick={() => onOpen(a.id)}>
                <span className={`dot dot-${a.status}`} aria-label={a.status} />
                <span className="history-text">
                  <span className="history-instruction">{a.instruction}</span>
                  <span className="muted">
                    {a.documents.length} doc{a.documents.length === 1 ? '' : 's'} · {formatDateTime(a.createdAt)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
