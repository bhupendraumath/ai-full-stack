import type { FactCategory } from '../../../shared/types.js';

/**
 * Deterministic normalisation used by every provider:
 *  - canonical keys align differently-labelled attributes across documents
 *    ("Turnover" in one file, "Annual revenue" in another -> "revenue");
 *  - normalised values make comparison robust to formatting
 *    ("£1.25m" == "GBP 1,250,000", "30/06/2026" == "30 June 2026").
 *
 * Assumption: numeric dates are day-first (DD/MM/YYYY), as used in the UK.
 */

interface CanonicalDefinition {
  label: string;
  category: FactCategory;
  aliases: string[];
}

export const CANONICAL_KEYS: Readonly<Record<string, CanonicalDefinition>> = {
  person_name: {
    label: 'Person name',
    category: 'identity',
    aliases: [
      'name', 'full name', 'applicant name', 'applicant', 'name of applicant', 'applicant full name',
      'licence holder', 'license holder', 'licence holder name', 'license holder name', 'holder name',
      'director', 'director name', 'account holder', 'account holder name', 'owner', 'owner name',
      'proprietor', 'principal', 'signatory', 'authorised signatory',
    ],
  },
  date_of_birth: { label: 'Date of birth', category: 'identity', aliases: ['date of birth', 'dob', 'birth date'] },
  nationality: { label: 'Nationality', category: 'identity', aliases: ['nationality', 'citizenship'] },
  company_name: {
    label: 'Company name',
    category: 'organisation',
    aliases: [
      'company name', 'company', 'business name', 'business', 'trading name', 'registered name', 'legal name',
      'entity name', 'legal entity name', 'organisation name', 'organization name', 'organisation', 'organization',
      'registered company name', 'name of company',
    ],
  },
  company_number: {
    label: 'Company registration number',
    category: 'organisation',
    aliases: [
      'company number', 'company registration number', 'registration number', 'registration no', 'company no',
      'crn', 'company reg no', 'company reg number',
    ],
  },
  vat_number: { label: 'VAT / tax number', category: 'organisation', aliases: ['vat number', 'vat registration number', 'vat no', 'tax id', 'tax number', 'tin'] },
  business_activity: { label: 'Business activity', category: 'organisation', aliases: ['business activity', 'nature of business', 'principal activity', 'industry', 'sector'] },
  incorporation_date: { label: 'Incorporation date', category: 'date', aliases: ['incorporation date', 'date of incorporation', 'incorporated', 'incorporated on'] },
  address: {
    label: 'Address',
    category: 'address',
    aliases: [
      'address', 'registered address', 'registered office', 'registered office address', 'business address',
      'trading address', 'residential address', 'home address', 'premises address', 'correspondence address',
      'principal place of business', 'operating address', 'licensed premises',
    ],
  },
  postcode: { label: 'Postcode', category: 'address', aliases: ['postcode', 'post code', 'zip', 'zip code', 'postal code'] },
  email: { label: 'Email', category: 'contact', aliases: ['email', 'email address', 'e mail', 'e mail address'] },
  phone: { label: 'Phone', category: 'contact', aliases: ['phone', 'phone number', 'telephone', 'telephone number', 'mobile', 'mobile number', 'contact number'] },
  licence_number: {
    label: 'Licence number',
    category: 'licence',
    aliases: [
      'licence number', 'license number', 'licence no', 'license no', 'licence id', 'license id',
      'licence reference', 'license reference', 'licence ref', 'permit number', 'operator licence number',
    ],
  },
  licence_type: { label: 'Licence type', category: 'licence', aliases: ['licence type', 'license type', 'licence class', 'license class', 'permit type'] },
  issuing_authority: { label: 'Issuing authority', category: 'licence', aliases: ['issuing authority', 'issued by', 'licensing authority', 'regulator'] },
  licence_issue_date: {
    label: 'Licence issue date',
    category: 'date',
    aliases: ['licence issue date', 'license issue date', 'issue date', 'date of issue', 'issued on', 'valid from', 'licence start date', 'start date'],
  },
  licence_expiry_date: {
    label: 'Licence expiry date',
    category: 'date',
    aliases: [
      'licence expiry date', 'license expiry date', 'licence expiry', 'license expiry', 'expiry date', 'expiry',
      'expiration date', 'valid until', 'expires', 'expires on', 'valid to', 'licence valid until',
    ],
  },
  application_date: {
    label: 'Application date',
    category: 'date',
    aliases: ['application date', 'date of application', 'submitted on', 'submission date', 'date submitted', 'date signed'],
  },
  financial_year_end: {
    label: 'Financial year end',
    category: 'date',
    aliases: ['financial year end', 'fiscal year end', 'year end', 'year ended', 'period end', 'reporting period end', 'accounting period end'],
  },
  revenue: {
    label: 'Revenue',
    category: 'financial',
    aliases: ['revenue', 'annual revenue', 'total revenue', 'turnover', 'annual turnover', 'sales', 'net sales', 'total income', 'gross revenue', 'declared annual revenue', 'annual revenue declared'],
  },
  gross_profit: { label: 'Gross profit', category: 'financial', aliases: ['gross profit'] },
  operating_profit: { label: 'Operating profit', category: 'financial', aliases: ['operating profit', 'ebit', 'operating income'] },
  net_profit: { label: 'Net profit', category: 'financial', aliases: ['net profit', 'profit after tax', 'net income', 'profit for the year', 'net earnings', 'net profit after tax'] },
  total_assets: { label: 'Total assets', category: 'financial', aliases: ['total assets'] },
  total_liabilities: { label: 'Total liabilities', category: 'financial', aliases: ['total liabilities'] },
  net_assets: { label: 'Net assets / equity', category: 'financial', aliases: ['net assets', 'equity', 'total equity', 'shareholders equity', 'shareholders funds'] },
  cash: { label: 'Cash', category: 'financial', aliases: ['cash', 'cash at bank', 'cash and cash equivalents', 'cash balance', 'closing cash'] },
  debt: { label: 'Debt', category: 'financial', aliases: ['total debt', 'borrowings', 'loans outstanding', 'outstanding debt', 'bank loans'] },
  loan_amount: { label: 'Loan amount requested', category: 'financial', aliases: ['loan amount', 'amount requested', 'requested amount', 'facility amount', 'loan requested', 'loan amount requested'] },
  employees: { label: 'Employees', category: 'other', aliases: ['employees', 'number of employees', 'headcount', 'staff', 'employee count', 'staff count'] },
  vehicles: { label: 'Authorised vehicles', category: 'licence', aliases: ['vehicles', 'number of vehicles', 'authorised vehicles', 'fleet size', 'vehicles authorised'] },
  obligation: { label: 'Obligation', category: 'obligation', aliases: ['obligation', 'condition', 'requirement', 'covenant', 'undertaking'] },
};

