// What the result screen shows for a check (ExitResult, EX-02, EX-03, 6.2): which of the fixed
// results it is, the big word, the reason, and the next step. Pure, so every result is tested.
import { formatNaira, kobo } from '@skipa/domain/money';
import type { ExitResultItem, ExitResultKind } from '@skipa/ui';

import { en } from '../../i18n/en.ts';
import { kg, tolerance, watTime } from '../../lib/format.ts';
import type { CheckState } from './store.ts';

export type NextStep = 'scan' | 'items' | 'weigh';

export interface ResultView {
  kind: ExitResultKind;
  tag: string;
  title: string;
  detail: string;
  facts: string[];
  reference: string | undefined;
  listSummary: string;
  items: ExitResultItem[];
  action: { label: string; next: NextStep };
}

type InvalidReason = Exclude<keyof typeof en.result.invalid, 'tag'>;
const INVALID_REASONS = new Set<string>([
  'already_used',
  'expired',
  'not_paid',
  'other_branch',
  'not_found',
  'refunded',
]);

/** Where this phone is: the checker's branch, for "Receipt is for Ikeja GRA, not Lekki Phase 1". */
export interface Here {
  branchName: string | null;
}

export function describeCheck(check: CheckState, here: Here = { branchName: null }): ResultView {
  const d = check.decision;
  const items = d.items ?? [];
  const facts =
    d.receipt === null
      ? []
      : [en.result.items(d.receipt.itemCount), en.result.paidAt(watTime(d.receipt.paidAt))];
  const reference = d.receipt?.receiptNumber;
  const flaggedCount = items.filter((i) => i.flagged).length;
  const list = {
    listSummary:
      items.length === 0
        ? d.invalidReason === 'not_paid'
          ? en.result.noPaidItems
          : en.result.noItems
        : flaggedCount > 0 && d.randomCheck !== true
          ? en.result.flaggedLines(flaggedCount, items.length)
          : en.result.lines(items.length),
    items: items.map((i) => ({
      name: i.name,
      quantity: i.quantity,
      ...(i.lineTotalKobo === undefined ? {} : { total: formatNaira(kobo(i.lineTotalKobo)) }),
      // A random check flags every line; the band already says so, so the list isn't all yellow.
      flagReason: i.flagged && d.randomCheck !== true ? (i.flagReason ?? null) : null,
    })),
  };
  const base = { facts, reference, ...list };

  if (check.outcome === 'mismatch') {
    const m = en.result.mismatch;
    return {
      ...base,
      kind: 'mismatch',
      tag: m.tag,
      title: m.title,
      detail: m.detail,
      action: { label: m.action, next: 'scan' },
    };
  }

  if (d.decision === 'clear') {
    const c = en.result.clear;
    return {
      ...base,
      kind: 'clear',
      tag: c.tag,
      title: c.title,
      detail: c.detail,
      action: { label: en.result.scanNext, next: 'scan' },
    };
  }

  if (d.decision === 'invalid') {
    const reason: InvalidReason = INVALID_REASONS.has(d.invalidReason ?? '')
      ? (d.invalidReason as InvalidReason)
      : 'not_found';
    const copy = en.result.invalid[reason];
    const at = (iso: string | null | undefined) =>
      iso === null || iso === undefined ? null : watTime(iso);
    const detail =
      reason === 'already_used'
        ? en.result.invalid.already_used.detail(at(d.usedAt))
        : reason === 'expired'
          ? en.result.invalid.expired.detail(at(d.receipt?.exitValidUntil))
          : reason === 'other_branch'
            ? en.result.invalid.other_branch.detail(d.branchName ?? null, here.branchName)
            : en.result.invalid[reason].detail;
    return {
      ...base,
      kind: 'invalid',
      tag: en.result.invalid.tag,
      title: copy.title,
      detail,
      action: { label: en.result.scanNext, next: 'scan' },
    };
  }

  // Flagged. A random check (EX-07) checks every line.
  if (d.randomCheck === true) {
    const r = en.result.random;
    return {
      ...base,
      kind: 'random',
      tag: r.tag,
      title: r.title,
      detail: r.detail,
      action: { label: r.action, next: 'items' },
    };
  }
  // A large basket is weighed first (EX-04, EX-05), unless it already has been.
  const expected = d.expectedWeightGrams ?? null;
  const range = d.weightRangeGrams ?? null;
  if (d.largeBasket === true && expected !== null && range !== null && check.weight === null) {
    const l = en.result.large;
    return {
      ...base,
      kind: 'large',
      tag: l.tag,
      title: l.title,
      detail: l.detail(
        en.result.items(d.receipt?.itemCount ?? items.length),
        kg(expected),
        tolerance(expected, range),
      ),
      action: { label: l.action, next: 'weigh' },
    };
  }
  const f = en.result.flagged;
  return {
    ...base,
    kind: 'flagged',
    tag: f.tag,
    title: f.title(check.required.size),
    detail: f.detail,
    action: { label: f.action, next: 'items' },
  };
}
