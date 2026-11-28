// RFC 4180 CSV reading for the small files stores upload (weights, POS products). Handles quoted
// fields with commas, doubled quotes and newlines; strips a UTF-8 BOM.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const input = text.startsWith('﻿') ? text.slice(1) : text;
  for (let i = 0; i < input.length; i++) {
    const c = input.charAt(i);
    if (quoted) {
      if (c === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === '') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && input[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Blank lines are not rows.
  return rows.filter((r) => !(r.length === 1 && r[0]?.trim() === ''));
}

export interface CsvTable {
  header: string[];
  /** 1-based line numbers as people see them in a spreadsheet (header is line 1). */
  records: { line: number; values: Record<string, string> }[];
}

/** Rows keyed by the (lower-cased, trimmed) header. Throws if a required column is missing. */
export function readCsvTable(text: string, required: readonly string[]): CsvTable {
  const [headerRow, ...rows] = parseCsv(text);
  const header = (headerRow ?? []).map((h) => h.trim().toLowerCase());
  const missing = required.filter((r) => !header.includes(r));
  if (missing.length > 0) throw new Error(`missing column(s): ${missing.join(', ')}`);
  return {
    header,
    records: rows.map((values, index) => ({
      line: index + 2,
      values: Object.fromEntries(header.map((h, i) => [h, (values[i] ?? '').trim()])),
    })),
  };
}
