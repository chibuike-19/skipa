// RFC 4180 CSV for the small files stores upload (weights, POS products) and the ones Skipa
// generates (sales and shift-close). Reading handles quoted fields with commas, doubled quotes and
// newlines and strips a UTF-8 BOM; writing quotes where needed and ends lines with CRLF.

/**
 * Write rows as CSV. A text cell that a spreadsheet would run as a formula (=, +, @, tab, CR) gets a
 * leading apostrophe; numbers like "-500.00" are left alone.
 */
export function writeCsv(rows: readonly (readonly (string | number)[])[]): string {
  const cell = (value: string | number) => {
    let text = String(value);
    if (/^[=+@\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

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
