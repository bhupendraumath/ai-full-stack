import type { Assessment, FactCategory, Severity } from '../../../../shared/types.js';
import type { RawSynthesis } from '../schemas.js';
import type { FactForSynthesis, SynthesisRequest } from '../providers/types.js';
import {
  CANONICAL_KEYS,
  compareNormalized,
  labelForCanonicalKey,
  parseMoney,
  percentDifference,
} from '../normalization.js';

/**
 * Deterministic cross-document synthesis used by the mock provider. It works
 * only from the extracted fact sheet (never raw text) and cites fact refs for
 * every finding, mirroring the contract the LLM provider must follow.
 */

const CATEGORY_ORDER: FactCategory[] = [
  'identity', 'organisation', 'address', 'licence', 'date', 'financial', 'contact', 'other', 'obligation',
];

/** Attributes worth reporting even when only one document states them. */
const IMPORTANT_KEYS = new Set([
  'person_name', 'company_name', 'company_number', 'address', 'licence_number', 'licence_expiry_date',
  'application_date', 'revenue', 'net_profit', 'total_assets', 'total_liabilities', 'loan_amount',
]);

const HIGH_SEVERITY_KEYS = new Set([
  'person_name', 'date_of_birth', 'licence_number', 'company_number', 'vat_number', 'licence_expiry_date',
  'licence_issue_date', 'loan_amount',
]);

const SAME_ENTITY_SIGNALS = /inconsisten|discrepan|mismatch|verif|validat|application|supporting|cross[- ]?check|conflict/i;
const MULTI_ENTITY_SIGNALS = /compar\w*.{0,40}(compan|business|entit|firm|organi[sz]ation|supplier|vendor)|financial position|benchmark|\bversus\b|\bvs\.?\b/i;

const REQUESTED_CATEGORY_SIGNALS: Array<[RegExp, FactCategory, string]> = [
  [/\bdates?\b|deadline|expir/i, 'date', 'Key dates'],
  [/obligation|condition|covenant|requirement/i, 'obligation', 'Obligations or conditions'],
  [/financial|revenue|profit|turnover|amount|value|figure/i, 'financial', 'Financial values'],
  [/licen[cs]e/i, 'licence', 'Licence details'],
  [/address/i, 'address', 'Address'],
];

interface Context {
  docName: Map<string, string>;
  docRefs: string[];
}

function sortByCategory(a: FactForSynthesis[], b: FactForSynthesis[]): number {
  const ca = CATEGORY_ORDER.indexOf(a[0]?.category ?? 'other');
  const cb = CATEGORY_ORDER.indexOf(b[0]?.category ?? 'other');
  return ca - cb || (a[0]?.canonicalKey ?? '').localeCompare(b[0]?.canonicalKey ?? '');
}

function baseOf(canonicalKey: string): string {
  return canonicalKey.split(':')[0] ?? canonicalKey;
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return map;
}

function formatAmount(value: string): string {
  const money = parseMoney(value);
  if (!money) return value;
  const formatted = money.amount.toLocaleString('en-GB', { maximumFractionDigits: 2 });
  return money.currency ? `${money.currency} ${formatted}` : formatted;
}

/** Same entity (application vs evidence) or different entities (company A vs B)? */
function detectMultiEntity(request: SynthesisRequest): boolean {
  if (SAME_ENTITY_SIGNALS.test(request.instruction)) return false;
  if (MULTI_ENTITY_SIGNALS.test(request.instruction)) return true;
  const names = request.facts.filter((f) => f.canonicalKey === 'company_name');
  const perDoc = [...groupBy(names, (f) => f.documentRef).values()].map((g) => g[0]?.normalizedValue ?? '');
  for (let i = 0; i < perDoc.length; i += 1) {
    for (let j = i + 1; j < perDoc.length; j += 1) {
      if (compareNormalized('company_name', perDoc[i] ?? '', perDoc[j] ?? '') === 'different') return true;
    }
  }
  return false;
}

