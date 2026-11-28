// Branch settings (CS-06: values are settings, not code). One source for the API's validation and
// the dashboard's forms: which permission covers each setting (AD §6.3) and the allowed range.
// Ranges are product guard rails; changing one is a data change here, not a schema change.
import { KOBO_PER_NAIRA } from './money.ts';
import type { Permission } from './rbac.ts';

export const RANDOM_CHECK_RATES = [1, 2, 5, 10, 15, 20] as const;
export type RandomCheckRate = (typeof RANDOM_CHECK_RATES)[number];

type Group = Extract<
  Permission,
  'settings.flagging.update' | 'settings.limits.update' | 'settings.channels.update'
>;

interface IntRule {
  kind: 'int';
  group: Group;
  min: number;
  max: number;
}
interface BoolRule {
  kind: 'bool';
  group: Group;
}
interface RateRule {
  kind: 'rate';
  group: Group;
}

const naira = (n: number) => n * KOBO_PER_NAIRA;

/** Every setting the API exposes (BranchSettings in the contract), with its rule. */
export const SETTING_RULES = {
  // Exit flagging (6.3, EX-04, EX-11)
  ruleExtraChecksEnabled: { kind: 'bool', group: 'settings.flagging.update' },
  rulePriceThresholdEnabled: { kind: 'bool', group: 'settings.flagging.update' },
  priceThresholdKobo: {
    kind: 'int',
    group: 'settings.flagging.update',
    min: naira(1_000),
    max: naira(1_000_000),
  },
  ruleItemCountEnabled: { kind: 'bool', group: 'settings.flagging.update' },
  largeBasketItems: { kind: 'int', group: 'settings.flagging.update', min: 2, max: 200 },
  ruleBasketValueEnabled: { kind: 'bool', group: 'settings.flagging.update' },
  basketValueThresholdKobo: {
    kind: 'int',
    group: 'settings.flagging.update',
    min: naira(5_000),
    max: naira(5_000_000),
  },
  rulePreviousMismatchEnabled: { kind: 'bool', group: 'settings.flagging.update' },
  randomCheckRatePct: { kind: 'rate', group: 'settings.flagging.update' },
  weightToleranceBps: { kind: 'int', group: 'settings.flagging.update', min: 50, max: 2_000 },
  // Limits and timeouts (CART-004, SH-03, SH-23, RB-06, PY-08, HP-12, 12.4)
  cartMaxValueKobo: {
    kind: 'int',
    group: 'settings.limits.update',
    min: naira(1_000),
    max: naira(5_000_000),
  },
  cartMaxItems: { kind: 'int', group: 'settings.limits.update', min: 1, max: 300 },
  exitWindowMinutes: { kind: 'int', group: 'settings.limits.update', min: 10, max: 120 },
  sessionTimeoutMinutes: { kind: 'int', group: 'settings.limits.update', min: 15, max: 240 },
  exitSessionIdleHours: { kind: 'int', group: 'settings.limits.update', min: 1, max: 24 },
  refundHeadOfficeThresholdKobo: {
    kind: 'int',
    group: 'settings.limits.update',
    min: 0,
    max: naira(5_000_000),
  },
  supportFirstReplyMinutes: { kind: 'int', group: 'settings.limits.update', min: 5, max: 240 },
  stalePriceHours: { kind: 'int', group: 'settings.limits.update', min: 1, max: 168 },
  // Payment channels (PY-11)
  channelCardEnabled: { kind: 'bool', group: 'settings.channels.update' },
  channelTransferEnabled: { kind: 'bool', group: 'settings.channels.update' },
  channelUssdEnabled: { kind: 'bool', group: 'settings.channels.update' },
} as const satisfies Record<string, IntRule | BoolRule | RateRule>;

export type SettingKey = keyof typeof SETTING_RULES;
export type SettingValues = {
  [K in SettingKey]: (typeof SETTING_RULES)[K]['kind'] extends 'bool' ? boolean : number;
};

export interface SettingProblem {
  field: SettingKey | 'channels';
  reason: 'out_of_range' | 'not_allowed_rate' | 'not_an_integer' | 'no_channel';
  min?: number;
  max?: number;
}

/** Problems with a change, given the values it would produce. Empty means valid. */
export function validateSettings(
  change: Partial<SettingValues>,
  result: Pick<
    SettingValues,
    'channelCardEnabled' | 'channelTransferEnabled' | 'channelUssdEnabled'
  >,
): SettingProblem[] {
  const problems: SettingProblem[] = [];
  for (const [key, value] of Object.entries(change) as [SettingKey, number | boolean][]) {
    const rule: IntRule | BoolRule | RateRule = SETTING_RULES[key];
    if (rule.kind === 'rate') {
      if (!RANDOM_CHECK_RATES.includes(value as RandomCheckRate))
        problems.push({ field: key, reason: 'not_allowed_rate' });
    } else if (rule.kind === 'int') {
      if (typeof value !== 'number' || !Number.isInteger(value))
        problems.push({ field: key, reason: 'not_an_integer' });
      else if (value < rule.min || value > rule.max)
        problems.push({ field: key, reason: 'out_of_range', min: rule.min, max: rule.max });
    }
  }
  // At least one way to pay must stay on (PY-11).
  if (!result.channelCardEnabled && !result.channelTransferEnabled && !result.channelUssdEnabled)
    problems.push({ field: 'channels', reason: 'no_channel' });
  return problems;
}

/** The permissions a change needs (one per settings group touched). */
export function permissionsForChange(change: Partial<SettingValues>): Permission[] {
  const groups = new Set<Permission>();
  for (const key of Object.keys(change) as SettingKey[]) groups.add(SETTING_RULES[key].group);
  return [...groups];
}
