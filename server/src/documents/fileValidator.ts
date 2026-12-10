import { extname } from 'node:path';
import { EXTENSION_FORMATS, type DocumentFormat } from '../../../shared/constants.js';
import type { UploadRejectionCode } from '../../../shared/types.js';

export interface IncomingFile {
  originalName: string;
  buffer: Buffer;
  /** Client-declared MIME type: informational only, never trusted. */
  declaredMimeType: string;
}

export type ValidationResult =
  | { ok: true; format: DocumentFormat; mimeType: string; text?: string }
  | { ok: false; code: UploadRejectionCode; message: string };

const MIME_BY_FORMAT: Record<DocumentFormat, string> = {
  pdf: 'application/pdf',
  text: 'text/plain',
  markdown: 'text/markdown',
  csv: 'text/csv',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  image: 'image/*',
};

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);
const ZIP_SIGNATURE = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

/** Known binary signatures that must never be accepted as "text". */
const BINARY_SIGNATURES: Buffer[] = [
  Buffer.from('%PDF-'),
  PNG_SIGNATURE,
  JPEG_SIGNATURE,
  ZIP_SIGNATURE,
  Buffer.from([0x47, 0x49, 0x46, 0x38]), // GIF
  Buffer.from([0x4d, 0x5a]), // Windows executable (MZ)
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]), // ELF
  Buffer.from([0x1f, 0x8b]), // gzip
];

function startsWith(buffer: Buffer, signature: Buffer): boolean {
  return buffer.length >= signature.length && buffer.subarray(0, signature.length).equals(signature);
}

function isPdf(buffer: Buffer): boolean {
  // The spec allows junk before the header; readers accept it within the first 1 KiB.
  return buffer.subarray(0, 1024).includes('%PDF-');
}

function isDocx(buffer: Buffer): boolean {
  // DOCX is a ZIP container; its central directory stores entry names uncompressed.
  return startsWith(buffer, ZIP_SIGNATURE) && buffer.includes('word/document.xml');
}

function detectImageMime(buffer: Buffer): string | null {
  if (startsWith(buffer, PNG_SIGNATURE)) return 'image/png';
  if (startsWith(buffer, JPEG_SIGNATURE)) return 'image/jpeg';
  return null;
}

/**
 * Decodes a buffer as UTF-8 (or UTF-16 with BOM) text, rejecting binary data.
 * Returns null when the content is not plausibly a text document.
 */
export function decodeTextBuffer(buffer: Buffer): string | null {
  if (BINARY_SIGNATURES.some((sig) => startsWith(buffer, sig))) return null;

  let text: string;
  try {
    if (buffer[0] === 0xff && buffer[1] === 0xfe) {
      text = new TextDecoder('utf-16le', { fatal: true }).decode(buffer.subarray(2));
    } else if (buffer[0] === 0xfe && buffer[1] === 0xff) {
      text = new TextDecoder('utf-16be', { fatal: true }).decode(buffer.subarray(2));
    } else {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    }
  } catch {
    return null;
  }

  if (text.includes('\u0000')) return null;
  // Reject content dominated by control characters (binary data that happens to be valid UTF-8).
  // eslint-disable-next-line no-control-regex
  const controlChars = text.match(/[\u0001-\u0008\u000E-\u001F\u007F]/g)?.length ?? 0;
  if (text.length > 0 && controlChars / text.length > 0.01) return null;
  return text.replace(/^﻿/, '');
}

/**
 * Validates one uploaded file: extension allow-list, non-empty, size, and
 * that the actual bytes match the claimed type (magic-number sniffing).
 * The client-declared MIME type is ignored for security decisions.
 */
export function validateFile(file: IncomingFile, maxBytes: number): ValidationResult {
  const extension = extname(file.originalName).toLowerCase();
  const format = EXTENSION_FORMATS[extension];

  if (!format) {
    return {
      ok: false,
      code: 'UNSUPPORTED_TYPE',
      message: `Unsupported file type "${extension || '(none)'}". Accepted: ${Object.keys(EXTENSION_FORMATS).join(', ')}.`,
    };
  }
  if (file.buffer.length === 0) {
    return { ok: false, code: 'EMPTY_FILE', message: 'The file is empty.' };
  }
  if (file.buffer.length > maxBytes) {
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      message: `File exceeds the ${(maxBytes / (1024 * 1024)).toFixed(0)} MB limit.`,
    };
  }

  switch (format) {
    case 'pdf':
      return isPdf(file.buffer)
        ? { ok: true, format, mimeType: MIME_BY_FORMAT.pdf }
        : { ok: false, code: 'CONTENT_MISMATCH', message: 'File has a .pdf extension but is not a valid PDF.' };
    case 'docx':
      return isDocx(file.buffer)
        ? { ok: true, format, mimeType: MIME_BY_FORMAT.docx }
        : { ok: false, code: 'CONTENT_MISMATCH', message: 'File has a .docx extension but is not a valid Word document.' };
    case 'image': {
      const mimeType = detectImageMime(file.buffer);
      return mimeType
        ? { ok: true, format, mimeType }
        : { ok: false, code: 'CONTENT_MISMATCH', message: 'File is not a valid PNG or JPEG image.' };
    }
    case 'text':
    case 'markdown':
    case 'csv': {
      const text = decodeTextBuffer(file.buffer);
      if (text === null) {
        return {
          ok: false,
          code: 'INVALID_ENCODING',
          message: 'File is not readable text (binary content or unsupported encoding; use UTF-8).',
        };
      }
      if (text.trim().length === 0) {
        return { ok: false, code: 'EMPTY_FILE', message: 'The file contains no text.' };
      }
      return { ok: true, format, mimeType: MIME_BY_FORMAT[format], text };
    }
  }
}
