// Shift summary (Exit-F01 11.11, EX-06, RB-06): this checker's checks since they signed in, then
// hand over to the next checker or end the shift. Every check was saved when it was made (exit is
// online only, D-16), so the summary can say they are all recorded.
import { unwrap } from '@skipa/api-client';
import { Button, Feedback, Spinner, State } from '@skipa/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';

import { api, markHandedOver } from '../../api.ts';
import { checkStore } from '../../features/check/store.ts';
import { shiftQuery, type ShiftSummary } from '../../features/shift/shift.ts';
import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { watDay, watTime } from '../../lib/format.ts';
import { sessionQuery, useSignOut } from '../../session.ts';

const pct = (part: number, whole: number) => (whole === 0 ? 0 : Math.round((part / whole) * 100));

function Results({ s }: { s: ShiftSummary }) {
  const clear = s.clear ?? Math.max(0, s.checks - s.flagged - s.invalid);
  const flaggedOk = Math.max(0, s.flagged - s.mismatches);
  const parts = [
    { n: clear, c: 'bg-exit-clear' },
    { n: flaggedOk, c: 'bg-exit-flagged' },
    { n: s.mismatches, c: 'bg-exit-mismatch' },
    { n: s.invalid, c: 'bg-exit-invalid' },
  ];
  return (
    <section className="flex flex-col gap-[6px] rounded-md border border-subtle bg-surface px-4 py-[14px]">
      <h2 className="t-label m-0">{en.shift.results}</h2>
      {s.checks > 0 && (
        <div aria-hidden className="flex h-[14px] overflow-hidden rounded-[7px]">
          {parts.map((p) => (
            <span key={p.c} className={p.c} style={{ width: `${String(pct(p.n, s.checks))}%` }} />
          ))}
        </div>
      )}
      <span className="t-caption text-secondary">
        {en.shift.breakdown(clear, s.flagged, s.mismatches, s.invalid)}
      </span>
    </section>
  );
}

function Shift() {
  const { staff } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const signOut = useSignOut();
  const shift = useQuery({ ...shiftQuery, staleTime: 0 });
  const handOver = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/auth/hand-over')),
    onSuccess: () => {
      // The layout sees the session end and sends the next checker to sign-in.
      markHandedOver();
      checkStore.clear();
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
      queryClient.setQueryData(sessionQuery.queryKey, null);
    },
  });

  const s = shift.data;
  const now = new Date();
  const first = staff.name.split(/\s+/)[0] ?? staff.name;
  const hours = s === undefined ? 0 : (now.getTime() - Date.parse(s.startedAt)) / 3_600_000;

  return (
    <main className="flex flex-1 flex-col gap-4 bg-page p-6 md:px-24">
      {s !== undefined && (
        <span className="t-micro text-muted uppercase tracking-[0.08em]">
          {en.shift.when(watDay(new Date(s.startedAt)), watTime(s.startedAt), watTime(now))}
        </span>
      )}
      <h1 className="t-h1 m-0 md:text-[32px]/[36px]">{en.shift.title(first)}</h1>
      {shift.isPending ? (
        <Spinner label={en.scan.checking} />
      ) : shift.isError ? (
        <State
          art="error"
          title={describeError(shift.error).title}
          body={describeError(shift.error).body}
          action={{
            label: en.common.tryAgain,
            icon: 'refresh',
            onClick: () => void shift.refetch(),
          }}
        />
      ) : s === undefined ? null : (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {[
              {
                l: en.shift.checks,
                v: String(s.checks),
                n: hours >= 1 ? en.shift.perHour(Math.round(s.checks / hours)) : en.shift.firstHour,
              },
              {
                l: en.shift.flagged,
                v: String(s.flagged),
                n: en.shift.share(pct(s.flagged, s.checks)),
              },
              {
                l: en.shift.mismatches,
                v: String(s.mismatches),
                n: s.mismatches > 0 ? en.shift.sentToTill : en.shift.none,
              },
              {
                l: en.shift.median,
                v:
                  s.medianPaymentToExitSeconds === null
                    ? en.shift.noMedian
                    : en.shift.seconds(s.medianPaymentToExitSeconds),
                n: en.shift.medianNote,
              },
            ].map((t) => (
              <div
                key={t.l}
                className="flex flex-col gap-[2px] rounded-md border border-subtle bg-surface px-4 py-[14px]"
              >
                <span className="t-caption text-secondary">{t.l}</span>
                <span className="t-money-lg">{t.v}</span>
                <span className="t-micro text-muted">{t.n}</span>
              </div>
            ))}
          </div>
          <Results s={s} />
          {s.checks > 0 && (
            <Feedback
              kind="alert"
              tone="success"
              title={en.shift.recorded(s.checks)}
              body={en.shift.recordedBody}
            />
          )}
        </>
      )}
      {handOver.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(handOver.error).body} />
      )}
      <div className="mt-auto flex flex-col gap-2">
        <Button
          variant="secondary"
          size="lg"
          full
          icon="user"
          label={en.shift.handOver}
          loading={handOver.isPending}
          onClick={() => {
            handOver.mutate();
          }}
        />
        <Button
          size="lg"
          full
          icon="power"
          label={en.shift.endShift}
          onClick={() => {
            checkStore.clear();
            void signOut();
          }}
        />
        <div className="flex justify-between gap-3 pt-2">
          <Link to="/" className="t-label">
            {en.shift.back}
          </Link>
          <Link to="/" search={{ tour: true }} className="t-label">
            {en.shift.tour}
          </Link>
        </div>
      </div>
    </main>
  );
}

export const Route = createFileRoute('/_app/shift')({ component: Shift });