/** Single generic words that are too ambiguous to match as a suffix of a longer label. */
const SUFFIX_MATCH_ALLOWED_SINGLE = new Set(['address', 'revenue', 'turnover', 'name']);

const ALIAS_INDEX: ReadonlyMap<string, string> = (() => {
  const index = new Map<string, string>();
  for (const [canonical, def] of Object.entries(CANONICAL_KEYS)) {
    for (const alias of def.aliases) index.set(alias, canonical);
  }
  return index;
})();

const SUFFIX_ALIASES: ReadonlyArray<[string, string]> = [...ALIAS_INDEX.entries()]
  .filter(([alias]) => alias.includes(' ') || SUFFIX_MATCH_ALLOWED_SINGLE.has(alias))
  .sort((a, b) => b[0].length - a[0].length);

function normalizeLabel(label: string): string {
  return label
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function slug(value: string): string {
  return normalizeLabel(value).replace(/ /g, '_').slice(0, 60) || 'unknown';
}

export interface CanonicalKeyResult {
  canonicalKey: string;
  /** Base key without qualifier, e.g. "revenue" for "revenue:fy2024". */
  baseKey: string;
  qualifier: string | null;
  known: boolean;
}

/**
 * Maps a free-text label to a canonical key. A trailing parenthetical is kept
 * as a qualifier so "Revenue (FY2024)" and "Revenue (FY2023)" stay distinct.
 */
export function toCanonicalKey(rawKey: string): CanonicalKeyResult {
  const match = /^(.*?)\s*\(([^)]{1,40})\)\s*$/.exec(rawKey.trim());
  const base = match?.[1] ? match[1] : rawKey;
  const qualifierRaw = match?.[2] ?? null;
  const normalized = normalizeLabel(base);

  let baseKey = ALIAS_INDEX.get(normalized) ?? null;
  if (!baseKey) {
    for (const [alias, canonical] of SUFFIX_ALIASES) {
      if (normalized.endsWith(` ${alias}`)) {
        baseKey = canonical;
        break;
      }
    }
  }
  const known = baseKey !== null;
  const resolvedBase = baseKey ?? slug(base);
  const qualifier = qualifierRaw ? slug(qualifierRaw) : null;
  return { canonicalKey: qualifier ? `${resolvedBase}:${qualifier}` : resolvedBase, baseKey: resolvedBase, qualifier, known };
}

