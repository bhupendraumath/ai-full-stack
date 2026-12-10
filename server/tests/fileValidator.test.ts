import { describe, expect, it } from 'vitest';
import { decodeTextBuffer, validateFile } from '../src/documents/fileValidator.js';

const MB = 1024 * 1024;
const file = (originalName: string, content: Buffer | string) => ({
  originalName,
  buffer: Buffer.isBuffer(content) ? content : Buffer.from(content),
  declaredMimeType: 'application/octet-stream',
});

describe('validateFile', () => {
  it('accepts a real PDF by its magic number', () => {
    const result = validateFile(file('report.pdf', '%PDF-1.7\n...'), MB);
    expect(result).toMatchObject({ ok: true, format: 'pdf', mimeType: 'application/pdf' });
  });

  it('rejects a text file disguised with a .pdf extension', () => {
    const result = validateFile(file('scan.pdf', 'just some text'), MB);
    expect(result).toMatchObject({ ok: false, code: 'CONTENT_MISMATCH' });
  });

  it('rejects unsupported extensions regardless of declared MIME type', () => {
    const result = validateFile({ ...file('payload.exe', 'MZ...'), declaredMimeType: 'text/plain' }, MB);
    expect(result).toMatchObject({ ok: false, code: 'UNSUPPORTED_TYPE' });
  });

  it('rejects empty and whitespace-only files', () => {
    expect(validateFile(file('empty.txt', ''), MB)).toMatchObject({ ok: false, code: 'EMPTY_FILE' });
    expect(validateFile(file('blank.csv', '  \n \n'), MB)).toMatchObject({ ok: false, code: 'EMPTY_FILE' });
  });

  it('rejects files over the size limit', () => {
    const result = validateFile(file('big.txt', 'a'.repeat(2048)), 1024);
    expect(result).toMatchObject({ ok: false, code: 'FILE_TOO_LARGE' });
  });

  it('rejects binary content in a .txt file', () => {
    const result = validateFile(file('binary.txt', Buffer.from([0x42, 0x00, 0x01, 0xff, 0xfe])), MB);
    expect(result).toMatchObject({ ok: false, code: 'INVALID_ENCODING' });
  });

  it('rejects a PNG renamed to .csv', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    expect(validateFile(file('data.csv', png), MB)).toMatchObject({ ok: false, code: 'INVALID_ENCODING' });
  });

  it('accepts PNG and JPEG images only when the signature matches', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01]);
    expect(validateFile(file('scan.PNG', png), MB)).toMatchObject({ ok: true, format: 'image', mimeType: 'image/png' });
    expect(validateFile(file('photo.jpg', 'not a jpeg'), MB)).toMatchObject({ ok: false, code: 'CONTENT_MISMATCH' });
  });

  it('requires a DOCX to be a ZIP containing word/document.xml', () => {
    const zipWithoutWord = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('xl/workbook.xml')]);
    expect(validateFile(file('letter.docx', zipWithoutWord), MB)).toMatchObject({ ok: false, code: 'CONTENT_MISMATCH' });
  });
});

describe('decodeTextBuffer', () => {
  it('strips a UTF-8 BOM and keeps non-ASCII characters', () => {
    expect(decodeTextBuffer(Buffer.from('﻿Revenue: £1,250,000', 'utf8'))).toBe('Revenue: £1,250,000');
  });

  it('decodes UTF-16LE with BOM', () => {
    const buf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Name: Ada', 'utf16le')]);
    expect(decodeTextBuffer(buf)).toBe('Name: Ada');
  });
});
