// Store settings (SD-Settings, CS-06, NT-04, SD-08), mirroring apps/api tenancy/service.ts and
// notifications/service.ts: each branch's flagging rules, random check rate, limits and payment
// channels (validated by @skipa/domain/settings, one permission per group, only head office
// changes them); entrance QR codes with their codes, scans and printed signs; and each person's
// alert channels, where critical alerts stay on.
import {
  ALERT_PREFERENCES,
  effectivePreference,
  isAlertKey,
  isCriticalAlert,
} from '@skipa/domain/notifications';
import { hasPermission, type Role } from '@skipa/domain/rbac';
import {
  permissionsForChange,
  validateSettings,
  type SettingProblem,
  type SettingValues,
} from '@skipa/domain/settings';

import { BRANCHES } from './seed.ts';

const LK = BRANCHES[0]?.branch.branchId ?? '';
const IK = BRANCHES[1]?.branch.branchId ?? '';

/** The database defaults (apps/api db/schema.ts branchSettings, branches.random_check_rate_pct). */
const DEFAULTS: SettingValues = {
  cartMaxValueKobo: 15_000_000,
  cartMaxItems: 30,
  ruleExtraChecksEnabled: true,
  rulePriceThresholdEnabled: true,
  priceThresholdKobo: 2_500_000,
  ruleItemCountEnabled: true,
  largeBasketItems: 15,
  ruleBasketValueEnabled: true,
  basketValueThresholdKobo: 10_000_000,
  rulePreviousMismatchEnabled: true,
  randomCheckRatePct: 5,
  weightToleranceBps: 300,
  exitWindowMinutes: 30,
  sessionTimeoutMinutes: 60,
  exitSessionIdleHours: 12,
  refundHeadOfficeThresholdKobo: 2_000_000,
  supportFirstReplyMinutes: 15,
  stalePriceHours: 24,
  channelCardEnabled: true,
  channelTransferEnabled: true,
  channelUssdEnabled: true,
};

export interface MockQrCode {
  id: string;
  branchId: string;
  code: string;
  locationLabel: string;
  active: boolean;
  scans7d: number;
  signsPrinted: number;
  lastPrintedAt: string | null;
}

export interface SettingsActor {
  id: string;
  role: string;
  organisationId: string;
  branchIds: readonly string[];
}

export interface Preference {
  alertKey: string;
  inApp: boolean;
  email: boolean;
  critical: boolean;
}

export type SettingsFailure =
  | { code: 'SYS-400'; field: string; reason: string; problems?: SettingProblem[] }
  | { code: 'SYS-409'; alertKeys: string[] }
  | { code: 'SYS-404' | 'AUTH-005' };

const qr = (n: number) => `0193a1f2-6666-7000-8000-${String(n).padStart(12, '0')}`;

function seedQrCodes(): MockQrCode[] {
  const c = (
    n: number,
    branchId: string,
    code: string,
    locationLabel: string,
    scans7d: number,
    signsPrinted: number,
    lastPrintedAt: string | null,
  ): MockQrCode => ({
    id: qr(n),
    branchId,
    code,
    locationLabel,
    active: true,
    scans7d,
    signsPrinted,
    lastPrintedAt,
  });
  return [
    // The entrance code shoppers check in with (seed.ts BRANCHES), made at onboarding.
    c(1, LK, BRANCHES[0]?.qrCode ?? '', 'Main entrance', 610, 4, '2026-10-20T09:00:00.000Z'),
    c(2, LK, 'QR-LK-PAR-01', 'Car park entrance', 262, 2, '2026-10-20T09:05:00.000Z'),
    c(3, LK, 'QR-LK-DRI-01', 'Drinks aisle', 101, 1, '2026-11-02T10:00:00.000Z'),
    c(4, LK, 'QR-LK-POS-01', 'Till queue poster', 65, 3, '2026-11-15T08:30:00.000Z'),
    c(5, IK, BRANCHES[1]?.qrCode ?? '', 'Main entrance', 288, 2, '2026-10-21T09:00:00.000Z'),
  ];
}

