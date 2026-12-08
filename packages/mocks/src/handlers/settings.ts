// Store · Settings (SD-Settings): a branch's settings, its entrance QR codes and printable signs,
// and the signed-in person's alert channels. Switch-off and switch-on are in store.ts.
import { HttpResponse } from 'msw';

import { apiError, json, mock, newRequestId, readJson, type MockDefinition } from '../http.ts';
import { shopperBrand } from '../branding.ts';
import { BRANCHES, HEAD_OFFICE, STAFF } from '../seed.ts';
import { storeSettings, type SettingsActor, type SettingsFailure } from '../settings.ts';
import { auth } from '../state.ts';

const AS_STORE = { 'X-Skipa-Client': 'store/0.0.0' };
const MANAGER = { surface: 'store', email: STAFF.store.email } as const;
const HEAD = { surface: 'store', email: HEAD_OFFICE.email } as const;
const LEKKI = BRANCHES[0]?.branch.branchId ?? '';
const IKEJA = BRANCHES[1]?.branch.branchId ?? '';
const MAIN_ENTRANCE = '0193a1f2-6666-7000-8000-000000000001';
const MISSING = '0193a1f2-6666-7000-8000-0000000000ff';

function actor(): SettingsActor | Response {
  if (!auth.isSignedIn('store')) return apiError('AUTH-001');
  const user = auth.storeUser();
  return {
    id: user.id,
    role: user.role,
    organisationId: user.organisationId,
    branchIds: user.branchIds,
  };
}

function failed(f: SettingsFailure): Response {
  switch (f.code) {
    case 'SYS-400':
      return apiError(
        'SYS-400',
        `${f.field}: ${f.reason}`,
        {},
        f.problems === undefined ? { field: f.field, reason: f.reason } : { problems: f.problems },
      );
    case 'SYS-409':
      return apiError(
        'SYS-409',
        'critical alerts cannot be switched off',
        {},
        { alertKeys: f.alertKeys },
      );
    default:
      return apiError(f.code);
  }
}

/** Failures carry an error code; a QR code's own `code` (QR-LK-ENT-01) is not one. */
const isFailure = (r: object): r is SettingsFailure =>
  'code' in r && typeof r.code === 'string' && /^(SYS|AUTH)-\d{3}$/.test(r.code);
const result = (r: object, status = 200): Response =>
  isFailure(r) ? failed(r) : json(r as never, status);

/** A one-page PDF standing in for the API's A4 sign (the real one carries the store's brand). */
function signPdf(code: string, label: string): Response {
  const text = `%PDF-1.4\n% Skipa entrance sign ${code} (${label})\n%%EOF\n`;
  return new HttpResponse(text, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${code}.pdf"`,
      'X-Request-Id': newRequestId(),
    },
  });
}