function assessGroup(base: string, group: FactForSynthesis[]): Exclude<Assessment, 'single_source' | 'informational'> {
  let worst: 'consistent' | 'partial' | 'inconsistent' = 'consistent';
  for (let i = 0; i < group.length; i += 1) {
    for (let j = i + 1; j < group.length; j += 1) {
      const a = group[i];
      const b = group[j];
      if (!a || !b || a.documentRef === b.documentRef) continue;
      const result = compareNormalized(base, a.normalizedValue, b.normalizedValue);
      if (result === 'different') return 'inconsistent';
      if (result === 'partial') worst = 'partial';
    }
  }
  return worst;
}

function describeValues(group: FactForSynthesis[], ctx: Context): string {
  return group.map((f) => `"${f.value}" (${ctx.docName.get(f.documentRef) ?? f.documentRef})`).join(' vs ');
}

function financialDelta(group: FactForSynthesis[]): { text: string; pct: number } | null {
  const amounts = group.map((f) => parseMoney(f.value)).filter((m): m is NonNullable<typeof m> => m !== null);
  if (amounts.length < 2) return null;
  const values = amounts.map((m) => m.amount);
  const max = Math.max(...values);
  const min = Math.min(...values);
  const pct = percentDifference(max, min);
  return { text: `The values differ by ${(max - min).toLocaleString('en-GB')} (${pct.toFixed(1)}%).`, pct };
}

function severityFor(base: string, group: FactForSynthesis[]): Severity {
  if (HIGH_SEVERITY_KEYS.has(base)) return 'high';
  if (CANONICAL_KEYS[base]?.category === 'financial') {
    const delta = financialDelta(group);
    return delta && delta.pct >= 5 ? 'high' : 'medium';
  }
  return 'medium';
}

