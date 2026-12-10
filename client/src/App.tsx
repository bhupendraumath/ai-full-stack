import { useCallback, useEffect, useState } from 'react';
import type { AnalysisListItem, DocumentSummary, ExtractedFact, HealthResponse, UploadResponse } from '../../shared/types';
import { api, describeError } from './api/client';
import { AnalysisForm } from './components/AnalysisForm';
import { AnalysisView } from './components/AnalysisView';
import { Alert } from './components/common';
import { DocumentList } from './components/DocumentList';
import { DocumentViewer, type ViewerTarget } from './components/DocumentViewer';
import { HistoryList } from './components/HistoryList';
import { UploadPanel } from './components/UploadPanel';
import { useAnalysisPolling } from './hooks/useAnalysisPolling';

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [history, setHistory] = useState<AnalysisListItem[]>([]);
  const [activeAnalysisId, setActiveAnalysisId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewer, setViewer] = useState<ViewerTarget | null>(null);

  const refreshHistory = useCallback(() => {
    api.listAnalyses().then(setHistory).catch(() => undefined);
  }, []);

  const { analysis, error: analysisError } = useAnalysisPolling(activeAnalysisId, refreshHistory);

  useEffect(() => {
    api.health().then(setHealth).catch((e: unknown) => setError(describeError(e)));
    api.listDocuments().then(setDocuments).catch((e: unknown) => setError(describeError(e)));
    refreshHistory();
  }, [refreshHistory]);

  const onUploaded = (response: UploadResponse) => {
    setDocuments((prev) => {
      const ids = new Set(response.documents.map((d) => d.id));
      return [...response.documents, ...prev.filter((d) => !ids.has(d.id))];
    });
    // Newly uploaded, readable documents are selected automatically.
    setSelected((prev) => {
      const next = new Set(prev);
      for (const d of response.documents) if (d.status === 'ready') next.add(d.id);
      return next;
    });
  };

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const selectAll = (select: boolean) =>
    setSelected(select ? new Set(documents.filter((d) => d.status === 'ready').map((d) => d.id)) : new Set());

  const remove = async (doc: DocumentSummary) => {
    if (!window.confirm(`Delete "${doc.originalName}"? Past analyses keep their snapshot.`)) return;
    try {
      await api.deleteDocument(doc.id);
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
      setSelected((prev) => {
        const next = new Set(prev);
        next.delete(doc.id);
        return next;
      });
    } catch (e) {
      setError(describeError(e));
    }
  };

  const run = async (instruction: string) => {
    setStarting(true);
    setError(null);
    try {
      // Keep the selection in the list's display order.
      const documentIds = documents.filter((d) => selected.has(d.id)).map((d) => d.id);
      const record = await api.startAnalysis({ instruction, documentIds });
      setActiveAnalysisId(record.id);
      refreshHistory();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setStarting(false);
    }
  };

  const openSource = useCallback((fact: ExtractedFact) => {
    setViewer({
      documentId: fact.source.documentId,
      documentName: fact.source.documentName,
      chunkId: fact.source.chunkId,
      quote: fact.source.quote,
    });
  }, []);

  const closeViewer = useCallback(() => setViewer(null), []);
  const running = starting || analysis?.status === 'running';

  return (
    <div className="app">
      <header className="app-header">
        <div>
          <h1>Multi-Document Intelligence Workbench</h1>
          <p className="muted">Compare documents, find discrepancies, and trace every finding back to its source.</p>
        </div>
        {health && (
          <span className={`engine engine-${health.provider}`} title="Analysis engine">
            {health.provider === 'mock' ? 'Built-in heuristic engine (no LLM key)' : `LLM: ${health.model ?? health.provider}`}
          </span>
        )}
      </header>

      {error && (
        <div className="page-alert">
          <Alert kind="error" onDismiss={() => setError(null)}>
            {error}
          </Alert>
        </div>
      )}

      <main className="layout">
        <aside className="sidebar">
          <UploadPanel onUploaded={onUploaded} />
          <DocumentList
            documents={documents}
            selected={selected}
            onToggle={toggle}
            onSelectAll={selectAll}
            onDelete={(d) => void remove(d)}
            onView={(d) => setViewer({ documentId: d.id, documentName: d.originalName, chunkId: null, quote: null })}
          />
          <AnalysisForm selectedCount={selected.size} busy={running} onSubmit={(i) => void run(i)} />
          <HistoryList analyses={history} activeId={activeAnalysisId} onOpen={setActiveAnalysisId} />
        </aside>
        <section className="content">
          <AnalysisView analysis={analysis} error={analysisError} onOpenSource={openSource} />
        </section>
      </main>

      {viewer && <DocumentViewer target={viewer} onClose={closeViewer} />}
    </div>
  );
}
