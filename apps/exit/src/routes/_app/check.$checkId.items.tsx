// Check the items (Exit-F03 checklist, ExitTools, 6.4, EX-06, EX-07): tick each flagged line, or
// every line on a random check or after a weight outside tolerance. "All match" stays locked until
// every required line is ticked (6.6 AC: a flagged basket can't be cleared before that).
import { ExitBand, ExitChecklist } from '@skipa/ui';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { CheckError } from '../../features/check/CheckError.tsx';
import { useComplete } from '../../features/check/complete.ts';
import { allTicked, checkStore, useChecks } from '../../features/check/store.ts';
import { en } from '../../i18n/en.ts';

function Items() {
  const { checkId } = Route.useParams();
  const navigate = useNavigate();
  useChecks();
  const complete = useComplete(checkId);
  const [lookedForExtras, setLookedForExtras] = useState(false);
  const check = checkStore.get(checkId);
  if (check === undefined) return null;

  const items = check.decision.items ?? [];
  const full = check.fullCheck !== null;
  const required = items.filter((i) => check.required.has(i.orderItemId));
  const others = items.filter((i) => !check.required.has(i.orderItemId));
  const done = required.filter((i) => check.ticked.has(i.orderItemId)).length;
  const ready = allTicked(check);
  const band =
    check.fullCheck === 'random'
      ? en.check.band.random
      : check.fullCheck === 'weight'
        ? en.check.band.weight
        : done > 0
          ? en.check.band.ticked(done, required.length)
          : en.check.band.flagged(required.length);
  const note = ready
    ? en.check.noteReady
    : check.fullCheck === 'random'
      ? en.check.noteFullRandom
      : check.fullCheck === 'weight'
        ? en.check.noteFullWeight
        : en.check.noteLocked;

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <ExitBand
        tone="flagged"
        glyph={
          check.fullCheck === 'random' ? 'refresh' : check.fullCheck === 'weight' ? 'scale' : 'flag'
        }
        title={band}
        {...(check.decision.receipt?.receiptNumber === undefined
          ? {}
          : { reference: check.decision.receipt.receiptNumber })}
      />
      <div className="min-h-0 flex-1 overflow-y-auto bg-surface">
        <ExitChecklist
          title={full ? en.check.fullTitle(done, required.length) : en.check.title}
          lines={required.map((i) => ({
            id: i.orderItemId,
            name: i.name,
            detail: i.flagReason ?? null,
            quantity: i.quantity,
            checked: check.ticked.has(i.orderItemId),
          }))}
          onToggle={(id, on) => {
            checkStore.tick(checkId, id, on);
          }}
          {...(full
            ? {}
            : {
                others: {
                  title: en.check.others,
                  summary: en.check.othersSummary(others.reduce((n, i) => n + i.quantity, 0)),
                  items: others.map((i) => ({ name: i.name, quantity: i.quantity })),
                },
                // A prompt for the checker (canvas ExitTools); the contract has no field for it.
                lookedForExtras: {
                  label: en.check.lookedForExtras,
                  checked: lookedForExtras,
                  onChange: setLookedForExtras,
                },
              })}
          mismatchLabel={en.check.mismatch}
          matchLabel={en.check.match}
          onMismatch={() => {
            void navigate({ to: '/check/$checkId/mismatch', params: { checkId } });
          }}
          onMatch={() => {
            if (!ready) return;
            complete.mutate(
              { result: 'match' },
              {
                onSuccess: () => {
                  void navigate({ to: '/' });
                },
              },
            );
          }}
          matchLocked={!ready}
          matchLoading={complete.isPending}
          note={note}
        />
        <div className="px-5 pb-5 md:px-8">
          <CheckError error={complete.error} />
        </div>
      </div>
    </main>
  );
}

export const Route = createFileRoute('/_app/check/$checkId/items')({
  beforeLoad: ({ params }) => {
    const check = checkStore.get(params.checkId);
    if (check === undefined || check.outcome !== null) throw redirect({ to: '/' });
  },
  component: Items,
});
