// The chargeback answer (PY-06, PY-09, AD §6.6): one PDF with the receipt, the items as charged,
// the payment, the exit check log (who checked, when, the result) and any refund record. It holds
// no shopper name, phone or email: the receipt never had them. pdfkit's Helvetica, no fonts.
import PDFDocument from 'pdfkit';

import { formatNaira, kobo } from '@skipa/domain/money';
import { formatWatTime, watDate } from '@skipa/domain/time';

export interface EvidenceInput {
  disputeReference: string;
  storeName: string;
  branchName: string;
  receiptNumber: string;
  orderNumber: string;
  paystackReference: string;
  amountKobo: number;
  paidAt: Date;
  channel: string | null;
  cardBin: string | null;
  cardLast4: string | null;
  items: { name: string; quantity: number; unitPriceKobo: number; lineTotalKobo: number }[];
  exitChecks: {
    at: Date;
    checkerName: string;
    result: string | null;
    decision: string | undefined;
    notes: string | null;
  }[];
  refund: { status: string; amountKobo: number; method: string | null; paidAt: Date | null } | null;
  generatedAt: Date;
}

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 48;
const naira = (k: number) => formatNaira(kobo(k));
const when = (d: Date) => `${watDate(d)} ${formatWatTime(d)} WAT`;

const RESULT_LABEL: Record<string, string> = {
  clear: 'Cleared (not flagged)',
  match: 'Checked: items matched the receipt',
  mismatch: 'Checked: mismatch recorded',
  abandoned: 'Check not finished',
  invalid: 'Receipt not accepted',
};

export async function renderEvidencePdf(input: EvidenceInput): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGIN,
    info: {
      Title: `Chargeback response · ${input.receiptNumber}`,
      Producer: 'Skipa',
      Creator: 'Skipa',
    },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    doc.on('error', reject);
  });
  const width = A4.width - MARGIN * 2;
  const heading = (text: string) => {
    doc.moveDown(0.8).font('Helvetica-Bold').fontSize(12).fillColor('#111111').text(text);
    doc.moveDown(0.2).font('Helvetica').fontSize(10);
  };
  const row = (label: string, value: string) => {
    doc.font('Helvetica-Bold').text(`${label}: `, { continued: true });
    doc.font('Helvetica').text(value);
  };

  doc.font('Helvetica-Bold').fontSize(18).text('Chargeback response', { width });
  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor('#444444')
    .text(
      `${input.storeName}, ${input.branchName} · Dispute ${input.disputeReference} · generated ${when(input.generatedAt)}`,
      { width },
    );

  heading('Summary');
  doc.text(
    `The shopper scanned and paid for these goods in the store with Skipa, received the receipt ` +
      `below and left through the store's exit, where the receipt was checked. The payment was ` +
      `confirmed with Paystack before the receipt was issued.`,
    { width },
  );

  heading('Receipt');
  row('Receipt', input.receiptNumber);
  row('Order', input.orderNumber);
  row('Paid', when(input.paidAt));
  row('Amount', naira(input.amountKobo));

  heading('Payment');
  row('Paystack reference', input.paystackReference);
  row('Method', input.channel ?? 'card');
  if (input.cardBin !== null || input.cardLast4 !== null)
    row('Card', `${input.cardBin ?? '••••••'} •••• ${input.cardLast4 ?? '••••'}`);

  heading('Items as charged');
  for (const item of input.items)
    doc.text(
      `${item.quantity} × ${item.name} @ ${naira(item.unitPriceKobo)} = ${naira(item.lineTotalKobo)}`,
      { width },
    );
  doc.font('Helvetica-Bold').text(`Total ${naira(input.amountKobo)}`, { width });
  doc.font('Helvetica');

  heading('Exit checks');
  if (input.exitChecks.length === 0) doc.text('No exit check is recorded for this receipt.');
  for (const c of input.exitChecks)
    doc.text(
      `${when(c.at)} · ${c.checkerName} · ${RESULT_LABEL[c.result ?? ''] ?? c.result ?? 'open'}` +
        (c.notes ? ` · ${c.notes}` : ''),
      { width },
    );

  heading('Refund');
  if (input.refund === null) doc.text('No refund was requested for this order.');
  else {
    row('Status', input.refund.status);
    row('Amount', naira(input.refund.amountKobo));
    if (input.refund.paidAt !== null)
      row(
        'Paid back by the store',
        `${when(input.refund.paidAt)}${input.refund.method ? ` by ${input.refund.method}` : ''}`,
      );
  }

  doc.end();
  return done;
}
