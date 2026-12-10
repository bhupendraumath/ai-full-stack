import { useMemo, useState } from 'react';
import type { AnalysisRecord, AnalysisResult, ExtractedFact } from '../../../shared/types';
import { analysisToMarkdown } from '../utils/exportMarkdown';
import { formatDuration } from '../utils/format';
import { Alert, CopyButton, EmptyState, Spinner } from './common';
import { ComparisonTab } from './results/ComparisonTab';
import { DiscrepanciesTab } from './results/DiscrepanciesTab';
import { FactsTab } from './results/FactsTab';
import { MissingTab } from './results/MissingTab';
import { ResultContext, type ResultContextValue } from './results/ResultContext';
import { SummaryTab } from './results/SummaryTab';

type Tab = 'summary' | 'comparison' | 'discrepancies' | 'missing' | 'facts';

const STAGE_LABELS: Record<AnalysisRecord['stage'], string> = {
  queued: 'Queued…',
  extracting: 'Analysing each document independently…',
  synthesizing: 'Comparing documents and checking provenance…',
  done: 'Done',
};

interface Props {
  analysis: AnalysisRecord | null;
  error: string | null;
  onOpenSource: (fact: ExtractedFact) => void;
}

export function AnalysisView({ analysis, error, onOpenSource }: Props) {
  if (error && !analysis) return <Alert kind="error">{error}</Alert>;
  if (!analysis) {
    return (
      <div className="panel results-empty">
        <h2>Results</h2>
        <EmptyState>Upload documents, select them, describe the analysis you need and press “Run analysis”.</EmptyState>
        <ul className="how-it-works">
          <li>Each document is processed on its own; nothing is merged into one prompt.</li>
          <li>Facts are extracted with verbatim quotes, pages and chunk references.</li>
          <li>Cross-document findings must cite those facts, so every claim is traceable.</li>
        </ul>
      </div>
    );
  }

  return (
    <div className="panel results">
      <header className="results-head">
        <div>
          <h2>Results</h2>
          <p className="instruction">“{analysis.instruction}”</p>
          <p className="muted">
            {analysis.documents.length} document(s) · engine: {analysis.provider}
            {analysis.model ? ` (${analysis.model})` : ''}
            {analysis.durationMs !== null && ` · ${formatDuration(analysis.durationMs)}`}
          </p>
        </div>
        {analysis.result && <CopyButton getText={() => analysisToMarkdown(analysis)} label="Copy full report" />}
      </header>

      {error && <Alert kind="warning">{error}</Alert>}
      {analysis.status === 'running' && (
        <div className="progress">
          <Spinner label={STAGE_LABELS[analysis.stage]} />
        </div>
      )}
      {analysis.status === 'failed' && <Alert kind="error">Analysis failed: {analysis.error ?? 'unknown error'}</Alert>}
      {analysis.result && <ResultTabs result={analysis.result} onOpenSource={onOpenSource} />}
    </div>
  );
}

function ResultTabs({ result, onOpenSource }: { result: AnalysisResult; onOpenSource: (fact: ExtractedFact) => void }) {
  const [tab, setTab] = useState<Tab>('summary');

  const context = useMemo<ResultContextValue>(() => {
    const factsById = new Map(result.facts.map((f) => [f.id, f]));
    const names = new Map(result.comparison.columns.map((c) => [c.documentId, c.documentName]));
    for (const d of result.documents) names.set(d.documentId, d.documentName);
    return { factsById, documentName: (id) => names.get(id) ?? 'Unknown document', openSource: onOpenSource };
  }, [result, onOpenSource]);

  const issues = result.comparison.rows.filter((r) => r.assessment === 'inconsistent').length;
  const tabs: Array<{ id: Tab; label: string; count?: number }> = [
    { id: 'summary', label: 'Summary' },
    { id: 'comparison', label: 'Comparison', count: result.comparison.rows.length },
    { id: 'discrepancies', label: 'Discrepancies', count: result.discrepancies.length },
    { id: 'missing', label: 'Missing info', count: result.missingInformation.length },
    { id: 'facts', label: 'Extracted facts', count: result.facts.length },
  ];

  return (
    <ResultContext.Provider value={context}>
      <div className="stats">
        <Stat label="Facts extracted" value={result.facts.length} />
        <Stat label="Attributes compared" value={result.comparison.rows.length} />
        <Stat label="Conflicting attributes" value={issues} tone={issues > 0 ? 'bad' : 'good'} />
        <Stat label="Discrepancies" value={result.discrepancies.length} tone={result.discrepancies.length > 0 ? 'bad' : 'good'} />
      </div>

      {result.warnings.length > 0 && (
        <Alert kind="info">
          <strong>Pipeline notes:</strong>
          <ul>
            {result.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Alert>
      )}

      <div className="tabs" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`tab${tab === t.id ? ' tab-active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.count !== undefined && <span className="tab-count">{t.count}</span>}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {tab === 'summary' && <SummaryTab result={result} />}
        {tab === 'comparison' && <ComparisonTab result={result} />}
        {tab === 'discrepancies' && <DiscrepanciesTab result={result} />}
        {tab === 'missing' && <MissingTab result={result} />}
        {tab === 'facts' && <FactsTab result={result} />}
      </div>
    </ResultContext.Provider>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'good' | 'bad' }) {
  return (
    <div className={`stat${tone ? ` stat-${tone}` : ''}`}>
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
    </div>
  );
}
