// Stores and onboarding (PRD 11.1, SA-09, PY-12): the store list, one store, its onboarding
// checklist, and the changes a super admin makes to them. Creating a store and its Paystack
// subaccount carry an Idempotency-Key made when the form opens, so a retry can't act twice.
import { ApiError, idempotencyHeader, unwrap, type Schema } from '@skipa/api-client';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';

import { api } from '../../api.ts';

export type Organisation = Schema<'Organisation'>;
export type Checklist = Schema<'OnboardingChecklist'>;
export type Step = Checklist['steps'][number];
export type OrgStatus = Organisation['status'];
export type SyncState = 'live' | 'failing' | 'testing' | 'none';

/** Pages fetched at most: 50 stores a page is far beyond the pilot. */
const MAX_PAGES = 10;

/** Every store matching the search and status (the API's filters), all pages. */
export const storesQuery = (filters: { q: string; status: OrgStatus | null }) =>
  queryOptions({
    queryKey: ['admin', 'organisations', 'list', filters] as const,
    queryFn: async () => {
      const all: Organisation[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const res: Schema<'PageOrganisation'> = await unwrap(
          api.GET('/v1/admin/organisations', {
            params: {
              query: {
                ...(filters.q === '' ? {} : { q: filters.q }),
                ...(filters.status === null ? {} : { status: filters.status }),
                ...(cursor === null ? {} : { cursor }),
              },
            },
          }),
        );
        all.push(...res.data);
        cursor = res.nextCursor ?? null;
        if (cursor === null) break;
      }
      return all;
    },
    staleTime: 15_000,
  });

export const storeQuery = (organisationId: string) =>
  queryOptions({
    queryKey: ['admin', 'organisations', 'one', organisationId] as const,
    queryFn: () =>
      unwrap(
        api.GET('/v1/admin/organisations/{organisationId}', {
          params: { path: { organisationId } },
        }),
      ),
    staleTime: 15_000,
  });

export const checklistQuery = (organisationId: string) =>
  queryOptions({
    queryKey: ['admin', 'onboarding', organisationId] as const,
    queryFn: () =>
      unwrap(
        api.GET('/v1/admin/organisations/{organisationId}/onboarding', {
          params: { path: { organisationId } },
        }),
      ),
    staleTime: 15_000,
  });

export const syncState = (o: Organisation): SyncState =>
  o.syncHealth === 'live' || o.syncHealth === 'failing' || o.syncHealth === 'testing'
    ? o.syncHealth
    : 'none';

/** Steps that count toward "6 of 8 done": everything but those not needed for this store. */
export function progress(steps: readonly Step[]): { done: number; total: number } {
  const counted = steps.filter((s) => s.status !== 'not_applicable');
  return { done: counted.filter((s) => s.status === 'done').length, total: counted.length };
}

/** Go-live may be approved once every other step is done or not needed (domain/onboarding). */
export const readyToGoLive = (steps: readonly Step[]): boolean =>
  steps
    .filter((s) => s.key !== 'go_live_approved')
    .every((s) => s.status === 'done' || s.status === 'not_applicable');

/** "2" → 200 basis points; null when it isn't a fee from 0 to 20%. */
export function bpsOf(percent: string): number | null {
  const text = percent.trim().replace('%', '');
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(text)) return null;
  const bps = Math.round(Number(text) * 100);
  return bps <= 2_000 ? bps : null;
}

export const isEmail = (value: string): boolean => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim());

/** A field the API named in a SYS-400 (details.field). */
export function badField(error: unknown): string | null {
  return error instanceof ApiError && error.code === 'SYS-400' ? error.detail('field') : null;
}

const refused = (error: unknown): boolean =>
  error instanceof ApiError && (error.code === 'SYS-400' || error.code === 'SYS-409');

function useRefresh() {
  const queryClient = useQueryClient();
  return () => {
    for (const queryKey of [
      ['admin', 'organisations'],
      ['admin', 'onboarding'],
      ['admin', 'overview'],
      ['admin', 'stores'],
    ])
      void queryClient.invalidateQueries({ queryKey });
  };
}

