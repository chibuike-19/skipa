// Platform configuration for the super admin (SA-Config: 11.1, SA-04, CS-06, 7.2, NT-03), as apps/api
// tenancy/admin.ts, catalogue/service.ts and notifications/service.ts keep it: feature flags with
// who gets them, platform defaults and timeouts, the standard category list and message templates
// (built-in version 1, then saved versions). The seed follows the API's seed.ts; templates are a
// few of the API's built-in ones, with their placeholders.
import { placeholdersOf, templateProblem } from '@skipa/domain/notifications';

import { ORG } from './seed.ts';

export type ConfigFailure = { field: string; message: string };
const bad = (field: string, message: string): ConfigFailure => ({ field, message });

// ---------- feature flags (SA-04, D-23) ----------

export interface Rollout {
  organisationIds?: string[];
  branchIds?: string[];
  percent?: number;
}

export interface MockFlag {
  key: string;
  description: string;
  enabled: boolean;
  rollout: Rollout;
  updatedAt?: string;
  updatedByName?: string | null;
}

const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString();

function seedFlags(): MockFlag[] {
  return [
    {
      key: 'superadmin_second_step',
      description: 'Super admins must pass a TOTP second step (D-23)',
      enabled: false,
      rollout: {},
      updatedAt: daysAgo(11),
      updatedByName: 'Tolu Adebayo',
    },
    {
      key: 'skipa_home',
      description: 'Skipa home: stores, support and profile outside a store (D-12)',
      enabled: true,
      rollout: {},
      updatedAt: daysAgo(12),
      updatedByName: 'Tolu Adebayo',
    },
    {
      key: 'first_time_tours',
      description: 'First-time tours on shopper, dashboard and exit (SH-31, SD-21, EX-12)',
      enabled: true,
      rollout: { organisationIds: [ORG.adunni], percent: 50 },
      updatedAt: daysAgo(0),
      updatedByName: 'Tolu Adebayo',
    },
    {
      key: 'connected_exit_scale',
      description: 'Connected scales at the exit (not in the MVP)',
      enabled: false,
      rollout: {},
    },
    { key: 'referrals', description: 'Referrals (not in the MVP)', enabled: false, rollout: {} },
  ];
}

const ID = /^[0-9a-f-]{36}$/;

/** tenancy/admin.ts rolloutOf: only these fields; ids are ids; percent 0–100. */
function rolloutOf(raw: unknown): Rollout | ConfigFailure {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    return bad('rollout', 'rollout is an object');
  const r = raw as Record<string, unknown>;
  const unknown = Object.keys(r).filter(
    (k) => !['organisationIds', 'branchIds', 'percent'].includes(k),
  );
  if (unknown.length > 0) return bad('rollout', `unknown rollout fields: ${unknown.join(', ')}`);
  const out: Rollout = {};
  for (const field of ['organisationIds', 'branchIds'] as const) {
    const v = r[field];
    if (v === undefined) continue;
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !ID.test(x)))
      return bad(`rollout.${field}`, `${field} is a list of ids`);
    out[field] = v as string[];
  }
  if (r.percent !== undefined) {
    if (!Number.isInteger(r.percent) || (r.percent as number) < 0 || (r.percent as number) > 100)
      return bad('rollout.percent', 'percent is 0–100');
    out.percent = r.percent as number;
  }
  return out;
}

// ---------- platform settings (CS-06) ----------

export interface MockSettings {
  defaults: Record<string, number>;
  timeouts: Record<string, number>;
  emailDailyReserve: number;
  chargebackReserveLowWaterKobo: number;
}

const SETTING_KEYS = [
  'defaults',
  'timeouts',
  'emailDailyReserve',
  'chargebackReserveLowWaterKobo',
] as const;
type SettingKey = (typeof SETTING_KEYS)[number];

function seedSettings(): MockSettings {
  return {
    defaults: {
      cartMaxValueKobo: 15_000_000,
      cartMaxItems: 30,
      exitWindowMinutes: 30,
      refundHeadOfficeThresholdKobo: 2_000_000,
      // What a new branch's exit checks start with (gap 99).
      priceThresholdKobo: 2_500_000,
      largeBasketItems: 25,
      randomCheckRatePct: 10,
      weightToleranceBps: 500,
      stalePriceHours: 24,
      platformFeeBps: 200,
    },
    timeouts: {
      shopperIdleDays: 90,
      exitIdleHours: 12,
      storeIdleHours: 8,
      adminIdleMinutes: 30,
      adminAbsoluteHours: 12,
    },
    emailDailyReserve: 40,
    chargebackReserveLowWaterKobo: 10_000_000,
  };
}