const state = {
  settings: new Map<string, SettingValues>(),
  qrCodes: new Map<string, MockQrCode>(),
  prefs: new Map<string, Map<string, { inApp: boolean; email: boolean }>>(),
};

export function resetSettings(): void {
  state.settings = new Map([
    [LK, { ...DEFAULTS }],
    // Raised after loss went up at Ikeja (canvas SD-Settings).
    [IK, { ...DEFAULTS, randomCheckRatePct: 10 }],
  ]);
  state.qrCodes = new Map(seedQrCodes().map((q) => [q.id, q]));
  state.prefs = new Map();
}
resetSettings();

/** Head office reaches every branch of the organisation; others their assigned branches. */
function inScope(actor: SettingsActor, branchId: string): boolean {
  const branch = BRANCHES.find((b) => b.branch.branchId === branchId);
  if (branch?.branch.organisationId !== actor.organisationId) return false;
  return actor.role === 'head_office_admin' || actor.branchIds.includes(branchId);
}

/** QR-{branch}-{first 3 letters of the label's longest word}- (tenancy/service.ts qrCodePrefix). */
export function qrCodePrefix(branchCode: string, locationLabel: string): string {
  const words = locationLabel.toUpperCase().match(/[A-Z]+/g) ?? [];
  const longest = words.reduce((a, b) => (b.length > a.length ? b : a), '');
  return `QR-${branchCode}-${longest.slice(0, 3).padEnd(3, 'X')}-`;
}

const qrOut = (q: MockQrCode) => ({
  id: q.id,
  code: q.code,
  locationLabel: q.locationLabel,
  active: q.active,
  scans7d: q.scans7d,
  signsPrinted: q.signsPrinted,
  lastPrintedAt: q.lastPrintedAt,
});

