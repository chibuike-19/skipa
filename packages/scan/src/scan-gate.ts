// When a read counts (brief §11.4): the same code twice within 500 ms, so one misread frame never
// adds an item, and then not again for 1.5 s, so holding the phone over a barcode adds it once.
// Scanning a second unit means moving away and back, or waiting.

export const CONFIRM_WITHIN_MS = 500;
export const IGNORE_REPEAT_MS = 1_500;

export class ScanGate {
  private candidate: { code: string; at: number } | null = null;
  private accepted: { code: string; at: number } | null = null;

  /** Feed one read; returns the code when it is accepted. */
  read(code: string, now: number): string | null {
    if (
      this.accepted !== null &&
      this.accepted.code === code &&
      now - this.accepted.at < IGNORE_REPEAT_MS
    ) {
      // Still looking at the same barcode: keep it quiet for another 1.5 s from now.
      this.accepted = { code, at: now };
      return null;
    }
    const c = this.candidate;
    if (c !== null && c.code === code && now - c.at <= CONFIRM_WITHIN_MS) {
      this.candidate = null;
      this.accepted = { code, at: now };
      return code;
    }
    this.candidate = { code, at: now };
    return null;
  }

  /** After Undo or a sheet: the same barcode may be scanned again straight away. */
  reset(): void {
    this.candidate = null;
    this.accepted = null;
  }
}