const isObject = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** settings/service.ts: defaults are numbers, and a branch setting within its own limits. */
const DEFAULT_LIMITS: Record<string, [number, number]> = {
  randomCheckRatePct: [0, 100],
  weightToleranceBps: [0, 5_000],
  largeBasketItems: [1, 500],
  stalePriceHours: [1, 168],
  priceThresholdKobo: [0, 100_000_000],
};
const defaultsOk = (v: unknown): boolean => {
  if (!isObject(v)) return false;
  return Object.entries(v as Record<string, unknown>).every(([k, n]) => {
    if (typeof n !== 'number' || !Number.isFinite(n)) return false;
    const limits = DEFAULT_LIMITS[k];
    return limits === undefined || (Number.isInteger(n) && n >= limits[0] && n <= limits[1]);
  });
};
const SETTING_CHECKS: Record<SettingKey, (v: unknown) => boolean> = {
  defaults: defaultsOk,
  timeouts: isObject,
  emailDailyReserve: (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100,
  chargebackReserveLowWaterKobo: (v) => Number.isInteger(v) && (v as number) >= 0,
};

// ---------- standard categories (7.2) ----------

export interface MockStandardCategory {
  id: string;
  key: string;
  name: string;
  description?: string;
  defaultCheckLevel: 'standard' | 'extra';
  active: boolean;
}

function seedCategories(): MockStandardCategory[] {
  const c = (
    n: number,
    key: string,
    name: string,
    description: string,
    level: 'standard' | 'extra',
  ): MockStandardCategory => ({
    id: `0193a1f2-0000-7000-8000-0000000c${n.toString(16).padStart(4, '0')}`,
    key,
    name,
    description,
    defaultCheckLevel: level,
    active: true,
  });
  return [
    c(1, 'groceries', 'Groceries', 'Rice, flour, pasta, tins and dry food', 'standard'),
    c(2, 'fresh', 'Fresh food', 'Fruit, vegetables, meat, fish and bread', 'standard'),
    c(3, 'drinks', 'Soft drinks', 'Water, juice and soft drinks', 'standard'),
    c(4, 'alcohol', 'Alcoholic drinks', 'Beer, wine and spirits', 'extra'),
    c(5, 'baby', 'Baby', 'Formula, nappies and baby food', 'extra'),
    c(6, 'beauty', 'Beauty', 'Make-up, fragrance and skincare', 'extra'),
    c(7, 'electronics', 'Electronics', 'Phones, chargers and small appliances', 'extra'),
    c(8, 'household', 'Household', 'Cleaning, paper and kitchen goods', 'standard'),
    c(9, 'personal_care', 'Personal care', 'Soap, toothpaste and toiletries', 'standard'),
    c(10, 'snacks', 'Snacks', 'Biscuits, crisps and sweets', 'standard'),
  ];
}

// ---------- templates (NT-03) ----------

export interface MockTemplate {
  key: string;
  channel: 'sms' | 'email';
  version: number;
  subject: string | null;
  body: string;
  active: boolean;
  /** Null for the version built into Skipa. */
  updatedAt?: string | null;
  updatedByName?: string | null;
}

const BUILT_IN: Omit<MockTemplate, 'active'>[] = [
  {
    key: 'shopper_code',
    channel: 'sms',
    version: 1,
    subject: null,
    body: "Your Skipa code is {{code}}. It expires in 10 minutes. Don't share it with anyone.",
  },
  {
    key: 'staff_code',
    channel: 'email',
    version: 1,
    subject: 'Your Skipa sign-in code',
    body: "Your Skipa sign-in code is {{code}}.\n\nIt expires in 10 minutes. If you didn't try to sign in, you can ignore this email.\n\nSkipa",
  },
  {
    key: 'staff_invite',
    channel: 'email',
    version: 1,
    subject: "You're invited to {{organisationName}} on Skipa",
    body: 'Hello {{name}},\n\n{{inviterName}} has invited you to join {{organisationName}} on Skipa as {{roleLabel}}.\n\nAccept the invite: {{link}}\n\nThe link works once and expires on {{expiresOn}}.\n\nSkipa',
  },
  {
    key: 'receipt',
    channel: 'email',
    version: 1,
    subject: 'Your receipt from {{storeName}} · {{receiptNumber}}',
    body: 'Thank you for shopping at {{storeName}}, {{branchName}}.\n\nReceipt {{receiptNumber}} · {{issuedAt}} (WAT)\n\n{{lines}}\n\nTotal: {{total}}\nPaid by {{paymentMethod}}\n\nYour receipt and exit code: {{link}}\n\nSkipa',
  },
  {
    key: 'exit_offline',
    channel: 'email',
    version: 1,
    subject: 'Exit phone offline at {{branchName}}',
    body: 'Hello {{name}},\n\n{{deviceLabel}} at {{branchName}} has had no connection since {{since}} (WAT).\nExit checks are paused on that phone until it reconnects.\n\nCheck its Wi-Fi or mobile data, or use another exit phone.\n\nSkipa',
  },
  {
    key: 'refund_update',
    channel: 'email',
    version: 1,
    subject: 'Your refund at {{storeName}} · {{receiptNumber}}',
    body: '{{headline}}\n\nReceipt {{receiptNumber}} · {{amount}}\n{{detail}}\n\nSee it in the app: {{link}}\n\nSkipa',
  },
  {
    key: 'platform_alert',
    channel: 'email',
    version: 1,
    subject: 'Skipa alert · {{title}}',
    body: '{{text}}\n\n(Telegram could not be reached.)',
  },
];

/** Saved versions (notification_templates); the seed has one, a clearer shopper code. */
function seedSaved(): MockTemplate[] {
  return [
    {
      key: 'shopper_code',
      channel: 'sms',
      version: 2,
      subject: null,
      body: 'Skipa code: {{code}}. It expires in 10 minutes. Never share it, even with store staff.',
      active: true,
      updatedAt: daysAgo(20),
      updatedByName: 'Tolu Adebayo',
    },
  ];
}

// ---------- state ----------

let flags = seedFlags();
let settings = seedSettings();
let categories = seedCategories();
let saved = seedSaved();

export function resetConfig(): void {
  flags = seedFlags();
  settings = seedSettings();
  categories = seedCategories();
  saved = seedSaved();
}

export const platformConfig = {
  flags: (): MockFlag[] => structuredClone(flags),

  /** PATCH a flag: a reason of 5 or more characters; only the fields sent change. */
  updateFlag(
    key: string,
    patch: { enabled?: unknown; rollout?: unknown; reason?: unknown },
  ): MockFlag | ConfigFailure | 'not-found' {
    const reason = typeof patch.reason === 'string' ? patch.reason.trim() : '';
    if (reason.length < 5) return bad('reason', 'give a reason (at least 5 characters)');
    if (patch.enabled !== undefined && typeof patch.enabled !== 'boolean')
      return bad('enabled', 'enabled is true or false');
    let rollout: Rollout | undefined;
    if (patch.rollout !== undefined) {
      const r = rolloutOf(patch.rollout);
      if ('field' in r) return r;
      rollout = r;
    }
    const flag = flags.find((f) => f.key === key);
    if (flag === undefined) return 'not-found';
    if (typeof patch.enabled === 'boolean') flag.enabled = patch.enabled;
    if (rollout !== undefined) flag.rollout = rollout;
    flag.updatedAt = new Date().toISOString();
    flag.updatedByName = 'Tolu Adebayo';
    return structuredClone(flag);
  },

  settings: (): MockSettings => structuredClone(settings),

  /** PATCH settings: only the keys sent change; nothing to change is a 400. */
  updateSettings(input: Record<string, unknown>): MockSettings | ConfigFailure {
    const changes = SETTING_KEYS.filter((k) => input[k] !== undefined);
    if (changes.length === 0) return bad('settings', 'nothing to change');
    for (const k of changes)
      if (!SETTING_CHECKS[k](input[k])) return bad(k, `${k} is not a valid value`);
    const next: Record<string, unknown> = { ...settings };
    for (const k of changes) next[k] = structuredClone(input[k]);
    settings = next as unknown as MockSettings;
    return structuredClone(settings);
  },

  categories: (): MockStandardCategory[] =>
    structuredClone(categories).sort((a, b) => a.name.localeCompare(b.name)),

  /** catalogue/service.ts createStandardCategory: key 2–40 of a–z, 0–9, _; name 2–60. */
  createCategory(input: {
    key?: unknown;
    name?: unknown;
    description?: unknown;
    defaultCheckLevel?: unknown;
    active?: unknown;
  }): MockStandardCategory | ConfigFailure | 'exists' {
    const key = typeof input.key === 'string' ? input.key.trim().toLowerCase() : '';
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(key))
      return bad('key', 'key is 2–40 lower-case letters, digits or _');
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (name.length < 2 || name.length > 60) return bad('name', 'name is 2–60 characters');
    if (input.defaultCheckLevel !== 'standard' && input.defaultCheckLevel !== 'extra')
      return bad('defaultCheckLevel', 'defaultCheckLevel is standard or extra');
    if (categories.some((c) => c.key === key)) return 'exists';
    const created: MockStandardCategory = {
      id: crypto.randomUUID(),
      key,
      name,
      description: typeof input.description === 'string' ? input.description.trim() : '',
      defaultCheckLevel: input.defaultCheckLevel,
      active: input.active !== false,
    };
    categories.push(created);
    return structuredClone(created);
  },

  /**
   * updateStandardCategory: the name, description or check level, or retire it (`active: false`).
   * The key never changes.
   */
  updateCategory(
    id: string,
    input: { name?: unknown; description?: unknown; defaultCheckLevel?: unknown; active?: unknown },
  ): MockStandardCategory | ConfigFailure | 'not-found' {
    const found = categories.find((c) => c.id === id);
    if (found === undefined) return 'not-found';
    if (input.name !== undefined) {
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      if (name.length < 2 || name.length > 60) return bad('name', 'name is 2–60 characters');
    }
    if (
      input.defaultCheckLevel !== undefined &&
      input.defaultCheckLevel !== 'standard' &&
      input.defaultCheckLevel !== 'extra'
    )
      return bad('defaultCheckLevel', 'defaultCheckLevel is standard or extra');
    if (input.active !== undefined && typeof input.active !== 'boolean')
      return bad('active', 'active is true or false');
    if (typeof input.name === 'string') found.name = input.name.trim();
    if (typeof input.description === 'string') found.description = input.description.trim();
    if (input.defaultCheckLevel === 'standard' || input.defaultCheckLevel === 'extra')
      found.defaultCheckLevel = input.defaultCheckLevel;
    if (typeof input.active === 'boolean') found.active = input.active;
    return structuredClone(found);
  },

  /** listTemplates: built-in version 1 and every saved version, newest first per template. */
  templates(): MockTemplate[] {
    const builtIn = BUILT_IN.map((b) => ({
      ...b,
      updatedAt: null,
      updatedByName: null,
      active: !saved.some((s) => s.key === b.key && s.channel === b.channel && s.active),
    }));
    return structuredClone([...builtIn, ...saved]).sort(
      (a, b) =>
        a.key.localeCompare(b.key) || a.channel.localeCompare(b.channel) || b.version - a.version,
    );
  },

  /** PUT a template: always a new version; active (and the only active one) when asked. */
  saveTemplate(
    key: string,
    channel: string,
    input: { subject?: unknown; body?: unknown; activate?: unknown },
  ): MockTemplate | ConfigFailure | 'not-found' {
    const builtIn = BUILT_IN.find((b) => b.key === key && b.channel === channel);
    if (builtIn === undefined) return 'not-found';
    const subject = typeof input.subject === 'string' ? input.subject : null;
    const body = typeof input.body === 'string' ? input.body : '';
    const problem = templateProblem({
      channel,
      subject,
      body,
      allowed: placeholdersOf(`${builtIn.subject ?? ''} ${builtIn.body}`),
    });
    if (problem !== null) return bad('body', problem);
    const latest = Math.max(
      builtIn.version,
      ...saved.filter((s) => s.key === key && s.channel === channel).map((s) => s.version),
    );
    const active = input.activate === true;
    if (active) for (const s of saved) if (s.key === key && s.channel === channel) s.active = false;
    const row: MockTemplate = {
      key,
      channel: builtIn.channel,
      version: latest + 1,
      subject,
      body,
      active,
      updatedAt: new Date().toISOString(),
      updatedByName: 'Tolu Adebayo',
    };
    saved.push(row);
    return structuredClone(row);
  },
};