export function synthesizeHeuristically(request: SynthesisRequest): RawSynthesis {
  const ctx: Context = {
    docName: new Map(request.documents.map((d) => [d.ref, d.name])),
    docRefs: request.documents.map((d) => d.ref),
  };
  const multiEntity = detectMultiEntity(request);
  const comparable = request.facts.filter((f) => f.category !== 'obligation');
  const groups = [...groupBy(comparable, (f) => f.canonicalKey).values()].sort(sortByCategory);

  const comparisonRows: RawSynthesis['comparisonRows'] = [];
  const discrepancies: RawSynthesis['discrepancies'] = [];
  let consistentCount = 0;
  const consistentFactRefs: string[] = [];

  for (const group of groups) {
    const first = group[0];
    if (!first) continue;
    const base = baseOf(first.canonicalKey);
    const label = labelForCanonicalKey(first.canonicalKey, first.key);
    const docsWithKey = new Set(group.map((f) => f.documentRef));
    const refs = group.map((f) => f.ref);

    // Conflicting values inside a single document.
    for (const [docRef, docFacts] of groupBy(group, (f) => f.documentRef)) {
      const distinct = [...new Map(docFacts.map((f) => [f.normalizedValue, f])).values()];
      if (distinct.length < 2) continue;
      const conflicting = distinct.some((a, i) =>
        distinct.slice(i + 1).some((b) => compareNormalized(base, a.normalizedValue, b.normalizedValue) === 'different'),
      );
      if (conflicting) {
        discrepancies.push({
          title: `${label} is stated inconsistently within one document`,
          description: `"${ctx.docName.get(docRef) ?? docRef}" gives different values: ${distinct.map((f) => `"${f.value}"`).join(', ')}.`,
          severity: 'medium',
          factRefs: distinct.map((f) => f.ref),
        });
      }
    }

    if (docsWithKey.size < 2) {
      if (IMPORTANT_KEYS.has(base) && ctx.docRefs.length > 1) {
        comparisonRows.push({
          attribute: label,
          factRefs: refs,
          assessment: 'single_source',
          note: `Only stated in ${ctx.docName.get(first.documentRef) ?? first.documentRef}.`,
        });
      }
      continue;
    }

    if (multiEntity) {
      const delta = CANONICAL_KEYS[base]?.category === 'financial' ? financialDelta(group) : null;
      comparisonRows.push({
        attribute: label,
        factRefs: refs,
        assessment: 'informational',
        note: `Compared across entities. ${delta ? delta.text : ''}`.trim(),
      });
      continue;
    }

    const assessment = assessGroup(base, group);
    let note: string;
    if (assessment === 'consistent') {
      consistentCount += 1;
      consistentFactRefs.push(...refs);
      note = `All ${docsWithKey.size} documents agree.`;
    } else if (assessment === 'partial') {
      note = 'Values overlap but are not identical (e.g. abbreviation or missing component).';
      discrepancies.push({
        title: `${label} differs slightly between documents`,
        description: `${describeValues(group, ctx)}. Likely the same value written differently; confirm.`,
        severity: 'low',
        factRefs: refs,
      });
    } else {
      const delta = CANONICAL_KEYS[base]?.category === 'financial' ? financialDelta(group) : null;
      note = delta ? `Conflicting values. ${delta.text}` : 'Conflicting values.';
      discrepancies.push({
        title: `${label} does not match across documents`,
        description: `${describeValues(group, ctx)}.${delta ? ` ${delta.text}` : ''}`,
        severity: severityFor(base, group),
        factRefs: refs,
      });
    }
    comparisonRows.push({ attribute: label, factRefs: refs, assessment, note });
  }

  // Validity check: licence expired on/before the application date (or today if no application date).
  const applicationDates = request.facts.filter((f) => f.canonicalKey === 'application_date' && /^\d{4}-\d{2}-\d{2}$/.test(f.normalizedValue));
  const referenceDate = applicationDates[0]?.normalizedValue ?? new Date().toISOString().slice(0, 10);
  for (const expiry of request.facts.filter((f) => f.canonicalKey === 'licence_expiry_date' && /^\d{4}-\d{2}-\d{2}$/.test(f.normalizedValue))) {
    if (expiry.normalizedValue <= referenceDate) {
      discrepancies.push({
        title: 'Licence expired before the reference date',
        description: `${ctx.docName.get(expiry.documentRef) ?? expiry.documentRef} states the licence expires on ${expiry.value}, on or before ${applicationDates[0] ? `the application date (${applicationDates[0].value})` : 'today'}.`,
        severity: 'high',
        factRefs: applicationDates[0] ? [expiry.ref, applicationDates[0].ref] : [expiry.ref],
      });
    }
  }

  const missingInformation = buildMissingInformation(request, ctx, multiEntity);
  const insights = multiEntity ? buildEntityInsights(request, ctx) : buildSameEntityInsights(request, ctx, comparisonRows, consistentCount, consistentFactRefs);

  const severityRank: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
  discrepancies.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

  const names = request.documents.map((d) => `"${d.name}"`).join(', ');
  let summaryText: string;
  let summaryRefs: string[];
  if (multiEntity) {
    summaryText =
      `Compared ${request.documents.length} documents describing different entities (${names}). ` +
      `${comparisonRows.filter((r) => r.assessment === 'informational').length} attribute(s) could be compared side by side. ` +
      (insights.length ? insights.slice(0, 3).map((i) => i.statement).join(' ') : 'No directly comparable figures were found.');
    summaryRefs = insights.slice(0, 3).flatMap((i) => i.factRefs);
  } else {
    const inconsistent = comparisonRows.filter((r) => r.assessment === 'inconsistent').length;
    summaryText =
      `Analysed ${request.documents.length} document(s) (${names}) and ${request.facts.length} extracted facts. ` +
      `${consistentCount} attribute(s) agree across documents and ${inconsistent} conflict. ` +
      (discrepancies.length
        ? `Most significant: ${discrepancies.slice(0, 3).map((d) => d.title.toLowerCase()).join('; ')}. `
        : 'No conflicting values were found. ') +
      (missingInformation.length ? `${missingInformation.length} missing-information item(s) were identified.` : '');
    summaryRefs = discrepancies.slice(0, 3).flatMap((d) => d.factRefs);
  }

  return {
    summary: { text: summaryText.trim(), factRefs: [...new Set(summaryRefs)].slice(0, 15) },
    comparisonRows: comparisonRows.slice(0, 60),
    discrepancies: discrepancies.slice(0, 40),
    missingInformation,
    insights,
  };
}

