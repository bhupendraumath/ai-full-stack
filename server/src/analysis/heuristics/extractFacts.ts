import type { RawDocumentExtraction, RawFact } from '../schemas.js';
import type { ExtractionRequest } from '../providers/types.js';
import { inferCategory, toCanonicalKey } from '../normalization.js';
import { truncate } from '../../utils/text.js';

/**
 * Rule-based fact extraction used by the mock provider. It reads one document
 * at a time and returns facts with verbatim quotes, exactly like the LLM
 * provider, so the rest of the pipeline is provider-agnostic.
 */

const KEY_VALUE_LINE =
  /^\s*(?:[-*•>#]+\s*)?\**\s*([A-Za-z][A-Za-z0-9 &/()'.,#-]{0,70}?)\s*\**\s*(?::|\t+|\s[–—-]\s)\s*\**\s*(\S.*?)\s*$/;
const OBLIGATION = /\b(shall|must|is required to|are required to|undertakes? to|obliged to|agrees? to)\b/i;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
const ENUMERATOR = /^\s*(?:\(?\d{1,3}[.)]|\(?[a-z][.)]|[-*•])\s+/i;

const MAX_QUOTE = 300;

const DOCUMENT_TYPE_RULES: Array<[RegExp, string]> = [
  [/application form|application for|applicant declaration/i, 'Application form'],
  [/certificate of incorporation|company registration|companies registry|register of companies/i, 'Company registration record'],
  [/licen[cs]e certificate|operator'?s licen[cs]e|trade licen[cs]e|licen[cs]e conditions/i, 'Licence certificate'],
  [/bank statement|statement period|opening balance/i, 'Bank statement'],
  [/annual (report|summary)|financial (statements?|summary)|balance sheet|profit and loss|income statement|total assets|net profit/i, 'Financial statement'],
  [/\binvoice\b/i, 'Invoice'],
  [/\bagreement\b|\bcontract between\b|terms and conditions/i, 'Agreement'],
];

function inferDocumentType(name: string, sample: string, format: string): string {
  const haystack = `${name}\n${sample}`;
  for (const [pattern, type] of DOCUMENT_TYPE_RULES) if (pattern.test(haystack)) return type;
  if (format === 'csv') return 'Tabular data (CSV)';
  if (format === 'image') return 'Scanned image (OCR)';
  return 'General document';
}

function isPlausibleKey(key: string): boolean {
  const words = key.trim().split(/\s+/);
  if (words.length > 8 || key.length < 2) return false;
  if (/^(https?|ftp|mailto|note|notes|nb|ps|re|fw|fwd)$/i.test(key.trim())) return false;
  if (/^(section|part|schedule|appendix|annex|clause|article|chapter|step|page)\b/i.test(key.trim())) return false;
  if (/^\d+$/.test(key.trim())) return false;
  return true;
}

function cleanValue(value: string): string {
  return value.replace(/\*+$/g, '').replace(/\s+/g, ' ').trim();
}

export function extractFactsHeuristically(request: ExtractionRequest): RawDocumentExtraction {
  const { document } = request;
  const facts: RawFact[] = [];
  const seen = new Set<string>();

  const push = (fact: RawFact): void => {
    const signature = `${fact.key.toLowerCase()}|${fact.value.toLowerCase()}`;
    if (seen.has(signature)) return;
    seen.add(signature);
    facts.push(fact);
  };

  for (const chunk of document.chunks) {
    for (const rawLine of chunk.text.split('\n')) {
      const line = rawLine.trim();
      if (!line) continue;

      const kv = KEY_VALUE_LINE.exec(line);
      if (kv?.[1] && kv[2] && isPlausibleKey(kv[1])) {
        const key = kv[1].replace(/\*+/g, '').trim();
        const value = cleanValue(kv[2]);
        if (value) {
          const { canonicalKey } = toCanonicalKey(key);
          const category = OBLIGATION.test(value) ? 'obligation' : inferCategory(canonicalKey, value);
          push({ key, value: truncate(value, 400), category, chunkRef: chunk.ref, quote: truncate(line, MAX_QUOTE) });
          continue;
        }
      }

      // Obligation sentences in free text.
      let matchedSentence = false;
      for (const sentence of line.split(/(?<=[.!?])\s+/)) {
        if (sentence.length >= 15 && OBLIGATION.test(sentence)) {
          const value = sentence.replace(ENUMERATOR, '').trim();
          push({ key: 'Obligation', value: truncate(value, 400), category: 'obligation', chunkRef: chunk.ref, quote: truncate(sentence.trim(), MAX_QUOTE) });
          matchedSentence = true;
        }
      }
      if (matchedSentence) continue;

      const email = EMAIL.exec(line);
      if (email) {
        push({ key: 'Email', value: email[0], category: 'contact', chunkRef: chunk.ref, quote: truncate(line, MAX_QUOTE) });
      }
    }
  }

  const sample = document.chunks.map((c) => c.text).join('\n').slice(0, 1500);
  const documentType = inferDocumentType(document.name, sample, document.format);
  const highlights = facts
    .filter((f) => {
      const base = toCanonicalKey(f.key).baseKey;
      return base === 'company_name' || base === 'person_name';
    })
    .slice(0, 2)
    .map((f) => f.value);

  const summary =
    `${documentType} with ${facts.length} extracted data point${facts.length === 1 ? '' : 's'}` +
    (highlights.length ? `, referring to ${highlights.join(' and ')}.` : '.');

  return { documentType, summary, facts };
}
