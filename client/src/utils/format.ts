import type { Assessment, FactCategory, Severity } from '../../../shared/types';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function formatDuration(ms: number | null): string {
  if (ms === null) return '';
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export const ASSESSMENT_LABELS: Record<Assessment, string> = {
  consistent: 'Consistent',
  inconsistent: 'Inconsistent',
  partial: 'Partial match',
  single_source: 'Single source',
  informational: 'Compared',
};

export const SEVERITY_LABELS: Record<Severity, string> = { high: 'High', medium: 'Medium', low: 'Low' };

export const CATEGORY_LABELS: Record<FactCategory, string> = {
  identity: 'Identity',
  organisation: 'Organisation',
  address: 'Address',
  date: 'Date',
  financial: 'Financial',
  licence: 'Licence',
  obligation: 'Obligation',
  contact: 'Contact',
  other: 'Other',
};
