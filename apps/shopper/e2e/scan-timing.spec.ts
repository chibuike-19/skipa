// Scan → cart under 1 s (brief §12, SH-10) with the CPU slowed 4×, as Lighthouse does for the
// reference phone. The camera is a canvas showing an EAN-13 drawn from its digits, and the
// built-in BarcodeDetector is removed so the zxing reader runs: the slower path, the one iPhones
// take. The device lab measures the reference phones themselves (brief §12).
import { expect, test, type Page } from '@playwright/test';

/** EAN-13 → bars, drawn into a canvas; getUserMedia returns its stream. Runs in the page. */
function fakeCamera(): void {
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

async function show(page: Page, code: string | null): Promise<number> {
  return page.evaluate((c) => {
    (window as Window & { __barcode?: string | null }).__barcode = c;
    return performance.now();
  }, code);
}

test('scan → cart under 1 s with the CPU slowed 4× (SH-10)', async ({ page }) => {
  await page.addInitScript(fakeCamera);
  await page.goto('/q/QR-ADU-LKI-01');
  await page.waitForLoadState('networkidle');
  // The mocks' dev toolbar sits over the bottom buttons at phone width.
  await page.addStyleTag({ content: '.fixed.right-2.bottom-2.z-50 { display: none !important; }' });
  await page.getByRole('button', { name: 'Start shopping' }).click();
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await page.getByRole('button', { name: 'Allow camera' }).click();
  // The first-visit tour opens on the scanner; it is tested elsewhere.
  await page.getByRole('button', { name: 'Skip tour' }).click();
  await page.getByText('Point at a barcode. Hold still.').waitFor();

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  const items: [string, string][] = [
    ['6150000100010', 'Parboiled rice 5 kg'],
    ['6150000100058', 'Instant noodles 70 g'],
    ['6150000100065', 'Evaporated milk 160 g'],
    ['6150000100102', 'Bottled water 75 cl'],
  ];
  const times: number[] = [];
  for (const [code, name] of items) {
    const t0 = await show(page, code);
    await page.getByText(`Added: ${name}`).waitFor({ timeout: 10_000 });
    times.push((await page.evaluate(() => performance.now())) - t0);
    await show(page, null);
    // Let the toast go and the repeat guard (1.5 s) pass.
    await page.getByText(`Added: ${name}`).waitFor({ state: 'hidden', timeout: 10_000 });
  }
  test.info().annotations.push({
    type: 'scan → cart, 4× CPU',
    description: times.map((t) => `${String(Math.round(t))} ms`).join(', '),
  });
  for (const t of times) expect(t).toBeLessThan(1_000);
  await expect(page.getByText('4 items')).toBeVisible();
});
