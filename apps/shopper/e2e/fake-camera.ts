// A fake camera for journeys (brief §11): getUserMedia returns a canvas that shows an EAN-13 drawn
// from its digits, and the built-in BarcodeDetector is removed so the zxing reader runs. Pass
// `fakeCamera` to page.addInitScript, then `show(page, code)` puts a label in front of it.
import type { Page } from '@playwright/test';

/** EAN-13 → bars, drawn into a canvas; getUserMedia returns its stream. Runs in the page. */
export function fakeCamera(): void {
  const L = [
    '0001101',
    '0011001',
    '0010011',
    '0111101',
    '0100011',
    '0110001',
    '0101111',
    '0111011',
    '0110111',
    '0001011',
  ];
  const flip = (p: string) => Array.from(p, (b) => (b === '0' ? '1' : '0')).join('');
  const G = L.map((p) => Array.from(flip(p)).reverse().join(''));
  const R = L.map(flip);
  const PARITY = [
    'LLLLLL',
    'LLGLGG',
    'LLGGLG',
    'LLGGGL',
    'LGLLGG',
    'LGGLLG',
    'LGGGLL',
    'LGLGLG',
    'LGLGGL',
    'LGGLGL',
  ];
  const bits = (code: string): string => {
    const d = Array.from(code, Number);
    const parity = PARITY[d[0] ?? 0] ?? '';
    let s = '101';
    for (let i = 1; i <= 6; i++) s += (parity[i - 1] === 'L' ? L : G)[d[i] ?? 0] ?? '';
    s += '01010';
    for (let i = 7; i <= 12; i++) s += R[d[i] ?? 0] ?? '';
    return s + '101';
  };
  const w = window as Window & { __barcode?: string | null };
  w.__barcode = null;
  delete (window as { BarcodeDetector?: unknown }).BarcodeDetector;
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  // Headless Chrome only paints canvases that are in the document.
  canvas.style.cssText = 'position:fixed;left:-2000px;top:0';
  document.addEventListener('DOMContentLoaded', () => {
    document.body.append(canvas);
  });
  const ctx = canvas.getContext('2d');
  const draw = (): void => {
    if (ctx !== null) {
      // The printed label: black bars on white paper, not UI colour.
      // eslint-disable-next-line no-restricted-syntax
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 1280, 720);
      const code = w.__barcode;
      if (typeof code === 'string') {
        const b = bits(code);
        const bar = 6;
        const x0 = (1280 - b.length * bar) / 2;
        // eslint-disable-next-line no-restricted-syntax
        ctx.fillStyle = '#000';
        for (let i = 0; i < b.length; i++)
          if (b[i] === '1') ctx.fillRect(x0 + i * bar, 240, bar, 240);
      }
    }
    requestAnimationFrame(draw);
  };
  draw();
  const stream = canvas.captureStream(30);
  // A fresh track per call, like a real camera (StrictMode stops the first one).
  navigator.mediaDevices.getUserMedia = () => {
    const [track] = stream.getVideoTracks();
    return Promise.resolve(new MediaStream(track === undefined ? [] : [track.clone()]));
  };
}

export async function show(page: Page, code: string | null): Promise<number> {
  return page.evaluate((c) => {
    (window as Window & { __barcode?: string | null }).__barcode = c;
    return performance.now();
  }, code);
}
