// Weigh the basket (Exit-F03 weigh, ExitTools weight-ok / weight-out, EX-04, EX-05): the checker
// types the exit scale's reading on a big keypad; the API compares it with the expected weight
// ±tolerance. Within: record the match (after the flagged items, if any). Outside: every line is
// checked.
import { unwrap } from '@skipa/api-client';
import { applyKey, Button, ExitBand, Keypad, WeightCheck, WeightEntry } from '@skipa/ui';
import { useMutation } from '@tanstack/react-query';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { api } from '../../api.ts';
import { CheckError } from '../../features/check/CheckError.tsx';
import { useComplete } from '../../features/check/complete.ts';
import { checkStore, useChecks } from '../../features/check/store.ts';
import { en } from '../../i18n/en.ts';
import { barPosition, deltaPercent, gramsFrom, kg, tolerance } from '../../lib/format.ts';

function Weigh() {
  const { checkId } = Route.useParams();
  const navigate = useNavigate();
  useChecks();
  const [typed, setTyped] = useState('');
  const complete = useComplete(checkId);
  const weigh = useMutation({
    mutationFn: (grams: number) =>
      unwrap(
        api.POST('/v1/exit/checks/{checkId}/weight', {
          params: { path: { checkId } },
          body: { actualWeightGrams: grams },
        }),
      ).then((result) => ({ grams, result })),
    onSuccess: ({ grams, result }) => {
      checkStore.weighed(checkId, grams, result);
    },
  });
  const check = checkStore.get(checkId);
  if (check === undefined) return null;
  const d = check.decision;
  const expected = d.expectedWeightGrams ?? 0;
  const range = d.weightRangeGrams ?? { min: expected, max: expected };
  const tol = tolerance(expected, range);
  const grams = gramsFrom(typed);
  const items = en.result.items(d.receipt?.itemCount ?? (d.items ?? []).length);
  const reference = d.receipt?.receiptNumber;

  const weighed = check.weight;
  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <ExitBand
        tone="flagged"
        glyph="scale"
        title={en.check.band.large(items)}
        {...(reference === undefined ? {} : { reference })}
      />
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto bg-surface px-6 py-5 md:px-24">
        {weighed === null ? (
          <>
            <div className="flex items-baseline justify-between">
              <span className="t-body-strong">{en.weigh.expected}</span>
              <span className="t-money">
                {kg(expected)}{' '}
                <span className="t-caption text-muted">
                  {en.weigh.range(kg(range.min), kg(range.max))}
                </span>
              </span>
            </div>
            <WeightEntry
              label={en.weigh.inputLabel}
              value={typed}
              onChange={setTyped}
              unit={en.weigh.unit}
            />
            <p className="t-caption m-0 text-center text-muted">{en.weigh.help}</p>
            <Keypad
              onKey={(k) => {
                setTyped((v) => applyKey(v, k));
              }}
              labels={en.weigh.keys}
            />
            <CheckError error={weigh.error} />
            <Button
              size="lg"
              full
              label={en.weigh.submit}
              disabled={grams === null}
              loading={weigh.isPending}
              onClick={() => {
                if (grams !== null) weigh.mutate(grams);
              }}
            />
          </>
        ) : (
          <>
            <h2 className="t-h2 m-0">{en.weigh.title}</h2>
            <WeightCheck
              expectedLabel={en.weigh.expected}
              expected={kg(expected)}
              allowed={en.weigh.allowed(kg(range.min), kg(range.max), tol)}
              actualLabel={en.weigh.onScale}
              actual={kg(weighed.grams)}
              actualNote={en.weigh.typed}
              within={weighed.result.withinTolerance}
              result={
                weighed.result.withinTolerance
                  ? en.weigh.within(deltaPercent(weighed.result.deltaBps))
                  : en.weigh.outside(deltaPercent(weighed.result.deltaBps))
              }
              position={barPosition(weighed.grams, range)}
            />
            <CheckError error={complete.error} />
            {!weighed.result.withinTolerance ? (
              <Button
                size="lg"
                full
                label={en.weigh.startFull}
                onClick={() => {
                  void navigate({ to: '/check/$checkId/items', params: { checkId } });
                }}
              />
            ) : check.required.size > 0 ? (
              <Button
                size="lg"
                full
                label={en.weigh.checkFlagged}
                onClick={() => {
                  void navigate({ to: '/check/$checkId/items', params: { checkId } });
                }}
              />
            ) : (
              <Button
                variant="success"
                size="lg"
                full
                label={en.weigh.recordMatch}
                loading={complete.isPending}
                onClick={() => {
                  complete.mutate(
                    { result: 'match' },
                    {
                      onSuccess: () => {
                        void navigate({ to: '/' });
                      },
                    },
                  );
                }}
              />
            )}
          </>
        )}
      </div>
    </main>
  );
}

export const Route = createFileRoute('/_app/check/$checkId/weigh')({
  beforeLoad: ({ params }) => {
    const check = checkStore.get(params.checkId);
    if (check === undefined || check.outcome !== null) throw redirect({ to: '/' });
  },
  component: Weigh,
});
