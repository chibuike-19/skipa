// Exit mode (online only, D-16; F4). Lookups answer by scenario, or from the receipts paid in this
// tab: a receipt paid in the shopper app clears at the exit and the shopper's phone hears about it.
// Weigh, complete, shift summary and hand over follow the API's rules (apps/api exit service):
// random checks and failed weighs flag every line, and a check completes only with every flagged
// line ticked (6.5).
import { HttpResponse } from 'msw';

import { apiError, empty, json, mock, readJson, type MockDefinition } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import { BRANCHES, fixtures } from '../seed.ts';
import {
  auth,
  exitChecks,
  exitReceipt,
  publishToBranch,
  receiptByExitCode,
  receiptByNumber,
  type MockExitCheck,
} from '../state.ts';

const flagged = fixtures.exitFlagged;
const used = fixtures.exitUsed;
const unflaggedItems = flagged.items.map((i) => ({ ...i, flagged: false, flagReason: null }));

/** The API's format: `v1.<kid>.<payload>.<signature>` (AD §6.5). Anything else is EXIT-002. */
const EXIT_TOKEN = /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
/** Receipt numbers carry the branch code: LK is Lekki Phase 1, where Chidi O. works. */
const HOME_BRANCH = 'LK';

interface DecisionItem {
  orderItemId: string;
  name: string;
  quantity: number;
  unitPriceKobo?: number;
  lineTotalKobo?: number;
  flagged: boolean;
  flagReason: string | null;
}

interface Decision {
  checkId: string;
  /** clear | flagged | invalid (typed loosely: the fixtures are JSON). */
  decision: string;
  invalidReason: string | null;
  usedAt: string | null;
  randomCheck: boolean;
  largeBasket: boolean;
  expectedWeightGrams: number | null;
  weightRangeGrams: { min: number; max: number } | null;
  receipt: {
    receiptNumber: string;
    paidAt: string;
    itemCount: number;
    exitValidUntil?: string;
  } | null;
  items: DecisionItem[];
  /** RCPT-005: the receipt's branch, only for other_branch. */
  branchName?: string | null;
}

/** The branch a receipt number belongs to ("IK-01377" → Ikeja GRA). */
function branchNameOf(receiptNumber: string | undefined): string | null {
  const code = receiptNumber?.split('-')[0];
  return BRANCHES.find((b) => b.code === code)?.branch.branchName ?? null;
}

function clearDecision(checkId: string, receiptNumber?: string): Decision {
  const receipt = receiptNumber === undefined ? undefined : receiptByNumber(receiptNumber);
  return {
    ...flagged,
    checkId,
    decision: 'clear',
    largeBasket: false,
    expectedWeightGrams: null,
    weightRangeGrams: null,
    receipt: {
      receiptNumber: receipt?.receiptNumber ?? receiptNumber ?? fixtures.receipt.receiptNumber,
      paidAt: receipt?.issuedAt ?? flagged.receipt.paidAt,
      itemCount: receipt?.itemCount ?? 3,
      exitValidUntil: receipt?.exit.validUntil ?? flagged.receipt.exitValidUntil,
    },
    // The API lists every line of a clear receipt too (EX-02: the full list stays visible).
    items:
      receipt === undefined
        ? unflaggedItems
        : receipt.items.map((i) => ({
            orderItemId: i.id,
            name: i.name,
            quantity: i.quantity,
            unitPriceKobo: i.unitPriceKobo,
            lineTotalKobo: i.lineTotalKobo,
            flagged: false,
            flagReason: null,
          })),
  };
}

function invalid(
  checkId: string,
  reason: string,
  extra: { usedAt?: string | null; receiptNumber?: string; exitValidUntil?: string } = {},
): Decision {
  const receipt = {
    ...used.receipt,
    ...(extra.receiptNumber === undefined ? {} : { receiptNumber: extra.receiptNumber }),
    ...(extra.exitValidUntil === undefined ? {} : { exitValidUntil: extra.exitValidUntil }),
  };
  return {
    ...used,
    checkId,
    invalidReason: reason,
    usedAt: extra.usedAt ?? null,
    receipt,
    // The API names the other branch (always one of the checker's own store).
    branchName: reason === 'other_branch' ? branchNameOf(receipt.receiptNumber) : null,
  };
}