function buildMissingInformation(request: SynthesisRequest, ctx: Context, multiEntity: boolean): RawSynthesis['missingInformation'] {
  const items: RawSynthesis['missingInformation'] = [];
  if (ctx.docRefs.length === 0) return items;

  // 1. Categories the instruction explicitly asks for, missing from a document.
  for (const [pattern, category, label] of REQUESTED_CATEGORY_SIGNALS) {
    if (!pattern.test(request.instruction)) continue;
    const present = new Set(request.facts.filter((f) => f.category === category).map((f) => f.documentRef));
    const missing = ctx.docRefs.filter((r) => !present.has(r));
    if (missing.length === 0) continue;
    items.push({
      item: label,
      description: `Requested by the instruction but not found in ${missing.map((r) => `"${ctx.docName.get(r) ?? r}"`).join(', ')}.`,
      missingFromDocumentRefs: missing,
      presentInDocumentRefs: [...present],
      factRefs: [],
    });
  }

  // 2. Important attributes stated by most documents but absent from others.
  if (ctx.docRefs.length >= 2) {
    const byKey = groupBy(request.facts.filter((f) => IMPORTANT_KEYS.has(f.canonicalKey)), (f) => f.canonicalKey);
    // Expected = stated by a strict majority of documents (and at least two).
    const threshold = Math.max(2, Math.floor(ctx.docRefs.length / 2) + 1);
    for (const [key, facts] of byKey) {
      if (multiEntity && CANONICAL_KEYS[key]?.category !== 'financial') continue;
      const present = new Set(facts.map((f) => f.documentRef));
      const missing = ctx.docRefs.filter((r) => !present.has(r));
      const minimumPresent = multiEntity ? 1 : threshold;
      if (missing.length === 0 || present.size < minimumPresent) continue;
      items.push({
        item: labelForCanonicalKey(key),
        description: `Stated in ${present.size} of ${ctx.docRefs.length} documents but missing from ${missing.map((r) => `"${ctx.docName.get(r) ?? r}"`).join(', ')}.`,
        missingFromDocumentRefs: missing,
        presentInDocumentRefs: [...present],
        factRefs: facts.map((f) => f.ref).slice(0, 6),
      });
    }
  }
  return items.slice(0, 20);
}

function latestFact(facts: FactForSynthesis[], base: string, docRef: string): FactForSynthesis | null {
  const candidates = facts.filter((f) => f.documentRef === docRef && baseOf(f.canonicalKey) === base && parseMoney(f.value));
  if (candidates.length === 0) return null;
  const unqualified = candidates.find((f) => !f.canonicalKey.includes(':'));
  if (unqualified) return unqualified;
  return [...candidates].sort((a, b) => b.canonicalKey.localeCompare(a.canonicalKey))[0] ?? null;
}

