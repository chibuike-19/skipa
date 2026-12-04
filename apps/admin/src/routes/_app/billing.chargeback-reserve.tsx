// Billing · Chargeback reserve (AD-09, CS-04, brief §6.4's new panel): Skipa's money set aside to
// cover lost chargebacks until stores pay them. The balance against its low-water mark (the API
// alerts below it), the newest 50 entries with the balance after each, and, for `admin.billing`,
// "Add an entry": a top-up, money recovered from a store, or an adjustment either way, each with a
// note kept in the audit log.
import { hasPermission } from '@skipa/domain/rbac';
import {
  Button,
  Feedback,
  Kpi,
  RadioGroup,
  SidePanel,
  SkeletonTable,
  State,
  Table,
  TextField,
} from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { describeError, ErrorScreen } from '../../errors.tsx';
import {
  koboOf,
  reserveQuery,
  useAddReserveEntry,
  withRunningBalance,
  type ReserveEntryType,
} from '../../features/money/money.ts';
import { badField } from '../../features/stores/stores.ts';
import { en } from '../../i18n/en.ts';
import { useFlash } from '../../lib/flash.ts';
import { naira, watDate, watTime } from '../../lib/format.ts';
import { kpiLink } from '../../lib/kpiLink.tsx';
import { useStaff } from '../../session.ts';

const t = en.reserve;
const NOTE_MIN = 5;
const TYPES: ReserveEntryType[] = ['top_up', 'recovery_credit', 'adjustment'];

/** "+₦200,000" / "−₦7,400". */
const signed = (kobo: number): string => (kobo < 0 ? `−${naira(-kobo)}` : `+${naira(kobo)}`);

function AddEntryPanel({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const f = t.form;
  const [entryType, setEntryType] = useState<ReserveEntryType>('top_up');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const add = useAddReserveEntry();
  const adjust = entryType === 'adjustment';
  const kobo = koboOf(amount, adjust);
  const amountBad = kobo === null || kobo === 0;
  const noteBad = note.trim().length < NOTE_MIN;
  const server = badField(add.error);
  const amountError =
    (tried && amountBad) || server === 'amountKobo'
      ? adjust
        ? f.errors.amountAdjust
        : f.errors.amount
      : undefined;
  const noteError = (tried && noteBad) || server === 'note' ? f.errors.note : undefined;

  return (
    <SidePanel
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={f.title}
    >
      <form
        noValidate
        className="flex flex-1 flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setTried(true);
          if (amountBad || noteBad || add.isPending) return;
          add.mutate(
            { entryType, amountKobo: kobo, note: note.trim() },
            {
              onSuccess: () => {
                onDone(f.done(t.types[entryType] ?? entryType, signed(kobo)));
              },
            },
          );
        }}
      >
        <RadioGroup
          label={f.type}
          value={entryType}
          onValueChange={(v) => {
            setEntryType(v as ReserveEntryType);
          }}
          options={TYPES.map((value) => ({
            value,
            label: t.types[value] ?? value,
            description: f.typeHints[value],
          }))}
        />
        <TextField
          label={f.amount}
          hint={adjust ? f.amountHintAdjust : f.amountHint}
          inputMode={adjust ? 'text' : 'decimal'}
          value={amount}
          {...(amountError === undefined ? {} : { error: amountError })}
          onChange={(e) => {
            setAmount(e.target.value);
          }}
        />
        <TextField
          label={f.note}
          hint={f.noteHint}
          maxLength={500}
          value={note}
          {...(noteError === undefined ? {} : { error: noteError })}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />
        {add.error !== null && server === null && (
          <Feedback kind="alert" tone="error" title={describeError(add.error).body} />
        )}
        <div className="mt-auto flex justify-end gap-2 pt-2">
          <Button variant="secondary" label={en.common.cancel} onClick={onClose} />
          <Button type="submit" label={f.submit} loading={add.isPending} />
        </div>
      </form>
    </SidePanel>
  );
}