export const storeSettings = {
  get(actor: SettingsActor, branchId: string): SettingValues | SettingsFailure {
    const found = state.settings.get(branchId);
    if (found === undefined || !inScope(actor, branchId)) return { code: 'SYS-404' };
    return { ...found };
  },

  update(
    actor: SettingsActor,
    branchId: string,
    input: { settings: Partial<SettingValues>; reason: string },
  ): SettingValues | SettingsFailure {
    if (input.reason.trim().length < 3)
      return { code: 'SYS-400', field: 'reason', reason: 'required' };
    const missing = permissionsForChange(input.settings).filter(
      (p) => !hasPermission(actor.role as Role, p),
    );
    if (missing.length > 0) return { code: 'AUTH-005' };
    const current = state.settings.get(branchId);
    if (current === undefined || !inScope(actor, branchId)) return { code: 'SYS-404' };
    const result = { ...current, ...input.settings };
    const problems = validateSettings(input.settings, result);
    if (problems.length > 0)
      return { code: 'SYS-400', field: problems[0]?.field ?? '', reason: 'invalid', problems };
    state.settings.set(branchId, result);
    return { ...result };
  },

  qrCodes(actor: SettingsActor, branchId: string) {
    if (!inScope(actor, branchId)) return { code: 'SYS-404' } as const;
    return [...state.qrCodes.values()].filter((q) => q.branchId === branchId).map(qrOut);
  },

  addQrCode(actor: SettingsActor, branchId: string, locationLabel: string) {
    if (!hasPermission(actor.role as Role, 'branch.details.update'))
      return { code: 'AUTH-005' } as const;
    const label = locationLabel.trim();
    if (label.length < 2 || label.length > 60)
      return { code: 'SYS-400', field: 'locationLabel', reason: 'length' } as const;
    const branch = BRANCHES.find((b) => b.branch.branchId === branchId);
    if (branch === undefined || !inScope(actor, branchId)) return { code: 'SYS-404' } as const;
    const prefix = qrCodePrefix(branch.code, label);
    const next = [...state.qrCodes.values()].filter((q) => q.code.startsWith(prefix)).length + 1;
    if (next > 99) return { code: 'SYS-400', field: 'locationLabel', reason: 'too_many' } as const;
    const created: MockQrCode = {
      id: crypto.randomUUID(),
      branchId,
      code: `${prefix}${String(next).padStart(2, '0')}`,
      locationLabel: label,
      active: true,
      scans7d: 0,
      signsPrinted: 0,
      lastPrintedAt: null,
    };
    state.qrCodes.set(created.id, created);
    return qrOut(created);
  },

  /** A QR code in the actor's branches, for the sign preview (not counted as printed). */
  qrCode(actor: SettingsActor, qrCodeId: string): MockQrCode | { code: 'SYS-404' } {
    const found = state.qrCodes.get(qrCodeId);
    if (found === undefined || !inScope(actor, found.branchId)) return { code: 'SYS-404' };
    return { ...found };
  },

  /** Each channel's last 7 days at a branch (PY-11): finished attempts, paid share, success. */
  paymentChannels(actor: SettingsActor, branchId: string) {
    if (!inScope(actor, branchId)) return { code: 'SYS-404' as const };
    const code = BRANCHES.find((b) => b.branch.branchId === branchId)?.code;
    // Canvas SD-Settings · Limits: Lekki's card 97% of 64%, transfer 96% of 28%, USSD 89%.
    const figures: [string, number, number, number][] =
      code === 'IK'
        ? [
            ['card', 412, 95, 58],
            ['bank_transfer', 251, 94, 33],
            ['ussd', 73, 86, 9],
          ]
        : [
            ['card', 980, 97, 64],
            ['bank_transfer', 440, 96, 28],
            ['ussd', 136, 89, 8],
          ];
    return {
      from: new Date(Date.now() - 7 * 86_400_000).toISOString(),
      channels: figures.map(([channel, attempts, successPct, sharePct]) => ({
        channel: channel as 'card' | 'bank_transfer' | 'ussd',
        attempts,
        successPct,
        sharePct,
      })),
    };
  },

  /** A printed sign: counts it, and gives what the PDF shows. */
  printSign(
    actor: SettingsActor,
    qrCodeId: string,
  ): { sign: { code: string; locationLabel: string } } | { code: 'SYS-404' } {
    const found = state.qrCodes.get(qrCodeId);
    if (found === undefined || !inScope(actor, found.branchId)) return { code: 'SYS-404' };
    found.signsPrinted += 1;
    found.lastPrintedAt = new Date().toISOString();
    return { sign: { code: found.code, locationLabel: found.locationLabel } };
  },

  preferences(actor: { id: string }): Preference[] {
    const saved = state.prefs.get(actor.id);
    return ALERT_PREFERENCES.map((p) => ({
      alertKey: p.key,
      ...effectivePreference(p.key, saved?.get(p.key)),
      critical: p.critical,
    }));
  },

  savePreferences(
    actor: { id: string },
    rows: { alertKey: string; inApp: boolean; email: boolean }[],
  ): Preference[] | SettingsFailure {
    if (rows.some((r) => !isAlertKey(r.alertKey)))
      return { code: 'SYS-400', field: 'alertKey', reason: 'unknown' };
    const locked = rows.filter(
      (r) => isAlertKey(r.alertKey) && isCriticalAlert(r.alertKey) && (!r.inApp || !r.email),
    );
    if (locked.length > 0) return { code: 'SYS-409', alertKeys: locked.map((r) => r.alertKey) };
    const saved =
      state.prefs.get(actor.id) ?? new Map<string, { inApp: boolean; email: boolean }>();
    for (const r of rows) saved.set(r.alertKey, { inApp: r.inApp, email: r.email });
    state.prefs.set(actor.id, saved);
    return storeSettings.preferences(actor);
  },
};