export const settingsMocks: MockDefinition[] = [
  mock(
    'getBranchSettings',
    ({ params }) => {
      const user = actor();
      if (user instanceof Response) return user;
      return result(storeSettings.get(user, params.branchId ?? ''));
    },
    [
      { headers: AS_STORE, signIn: MANAGER, params: { branchId: LEKKI } },
      { headers: AS_STORE, signIn: MANAGER, params: { branchId: IKEJA } },
      { headers: AS_STORE, signIn: HEAD, params: { branchId: IKEJA } },
    ],
  ),
  mock(
    'updateBranchSettings',
    async ({ request, params }) => {
      const user = actor();
      if (user instanceof Response) return user;
      const body = await readJson<Parameters<typeof storeSettings.update>[2]>(request);
      if (body?.settings === undefined || typeof body.reason !== 'string')
        return failed({ code: 'SYS-400', field: 'settings', reason: 'required' });
      return result(storeSettings.update(user, params.branchId ?? '', body));
    },
    [
      {
        headers: AS_STORE,
        signIn: HEAD,
        params: { branchId: LEKKI },
        body: {
          settings: { randomCheckRatePct: 10, priceThresholdKobo: 3_000_000 },
          reason: 'Loss went up in November',
        },
      },
      {
        headers: AS_STORE,
        signIn: HEAD,
        params: { branchId: LEKKI },
        body: {
          settings: {
            channelCardEnabled: false,
            channelTransferEnabled: false,
            channelUssdEnabled: false,
          },
          reason: 'Testing the rule',
        },
      },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { branchId: LEKKI },
        body: { settings: { cartMaxItems: 40 }, reason: 'Bigger baskets' },
      },
    ],
  ),
  mock(
    'listQrCodes',
    ({ params }) => {
      const user = actor();
      if (user instanceof Response) return user;
      return result(storeSettings.qrCodes(user, params.branchId ?? ''));
    },
    [
      { headers: AS_STORE, signIn: MANAGER, params: { branchId: LEKKI } },
      { headers: AS_STORE, signIn: MANAGER, params: { branchId: IKEJA } },
    ],
  ),
  mock(
    'createQrCode',
    async ({ request, params }) => {
      const user = actor();
      if (user instanceof Response) return user;
      const body = await readJson<{ locationLabel?: string }>(request);
      return result(
        storeSettings.addQrCode(user, params.branchId ?? '', body?.locationLabel ?? ''),
        201,
      );
    },
    [
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { branchId: LEKKI },
        body: { locationLabel: 'Bakery counter' },
      },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { branchId: LEKKI },
        body: { locationLabel: 'B' },
      },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { branchId: IKEJA },
        body: { locationLabel: 'Bakery counter' },
      },
    ],
  ),
  mock(
    'qrSignPdf',
    ({ params }) => {
      const user = actor();
      if (user instanceof Response) return user;
      const r = storeSettings.printSign(user, params.qrCodeId ?? '');
      return 'sign' in r ? signPdf(r.sign.code, r.sign.locationLabel) : failed(r);
    },
    [
      { headers: AS_STORE, signIn: MANAGER, params: { qrCodeId: MAIN_ENTRANCE } },
      { headers: AS_STORE, signIn: MANAGER, params: { qrCodeId: MISSING } },
    ],
  ),
  // What the PDF sign shows (gap 37), for the dashboard's preview; the fixed words are the API's
  // SIGN_TEXT (tenancy/sign.ts). Viewing it doesn't count as printing.
  mock(
    'getQrSign',
    ({ params }) => {
      const user = actor();
      if (user instanceof Response) return user;
      const qr = storeSettings.qrCode(user, params.qrCodeId ?? '');
      if (!('branchId' in qr)) return failed(qr);
      const seed = BRANCHES.find((b) => b.branch.branchId === qr.branchId);
      if (seed === undefined) return apiError('SYS-404');
      const brand = shopperBrand(seed);
      return json({
        url: `https://app.skipa.ng/q/${qr.code}`,
        code: qr.code,
        storeName: brand.displayName === 'Skipa' ? seed.branch.storeName : brand.displayName,
        branchName: seed.branch.branchName,
        locationLabel: qr.locationLabel,
        primary: brand.primary,
        onPrimary: brand.onPrimary,
        heading: 'Scan to shop with your phone',
        subheading: 'Scan, pay on your phone, show your receipt at the exit. No queue.',
        footer: 'Powered by Skipa',
      });
    },
    [
      { headers: AS_STORE, signIn: MANAGER, params: { qrCodeId: MAIN_ENTRANCE } },
      { headers: AS_STORE, signIn: MANAGER, params: { qrCodeId: MISSING } },
    ],
  ),
  mock(
    'getPaymentChannelStats',
    ({ params }) => {
      const user = actor();
      if (user instanceof Response) return user;
      return result(storeSettings.paymentChannels(user, params.branchId ?? ''));
    },
    [
      { headers: AS_STORE, signIn: MANAGER, params: { branchId: LEKKI } },
      { headers: AS_STORE, signIn: HEAD, params: { branchId: IKEJA } },
      { headers: AS_STORE, signIn: MANAGER, params: { branchId: IKEJA } },
    ],
  ),
  mock(
    'getNotificationPrefs',
    () => {
      const user = actor();
      if (user instanceof Response) return user;
      return json(storeSettings.preferences(user));
    },
    [{ headers: AS_STORE, signIn: MANAGER }, {}],
  ),
  mock(
    'setNotificationPrefs',
    async ({ request }) => {
      const user = actor();
      if (user instanceof Response) return user;
      const rows = await readJson<{ alertKey: string; inApp: boolean; email: boolean }[]>(request);
      if (!Array.isArray(rows))
        return failed({ code: 'SYS-400', field: 'body', reason: 'required' });
      return result(storeSettings.savePreferences(user, rows));
    },
    [
      {
        headers: AS_STORE,
        signIn: MANAGER,
        body: [
          { alertKey: 'daily_summary', inApp: false, email: true, critical: false },
          { alertKey: 'pos_failing', inApp: true, email: true, critical: true },
        ],
      },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        body: [{ alertKey: 'pos_failing', inApp: true, email: false, critical: true }],
      },
    ],
  ),
];
