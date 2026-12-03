// Store · Branding (SD-Branding): the store's draft, live version and history; saving the draft
// (with the contrast report), uploading images, publishing and restoring. See ../branding.ts.
import {
  isBrandingFailure,
  storeBranding,
  type BrandingActor,
  type BrandingFailure,
  type DraftInput,
} from '../branding.ts';
import { apiError, json, mock, readJson, type MockDefinition } from '../http.ts';
import { HEAD_OFFICE, STAFF } from '../seed.ts';
import { auth } from '../state.ts';

const AS_STORE = { 'X-Skipa-Client': 'store/0.0.0' };
const MANAGER = { surface: 'store', email: STAFF.store.email } as const;
const HEAD = { surface: 'store', email: HEAD_OFFICE.email } as const;
const KEY = { ...AS_STORE, 'Idempotency-Key': '0193a1f2-7777-4000-8000-0000000000aa' };
const VERSION_2 = '0193a1f2-7777-7000-8000-000000000102';
const MISSING = '0193a1f2-7777-7000-8000-0000000000ff';

function actor(): BrandingActor | Response {
  if (!auth.isSignedIn('store')) return apiError('AUTH-001');
  const user = auth.storeUser();
  return { id: user.id, name: user.name, role: user.role, organisationId: user.organisationId };
}

function failed(f: BrandingFailure): Response {
  switch (f.code) {
    case 'SYS-400':
      return apiError(
        'SYS-400',
        `${f.field}: ${f.reason}`,
        {},
        { field: f.field, reason: f.reason },
      );
    case 'SYS-409':
      return apiError(
        'SYS-409',
        f.message,
        {},
        f.contrast === undefined ? undefined : { contrast: f.contrast },
      );
    default:
      return apiError(f.code);
  }
}

const result = (r: object, status = 200): Response =>
  isBrandingFailure(r) ? failed(r) : json(r as never, status);

const draft = (over: Partial<DraftInput> = {}): DraftInput => ({
  displayName: 'Adunni Mart',
  primaryColor: '#7A1F4A',
  accentColor: '#F2B705',
  welcomeMessage: 'Welcome to Adunni Mart! Skip the queue on your everyday shopping.',
  ...over,
});

export const brandingMocks: MockDefinition[] = [
  mock(
    'getBranding',
    () => {
      const user = actor();
      if (user instanceof Response) return user;
      return result(storeBranding.list(user));
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD },
    ],
  ),
  mock(
    'saveBrandingDraft',
    async ({ request }) => {
      const user = actor();
      if (user instanceof Response) return user;
      const body = await readJson<DraftInput>(request);
      if (
        typeof body?.displayName !== 'string' ||
        typeof body.primaryColor !== 'string' ||
        typeof body.accentColor !== 'string'
      )
        return failed({ code: 'SYS-400', field: 'displayName', reason: 'required' });
      return result(storeBranding.saveDraft(user, body));
    },
    [
      { headers: AS_STORE, signIn: HEAD, body: draft() },
      // Saved even though white text can't be read on it; publishing is what's blocked (BR-04).
      { headers: AS_STORE, signIn: HEAD, body: draft({ primaryColor: '#F2C94C' }) },
      { headers: AS_STORE, signIn: MANAGER, body: draft() },
    ],
  ),
  mock(
    'uploadBrandAsset',
    async ({ request }) => {
      const user = actor();
      if (user instanceof Response) return user;
      let form: FormData | null = null;
      try {
        form = await request.formData();
      } catch {
        // No multipart body: the API answers that it wants multipart/form-data.
      }
      const file = form?.get('file');
      const kind = form?.get('kind');
      return result(
        storeBranding.upload(
          user,
          typeof kind === 'string' ? kind.trim() : null,
          file instanceof File ? file : null,
        ),
        201,
      );
    },
    [{ headers: AS_STORE, signIn: HEAD }],
  ),
  mock(
    'publishBranding',
    () => {
      const user = actor();
      if (user instanceof Response) return user;
      return result(storeBranding.publish(user));
    },
    [
      { headers: KEY, signIn: HEAD },
      { headers: KEY, signIn: MANAGER },
    ],
  ),
  mock(
    'restoreBranding',
    ({ params }) => {
      const user = actor();
      if (user instanceof Response) return user;
      return result(storeBranding.restore(user, params.versionId ?? ''));
    },
    [
      { headers: AS_STORE, signIn: HEAD, params: { versionId: VERSION_2 } },
      { headers: AS_STORE, signIn: HEAD, params: { versionId: MISSING } },
    ],
  ),
];
