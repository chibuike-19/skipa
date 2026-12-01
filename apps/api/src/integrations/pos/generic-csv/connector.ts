// generic_csv (AD §6.7, file mode): stores export a product file from their POS and upload it, and
// import the sales/refunds and shift-close files Skipa generates at 23:30 WAT. Column spec:
// docs/pos/generic_csv.md. Prices are naira with up to 2 decimals, converted without floating
// point.
import { kobo, MoneyError, nairaDecimal, parseNaira } from '@skipa/domain/money';
import type { PosProduct, PosRefund, PosRowError, PosSale } from '@skipa/domain/pos';
import { watDateTime } from '@skipa/domain/time';

import { readCsvTable, writeCsv } from '../../../platform/csv.ts';
import { PosFileHeaderError, type PosConnector } from '../connector.ts';

export const PRODUCT_COLUMNS = [
  'pos_product_id',
  'barcode',
  'name',
  'department',
  'branch_code',
  'price_naira',
  'stock_qty',
  'active',
] as const;

/** Optional columns: a POS that knows these can say so; otherwise both are false. */
export const OPTIONAL_COLUMNS = ['variable_price', 'sold_by_weight'] as const;

const TRUE = new Set(['true', 'yes', 'y', '1']);
const FALSE = new Set(['false', 'no', 'n', '0']);

function flag(value: string | undefined, fallback: boolean): boolean | null {
  const v = (value ?? '').trim().toLowerCase();
  if (v === '') return fallback;
  if (TRUE.has(v)) return true;
  if (FALSE.has(v)) return false;
  return null;
}

export function parseProductRow(
  line: number,
  values: Record<string, string>,
): PosProduct | PosRowError {
  const get = (key: string) => (values[key] ?? '').trim();
  let priceKobo: number;
  try {
    priceKobo = parseNaira(get('price_naira'));
  } catch (error) {
    if (error instanceof MoneyError)
      return { row: line, error: 'price_naira is not an amount like 1250.50' };
    throw error;
  }
  const stockText = get('stock_qty');
  const stockQty = stockText === '' ? null : Number(stockText);
  if (stockQty !== null && !Number.isSafeInteger(stockQty))
    return { row: line, error: 'stock_qty must be a whole number' };
  const active = flag(values.active, true);
  const variablePrice = flag(values.variable_price, false);
  const soldByWeight = flag(values.sold_by_weight, false);
  if (active === null) return { row: line, error: 'active must be true or false' };
  if (variablePrice === null) return { row: line, error: 'variable_price must be true or false' };
  if (soldByWeight === null) return { row: line, error: 'sold_by_weight must be true or false' };
  const barcode = get('barcode');
  const department = get('department');
  return {
    posProductId: get('pos_product_id'),
    barcode: barcode === '' ? null : barcode,
    name: get('name'),
    department: department === '' ? null : department,
    branchCode: get('branch_code').toUpperCase(),
    priceKobo,
    stockQty,
    active,
    variablePrice,
    soldByWeight,
  };
}

export const SALES_COLUMNS = [
  'receipt_number',
  'branch_code',
  'till_id',
  'paid_at_wat',
  'pos_product_id',
  'barcode',
  'quantity',
  'unit_price_naira',
  'line_total_naira',
  'tender_channel',
  'tender_reference',
  'type',
] as const;

export const SHIFT_CLOSE_COLUMNS = [
  'business_date',
  'branch_code',
  'till_id',
  'line',
  'channel',
  'count',
  'amount_naira',
] as const;

const naira = (amount: number) => nairaDecimal(kobo(amount));

/** One row per line. Refunds and chargebacks repeat the original receipt number. */
export function salesRows(items: readonly (PosSale | PosRefund)[]): string[][] {
  const rows: string[][] = [];
  for (const item of items) {
    const sale = 'receiptNumber' in item;
    const tender = sale ? item.tenders[0] : undefined;
    for (const line of item.lines)
      rows.push([
        sale ? item.receiptNumber : item.originalReceiptNumber,
        item.branchCode,
        item.tillId,
        watDateTime(new Date(sale ? item.paidAt : item.refundedAt)),
        line.posProductId,
        line.barcode ?? '',
        String(line.quantity),
        naira(line.unitPriceKobo),
        naira(line.lineTotalKobo),
        sale ? (tender?.channel ?? '') : item.method,
        sale ? (tender?.reference ?? '') : item.idempotencyKey,
        sale ? 'sale' : item.reason,
      ]);
  }
  return rows;
}

export const genericCsv: PosConnector = {
  key: 'generic_csv',
  mode: 'file',
  capabilities: {
    pullCatalogue: false,
    pushWebhook: false,
    postSale: false,
    postRefund: false,
    shiftClose: 'file',
  },
  testConnection() {
    return Promise.resolve({ ok: true, detail: 'file mode: nothing to connect to' });
  },
  async *parseProductFile(_ctx, file) {
    let table;
    try {
      table = readCsvTable(file.toString('utf8'), PRODUCT_COLUMNS);
    } catch (error) {
      throw new PosFileHeaderError(error instanceof Error ? error.message : 'unreadable CSV');
    }
    for (const { line, values } of table.records) {
      yield parseProductRow(line, values);
    }
    // An async generator keeps the interface open to streaming larger files later.
    await Promise.resolve();
  },
  buildSalesFile(_ctx, date, items) {
    const rows = salesRows(items);
    const branch = items[0]?.branchCode ?? 'ALL';
    return Promise.resolve({
      filename: `skipa-sales-${branch}-${date}.csv`,
      contentType: 'text/csv; charset=utf-8',
      body: Buffer.from(writeCsv([[...SALES_COLUMNS], ...rows]), 'utf8'),
      rowCount: rows.length,
    });
  },
  buildShiftClose(_ctx, date, report) {
    const head = [date, report.branchCode, report.tillId];
    const rows = [
      [...head, 'sales', '', String(report.sales.count), naira(report.sales.amountKobo)],
      ...report.byChannel.map((c) => [
        ...head,
        'channel',
        c.channel,
        String(c.count),
        naira(c.amountKobo),
      ]),
      [...head, 'refunds', '', String(report.refunds.count), naira(report.refunds.amountKobo)],
      [...head, 'items_sold', '', String(report.itemsSold), ''],
    ];
    return Promise.resolve({
      filename: `skipa-shift-close-${report.branchCode}-${date}.csv`,
      contentType: 'text/csv; charset=utf-8',
      body: Buffer.from(writeCsv([[...SHIFT_CLOSE_COLUMNS], ...rows]), 'utf8'),
      rowCount: rows.length,
    });
  },
};
