import type { DocumentSummary } from '../../../shared/types';
import { formatBytes } from '../utils/format';
import { EmptyState } from './common';

interface Props {
  documents: DocumentSummary[];
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onSelectAll: (select: boolean) => void;
  onDelete: (doc: DocumentSummary) => void;
  onView: (doc: DocumentSummary) => void;
}

export function DocumentList({ documents, selected, onToggle, onSelectAll, onDelete, onView }: Props) {
  const ready = documents.filter((d) => d.status === 'ready');
  const allSelected = ready.length > 0 && ready.every((d) => selected.has(d.id));

  return (
    <div className="panel">
      <div className="panel-title-row">
        <h2 className="panel-title">2. Select documents</h2>
        {ready.length > 0 && (
          <label className="select-all">
            <input type="checkbox" checked={allSelected} onChange={(e) => onSelectAll(e.target.checked)} /> All
          </label>
        )}
      </div>
      {documents.length === 0 ? (
        <EmptyState>No documents yet. Try the synthetic files in /samples.</EmptyState>
      ) : (
        <ul className="doc-list">
          {documents.map((doc) => {
            const disabled = doc.status !== 'ready';
            return (
              <li key={doc.id} className={`doc-item${disabled ? ' doc-item-failed' : ''}`}>
                <label className="doc-main">
                  <input type="checkbox" checked={selected.has(doc.id)} disabled={disabled} onChange={() => onToggle(doc.id)} />
                  <span className="doc-text">
                    <span className="doc-name" title={doc.originalName}>
                      {doc.originalName}
                    </span>
                    <span className="doc-meta">
                      <span className={`fmt fmt-${doc.format}`}>{doc.format.toUpperCase()}</span>
                      {formatBytes(doc.sizeBytes)}
                      {doc.status === 'ready' && ` · ${doc.charCount.toLocaleString()} chars`}
                      {doc.pageCount !== null && ` · ${doc.pageCount}p`}
                    </span>
                    {doc.error && <span className="error-text">{doc.error}</span>}
                    {doc.warnings.map((w) => (
                      <span key={w} className="warn-text">
                        ⚠ {w}
                      </span>
                    ))}
                  </span>
                </label>
                <span className="doc-actions">
                  {!disabled && (
                    <button type="button" className="icon-btn" onClick={() => onView(doc)} aria-label={`View ${doc.originalName}`} title="View extracted text">
                      👁
                    </button>
                  )}
                  <button type="button" className="icon-btn" onClick={() => onDelete(doc)} aria-label={`Delete ${doc.originalName}`} title="Delete">
                    🗑
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