/** What the scenario (or the receipt's real state) says about this code. */
function decide(lookup: { qrPayload?: string; receiptNumber?: string }): Decision {
  const checkId = crypto.randomUUID();
  switch (getScenario()) {
    case 'exit-flagged':
      return { ...flagged, checkId };
    case 'exit-large-basket':
    case 'exit-mismatch': // the scale reading comes back out of tolerance (recordWeight)
      return { ...flagged, checkId, items: unflaggedItems };
    case 'exit-random':
      // The API flags every line of a random check (apps/api exit service).
      return {
        ...flagged,
        checkId,
        randomCheck: true,
        largeBasket: false,
        expectedWeightGrams: null,
        weightRangeGrams: null,
        items: flagged.items.map((i) => ({ ...i, flagged: true, flagReason: 'Random check' })),
      };
    case 'exit-invalid-used':
      return { ...used, checkId };
    case 'exit-invalid-expired':
      return invalid(checkId, 'expired');
    case 'exit-invalid-unpaid':
      return { ...invalid(checkId, 'not_paid'), receipt: null };
    case 'exit-invalid-other-branch':
      return invalid(checkId, 'other_branch', { receiptNumber: 'IK-01377' });
    default:
      break;
  }
  // Receipts paid in this tab answer from their state; the fixture's always clears.
  const receipt =
    lookup.qrPayload !== undefined
      ? receiptByExitCode(lookup.qrPayload)
      : lookup.receiptNumber === undefined
        ? undefined
        : receiptByNumber(lookup.receiptNumber);
  const number = receipt?.receiptNumber ?? lookup.receiptNumber;
  if (number !== undefined && !number.startsWith(`${HOME_BRANCH}-`))
    return invalid(checkId, 'other_branch', { receiptNumber: number });
  if (receipt !== undefined && receipt.id !== fixtures.receipt.id) {
    const own = { receiptNumber: receipt.receiptNumber, exitValidUntil: receipt.exit.validUntil };
    if (receipt.exit.status === 'used')
      return invalid(checkId, 'already_used', { ...own, usedAt: receipt.exit.usedAt });
    if (Date.parse(receipt.exit.validUntil) < Date.now()) return invalid(checkId, 'expired', own);
    exitReceipt(receipt.id);
  }
  return clearDecision(checkId, number);
}

function record(d: Decision): void {
  const now = new Date().toISOString();
  exitChecks.add({
    id: d.checkId,
    decision: d.decision === 'clear' ? 'clear' : d.decision === 'invalid' ? 'invalid' : 'flagged',
    receiptNumber: d.receipt?.receiptNumber ?? null,
    randomCheck: d.randomCheck,
    expectedWeightGrams: d.expectedWeightGrams,
    weightRange: d.weightRangeGrams,
    items: new Map(d.items.map((i) => [i.orderItemId, i.flagged])),
    result: d.decision === 'clear' ? 'clear' : d.decision === 'invalid' ? 'invalid' : null,
    flagReasons: [
      ...(d.items.some((i) => i.flagged) && !d.randomCheck ? ['extra_checks'] : []),
      ...(d.largeBasket ? ['item_count'] : []),
      ...(d.randomCheck ? ['random'] : []),
    ],
    actualWeightGrams: null,
    notes: null,
    startedAt: now,
    completedAt: d.decision === 'flagged' ? null : now,
    answer: d,
  });
  // Chidi works at Lekki: the branch's dashboard hears every check (SD-01, EX-08).
  publishToBranch(fixtures.checkIn.branch.branchId, 'exit.check_recorded', { checkId: d.checkId });
}

/** An open check, or EXIT-003 (the API's `openCheck`). */
function openCheck(id: string | undefined): MockExitCheck | Response {
  const check = id === undefined ? undefined : exitChecks.get(id);
  if (check === undefined || check.completedAt !== null)
    return apiError('EXIT-003', 'no open check with this id');
  return check;
}

const MISMATCH_REASONS = new Set([
  'item_missing',
  'extra_item',
  'wrong_item',
  'weight_out_of_tolerance',
  'other',
]);

const networkDown = () => getScenario() === 'exit-no-connection';
const signedOut = () => !auth.isSignedIn('exit');

/** A check ID no sample opens: weigh and complete answer EXIT-003 against the contract. */
const SAMPLE_CHECK = '0193a1f2-8888-7000-8000-0000000000aa';

