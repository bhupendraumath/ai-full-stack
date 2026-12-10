import { parse } from 'csv-parse/sync';
import { decodeTextBuffer } from '../fileValidator.js';
import { ExtractionError, type ExtractionInput, type ExtractionOutput, type Extractor } from './types.js';

const MAX_ROWS = 20_000;

function cell(value: string | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * Converts a CSV into line-oriented "Label: value" text so each value keeps
 * its row/column meaning when quoted as evidence:
 *  - 2-column files (label, value) become "Label: value".
 *  - Wider tables become "RowLabel (ColumnHeader): value" per cell.
 */
export function csvToText(records: string[][]): { text: string; warnings: string[] } {
  const warnings: string[] = [];
  const rows = records.filter((r) => r.some((c) => cell(c) !== ''));
  if (rows.length === 0) throw new ExtractionError('CSV file contains no data rows.');

  let data = rows;
  if (rows.length > MAX_ROWS) {
    warnings.push(`CSV has ${rows.length} rows; only the first ${MAX_ROWS} were processed.`);
    data = rows.slice(0, MAX_ROWS);
  }

  const [header = [], ...body] = data;
  const headers = header.map(cell);
  const lines: string[] = [];

  if (headers.length <= 2) {
    // Treat as key/value pairs. Keep the header row too if it looks like data.
    const looksLikeHeader = /^(field|key|metric|item|attribute|name|label)$/i.test(headers[0] ?? '');
    for (const row of looksLikeHeader ? body : data) {
      const label = cell(row[0]);
      const value = cell(row[1]);
      if (label && value) lines.push(`${label}: ${value}`);
      else if (label) lines.push(label);
    }
  } else {
    body.forEach((row, index) => {
      const rowLabel = cell(row[0]) || `Row ${index + 2}`;
      for (let col = 1; col < headers.length; col += 1) {
        const value = cell(row[col]);
        if (value) lines.push(`${rowLabel} (${headers[col] || `Column ${col + 1}`}): ${value}`);
      }
    });
  }

  if (lines.length === 0) throw new ExtractionError('CSV file contains no usable values.');
  return { text: lines.join('\n'), warnings };
}

export const csvExtractor: Extractor = {
  formats: ['csv'],
  async extract(input: ExtractionInput): Promise<ExtractionOutput> {
    const raw = input.text ?? decodeTextBuffer(input.buffer);
    if (raw === null) throw new ExtractionError('CSV file is not readable UTF-8 text.');

    let records: string[][];
    try {
      records = parse(raw, {
        bom: true,
        relax_column_count: true,
        relax_quotes: true,
        skip_empty_lines: true,
        trim: true,
      }) as string[][];
    } catch (error) {
      throw new ExtractionError(`CSV could not be parsed: ${error instanceof Error ? error.message : 'invalid format'}`);
    }

    const { text, warnings } = csvToText(records);
    return { pages: [{ page: null, text }], pageCount: null, warnings };
  },
};
