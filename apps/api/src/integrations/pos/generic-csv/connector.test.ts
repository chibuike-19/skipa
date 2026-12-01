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

describe('generic_csv sales and shift-close files (PO-03, PO-06)', () => {
  const sale = {
    idempotencyKey: 'sale:o1',
    receiptNumber: 'R-LK-00012',
    branchCode: 'LK',
    tillId: 'SKIPA',
    paidAt: '2026-12-02T09:15:00Z',
    lines: [
      {
        posProductId: 'P-1',
        barcode: '6156000231187',
        quantity: 2,
        unitPriceKobo: 40_000,
        lineTotalKobo: 80_000,
      },
      {
        posProductId: 'P-2',
        barcode: null,
        quantity: 1,
        unitPriceKobo: 125_050,
        lineTotalKobo: 125_050,
      },
    ],
    totalKobo: 205_050,
    tenders: [{ channel: 'card' as const, amountKobo: 205_050, reference: 'SKP-abc' }],
  };
  const refund = {
    idempotencyKey: 'refund:r1',
    originalReceiptNumber: 'R-LK-00012',
    branchCode: 'LK',
    tillId: 'SKIPA',
    refundedAt: '2026-12-02T15:00:00Z',
    reason: 'refund' as const,
    lines: sale.lines,
    totalKobo: 205_050,
    method: 'bank_transfer',
  };

  it('writes one row per line in WAT with naira amounts', async () => {
    if (!genericCsv.buildSalesFile) throw new Error('generic_csv builds sales files');
    const file = await genericCsv.buildSalesFile(ctx, '2026-12-02', [sale, refund]);
    expect(file.filename).toBe('skipa-sales-LK-2026-12-02.csv');
    expect(file.rowCount).toBe(4);
    expect(file.body.toString('utf8').split('\r\n')).toEqual([
      'receipt_number,branch_code,till_id,paid_at_wat,pos_product_id,barcode,quantity,unit_price_naira,line_total_naira,tender_channel,tender_reference,type',
      'R-LK-00012,LK,SKIPA,2026-12-02 10:15:00,P-1,6156000231187,2,400.00,800.00,card,SKP-abc,sale',
      'R-LK-00012,LK,SKIPA,2026-12-02 10:15:00,P-2,,1,1250.50,1250.50,card,SKP-abc,sale',
      'R-LK-00012,LK,SKIPA,2026-12-02 16:00:00,P-1,6156000231187,2,400.00,800.00,bank_transfer,refund:r1,refund',
      'R-LK-00012,LK,SKIPA,2026-12-02 16:00:00,P-2,,1,1250.50,1250.50,bank_transfer,refund:r1,refund',
      '',
    ]);
  });

  it('writes the shift-close totals', async () => {
    if (!genericCsv.buildShiftClose) throw new Error('generic_csv builds shift-close files');
    const file = await genericCsv.buildShiftClose(ctx, '2026-12-02', {
      date: '2026-12-02',
      branchCode: 'LK',
      tillId: 'SKIPA',
      sales: { count: 1, amountKobo: 205_050 },
      byChannel: [
        { channel: 'card', count: 1, amountKobo: 205_050 },
        { channel: 'bank_transfer', count: 0, amountKobo: 0 },
        { channel: 'ussd', count: 0, amountKobo: 0 },
      ],
      refunds: { count: 1, amountKobo: 205_050 },
      itemsSold: 3,
    });
    expect(file.filename).toBe('skipa-shift-close-LK-2026-12-02.csv');
    expect(file.body.toString('utf8').split('\r\n')).toEqual([
      'business_date,branch_code,till_id,line,channel,count,amount_naira',
      '2026-12-02,LK,SKIPA,sales,,1,2050.50',
      '2026-12-02,LK,SKIPA,channel,card,1,2050.50',
      '2026-12-02,LK,SKIPA,channel,bank_transfer,0,0.00',
      '2026-12-02,LK,SKIPA,channel,ussd,0,0.00',
      '2026-12-02,LK,SKIPA,refunds,,1,2050.50',
      '2026-12-02,LK,SKIPA,items_sold,,3,',
      '',
    ]);
  });
});
