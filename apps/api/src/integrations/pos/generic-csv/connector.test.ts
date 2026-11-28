import type { PosProduct, PosRowError } from '@skipa/domain/pos';
import { describe, expect, it } from 'vitest';

import { PosFileHeaderError } from '../connector.ts';
import { genericCsv } from './connector.ts';

const ctx = { organisationId: 'org', config: {}, now: new Date('2026-11-29T10:00:00Z') };
const HEADER = 'pos_product_id,barcode,name,department,branch_code,price_naira,stock_qty,active';

async function parse(text: string) {
  const out: (PosProduct | PosRowError)[] = [];
  if (!genericCsv.parseProductFile) throw new Error('generic_csv reads product files');
  for await (const row of genericCsv.parseProductFile(ctx, Buffer.from(text))) out.push(row);
  return out;
}

describe('generic_csv product files', () => {
  it('maps the v1 columns to the shared format, prices in kobo', async () => {
    const rows = await parse(
      [
        HEADER,
        'P-1,4006381333931,Malt drink 33 cl,DRINKS,lk,400.00,12,true',
        'P-2,,"Rice, long grain 5 kg",,LK,"12,500.5",,',
      ].join('\r\n'),
    );
    expect(rows).toEqual([
      {
        posProductId: 'P-1',
        barcode: '4006381333931',
        name: 'Malt drink 33 cl',
        department: 'DRINKS',
        branchCode: 'LK',
        priceKobo: 40_000,
        stockQty: 12,
        active: true,
        variablePrice: false,
        soldByWeight: false,
      },
      {
        posProductId: 'P-2',
        barcode: null,
        name: 'Rice, long grain 5 kg',
        department: null,
        branchCode: 'LK',
        priceKobo: 1_250_050,
        stockQty: null,
        active: true,
        variablePrice: false,
        soldByWeight: false,
      },
    ]);
  });

  it('reads the optional variable_price and sold_by_weight columns', async () => {
    const rows = await parse(
      [`${HEADER},variable_price,sold_by_weight`, 'P-1,,Tomatoes,FRESH,LK,0,,yes,1,y'].join('\n'),
    );
    expect(rows[0]).toMatchObject({ priceKobo: 0, variablePrice: true, soldByWeight: true });
  });

  it('reports bad rows with the line people see in a spreadsheet', async () => {
    const rows = await parse(
      [
        HEADER,
        'P-1,,A,,LK,abc,1,true',
        'P-2,,B,,LK,1.234,1,true',
        'P-3,,C,,LK,10,1.5,true',
        'P-4,,D,,LK,10,1,maybe',
        'P-5,,E,,LK,-10,1,true',
      ].join('\n'),
    );
    expect(rows).toEqual([
      { row: 2, error: 'price_naira is not an amount like 1250.50' },
      { row: 3, error: 'price_naira is not an amount like 1250.50' },
      { row: 4, error: 'stock_qty must be a whole number' },
      { row: 5, error: 'active must be true or false' },
      { row: 6, error: 'price_naira is not an amount like 1250.50' },
    ]);
  });

  it('rejects a file without the required columns', async () => {
    await expect(parse('barcode,price\n1,2')).rejects.toBeInstanceOf(PosFileHeaderError);
  });

  it('has nothing to connect to', async () => {
    await expect(genericCsv.testConnection(ctx)).resolves.toMatchObject({ ok: true });
  });
});
