import type {
  AnalysisResult,
  ComparisonRow,
  ExtractedFact,
} from '../../../shared/types.js';
import type { StoredChunk } from '../db/documentRepository.js';
import { looseText } from '../utils/text.js';
import type { RawSynthesis } from './schemas.js';

/* ------------------------------------------------------------------ */
/* Quote verification                                                  */
/* ------------------------------------------------------------------ */

export class QuoteLocator {
  private readonly loose = new Map<string, string>();

  constructor(private readonly chunks: readonly StoredChunk[]) {}

  private looseOf(chunk: StoredChunk): string {
    let value = this.loose.get(chunk.id);
    if (value === undefined) {
      value = looseText(chunk.text);
      this.loose.set(chunk.id, value);
    }
    return value;
  }

  /**
   * Confirms the quote exists in the cited chunk; if the model cited the wrong
   * chunk, relocates it within the same document. Unfound quotes are kept but
   * marked unverified so the UI can flag them.
   */
  locate(quote: string, preferred: StoredChunk | undefined): { chunk: StoredChunk | null; verified: boolean } {
    const needle = looseText(quote);
    if (needle.length < 2) return { chunk: preferred ?? null, verified: false };
    if (preferred && this.looseOf(preferred).includes(needle)) return { chunk: preferred, verified: true };
    for (const chunk of this.chunks) {
      if (chunk !== preferred && this.looseOf(chunk).includes(needle)) return { chunk, verified: true };
    }
    return { chunk: preferred ?? null, verified: false };
  }
}

/* ------------------------------------------------------------------ */
/* Synthesis resolution                                                */
/* ------------------------------------------------------------------ */

export interface ResolutionContext {
  /** Facts keyed by their public id ("F1"). */
  facts: ReadonlyMap<string, ExtractedFact>;
  /** Document ref ("D1") -> { id, name }, in display order. */
  documents: ReadonlyArray<{ ref: string; id: string; name: string }>;
}

type ResolvedParts = Pick<AnalysisResult, 'summary' | 'comparison' | 'discrepancies' | 'missingInformation' | 'insights'> & {
  warnings: string[];
};

/**
 * Converts the provider's ref-based synthesis into the public result. This is
 * the provenance gate: unknown fact/document refs are discarded, findings that
 * end up with no valid citation are dropped (with a warning), and the
 * documents behind each finding are derived from its facts, never taken from
 * model output.
 */
export function resolveSynthesis(raw: RawSynthesis, ctx: ResolutionContext): ResolvedParts {
  const warnings: string[] = [];
  const docByRef = new Map(ctx.documents.map((d) => [d.ref, d]));
  let unknownRefs = 0;

  const validFacts = (refs: readonly string[]): ExtractedFact[] => {
    const seen = new Set<string>();
    const out: ExtractedFact[] = [];
    for (const ref of refs) {
      const id = ref.trim().toUpperCase();
      const fact = ctx.facts.get(id);
      if (!fact) {
        unknownRefs += 1;
        continue;
      }
      if (!seen.has(id)) {
        seen.add(id);
        out.push(fact);
      }
    }
    return out;
  };

  const docIdsOf = (facts: readonly ExtractedFact[]): string[] => {
    const order = new Map(ctx.documents.map((d, i) => [d.id, i]));
    return [...new Set(facts.map((f) => f.documentId))].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  };

  const validDocIds = (refs: readonly string[]): string[] => {
    const ids: string[] = [];
    for (const ref of refs) {
      const doc = docByRef.get(ref.trim().toUpperCase());
      if (doc && !ids.includes(doc.id)) ids.push(doc.id);
    }
    return ids;
  };

  // Comparison table: cell values are the extracted facts themselves.
  const rows: ComparisonRow[] = [];
  let droppedRows = 0;
  raw.comparisonRows.forEach((row) => {
    const facts = validFacts(row.factRefs);
    if (facts.length === 0) {
      droppedRows += 1;
      return;
    }
    const canonicalKeys = new Set(facts.map((f) => f.canonicalKey));
    const docCount = new Set(facts.map((f) => f.documentId)).size;
    rows.push({
      id: `R${rows.length + 1}`,
      attribute: row.attribute.trim() || facts[0]?.key || 'Attribute',
      canonicalKey: canonicalKeys.size === 1 ? (facts[0]?.canonicalKey ?? null) : null,
      // A row backed by a single document cannot be "consistent" or "inconsistent".
      assessment: docCount < 2 ? 'single_source' : row.assessment === 'single_source' ? 'informational' : row.assessment,
      note: row.note.trim(),
      cells: ctx.documents.map((d) => ({
        documentId: d.id,
        facts: facts.filter((f) => f.documentId === d.id).map((f) => ({ factId: f.id, value: f.value })),
      })),
    });
  });

  let droppedFindings = 0;
  const discrepancies: AnalysisResult['discrepancies'] = [];
  for (const d of raw.discrepancies) {
    const facts = validFacts(d.factRefs);
    if (facts.length === 0) {
      droppedFindings += 1;
      continue;
    }
    discrepancies.push({
      id: `X${discrepancies.length + 1}`,
      title: d.title.trim(),
      description: d.description.trim(),
      severity: d.severity,
      factIds: facts.map((f) => f.id),
      documentIds: docIdsOf(facts),
      origin: 'ai_interpretation',
    });
  }

  const insights: AnalysisResult['insights'] = [];
  for (const i of raw.insights) {
    const facts = validFacts(i.factRefs);
    if (facts.length === 0) {
      droppedFindings += 1;
      continue;
    }
    insights.push({
      id: `I${insights.length + 1}`,
      statement: i.statement.trim(),
      factIds: facts.map((f) => f.id),
      documentIds: docIdsOf(facts),
      origin: 'ai_interpretation',
    });
  }

  // Missing information is about absence, so it cites documents (and optionally facts showing it was expected).
  const missingInformation: AnalysisResult['missingInformation'] = [];
  for (const m of raw.missingInformation) {
    const missingFrom = validDocIds(m.missingFromDocumentRefs);
    if (missingFrom.length === 0) {
      droppedFindings += 1;
      continue;
    }
    const facts = validFacts(m.factRefs);
    missingInformation.push({
      id: `M${missingInformation.length + 1}`,
      item: m.item.trim(),
      description: m.description.trim(),
      missingFromDocumentIds: missingFrom,
      presentInDocumentIds: [...new Set([...validDocIds(m.presentInDocumentRefs), ...docIdsOf(facts)])].filter(
        (id) => !missingFrom.includes(id),
      ),
      factIds: facts.map((f) => f.id),
      origin: 'ai_interpretation',
    });
  }

  const summaryFacts = validFacts(raw.summary.factRefs);
  const summary: AnalysisResult['summary'] = {
    text: raw.summary.text.trim(),
    factIds: summaryFacts.map((f) => f.id),
    documentIds: summaryFacts.length ? docIdsOf(summaryFacts) : ctx.documents.map((d) => d.id),
    origin: 'ai_interpretation',
  };

  if (droppedRows > 0) warnings.push(`${droppedRows} comparison row(s) were discarded because they cited no valid facts.`);
  if (droppedFindings > 0) warnings.push(`${droppedFindings} finding(s) were discarded because they could not be traced to any source.`);
  if (unknownRefs > 0) warnings.push(`${unknownRefs} citation(s) referenced facts that do not exist and were removed.`);

  return {
    summary,
    comparison: { columns: ctx.documents.map((d) => ({ documentId: d.id, documentName: d.name })), rows },
    discrepancies,
    missingInformation,
    insights,
    warnings,
  };
}
