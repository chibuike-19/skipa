// Loyalty (Admin-A10, SA-Loyalty; 11.1, ST-02, ST-03, ST-07, ST-10): the star rules in force for
// every store, and a new rules version (never an edit of the old one) that starts now. The API
// takes 1–10 stars a completed visit and 1–10 rewarded visits a store a day; the bonuses and tiers
// on the canvas are refused in the MVP, so they show as off. The guest claim window is fixed
// (domain GUEST_CLAIM_DAYS).
//
// Not shown, for want of contract fields (progress log, gap 102): this month's figures (stars
// issued and removed, shoppers with stars) and the tier thresholds.
import { ApiError } from '@skipa/api-client';
import { hasPermission } from '@skipa/domain/rbac';
import { GUEST_CLAIM_DAYS } from '@skipa/domain/stars';
import { Button, Feedback, SidePanel, SkeletonTable, StatusChip, TextField } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';

import { describeError, ErrorScreen } from '../../errors.tsx';
import {
  loyaltyQuery,
  ruleProblem,
  useSaveLoyalty,
  type LoyaltyRules,
} from '../../features/brand/brand.ts';
import { en } from '../../i18n/en.ts';
import { useFlash } from '../../lib/flash.ts';
import { watShortDay } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

const t = en.loyalty;

function Rule({
  title,
  hint,
  on,
  value,
}: {
  title: string;
  hint: string;
  on: boolean;
  value: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[56px_minmax(0,1fr)_160px] items-center gap-4 border-t border-subtle py-3 max-md:grid-cols-[56px_minmax(0,1fr)] max-md:gap-y-2">
      <StatusChip status={on ? 'live' : 'paused'} label={on ? t.on : t.off} size="sm" />
      <span className="flex flex-col">
        <b className="t-d-label">{title}</b>
        <span className="t-d-caption text-muted">{hint}</span>
      </span>
      <span className="flex h-[40px] items-center rounded-sm border-[1.5px] border-default bg-surface px-3 font-semibold tabular-nums max-md:col-start-2">
        {value}
      </span>
    </div>
  );
}

const asNumber = (text: string) => (/^\d{1,2}$/.test(text.trim()) ? Number(text) : Number.NaN);

