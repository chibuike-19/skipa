import { describe, expect, it, vi } from 'vitest';

import type * as DetectorModule from './detector.ts';
import type { Detector } from './detector.ts';

// test/setup.ts stubs this module for screen tests; here the real one is under test.
const { withFallback } = await vi.importActual<typeof DetectorModule>('./detector.ts');

describe('detector fallback', () => {
  it('uses the built-in detector while it answers', async () => {
    const native: Detector = {
      detect: () => Promise.resolve([{ rawValue: '1', format: 'ean_13' }]),
    };
    const fallback = vi.fn<() => Promise<Detector>>();
    const d = withFallback(native, fallback, 50);
    expect(await d.detect({} as ImageBitmapSource)).toEqual([{ rawValue: '1', format: 'ean_13' }]);
    expect(fallback).not.toHaveBeenCalled();
  });

  it('switches to the fallback for good once the built-in one stalls', async () => {
    const detect = vi.fn(() => new Promise<never>(() => undefined));
    const native: Detector = { detect };
    const zxing: Detector = {
      detect: () => Promise.resolve([{ rawValue: '2', format: 'ean_13' }]),
    };
    const fallback = vi.fn(() => Promise.resolve(zxing));
    const d = withFallback(native, fallback, 20);
    expect(await d.detect({} as ImageBitmapSource)).toEqual([{ rawValue: '2', format: 'ean_13' }]);
    await d.detect({} as ImageBitmapSource);
    expect(detect).toHaveBeenCalledOnce();
    expect(fallback).toHaveBeenCalledOnce();
  });
});
