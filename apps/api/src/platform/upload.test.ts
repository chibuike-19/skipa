import { describe, expect, it } from 'vitest';

import { parseCsv, readCsvTable } from './csv.ts';
import { boundaryOf, MultipartError, parseMultipart, singleFile } from './multipart.ts';

function form(boundary: string, parts: { name: string; filename?: string; body: string }[]) {
  const chunks = parts.map(
    (p) =>
      `--${boundary}\r\nContent-Disposition: form-data; name="${p.name}"${
        p.filename === undefined ? '' : `; filename="${p.filename}"`
      }\r\n${p.filename === undefined ? '' : 'Content-Type: text/csv\r\n'}\r\n${p.body}\r\n`,
  );
  return Buffer.from(`${chunks.join('')}--${boundary}--\r\n`);
}

describe('multipart', () => {
  it('reads the file part, keeping its bytes exactly', () => {
    const body = form('XyZ', [
      { name: 'note', body: 'hello' },
      { name: 'file', filename: 'w.csv', body: 'barcode,weight_grams\r\n123,45\r\n' },
    ]);
    const file = singleFile('multipart/form-data; boundary=XyZ', body);
    expect(file).toMatchObject({ field: 'file', filename: 'w.csv', contentType: 'text/csv' });
    expect(file.data.toString()).toBe('barcode,weight_grams\r\n123,45\r\n');
  });

  it('accepts a quoted boundary', () => {
    expect(boundaryOf('multipart/form-data; boundary="a b"')).toBe('a b');
  });

  it('refuses other content types, missing or repeated file parts and broken bodies', () => {
    expect(() => boundaryOf('application/json')).toThrow(MultipartError);
    expect(() =>
      singleFile('multipart/form-data; boundary=b', form('b', [{ name: 'other', body: 'x' }])),
    ).toThrow(MultipartError);
    const twice = form('b', [
      { name: 'file', filename: 'a', body: '1' },
      { name: 'file', filename: 'b', body: '2' },
    ]);
    expect(() => singleFile('multipart/form-data; boundary=b', twice)).toThrow(MultipartError);
    expect(() => parseMultipart(Buffer.from('--b\r\nno end'), 'b')).toThrow(MultipartError);
  });
});

describe('csv', () => {
  it('handles quotes, commas, doubled quotes, CRLF, a BOM and blank lines', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\n\n"multi\nline",2\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['multi\nline', '2'],
    ]);
  });

  it('keys rows by header with spreadsheet line numbers', () => {
    const table = readCsvTable('Barcode , WEIGHT_GRAMS\n123,45\n456,\n', [
      'barcode',
      'weight_grams',
    ]);
    expect(table.records).toEqual([
      { line: 2, values: { barcode: '123', weight_grams: '45' } },
      { line: 3, values: { barcode: '456', weight_grams: '' } },
    ]);
    expect(() => readCsvTable('barcode\n1\n', ['barcode', 'weight_grams'])).toThrow(/weight_grams/);
  });
});
