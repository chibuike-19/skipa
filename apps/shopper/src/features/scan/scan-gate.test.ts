import { describe, expect, it } from 'vitest';

import { ScanGate } from './scan-gate.ts';

describe('ScanGate (brief §11.4)', () => {
  it('accepts a code read twice within 500 ms, not once', () => {
    const g = new ScanGate();
    expect(g.read('6156000231187', 0)).toBeNull();
    expect(g.read('6156000231187', 120)).toBe('6156000231187');
  });

  it('ignores two reads too far apart, and a different code in between', () => {
    const g = new ScanGate();
    expect(g.read('A', 0)).toBeNull();
    expect(g.read('A', 600)).toBeNull();
    expect(g.read('B', 650)).toBeNull();
    expect(g.read('A', 700)).toBeNull();
    expect(g.read('A', 800)).toBe('A');
  });

  it('adds a barcode held under the camera once, and again after 1.5 s away', () => {
    const g = new ScanGate();
    g.read('A', 0);
    expect(g.read('A', 70)).toBe('A');
    for (let t = 140; t < 3_000; t += 70) expect(g.read('A', t)).toBeNull();
    // Looked away for 1.5 s, back again: a second unit.
    expect(g.read('A', 4_600)).toBeNull();
    expect(g.read('A', 4_670)).toBe('A');
  });

  it('a different barcode is accepted straight after the first', () => {
    const g = new ScanGate();
    g.read('A', 0);
    g.read('A', 70);
    g.read('B', 140);
    expect(g.read('B', 210)).toBe('B');
  });

  it('reset lets the same code in again at once', () => {
    const g = new ScanGate();
    g.read('A', 0);
    g.read('A', 70);
    g.reset();
    g.read('A', 140);
    expect(g.read('A', 210)).toBe('A');
  });
});