/**
 * A key per form: made when it opens, renewed when it closes, and after the API refused the details
 * (SYS-400, SYS-409), since corrected details are a new request. A timeout or server fault keeps
 * it, so a retry can't act twice.
 */
function useKey() {
  const key = useRef(crypto.randomUUID());
  return {
    get: () => key.current,
    renew: () => {
      key.current = crypto.randomUUID();
    },
  };
}

export function useCreateStore() {
  const refresh = useRefresh();
  const key = useKey();
  const mutation = useMutation({
    mutationFn: (body: Schema<'OrganisationCreate'>) =>
      unwrap(
        api.POST('/v1/admin/organisations', {
          params: { header: idempotencyHeader(key.get()) },
          body,
        }),
      ),
    onSuccess: refresh,
    onError: (error) => {
      if (refused(error)) key.renew();
    },
  });
  return { mutation, renew: key.renew };
}

export function useUpdateStore(organisationId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: Schema<'OrganisationPatch'>) =>
      unwrap(
        api.PATCH('/v1/admin/organisations/{organisationId}', {
          params: { path: { organisationId } },
          body,
        }),
      ),
    onSuccess: refresh,
  });
}

export function useChangePlan(organisationId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: Schema<'PlanChange'>) =>
      unwrap(
        api.POST('/v1/admin/organisations/{organisationId}/plan', {
          params: { path: { organisationId } },
          body,
        }),
      ),
    onSuccess: refresh,
  });
}

export function useCreateSubaccount(organisationId: string) {
  const refresh = useRefresh();
  const key = useKey();
  const mutation = useMutation({
    mutationFn: (body: Schema<'SubaccountCreate'>) =>
      unwrap(
        api.POST('/v1/admin/organisations/{organisationId}/subaccount', {
          params: { path: { organisationId }, header: idempotencyHeader(key.get()) },
          body,
        }),
      ),
    onSuccess: refresh,
    onError: (error) => {
      if (refused(error)) key.renew();
    },
  });
  return { mutation, renew: key.renew };
}

export function useCreateBranch(organisationId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: Schema<'BranchCreate'>) =>
      unwrap(
        api.POST('/v1/admin/organisations/{organisationId}/branches', {
          params: { path: { organisationId } },
          body,
        }),
      ),
    onSuccess: refresh,
  });
}

export function useUpdateStep(organisationId: string) {
  const queryClient = useQueryClient();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ stepKey, ...body }: { stepKey: Step['key'] } & Schema<'OnboardingStepUpdate'>) =>
      unwrap(
        api.PUT('/v1/admin/organisations/{organisationId}/onboarding/{stepKey}', {
          params: { path: { organisationId, stepKey } },
          body,
        }),
      ),
    onSuccess: (checklist) => {
      queryClient.setQueryData(checklistQuery(organisationId).queryKey, checklist);
      refresh();
    },
  });
}

/**
 * Banks for the Paystack subaccount, by their CBN codes. The contract has no bank list (progress
 * log, gap 80); these are the banks Nigerian retailers bank with most.
 */
export const BANKS: readonly { code: string; name: string }[] = [
  { code: '044', name: 'Access Bank' },
  { code: '050', name: 'Ecobank Nigeria' },
  { code: '070', name: 'Fidelity Bank' },
  { code: '011', name: 'First Bank of Nigeria' },
  { code: '214', name: 'First City Monument Bank' },
  { code: '058', name: 'Guaranty Trust Bank' },
  { code: '082', name: 'Keystone Bank' },
  { code: '076', name: 'Polaris Bank' },
  { code: '101', name: 'Providus Bank' },
  { code: '221', name: 'Stanbic IBTC Bank' },
  { code: '232', name: 'Sterling Bank' },
  { code: '032', name: 'Union Bank of Nigeria' },
  { code: '033', name: 'United Bank for Africa' },
  { code: '035', name: 'Wema Bank' },
  { code: '057', name: 'Zenith Bank' },
];
