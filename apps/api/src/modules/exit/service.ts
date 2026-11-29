// The exit plan, decided once when an order becomes Paid (EX-07, AD §6.5) from the branch settings
// in force at that moment, and never changed afterwards (exit_plans is append-only). The exit
// checks themselves (lookups, flagged checks, weights) arrive in M3.
import { randomInt } from 'node:crypto';

import {
  drawRandomCheck,
  expectedWeightGrams,
  flagReasons,
  RANDOM_RATES,
  type FlagReason,
  type PlanItem,
  type RandomRate,
} from '@skipa/domain/exit';

import type { TenancyService } from '../tenancy/service.ts';
import type { Tx } from '../../platform/db.ts';
import * as repo from './repo.ts';

const DAY_MS = 86_400_000;

export interface ExitPlan {
  flagged: boolean;
  randomCheck: boolean;
  reasons: FlagReason[];
  expectedWeightGrams: number;
}

export class ExitService {
  private readonly tenancy: TenancyService;

  constructor(deps: { tenancy: TenancyService }) {
    this.tenancy = deps.tenancy;
  }

  /** Inside the transaction that marks the order Paid. */
  async decidePlan(
    tx: Tx,
    order: {
      id: string;
      organisationId: string;
      branchId: string;
      deviceId: string;
      shopperId: string | null;
      items: PlanItem[];
    },
    now: Date,
  ): Promise<ExitPlan> {
    const terms = await this.tenancy.exitTermsIn(tx, order.branchId, order.organisationId);
    const recentMismatch =
      terms.rules.previousMismatch &&
      (await repo.recentMismatch(
        tx,
        { deviceId: order.deviceId, shopperId: order.shopperId },
        new Date(now.getTime() - terms.previousMismatchDays * DAY_MS),
      ));
    const reasons = flagReasons(order.items, terms.rules, { recentMismatch });

    // Every paid receipt takes its place in the branch's block, flagged by rules or not, so the
    // random rate holds over all receipts (6.6 AC).
    const rate = (RANDOM_RATES as readonly number[]).includes(terms.randomRatePct)
      ? (terms.randomRatePct as RandomRate)
      : 5;
    const block = await repo.lockBlock(tx, order.branchId);
    const draw = drawRandomCheck(
      block && (RANDOM_RATES as readonly number[]).includes(block.ratePct)
        ? {
            rate: block.ratePct as RandomRate,
            size: block.blockSize,
            positions: block.selectedPositions,
            next: block.nextPosition,
          }
        : undefined,
      rate,
      (max) => randomInt(max),
    );
    await repo.saveBlock(tx, {
      branchId: order.branchId,
      organisationId: order.organisationId,
      ratePct: draw.state.rate,
      blockSize: draw.state.size,
      selectedPositions: draw.state.positions,
      nextPosition: draw.state.next,
      newBlock: draw.state.next === 1,
      now,
    });

    const plan: ExitPlan = {
      flagged: reasons.length > 0 || draw.selected,
      randomCheck: draw.selected,
      reasons,
      expectedWeightGrams: expectedWeightGrams(order.items),
    };
    await repo.insertPlan(tx, {
      orderId: order.id,
      organisationId: order.organisationId,
      flagged: plan.flagged,
      randomCheck: plan.randomCheck,
      randomRatePct: rate,
      reasons: plan.reasons,
      expectedWeightGrams: plan.expectedWeightGrams,
      now,
    });
    return plan;
  }
}
