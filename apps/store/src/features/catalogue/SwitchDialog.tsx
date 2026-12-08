// Switch a category on or off at one branch (SD-Catalogue "Switch on + baseline", CT-01, CT-08,
// CT-09). The API logs the reason with the person's name. Switching on at a pilot store also asks
// for the loss baseline: sales and loss of the category in the 3 months before go-live, which the
// weekly loss report compares against (D-21). It can be added later.
import { parseNaira } from '@skipa/domain/money';
import { Button, ConfirmDialog, Feedback, TextField } from '@skipa/ui';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { watDay } from '../../lib/format.ts';
import {
  baselinePeriod,
  periodLabel,
  REASON_MIN,
  toFix,
  useCatalogueAction,
  type Category,
} from './catalogue.ts';

const c = en.catalogue;

function kobo(text: string): number | null {
  try {
    return parseNaira(text);
  } catch {
    return null;
  }
}

export function SwitchDialog({
  category,
  branch,
  on,
  pilot,
  onClose,
  onDone,
}: {
  category: Category;
  branch: { id: string; name: string };
  /** true to switch on, false to switch off. */
  on: boolean;
  /** The organisation is on the pilot plan (StaffMe.plan): ask for the baseline. */
  pilot: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const d = on ? c.switchOn : c.switchOff;
  const [reason, setReason] = useState('');
  const [sales, setSales] = useState('');
  const [loss, setLoss] = useState('');
  const [tried, setTried] = useState(false);
  const [triedBaseline, setTriedBaseline] = useState(false);
  const action = useCatalogueAction();
  const now = new Date();
  const period = baselinePeriod(now);
  // A baseline already recorded at this branch isn't asked for again (gap 31).
  const hasBaseline = category.branches.find((b) => b.branchId === branch.id)?.hasBaseline === true;
  const askBaseline = on && pilot && !hasBaseline;

  const reasonBad = reason.trim().length < REASON_MIN;
  const salesKobo = kobo(sales);
  const lossKobo = kobo(loss);
  const salesBad = sales.trim() !== '' && salesKobo === null;
  const lossBad = loss.trim() !== '' && lossKobo === null;
  const missing = sales.trim() === '' || loss.trim() === '';

  const submit = (withBaseline: boolean) => {
    setTried(true);
    setTriedBaseline(withBaseline);
    if (reasonBad) return;
    if (withBaseline && askBaseline && (salesBad || lossBad || missing)) return;
    const baseline =
      withBaseline && askBaseline && salesKobo !== null && lossKobo !== null
        ? { ...period, salesKobo, lossKobo }
        : undefined;
    action.mutate(
      {
        kind: 'switch',
        branchId: branch.id,
        categoryId: category.id,
        active: on,
        reason: reason.trim(),
        ...(baseline === undefined ? {} : { baseline }),
      },
      {
        onSuccess: () => {
          onDone((on ? c.done.on : c.done.off)(category.name, branch.name));
        },
      },
    );
  };

  const ready = category.readiness?.ready ?? 0;
  const description = on ? (
    <>
      {c.switchOn.body(ready, toFix(category))}
      {category.checkLevel === 'extra' && <> {c.switchOn.extra(category.name)}</>}
    </>
  ) : (
    c.switchOff.body
  );

  return (
    <ConfirmDialog
      open
      alert={!on}
      {...(on ? { glyph: 'power' as const } : { glyph: 'power' as const, tone: 'error' as const })}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={d.title(category.name, branch.name)}
      description={description}
      actions={
        <>
          <Button variant="tertiary" label={d.cancel} onClick={onClose} />
          {askBaseline && (
            <Button
              variant="secondary"
              label={c.switchOn.later}
              loading={action.isPending}
              onClick={() => {
                submit(false);
              }}
            />
          )}
          <Button
            {...(on ? {} : { variant: 'destructive' as const })}
            label={d.confirm}
            loading={action.isPending}
            onClick={() => {
              submit(true);
            }}
          />
        </>
      }
    >
      <TextField
        label={d.reason}
        {...(on ? { hint: c.switchOn.reasonHint } : {})}
        value={reason}
        {...(tried && reasonBad ? { error: c.switchOn.errors.reason } : {})}
        onChange={(e) => {
          setReason(e.target.value);
        }}
      />
      {on && pilot && hasBaseline && (
        <span className="t-d-caption text-secondary">
          {c.switchOn.hasBaseline(category.name, branch.name)}
        </span>
      )}
      {askBaseline && (
        <div className="flex flex-col gap-3 rounded-md bg-sunken p-4">
          <b className="t-d-label">{c.switchOn.baselineTitle}</b>
          <span className="t-d-caption text-secondary">
            {c.switchOn.baselineBody(periodLabel(period.periodStart, period.periodEnd))}
          </span>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              kind="number"
              inputMode="decimal"
              label={c.switchOn.sales}
              value={sales}
              {...(triedBaseline && salesBad ? { error: c.switchOn.errors.amount } : {})}
              onChange={(e) => {
                setSales(e.target.value);
              }}
            />
            <TextField
              kind="number"
              inputMode="decimal"
              label={c.switchOn.loss}
              value={loss}
              {...(triedBaseline && lossBad ? { error: c.switchOn.errors.amount } : {})}
              onChange={(e) => {
                setLoss(e.target.value);
              }}
            />
          </div>
          {triedBaseline && missing && (
            <span className="t-d-caption text-status-error-text">{c.switchOn.errors.both}</span>
          )}
        </div>
      )}
      {on && <span className="t-d-caption text-muted">{c.switchOn.logged(watDay(now))}</span>}
      {action.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(action.error).body} />
      )}
    </ConfirmDialog>
  );
}
