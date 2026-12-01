// Record a mismatch (Exit-F03 mismatch form, EX-06, 6.1): at least one reason, notes for the
// manager, then "Send the shopper to a till. Manager alerted." The API still needs every flagged
// line ticked (6.5), so the log shows what the checker looked at.
import { Button, Checkbox, ExitBand, Feedback, TextArea } from '@skipa/ui';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { CheckError } from '../../features/check/CheckError.tsx';
import { useComplete, type MismatchReason } from '../../features/check/complete.ts';
import { allTicked, checkStore, useChecks } from '../../features/check/store.ts';
import { en } from '../../i18n/en.ts';

const REASONS = Object.keys(en.mismatch.reasons) as MismatchReason[];

function Mismatch() {
  const { checkId } = Route.useParams();
  const navigate = useNavigate();
  useChecks();
  const complete = useComplete(checkId);
  const check = checkStore.get(checkId);
  const [reasons, setReasons] = useState<Set<MismatchReason>>(
    () =>
      new Set(check?.weight?.result.withinTolerance === false ? ['weight_out_of_tolerance'] : []),
  );
  const [notes, setNotes] = useState('');
  const [tried, setTried] = useState(false);
  if (check === undefined) return null;
  const ticked = allTicked(check);
  const reference = check.decision.receipt?.receiptNumber;

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <ExitBand
        tone="mismatch"
        glyph="alert"
        title={en.check.band.mismatch}
        {...(reference === undefined ? {} : { reference })}
      />
      <form
        className="flex flex-1 flex-col gap-[14px] overflow-y-auto bg-surface px-6 py-5 md:px-24"
        onSubmit={(e) => {
          e.preventDefault();
          setTried(true);
          if (reasons.size === 0 || !ticked) return;
          complete.mutate(
            { result: 'mismatch', mismatchReasons: [...reasons], notes },
            {
              onSuccess: () => {
                void navigate({ to: '/result/$checkId', params: { checkId } });
              },
            },
          );
        }}
      >
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="t-label mb-2 p-0">{en.mismatch.question}</legend>
          {REASONS.map((r) => (
            <Checkbox
              key={r}
              label={en.mismatch.reasons[r]}
              checked={reasons.has(r)}
              invalid={tried && reasons.size === 0}
              onCheckedChange={(on) => {
                setReasons((s) => {
                  const next = new Set(s);
                  if (on) next.add(r);
                  else next.delete(r);
                  return next;
                });
              }}
            />
          ))}
          {tried && reasons.size === 0 && (
            <p role="alert" className="t-caption m-0 text-status-error-text">
              {en.mismatch.pickOne}
            </p>
          )}
        </fieldset>
        <TextArea
          label={en.mismatch.notes}
          hint={en.mismatch.notesHint}
          maxLength={1000}
          value={notes}
          onChange={(e) => {
            setNotes(e.target.value);
          }}
        />
        {!ticked && <Feedback kind="alert" tone="warning" title={en.mismatch.tickFirst} />}
        <CheckError error={complete.error} />
        <div className="mt-auto flex flex-col gap-2">
          <Button
            type="submit"
            variant="destructive"
            size="lg"
            full
            label={en.mismatch.submit}
            disabled={!ticked}
            loading={complete.isPending}
          />
          <Button
            variant="tertiary"
            size="lg"
            full
            label={en.mismatch.back}
            onClick={() => {
              void navigate({ to: '/check/$checkId/items', params: { checkId } });
            }}
          />
        </div>
      </form>
    </main>
  );
}

export const Route = createFileRoute('/_app/check/$checkId/mismatch')({
  beforeLoad: ({ params }) => {
    const check = checkStore.get(params.checkId);
    if (check === undefined || check.outcome !== null) throw redirect({ to: '/' });
  },
  component: Mismatch,
});
