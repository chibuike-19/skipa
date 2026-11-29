// generic_csv (AD §6.7, file mode): stores export a product file from their POS and upload it.
// Column spec: docs/pos/generic_csv.md. Prices are naira with up to 2 decimals, converted to kobo
// without floating point.
import { MoneyError, parseNaira } from '@skipa/domain/money';
import type { PosProduct, PosRowError } from '@skipa/domain/pos';

import { readCsvTable } from '../../../platform/csv.ts';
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
};
