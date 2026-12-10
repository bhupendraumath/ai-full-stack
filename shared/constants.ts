/**
 * Runtime constants shared by the client (pre-upload validation, UI hints)
 * and the server (authoritative validation). The server never trusts the
 * client's checks; these only keep both sides consistent.
 */

export const SUPPORTED_FORMATS = ['pdf', 'text', 'markdown', 'csv', 'docx', 'image'] as const;
export type DocumentFormat = (typeof SUPPORTED_FORMATS)[number];

/** Extension (lower-case, with dot) -> logical document format. */
export const EXTENSION_FORMATS: Readonly<Record<string, DocumentFormat>> = {
  '.pdf': 'pdf',
  '.txt': 'text',
  '.md': 'markdown',
  '.csv': 'csv',
  '.docx': 'docx',
  '.png': 'image',
  '.jpg': 'image',
  '.jpeg': 'image',
};

export const ACCEPTED_EXTENSIONS = Object.keys(EXTENSION_FORMATS);

export const UPLOAD_LIMITS = {
  /** Max bytes per file. Keep in sync with MAX_FILE_SIZE_MB on the server. */
  maxFileSizeBytes: 10 * 1024 * 1024,
  maxFilesPerUpload: 10,
} as const;

export const ANALYSIS_LIMITS = {
  minInstructionLength: 5,
  maxInstructionLength: 2000,
  maxDocumentsPerAnalysis: 12,
} as const;

export const EXAMPLE_INSTRUCTIONS: readonly string[] = [
  'Compare the information across all uploaded documents.',
  'Identify inconsistencies between the application form and supporting documents.',
  'Extract key dates, obligations, financial values, and missing information.',
  'Compare the financial position of the companies represented in the documents.',
  'Highlight discrepancies in names, addresses, licence details, or revenue figures.',
];