function ChargebackReserve() {
  const navigate = useNavigate();
  const staff = useStaff();
  const canBill = staff !== null && hasPermission(staff.role, 'admin.billing');
  const reserve = useQuery(reserveQuery);
  const [adding, setAdding] = useState(false);
  const [flash, show] = useFlash();

  if (reserve.isError)
    return (
      <ErrorScreen
        error={reserve.error}
        onRetry={() => void reserve.refetch()}
        onHome={() => void navigate({ to: '/' })}
      />
    );

  const r = reserve.data;
  const low = r !== undefined && r.balanceKobo < r.lowWaterMarkKobo;
  const entries = r === undefined ? [] : withRunningBalance(r);
  const debits = entries.filter((e) => e.entryType === 'chargeback_debit');
  const added = entries
    .filter((e) => e.entryType === 'top_up' || e.entryType === 'recovery_credit')
    .reduce((n, e) => n + e.amountKobo, 0);
  const k = t.figures;
  const common = {
    renderLink: kpiLink,
    loading: reserve.isPending,
    loadingLabel: t.loading,
    href: '/billing/chargeback-reserve',
  };

  return (
    <div className="flex flex-col gap-4 xl:gap-6">
      {flash !== null && <Feedback kind="toast" tone="success" title={flash} />}
      {low && (
        <Feedback
          kind="alert"
          tone="error"
          title={t.lowBanner(naira(r.balanceKobo), naira(r.lowWaterMarkKobo))}
        />
      )}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-3">
        <Kpi
          {...common}
          label={k.balance}
          value={r === undefined ? '' : naira(r.balanceKobo)}
          alert={low}
          delta={{
            text:
              r === undefined
                ? ''
                : low
                  ? k.low(naira(r.lowWaterMarkKobo))
                  : k.ok(naira(r.lowWaterMarkKobo)),
            glyph: low ? 'alert' : 'check',
            tone: low ? 'bad' : 'good',
          }}
          definition={k.balanceDef}
        />
        <Kpi
          {...common}
          label={k.debits}
          value={naira(-debits.reduce((n, e) => n + e.amountKobo, 0))}
          delta={{ text: k.debitsDetail(debits.length), glyph: 'refund', tone: 'neutral' }}
          definition={k.debitsDef}
        />
        <Kpi
          {...common}
          label={k.added}
          value={naira(added)}
          delta={{ text: k.addedDetail, glyph: 'plus', tone: 'neutral' }}
          definition={k.addedDef}
        />
      </div>

      {canBill && (
        <div className="flex justify-end">
          <Button
            variant="secondary"
            size="sm"
            icon="plus"
            label={t.add}
            onClick={() => {
              setAdding(true);
            }}
          />
        </div>
      )}

      {reserve.isPending ? (
        <SkeletonTable label={t.loading} rows={5} />
      ) : (
        <Table
          caption={t.caption}
          rows={entries}
          rowKey={(e) => e.id}
          minWidth={820}
          empty={<State art="receipt" title={t.empty} body={t.emptyBody} />}
          columns={[
            {
              id: 'when',
              header: t.columns.when,
              cell: (e) => `${watDate(e.createdAt)} ${watTime(e.createdAt)}`,
            },
            {
              id: 'type',
              header: t.columns.type,
              cell: (e) => t.types[e.entryType] ?? e.entryType,
            },
            {
              id: 'amount',
              header: t.columns.amount,
              align: 'right',
              cell: (e) => (
                <b
                  className={
                    e.amountKobo < 0 ? 'text-status-error-text' : 'text-status-success-text'
                  }
                >
                  {signed(e.amountKobo)}
                </b>
              ),
            },
            { id: 'note', header: t.columns.note, cell: (e) => e.note },
            {
              id: 'balance',
              header: t.columns.balance,
              align: 'right',
              cell: (e) => naira(e.balanceAfter),
            },
          ]}
        />
      )}

      {adding && (
        <AddEntryPanel
          onClose={() => {
            setAdding(false);
          }}
          onDone={(message) => {
            setAdding(false);
            show(message);
          }}
        />
      )}
    </div>
  );
}

export const Route = createFileRoute('/_app/billing/chargeback-reserve')({
  component: ChargebackReserve,
});
