// Barcode detection (brief §11.2): the browser's BarcodeDetector when it reads the formats we need,
// otherwise the zxing-wasm ponyfill, loaded only on the screens that scan. The WebAssembly is served
// from our own origin: the library would otherwise fetch it from a public CDN, a third party the
// shopper's phone must not talk to (brief §19).

export interface DetectedCode {
  rawValue: string;
  format: string;
}

export interface Detector {
  detect(source: ImageBitmapSource): Promise<DetectedCode[]>;
}

interface BarcodeDetectorCtor {
  new (options: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
}

const cache = new Map<string, Promise<Detector>>();

/** One detector per set of formats, shared by every screen that asks for it. */
export function createDetector(formats: readonly string[]): Promise<Detector> {
  const key = [...formats].sort().join(',');
  let d = cache.get(key);
  if (d === undefined) {
    d = make(formats);
    cache.set(key, d);
    d.catch(() => cache.delete(key));
  }
  return d;
}

/** A built-in detect() slower than this is treated as stalled. */
export const DETECT_STALL_MS = 2_000;

async function make(formats: readonly string[]): Promise<Detector> {
  const native = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (native !== undefined) {
    const supported = await native.getSupportedFormats();
    if (formats.every((f) => supported.includes(f)))
      return withFallback(new native({ formats: [...formats] }), () => ponyfill(formats));
  }
  return ponyfill(formats);
}

/**
 * Some phones' built-in detector can stop answering (seen in headless Chrome on macOS). A stalled
 * call would freeze the read loop for good, so after one, the zxing reader takes over.
 */
export function withFallback(
  primary: Detector,
  fallback: () => Promise<Detector>,
  stallMs = DETECT_STALL_MS,
): Detector {
  let replacement: Promise<Detector> | undefined;
  return {
    async detect(source) {
      if (replacement !== undefined) return (await replacement).detect(source);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stalled = new Promise<'stalled'>((resolve) => {
        timer = setTimeout(() => {
          resolve('stalled');
        }, stallMs);
      });
      const result = await Promise.race([primary.detect(source), stalled]).finally(() => {
        clearTimeout(timer);
      });
      if (result !== 'stalled') return result;
      replacement ??= fallback();
      return (await replacement).detect(source);
    },
  };
}

async function ponyfill(formats: readonly string[]): Promise<Detector> {
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  // Fetch the WebAssembly now, while the shopper is online at the entrance; the service worker
  // keeps it (sw.ts), so scanning works offline later even on phones without BarcodeDetector.
  await prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) =>
        path.endsWith('.wasm') ? wasmUrl : prefix + path,
    },
    fireImmediately: true,
  });
  return new BarcodeDetector({ formats: [...formats] as never[] });
}

/** Start loading the reader early (check-in), so it is ready, and cached, before the aisles. */
export function warmUpDetector(formats: readonly string[]): void {
  void createDetector(formats).catch(() => undefined);
}
