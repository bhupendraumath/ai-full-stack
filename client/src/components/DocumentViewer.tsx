import { useEffect, useRef, useState } from 'react';
import type { DocumentDetail } from '../../../shared/types';
import { api, ApiError, describeError } from '../api/client';
import { Alert, Spinner } from './common';

export interface ViewerTarget {
  documentId: string;
  documentName: string;
  chunkId: string | null;
  quote: string | null;
}

/** Splits `text` around the first loose (case/whitespace-insensitive) match of `quote`. */
function highlight(text: string, quote: string | null): React.ReactNode {
  if (!quote) return text;
  const words = quote.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (words.length === 0 || !words[0]) return text;
  const match = new RegExp(words.join('\\s+'), 'i').exec(text);
  if (!match) return text;
  return (
    <>
      {text.slice(0, match.index)}
      <mark data-highlight="true">{match[0]}</mark>
      {text.slice(match.index + match[0].length)}
    </>
  );
}

/** Modal showing a document's extracted text, chunk by chunk, with the cited quote highlighted. */
export function DocumentViewer({ target, onClose }: { target: ViewerTarget; onClose: () => void }) {
  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setDoc(null);
    setError(null);
    api
      .getDocument(target.documentId, controller.signal)
      .then(setDoc)
      .catch((e: unknown) => {
        if (!(e instanceof DOMException && e.name === 'AbortError')) {
          setError(e instanceof ApiError && e.status === 404 ? 'This document has been deleted; only the analysis snapshot remains.' : describeError(e));
        }
      });
    return () => controller.abort();
  }, [target.documentId]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!doc) return;
    const el = bodyRef.current?.querySelector('[data-highlight="true"]') ?? bodyRef.current?.querySelector('.chunk-target');
    el?.scrollIntoView({ block: 'center' });
  }, [doc]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="viewer-title">
        <header className="modal-head">
          <div>
            <h2 id="viewer-title">{target.documentName}</h2>
            {doc && (
              <p className="muted">
                {doc.format.toUpperCase()} · {doc.charCount.toLocaleString()} characters · {doc.chunkCount} chunks
                {doc.pageCount !== null && ` · ${doc.pageCount} page(s)`}
              </p>
            )}
          </div>
          <button ref={closeRef} type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </header>
        {target.quote && (
          <div className="viewer-quote">
            Cited quote: <q>{target.quote}</q>
          </div>
        )}
        <div className="modal-body" ref={bodyRef}>
          {error && <Alert kind="warning">{error}</Alert>}
          {!doc && !error && <Spinner label="Loading document…" />}
          {doc?.chunks.map((chunk) => {
            const isTarget = chunk.id === target.chunkId;
            return (
              <section key={chunk.id} className={`chunk${isTarget ? ' chunk-target' : ''}`}>
                <div className="chunk-meta">
                  Chunk {chunk.index + 1}
                  {chunk.page !== null && ` · page ${chunk.page}`} · chars {chunk.startOffset}–{chunk.endOffset}
                </div>
                <pre className="chunk-text">{isTarget ? highlight(chunk.text, target.quote) : chunk.text}</pre>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
