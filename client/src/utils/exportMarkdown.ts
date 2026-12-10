import type { AnalysisRecord, AnalysisResult, ExtractedFact } from '../../../shared/types';
import { ASSESSMENT_LABELS, CATEGORY_LABELS, SEVERITY_LABELS } from './format';

function cellText(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function sourceLine(fact: ExtractedFact): string {
  const location = fact.source.page !== null ? `, p. ${fact.source.page}` : '';
  const flag = fact.source.verified ? '' : ' (unverified quote)';
  return `[${fact.id}] ${fact.source.documentName}${location}: "${cellText(fact.source.quote)}"${flag}`;
}

function citations(result: AnalysisResult, factIds: string[]): string {
  const facts = factIds.map((id) => result.facts.find((f) => f.id === id)).filter((f): f is ExtractedFact => Boolean(f));
  if (facts.length === 0) return '';
  return facts.map((f) => `    - ${sourceLine(f)}`).join('\n');
}

export function summaryToMarkdown(result: AnalysisResult): string {
  const lines = ['## Consolidated summary *(AI interpretation)*', '', result.summary.text, ''];
  if (result.insights.length) {
    lines.push('### Insights', '');
    for (const insight of result.insights) {
      lines.push(`- ${insight.statement}`);
      const c = citations(result, insight.factIds);
      if (c) lines.push(c);
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function comparisonToMarkdown(result: AnalysisResult): string {
  const { columns, rows } = result.comparison;
  if (rows.length === 0) return '## Comparison table\n\n_No comparable attributes._\n';
  const header = `| Attribute | ${columns.map((c) => cellText(c.documentName)).join(' | ')} | Assessment *(AI)* |`;
  const divider = `|${' --- |'.repeat(columns.length + 2)}`;
  const body = rows.map((row) => {
    const cells = row.cells.map((cell) => cellText(cell.facts.map((f) => `${f.value} [${f.factId}]`).join('; ') || '—'));
    return `| ${cellText(row.attribute)} | ${cells.join(' | ')} | ${ASSESSMENT_LABELS[row.assessment]}${row.note ? ` – ${cellText(row.note)}` : ''} |`;
  });
  return ['## Comparison table', '', 'Cell values are extracted facts; [F#] links to the source list below.', '', header, divider, ...body, ''].join('\n');
}

export function discrepanciesToMarkdown(result: AnalysisResult): string {
  const lines = ['## Discrepancies *(AI interpretation)*', ''];
  if (result.discrepancies.length === 0) lines.push('_No discrepancies found._');
  for (const d of result.discrepancies) {
    lines.push(`- **[${SEVERITY_LABELS[d.severity]}] ${d.title}** – ${d.description}`);
    const c = citations(result, d.factIds);
    if (c) lines.push(c);
  }
  lines.push('');
  return lines.join('\n');
}

export function missingToMarkdown(result: AnalysisResult): string {
  const name = (id: string) => result.documents.find((d) => d.documentId === id)?.documentName ?? id;
  const lines = ['## Missing information *(AI interpretation)*', ''];
  if (result.missingInformation.length === 0) lines.push('_Nothing identified as missing._');
  for (const m of result.missingInformation) {
    lines.push(`- **${m.item}** – ${m.description}`);
    lines.push(`    - Missing from: ${m.missingFromDocumentIds.map(name).join(', ')}`);
    if (m.presentInDocumentIds.length) lines.push(`    - Present in: ${m.presentInDocumentIds.map(name).join(', ')}`);
  }
  lines.push('');
  return lines.join('\n');
}

export function factsToMarkdown(result: AnalysisResult): string {
  const lines = ['## Extracted facts *(verbatim from documents)*', '', '| Id | Document | Category | Key | Value | Page | Verified |', '| --- | --- | --- | --- | --- | --- | --- |'];
  for (const f of result.facts) {
    lines.push(
      `| ${f.id} | ${cellText(f.source.documentName)} | ${CATEGORY_LABELS[f.category]} | ${cellText(f.key)} | ${cellText(f.value)} | ${f.source.page ?? '—'} | ${f.source.verified ? 'yes' : 'no'} |`,
    );
  }
  lines.push('');
  return lines.join('\n');
}

export function analysisToMarkdown(record: AnalysisRecord): string {
  const result = record.result;
  const header = [
    '# Multi-document analysis',
    '',
    `**Instruction:** ${record.instruction}`,
    `**Documents:** ${record.documents.map((d) => d.documentName).join(', ')}`,
    `**Engine:** ${record.provider}${record.model ? ` (${record.model})` : ''}`,
    '',
  ].join('\n');
  if (!result) return `${header}\n_No result available._\n`;
  const warnings = result.warnings.length ? `## Pipeline warnings\n\n${result.warnings.map((w) => `- ${w}`).join('\n')}\n` : '';
  return [
    header,
    summaryToMarkdown(result),
    comparisonToMarkdown(result),
    discrepanciesToMarkdown(result),
    missingToMarkdown(result),
    factsToMarkdown(result),
    warnings,
  ].join('\n');
}
