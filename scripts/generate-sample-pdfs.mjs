// Generates the synthetic sample PDFs in /samples without any dependencies.
// Writes minimal, standards-compliant PDF 1.4 files (Helvetica, WinAnsi) with
// a correct xref table, so any PDF reader or parser can open them.
// Usage: node scripts/generate-sample-pdfs.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function escapePdfText(line) {
  return line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function pageStream(lines) {
  const body = lines
    .map((line, i) => {
      const bold = line.startsWith('# ');
      const text = escapePdfText(bold ? line.slice(2) : line);
      return `${i === 0 ? '' : 'T* '}/${bold ? 'F2 13' : 'F1 11'} Tf (${text}) Tj`;
    })
    .join('\n');
  return `BT\n16 TL\n56 790 Td\n${body}\nET`;
}

/** @param {string[][]} pages lines per page; "# " prefix = bold heading */
function buildPdf(pages, title) {
  const objects = [];
  const add = (content) => {
    objects.push(content);
    return objects.length;
  };

  const catalogId = add(null);
  const pagesId = add(null);
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const boldFontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const infoId = add(`<< /Title (${escapePdfText(title)}) /Producer (workbench sample generator) >>`);

  const pageIds = pages.map((lines) => {
    const stream = pageStream(lines);
    const streamId = add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
    return add(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Contents ${streamId} 0 R ` +
        `/Resources << /Font << /F1 ${fontId} 0 R /F2 ${boldFontId} 0 R >> >> >>`,
    );
  });

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets = [];
  objects.forEach((content, index) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${index + 1} 0 obj\n${content}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

const SAMPLES = [
  {
    file: 'samples/application-review/02_company_registration.pdf',
    title: 'Company Registration Extract (synthetic)',
    pages: [
      [
        '# COMPANIES REGISTRY OF NORTHGATE',
        '# Company Registration Extract',
        'SYNTHETIC SAMPLE. Fictional data for testing only.',
        '',
        'Company name: Mercer Logistics Limited',
        'Company number: 08451277',
        'Date of incorporation: 12 March 2015',
        'Registered office address: 41 Harbour View Road, Portsmouth, PO1 3AB',
        'Director: Jonathan Mercer',
        'Company status: Active',
        'Nature of business: Freight transport by road',
        'Accounts made up to: 31 March 2025',
        'Turnover: GBP 1,185,000',
        '',
        'This extract was produced from the register on 15 August 2025.',
      ],
    ],
  },
  {
    file: 'samples/application-review/03_trade_licence.pdf',
    title: 'Goods Vehicle Operator Licence (synthetic)',
    pages: [
      [
        '# NORTHGATE MUNICIPAL LICENSING OFFICE',
        '# Goods Vehicle Operator Licence Certificate',
        'SYNTHETIC SAMPLE. Fictional data for testing only.',
        '',
        'Licence holder: Jonathon Mercer',
        'Trading name: Mercer Logistics Ltd',
        'Licence number: TL-2024-55817',
        'Licence type: Standard National',
        'Operating address: 14 Harbour View Road, Portsmouth, PO1 3AB',
        'Issue date: 01/07/2021',
        'Expiry date: 30/06/2025',
        'Authorised vehicles: 15',
        'Issuing authority: Northgate Municipal Licensing Office',
      ],
      [
        '# Licence conditions',
        '1. The licence holder must maintain all vehicles in a fit and serviceable condition.',
        '2. The licence holder shall keep driver hours records for a minimum of 15 months.',
        '3. The licence holder must notify the licensing office within 28 days of any change of address.',
        '4. Public liability insurance of at least GBP 5,000,000 must be held at all times.',
        '',
        'Page 2 of 2',
      ],
    ],
  },
];

for (const sample of SAMPLES) {
  const target = resolve(root, sample.file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, buildPdf(sample.pages, sample.title));
  console.log(`wrote ${sample.file}`);
}

// Deliberately broken inputs for the error-handling demo.
const invalidDir = resolve(root, 'samples/invalid');
mkdirSync(invalidDir, { recursive: true });
writeFileSync(resolve(invalidDir, 'corrupted.pdf'), Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog \n% truncated, no xref, no trailer\n', 'latin1'));
console.log('wrote samples/invalid/corrupted.pdf');
