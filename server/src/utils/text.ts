/**
 * Normalises extracted text so downstream chunking and quote verification are
 * deterministic: unified newlines, Unicode NFC, no control characters (except
 * tab/newline), trimmed line ends, and at most one blank line in a row.
 */
export function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/^﻿/, '')
    .replace(/\r\n?/g, '\n')
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Collapses whitespace and lower-cases, for tolerant substring matching. */
export function looseText(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, Math.max(0, max - 1))}…`;
}

/**
 * Makes a user-supplied file name safe to store and display. It is never used
 * to build a filesystem path (uploads are kept in memory only).
 */
export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const cleaned = base
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F<>:"|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const limited = cleaned.length > 150 ? cleaned.slice(cleaned.length - 150) : cleaned;
  return limited || 'unnamed';
}
