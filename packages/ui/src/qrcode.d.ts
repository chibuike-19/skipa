// The part of `qrcode` (1.5.4, no bundled types) the exit QR uses.
declare module 'qrcode' {
  export interface QRCode {
    modules: { size: number; get(row: number, col: number): number | boolean };
  }
  export function create(
    text: string,
    options?: { errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' },
  ): QRCode;
}