function SavePanel({
  rules,
  onClose,
  onDone,
}: {
  rules: LoyaltyRules;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const d = t.dialog;
  const [perVisit, setPerVisit] = useState(String(rules.perVisit));
  const [dailyCap, setDailyCap] = useState(String(rules.dailyCapPerStore));
  const [tried, setTried] = useState(false);
  const save = useSaveLoyalty();
  const draft = { perVisit: asNumber(perVisit), dailyCapPerStore: asNumber(dailyCap) };
  const problem = ruleProblem(draft);
  const unchanged =
    draft.perVisit === rules.perVisit && draft.dailyCapPerStore === rules.dailyCapPerStore;
  const next = rules.version + 1;
  const conflict = save.error instanceof ApiError && save.error.code === 'SYS-409';

  const submit = () => {
    setTried(true);
    if (problem !== null || unchanged) return;
    save.mutate(
      { version: next, ...draft },
      {
        onSuccess: (saved) => {
          onDone(d.done(saved.version));
        },
      },
    );
  };

  return (
    <SidePanel
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={d.title(next)}
      closeLabel={d.cancel}
    >
      <form
        noValidate
        className="flex flex-1 flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <span className="t-d-body text-secondary">{d.body}</span>
        <TextField
          label={t.rules.perVisit.label}
          hint={t.rules.perVisit.hint}
          kind="number"
          value={perVisit}
          {...(tried && problem === 'perVisit' ? { error: d.perVisitError } : {})}
          onChange={(e) => {
            setPerVisit(e.target.value);
          }}
        />
        <TextField
          label={t.rules.dailyCapPerStore.label}
          hint={t.rules.dailyCapPerStore.hint}
          kind="number"
          value={dailyCap}
          {...(tried && problem === 'dailyCapPerStore' ? { error: d.dailyCapError } : {})}
          onChange={(e) => {
            setDailyCap(e.target.value);
          }}
        />
        {tried && problem === null && unchanged && (
          <Feedback kind="alert" tone="info" title={d.unchanged} />
        )}
        {save.isError && (
          <Feedback
            kind="alert"
            tone="error"
            title={conflict ? d.conflict : describeError(save.error).body}
          />
        )}
        <span className="t-d-caption text-muted">{t.note}</span>
        <div className="mt-auto flex justify-end gap-2">
          <Button type="button" variant="secondary" label={d.cancel} onClick={onClose} />
          <Button type="submit" label={d.confirm} loading={save.isPending} />
        </div>
      </form>
    </SidePanel>
  );
}

function Loyalty() {
  const navigate = useNavigate();
  const staff = useStaff();
  const canEdit = staff !== null && hasPermission(staff.role, 'admin.config');
  const rules = useQuery(loyaltyQuery);
  const [editing, setEditing] = useState(false);
  const [flash, show] = useFlash();
  const r = t.rules;

  if (rules.isError)
    return (
      <ErrorScreen
        error={rules.error}
        onRetry={() => void rules.refetch()}
        onHome={() => void navigate({ to: '/' })}
      />
    );

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{t.title}</h1>
          <span className="t-d-body text-secondary">{t.sub}</span>
        </div>
        {canEdit && rules.data !== undefined && (
          <Button
            size="sm"
            label={t.save}
            onClick={() => {
              setEditing(true);
            }}
          />
        )}
      </div>
      {flash !== null && <Feedback kind="toast" tone="success" title={flash} />}
      {!canEdit && <Feedback kind="alert" tone="info" title={t.readOnly} />}
      {rules.isPending ? (
        <SkeletonTable label={t.loading} rows={5} />
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
          <section className="flex flex-col gap-1 rounded-lg border border-subtle bg-surface px-5 py-[18px]">
            <h2 className="t-d-h3 m-0 mb-2">
              {t.rulesTitle(
                rules.data.version,
                rules.data.effectiveFrom === undefined
                  ? null
                  : watShortDay(rules.data.effectiveFrom),
              )}
            </h2>
            <Rule
              title={r.perVisit.title}
              hint={r.perVisit.hint}
              on
              value={r.perVisit.value(rules.data.perVisit)}
            />
            <Rule
              title={r.dailyCapPerStore.title}
              hint={r.dailyCapPerStore.hint}
              on
              value={r.dailyCapPerStore.value(rules.data.dailyCapPerStore)}
            />
            <Rule title={r.bigBasket.title} hint={r.bigBasket.hint} on={false} value={t.none} />
            <Rule title={r.comeBack.title} hint={r.comeBack.hint} on={false} value={t.none} />
            <Rule
              title={r.claim.title}
              hint={r.claim.hint}
              on
              value={r.claim.value(GUEST_CLAIM_DAYS)}
            />
            <span className="t-d-caption mt-2 text-muted">{t.note}</span>
          </section>
          <aside className="flex flex-col gap-4">
            <section className="flex flex-col gap-[10px] rounded-lg border border-subtle bg-surface px-5 py-[18px]">
              <div className="flex items-center justify-between gap-3">
                <h2 className="t-d-h3 m-0">{t.tiers}</h2>
                <span className="t-d-caption rounded-pill bg-sunken px-[10px] py-[2px] font-bold">
                  {t.tiersOff}
                </span>
              </div>
              <span className="t-d-caption text-muted">{t.tiersNote}</span>
            </section>
            <section className="flex flex-col gap-2 rounded-lg border border-subtle bg-surface px-5 py-[18px] opacity-75">
              <div className="flex items-center justify-between gap-3">
                <h2 className="t-d-h3 m-0">{t.referrals}</h2>
                <span className="t-d-caption rounded-pill bg-(--ochre-100) px-[10px] py-[2px] font-bold">
                  {t.phase2}
                </span>
              </div>
              <span className="t-d-caption text-secondary">{t.referralsNote}</span>
            </section>
          </aside>
        </div>
      )}
      {editing && rules.data !== undefined && (
        <SavePanel
          rules={rules.data}
          onClose={() => {
            setEditing(false);
          }}
          onDone={(m) => {
            setEditing(false);
            show(m);
          }}
        />
      )}
    </main>
  );
}

export const Route = createFileRoute('/_app/loyalty')({ component: Loyalty });
