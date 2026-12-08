// Onboarding (SA-Onboarding, PRD 11.1): the stores still onboarding, and the chosen one's checklist
// from agreement to go-live, its contacts (head office, IT contact, Skipa lead, target go-live) and,
// when approving, its staging test (gap 79). Super admins tick steps, change the contacts and
// approve go-live; support reads only.
import { hasPermission } from '@skipa/domain/rbac';
import { Button, cx, Feedback, SkeletonRows, State } from '@skipa/ui';
import { useQueries, useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import { Checklist } from '../../features/stores/Checklist.tsx';
import { Contacts } from '../../features/stores/Contacts.tsx';
import { AddStorePanel } from '../../features/stores/StoreForms.tsx';
import {
  checklistQuery,
  progress,
  readyToGoLive,
  storeQuery,
  storesQuery,
} from '../../features/stores/stores.ts';
import { en } from '../../i18n/en.ts';
import { useFlash } from '../../lib/flash.ts';
import { useStaff } from '../../session.ts';

const o = en.onboarding;

interface Search {
  store?: string;
  /** Just added from "Add a store": say so once. */
  added?: boolean;
}

function Onboarding() {
  const staff = useStaff();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [adding, setAdding] = useState(false);
  const [message, show] = useFlash();
  const canEdit = staff !== null && hasPermission(staff.role, 'admin.stores');

  const queue = useQuery(storesQuery({ q: '', status: 'onboarding' }));
  const queued = queue.data ?? [];
  const selectedId = search.store ?? queued[0]?.id ?? null;
  const progressOf = useQueries({
    queries: queued.map((s) => checklistQuery(s.id)),
  });
  const store = useQuery({ ...storeQuery(selectedId ?? ''), enabled: selectedId !== null });
  const checklist = useQuery({
    ...checklistQuery(selectedId ?? ''),
    enabled: selectedId !== null,
  });

  // "Eko Fresh Market added." once, then the URL forgets it (a reload doesn't say it again).
  const added = search.added === true ? store.data?.name : undefined;
  useEffect(() => {
    if (added === undefined) return;
    show(en.storeForms.add.done(added));
    void navigate({ to: '/onboarding', search: { store: search.store }, replace: true });
  }, [added, navigate, search.store, show]);

  const select = (id: string) => {
    void navigate({ to: '/onboarding', search: { store: id } });
  };

  const failure = queue.error ?? store.error ?? checklist.error;

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{o.title}</h1>
          <span className="t-d-body text-secondary">{o.sub}</span>
        </div>
        {canEdit && (
          <Button
            variant="secondary"
            size="sm"
            icon="plus"
            label={en.stores.add}
            onClick={() => {
              setAdding(true);
            }}
          />
        )}
      </div>

      {message !== null && <Feedback kind="toast" tone="success" title={message} />}

      {failure !== null ? (
        <ErrorScreen
          error={failure}
          onRetry={() => {
            void queue.refetch();
            void store.refetch();
            void checklist.refetch();
          }}
          onHome={() => void navigate({ to: '/' })}
        />
      ) : queue.isPending ? (
        <SkeletonRows rows={6} label={o.loading} />
      ) : selectedId === null ? (
        <State art="inbox" title={o.empty} body={o.emptyBody} />
      ) : (
        <>
          {queued.length > 0 && (
            <nav aria-label={o.queue} className="flex flex-wrap gap-2">
              {queued.map((s, i) => {
                const steps = progressOf[i]?.data?.steps;
                const p = steps === undefined ? null : progress(steps);
                const on = s.id === selectedId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-current={on ? 'true' : undefined}
                    onClick={() => {
                      select(s.id);
                    }}
                    className={cx(
                      'flex flex-col items-start rounded-md border-[1.5px] px-4 py-[10px] text-left text-primary outline-none focus-visible:shadow-focus',
                      on ? 'border-(--indigo-700) bg-(--indigo-100)' : 'border-default bg-surface',
                    )}
                  >
                    <b className="t-d-label">{s.name}</b>
                    <span className="t-d-caption text-muted">
                      {steps === undefined || p === null
                        ? '…'
                        : readyToGoLive(steps) &&
                            !steps.some((x) => x.key === 'go_live_approved' && x.status === 'done')
                          ? o.ready
                          : o.progress(p.done, p.total)}
                    </span>
                  </button>
                );
              })}
            </nav>
          )}
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
            {store.data === undefined || checklist.data === undefined ? (
              <SkeletonRows rows={9} label={o.loading} />
            ) : (
              <Checklist
                store={store.data}
                checklist={checklist.data}
                canEdit={canEdit && store.data.status !== 'ended'}
                onSaved={() => {
                  show(o.saved);
                }}
                onApproved={() => {
                  show(o.approved(store.data.name));
                }}
              />
            )}
            <aside className="flex flex-col gap-4">
              {store.data !== undefined && checklist.data !== undefined && (
                <Contacts
                  store={store.data}
                  checklist={checklist.data}
                  canEdit={canEdit && store.data.status !== 'ended'}
                  onSaved={() => {
                    show(o.contacts.saved);
                  }}
                />
              )}
              <section className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface px-5 py-[18px]">
                <h2 className="t-d-h3 m-0">{o.before.title}</h2>
                <ul className="t-d-body m-0 flex flex-col gap-[6px] pl-[18px] text-secondary">
                  {o.before.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </section>
            </aside>
          </div>
        </>
      )}

      {adding && (
        <AddStorePanel
          onClose={() => {
            setAdding(false);
          }}
          onCreated={(created) => {
            setAdding(false);
            void navigate({ to: '/onboarding', search: { store: created.id, added: true } });
          }}
        />
      )}
    </main>
  );
}

export const Route = createFileRoute('/_app/onboarding')({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(typeof s.store === 'string' && /^[0-9a-f-]{36}$/.test(s.store) ? { store: s.store } : {}),
    ...(s.added === true || s.added === 'true' ? { added: true } : {}),
  }),
  component: Onboarding,
});