function buildEntityInsights(request: SynthesisRequest, ctx: Context): RawSynthesis['insights'] {
  const insights: RawSynthesis['insights'] = [];
  const financialBases = Object.entries(CANONICAL_KEYS)
    .filter(([, def]) => def.category === 'financial')
    .map(([key]) => key);

  for (const base of financialBases) {
    const perDoc = ctx.docRefs
      .map((ref) => latestFact(request.facts, base, ref))
      .filter((f): f is FactForSynthesis => f !== null);
    if (perDoc.length < 2) continue;
    const ranked = perDoc
      .map((f) => ({ fact: f, amount: parseMoney(f.value)?.amount ?? 0 }))
      .sort((a, b) => b.amount - a.amount);
    const top = ranked[0];
    const bottom = ranked[ranked.length - 1];
    if (!top || !bottom) continue;
    const label = labelForCanonicalKey(base);
    insights.push({
      statement:
        `${label}: "${ctx.docName.get(top.fact.documentRef)}" reports the highest (${formatAmount(top.fact.value)}) and ` +
        `"${ctx.docName.get(bottom.fact.documentRef)}" the lowest (${formatAmount(bottom.fact.value)}), a ${percentDifference(top.amount, bottom.amount).toFixed(1)}% gap.`,
      factRefs: ranked.map((r) => r.fact.ref),
    });
  }

  // Derived ratios (interpretation computed from extracted facts).
  for (const ref of ctx.docRefs) {
    const name = ctx.docName.get(ref) ?? ref;
    const revenue = latestFact(request.facts, 'revenue', ref);
    const profit = latestFact(request.facts, 'net_profit', ref);
    if (revenue && profit) {
      const r = parseMoney(revenue.value)?.amount ?? 0;
      const p = parseMoney(profit.value)?.amount ?? 0;
      if (r !== 0) {
        insights.push({ statement: `"${name}": net profit margin is ${((p / r) * 100).toFixed(1)}% (net profit ÷ revenue).`, factRefs: [revenue.ref, profit.ref] });
      }
    }
    const assets = latestFact(request.facts, 'total_assets', ref);
    const liabilities = latestFact(request.facts, 'total_liabilities', ref);
    if (assets && liabilities) {
      const a = parseMoney(assets.value)?.amount ?? 0;
      const l = parseMoney(liabilities.value)?.amount ?? 0;
      if (a !== 0) {
        insights.push({ statement: `"${name}": liabilities are ${((l / a) * 100).toFixed(1)}% of total assets (leverage indicator).`, factRefs: [assets.ref, liabilities.ref] });
      }
    }
  }
  return insights.slice(0, 20);
}

function buildSameEntityInsights(
  request: SynthesisRequest,
  ctx: Context,
  rows: RawSynthesis['comparisonRows'],
  consistentCount: number,
  consistentFactRefs: string[],
): RawSynthesis['insights'] {
  const insights: RawSynthesis['insights'] = [];
  const compared = rows.filter((r) => r.assessment !== 'single_source').length;
  if (compared > 0 && consistentFactRefs.length > 0) {
    insights.push({
      statement: `${consistentCount} of ${compared} attributes found in more than one document are consistent.`,
      factRefs: consistentFactRefs.slice(0, 12),
    });
  }

  const dates = request.facts
    .filter((f) => f.category === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(f.normalizedValue))
    .sort((a, b) => a.normalizedValue.localeCompare(b.normalizedValue));
  if (dates.length > 0) {
    insights.push({
      statement: `Key dates (chronological): ${dates.slice(0, 8).map((f) => `${f.normalizedValue} – ${f.key} (${ctx.docName.get(f.documentRef)})`).join('; ')}.`,
      factRefs: dates.slice(0, 8).map((f) => f.ref),
    });
  }

  for (const [docRef, obligations] of groupBy(request.facts.filter((f) => f.category === 'obligation'), (f) => f.documentRef)) {
    insights.push({
      statement: `${obligations.length} obligation(s)/condition(s) identified in "${ctx.docName.get(docRef)}", e.g. "${obligations[0]?.value.slice(0, 140)}".`,
      factRefs: obligations.slice(0, 10).map((f) => f.ref),
    });
  }

  const financial = request.facts.filter((f) => f.category === 'financial' && parseMoney(f.value));
  if (financial.length > 0) {
    insights.push({
      statement: `Financial values stated: ${financial.slice(0, 8).map((f) => `${f.key} ${formatAmount(f.value)} (${ctx.docName.get(f.documentRef)})`).join('; ')}.`,
      factRefs: financial.slice(0, 8).map((f) => f.ref),
    });
  }
  return insights;
}
