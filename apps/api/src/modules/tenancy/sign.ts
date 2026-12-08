// The printable A4 entrance sign (SD-08): the store's name in its brand colour, a large standard
// black-on-white QR (never branded, so every phone reads it), the location and code, and
// "Powered by Skipa" (BR-08). pdfkit's built-in Helvetica keeps the file small and font-free.
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

export interface SignInput {
  url: string;
  code: string;
  storeName: string;
  branchName: string;
  locationLabel: string;
  primary: string;
  onPrimary: string;
}

/** The sign's fixed words, shared with the on-screen preview (gap 37). */
export const SIGN_TEXT = {
  heading: 'Scan to shop with your phone',
  subheading: 'Scan, pay on your phone, show your receipt at the exit. No queue.',
  footer: 'Powered by Skipa',
} as const;

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 48;

export async function renderQrSign(input: SignInput): Promise<Buffer> {
  // Error correction M and a quiet zone of 4 modules: the standard for printed codes.
  const qrPng = await QRCode.toBuffer(input.url, {
    errorCorrectionLevel: 'M',
    margin: 4,
    width: 1200,
    color: { dark: '#000000', light: '#FFFFFF' },
  });

  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGIN,
    info: {
      Title: `${input.storeName} · ${input.locationLabel}`,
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

  // Brand band with the store name.
  doc.rect(0, 0, A4.width, 150).fill(input.primary);
  doc
    .fillColor(input.onPrimary)
    .font('Helvetica-Bold')
    .fontSize(34)
    .text(input.storeName, MARGIN, 44, { width, align: 'center' });
  doc.font('Helvetica').fontSize(16).text(input.branchName, MARGIN, 92, { width, align: 'center' });

  doc
    .fillColor('#111111')
    .font('Helvetica-Bold')
    .fontSize(30)
    .text(SIGN_TEXT.heading, MARGIN, 186, { width, align: 'center' });
  doc.font('Helvetica').fontSize(15).fillColor('#333333').text(SIGN_TEXT.subheading, MARGIN, 230, {
    width,
    align: 'center',
  });

  const qrSize = 360;
  doc.image(qrPng, (A4.width - qrSize) / 2, 280, { width: qrSize, height: qrSize });

  doc
    .fillColor('#111111')
    .font('Helvetica-Bold')
    .fontSize(16)
    .text(input.locationLabel, MARGIN, 660, { width, align: 'center' });
  doc
    .font('Helvetica')
    .fontSize(11)
    .fillColor('#555555')
    .text(`${input.code}  ·  ${input.url}`, MARGIN, 686, { width, align: 'center' });

  doc
    .fontSize(11)
    .fillColor('#555555')
    .text(SIGN_TEXT.footer, MARGIN, A4.height - MARGIN - 14, { width, align: 'center' });

  doc.end();
  return done;
}