export function labelForCanonicalKey(canonicalKey: string, fallbackLabel?: string): string {
  const [base = canonicalKey, qualifier] = canonicalKey.split(':');
  const def = CANONICAL_KEYS[base];
  const label = def?.label ?? fallbackLabel ?? base.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  return qualifier ? `${label} (${qualifier.replace(/_/g, ' ').toUpperCase()})` : label;
}

export function categoryForCanonicalKey(canonicalKey: string): FactCategory | null {
  const base = canonicalKey.split(':')[0] ?? canonicalKey;
  return CANONICAL_KEYS[base]?.category ?? null;
}

/* ------------------------------------------------------------------ */
/* Value parsing                                                       */
/* ------------------------------------------------------------------ */

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11,
  november: 11, dec: 12, december: 12,
};

function toIsoDate(year: number, month: number, day: number): string | null {
  if (year < 1800 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

/** Parses common date formats into ISO yyyy-mm-dd; null if no unambiguous date is present. */
export function parseDate(value: string): string | null {
  const text = value.trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1');

  let m = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(text);
  if (m) return toIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));

  m = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/.exec(text);
  if (m) return toIsoDate(Number(m[3]), Number(m[2]), Number(m[1])); // day-first

  m = /\b(\d{1,2})\s+([a-z]{3,9})\.?,?\s+(\d{4})\b/.exec(text);
  if (m && MONTHS[m[2] ?? ''] !== undefined) return toIsoDate(Number(m[3]), MONTHS[m[2] ?? ''] ?? 0, Number(m[1]));

  m = /\b([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/.exec(text);
  if (m && MONTHS[m[1] ?? ''] !== undefined) return toIsoDate(Number(m[3]), MONTHS[m[1] ?? ''] ?? 0, Number(m[2]));

  return null;
}

export interface MoneyValue {
  amount: number;
  currency: string | null;
}

const CURRENCY_PATTERNS: Array<[RegExp, string]> = [
  [/£|\bgbp\b/i, 'GBP'],
  [/€|\beur\b/i, 'EUR'],
  [/₹|\binr\b|\brs\.?\s/i, 'INR'],
  [/\$|\busd\b/i, 'USD'],
];

const MULTIPLIERS: Record<string, number> = {
  k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, bn: 1e9, b: 1e9, billion: 1e9,
};

/** Parses amounts like "£1,250,000", "GBP 1.25m", "(12,500)", "1 185 000.00". */
export function parseMoney(value: string): MoneyValue | null {
  const text = value.trim();
  const m = /(\()?\s*(-)?\s*(?:[£€$₹]\s*)?(\d{1,3}(?:[, ]\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(k|thousand|mn|m|million|bn|b|billion)?\b\s*(\))?/i.exec(
    text,
  );
  if (!m || !m[3]) return null;
  let amount = Number(m[3].replace(/[, ]/g, ''));
  if (!Number.isFinite(amount)) return null;
  const multiplier = m[4] ? MULTIPLIERS[m[4].toLowerCase()] : undefined;
  if (multiplier) amount *= multiplier;
  if (m[2] || (m[1] && m[5])) amount = -amount;
  const currency = CURRENCY_PATTERNS.find(([pattern]) => pattern.test(text))?.[1] ?? null;
  return { amount: Math.round(amount * 100) / 100, currency };
}

const NAME_TITLES = /\b(mr|mrs|ms|miss|mx|dr|prof|sir|dame)\b\.?/g;

export function normalizePersonName(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(NAME_TITLES, ' ')
    .replace(/[^a-z\s'-]/g, ' ')
    .replace(/['-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCompanyName(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\bpublic limited company\b/g, 'plc')
    .replace(/\blimited\b/g, 'ltd')
    .replace(/\bincorporated\b/g, 'inc')
    .replace(/\bcorporation\b/g, 'corp')
    .replace(/\bcompany\b/g, 'co')
    .replace(/\s+/g, ' ')
    .trim();
}

const ADDRESS_ABBREVIATIONS: Array<[RegExp, string]> = [
  [/\broad\b/g, 'rd'],
  [/\bstreet\b/g, 'st'],
  [/\bavenue\b/g, 'ave'],
  [/\blane\b/g, 'ln'],
  [/\bdrive\b/g, 'dr'],
  [/\bcourt\b/g, 'ct'],
  [/\bplace\b/g, 'pl'],
  [/\bsquare\b/g, 'sq'],
  [/\bunited kingdom\b/g, 'uk'],
];

export function normalizeAddress(value: string): string {
  let text = value.toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
  for (const [pattern, replacement] of ADDRESS_ABBREVIATIONS) text = text.replace(pattern, replacement);
  return text.replace(/\s+/g, ' ').trim();
}

export function normalizeIdentifier(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function looseValue(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').replace(/[.;,]+$/, '').trim();
}

const IDENTIFIER_KEYS = new Set(['licence_number', 'company_number', 'vat_number', 'postcode']);

/** Produces the comparison form of a value given its canonical key and category. */
export function normalizeValue(canonicalKey: string, category: FactCategory, value: string): string {
  const base = canonicalKey.split(':')[0] ?? canonicalKey;

  if (category === 'date' || CANONICAL_KEYS[base]?.category === 'date' || base === 'date_of_birth') {
    return parseDate(value) ?? looseValue(value);
  }
  if (category === 'financial') {
    const money = parseMoney(value);
    if (money) return `${money.amount.toFixed(2)}${money.currency ? ` ${money.currency}` : ''}`;
    return looseValue(value);
  }
  if (base === 'person_name') return normalizePersonName(value);
  if (base === 'company_name') return normalizeCompanyName(value);
  if (base === 'address' || category === 'address') return normalizeAddress(value);
  if (IDENTIFIER_KEYS.has(base)) return normalizeIdentifier(value);
  if (base === 'email') return value.trim().toLowerCase();
  if (base === 'phone') return value.replace(/[^\d+]/g, '');
  if (base === 'employees' || base === 'vehicles') {
    const n = parseMoney(value);
    return n ? String(n.amount) : looseValue(value);
  }
  return looseValue(value);
}

/** Infers a category from the canonical key, then from the value's shape. */
export function inferCategory(canonicalKey: string, value: string): FactCategory {
  const known = categoryForCanonicalKey(canonicalKey);
  if (known) return known;
  if (/\b(shall|must|is required to|are required to|undertakes? to|obliged to)\b/i.test(value)) return 'obligation';
  if (parseDate(value) && value.length <= 40) return 'date';
  if (/[£€$₹]|\b(gbp|usd|eur|inr)\b/i.test(value) && parseMoney(value)) return 'financial';
  if (/@/.test(value) && /\.[a-z]{2,}/i.test(value)) return 'contact';
  return 'other';
}

/* ------------------------------------------------------------------ */
/* Comparison                                                          */
/* ------------------------------------------------------------------ */

export type PairwiseComparison = 'equal' | 'partial' | 'different';

function tokenSet(value: string): Set<string> {
  return new Set(value.split(/\s+/).filter(Boolean));
}

/** Compares two normalised values of the same canonical attribute. */
export function compareNormalized(baseKey: string, a: string, b: string): PairwiseComparison {
  if (a === b) return 'equal';

  if (CANONICAL_KEYS[baseKey]?.category === 'financial') {
    const ma = parseMoney(a);
    const mb = parseMoney(b);
    if (ma && mb) {
      if (ma.currency && mb.currency && ma.currency !== mb.currency) return 'different';
      return Math.abs(ma.amount - mb.amount) < 0.005 ? 'equal' : 'different';
    }
  }

  if (baseKey === 'person_name' || baseKey === 'company_name' || baseKey === 'address') {
    const ta = tokenSet(a);
    const tb = tokenSet(b);
    const [small, large] = ta.size <= tb.size ? [ta, tb] : [tb, ta];
    if (small.size > 0 && [...small].every((t) => large.has(t))) return 'partial';
  }
  return 'different';
}

/** Relative difference between two amounts, as a percentage of the larger magnitude. */
export function percentDifference(a: number, b: number): number {
  const denominator = Math.max(Math.abs(a), Math.abs(b));
  return denominator === 0 ? 0 : (Math.abs(a - b) / denominator) * 100;
}