export const exitMocks: MockDefinition[] = [
  mock(
    'exitLookup',
    async ({ request }) => {
      if (networkDown()) return HttpResponse.error();
      const body = await readJson<{ qrPayload?: string; receiptNumber?: string }>(request);
      if ((body?.qrPayload === undefined) === (body?.receiptNumber === undefined))
        return apiError('SYS-400', 'send the QR payload or the receipt number');
      if (body?.qrPayload !== undefined && !EXIT_TOKEN.test(body.qrPayload))
        return apiError('EXIT-002', 'exit QR signature invalid');
      const d = decide(body ?? {});
      record(d);
      return json({ ...d });
    },
    [
      {
        headers: { 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000000f3' },
        body: { qrPayload: fixtures.receipt.exit.qrPayload },
      },
      {
        headers: { 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000000f4' },
        body: { receiptNumber: 'LK-04822' },
      },
      {
        headers: { 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000000f5' },
        body: { qrPayload: 'https://example.com/not-a-receipt' },
      },
    ],
  ),

  // A reload during a check (AD §6.5): the open check exactly as the lookup answered it.
  mock(
    'getExitCheck',
    ({ params }) => {
      if (networkDown()) return HttpResponse.error();
      if (signedOut()) return apiError('AUTH-001');
      const check = openCheck(params.checkId);
      return check instanceof Response ? check : json({ ...check.answer });
    },
    [{ params: { checkId: SAMPLE_CHECK } }],
  ),

  mock(
    'recordWeight',
    async ({ request, params }) => {
      if (networkDown()) return HttpResponse.error();
      const check = openCheck(params.checkId);
      if (check instanceof Response) return check;
      const body = await readJson<{ actualWeightGrams?: number }>(request);
      const actual = body?.actualWeightGrams;
      if (actual === undefined || !Number.isInteger(actual) || actual < 1)
        return apiError('SYS-400', 'actualWeightGrams must be a whole number of grams');
      const expected = check.expectedWeightGrams;
      if (expected === null || check.weightRange === null)
        return apiError('SYS-400', 'this check has no expected weight');
      const deltaBps = Math.round(((actual - expected) * 10_000) / expected);
      // `exit-mismatch`: the reading always comes back out of tolerance.
      const within =
        getScenario() !== 'exit-mismatch' &&
        actual >= check.weightRange.min &&
        actual <= check.weightRange.max;
      check.actualWeightGrams = actual;
      // EX-04: outside the tolerance the whole basket is checked.
      if (!within) for (const id of check.items.keys()) check.items.set(id, true);
      return json({ withinTolerance: within, deltaBps, requiresFullCheck: !within });
    },
    [{ params: { checkId: SAMPLE_CHECK }, body: { actualWeightGrams: 9510 } }],
  ),

  mock(
    'completeCheck',
    async ({ request, params }) => {
      if (networkDown()) return HttpResponse.error();
      const body = await readJson<{
        result?: 'match' | 'mismatch';
        tickedOrderItemIds?: string[];
        mismatchReasons?: string[];
        notes?: string;
      }>(request);
      if (body?.result === undefined || !Array.isArray(body.tickedOrderItemIds))
        return apiError('SYS-400', 'result and tickedOrderItemIds are required');
      const reasons = [...new Set(body.mismatchReasons ?? [])];
      if (body.result === 'mismatch' && reasons.length === 0)
        return apiError('SYS-400', 'a mismatch needs at least one reason');
      if (reasons.some((r) => !MISMATCH_REASONS.has(r)))
        return apiError('SYS-400', 'unknown mismatch reason');
      const check = openCheck(params.checkId);
      if (check instanceof Response) return check;
      const ticked = new Set(body.tickedOrderItemIds);
      const missing = [...check.items].filter(([id, mustTick]) => mustTick && !ticked.has(id));
      if (missing.length > 0) return apiError('EXIT-007');
      const now = new Date();
      const notes = body.notes?.trim();
      check.result = body.result;
      check.completedAt = now.toISOString();
      check.notes = notes === undefined || notes === '' ? null : notes;
      return json({
        id: check.id,
        branchId: fixtures.checkIn.branch.branchId,
        receiptNumber: check.receiptNumber,
        decision: check.decision,
        result: check.result,
        randomCheck: check.randomCheck,
        flagReasons: check.flagReasons,
        expectedWeightGrams: check.expectedWeightGrams,
        actualWeightGrams: check.actualWeightGrams,
        notes: check.notes,
        checkerName: 'Chidi O.',
        startedAt: check.startedAt,
        completedAt: check.completedAt,
        durationMs: now.getTime() - Date.parse(check.startedAt),
      });
    },
    [
      {
        params: { checkId: SAMPLE_CHECK },
        headers: { 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000000f6' },
        body: { result: 'match', tickedOrderItemIds: [] },
      },
    ],
  ),

  mock('exitHeartbeat', () => (networkDown() ? HttpResponse.error() : empty(204)), [
    { body: { sentAt: '2026-11-26T10:00:00Z', appVersion: 'exit@0.0.0', networkType: '4g' } },
  ]),

  mock('shiftSummary', () => {
    if (networkDown()) return HttpResponse.error();
    if (signedOut()) return apiError('AUTH-001');
    const checks = exitChecks.all();
    const count = (f: (c: MockExitCheck) => boolean) => checks.filter(f).length;
    return json({
      checks: checks.length,
      flagged: count((c) => c.decision === 'flagged'),
      mismatches: count((c) => c.result === 'mismatch'),
      invalid: count((c) => c.decision === 'invalid'),
      clear: count((c) => c.result === 'clear'),
      medianPaymentToExitSeconds: checks.length === 0 ? null : 41,
      startedAt: exitChecks.shiftStartedAt(),
    });
  }),

  mock('handOver', () => {
    if (signedOut()) return apiError('AUTH-001');
    exitChecks.endShift();
    auth.signOut('exit');
    return empty(204);
  }),
];
