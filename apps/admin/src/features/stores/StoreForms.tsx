// The super admin's store forms, as side panels (SA-Stores "create"): add a store, edit it, change
// its plan, set up Paystack and add a branch. Each says what is wrong next to the field, from its
// own checks first and then from the API's (SYS-400 names the field). Every change but adding a
// store and setting up Paystack takes a reason, kept in the audit log (RB-04).
import { ApiError } from '@skipa/api-client';
import { Button, Feedback, RadioGroup, SelectField, SidePanel, TextField } from '@skipa/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { percentOfBps } from '../../lib/format.ts';
import {
  badField,
  banksQuery,
  bpsOf,
  isEmail,
  useChangePlan,
  useCreateBranch,
  useCreateStore,
  useCreateSubaccount,
  useUpdateStore,
  type Organisation,
  type OrgStatus,
  type Checklist,
} from './stores.ts';
import { usersQuery } from '../users/users.ts';

const f = en.storeForms;
const REASON_MIN = 5;

/** The API's error, unless it named a field (that one shows next to the field). */
function FormError({ error, fields }: { error: unknown; fields: readonly string[] }) {
  if (error === null) return null;
  const field = badField(error);
  if (field !== null && fields.includes(field)) return null;
  return <Feedback kind="alert" tone="error" title={describeError(error).body} />;
}

function Panel({
  title,
  onClose,
  onSubmit,
  submit,
  pending,
  children,
}: {
  title: string;
  onClose: () => void;
  onSubmit: () => void;
  submit: string;
  pending: boolean;
  children: ReactNode;
}) {
  return (
    <SidePanel
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
    >
      <form
        noValidate
        className="flex flex-1 flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        {children}
        <div className="mt-auto flex justify-end gap-2 pt-2">
          <Button variant="secondary" label={en.common.cancel} onClick={onClose} />
          <Button type="submit" label={submit} loading={pending} />
        </div>
      </form>
    </SidePanel>
  );
}

function ReasonField({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (v: string) => void;
  error: boolean;
}) {
  return (
    <TextField
      label={f.reason}
      hint={f.reasonHint}
      maxLength={500}
      value={value}
      {...(error ? { error: f.errors.reason } : {})}
      onChange={(e) => {
        onChange(e.target.value);
      }}
    />
  );
}

/** Errors for these fields: our own once the form was tried, else the API's for that field. */
function useErrors(error: unknown, tried: boolean, own: Record<string, string | false>) {
  const server = badField(error);
  return (field: string, apiMessage: string): { error: string } | Record<string, never> => {
    const mine = own[field];
    if (tried && typeof mine === 'string') return { error: mine };
    if (server === field) return { error: apiMessage };
    return {};
  };
}

// ---- add a store -----------------------------------------------------------------------------

export function AddStorePanel({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (store: Organisation) => void;
}) {
  const a = f.add;
  const [name, setName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [plan, setPlan] = useState<'pilot' | 'paid'>('paid');
  const [pilotEndsOn, setPilotEndsOn] = useState('');
  const [fee, setFee] = useState('2');
  const [email, setEmail] = useState('');
  const [headName, setHeadName] = useState('');
  const [tried, setTried] = useState(false);
  const { mutation, renew } = useCreateStore();
  const bps = bpsOf(fee);
  const own = {
    name: (name.trim().length < 2 || name.trim().length > 80) && f.errors.name,
    legalName: (legalName.trim().length < 2 || legalName.trim().length > 160) && f.errors.legalName,
    pilotEndsOn: plan === 'pilot' && pilotEndsOn === '' && f.errors.pilotEndsOn,
    platformFeeBps: bps === null && f.errors.fee,
    headOfficeEmail: !isEmail(email) && f.errors.email,
  };
  const err = useErrors(mutation.error, tried, own);
  const taken = mutation.error instanceof ApiError && mutation.error.code === 'SYS-409';
  const close = () => {
    renew();
    onClose();
  };
  return (
    <Panel
      title={a.title}
      submit={a.submit}
      pending={mutation.isPending}
      onClose={close}
      onSubmit={() => {
        setTried(true);
        if (Object.values(own).some((v) => v !== false) || bps === null) return;
        mutation.mutate(
          {
            name: name.trim(),
            legalName: legalName.trim(),
            plan,
            ...(plan === 'pilot' ? { pilotEndsOn } : {}),
            platformFeeBps: bps,
            headOfficeEmail: email.trim(),
            ...(headName.trim() === '' ? {} : { headOfficeName: headName.trim() }),
          },
          {
            onSuccess: (store) => {
              renew();
              onCreated(store);
            },
          },
        );
      }}
    >
      <TextField
        label={a.name}
        maxLength={80}
        value={name}
        {...err('name', f.errors.name)}
        onChange={(e) => {
          setName(e.target.value);
        }}
      />
      <TextField
        label={a.legalName}
        maxLength={160}
        value={legalName}
        {...err('legalName', f.errors.legalName)}
        onChange={(e) => {
          setLegalName(e.target.value);
        }}
      />
      <RadioGroup
        label={a.plan}
        value={plan}
        onValueChange={(v) => {
          setPlan(v === 'pilot' ? 'pilot' : 'paid');
        }}
        options={[
          { value: 'pilot', label: a.plans.pilot },
          { value: 'paid', label: a.plans.paid },
        ]}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          kind="number"
          label={a.fee}
          hint={a.feeHint}
          value={fee}
          {...err('platformFeeBps', f.errors.fee)}
          onChange={(e) => {
            setFee(e.target.value);
          }}
        />
        {plan === 'pilot' && (
          <TextField
            kind="date"
            label={a.pilotEndsOn}
            value={pilotEndsOn}
            {...err('pilotEndsOn', f.errors.pilotEndsOn)}
            onChange={(e) => {
              setPilotEndsOn(e.target.value);
            }}
          />
        )}
      </div>
      <TextField
        kind="email"
        label={a.email}
        hint={a.emailHint}
        autoComplete="off"
        value={email}
        {...(taken ? { error: a.taken } : err('headOfficeEmail', f.errors.email))}
        onChange={(e) => {
          setEmail(e.target.value);
        }}
      />
      <TextField
        label={a.headName}
        optional
        maxLength={80}
        value={headName}
        onChange={(e) => {
          setHeadName(e.target.value);
        }}
      />
      {!taken && (
        <FormError
          error={mutation.error}
          fields={['name', 'legalName', 'pilotEndsOn', 'platformFeeBps', 'headOfficeEmail']}
        />
      )}
    </Panel>
  );
}

// ---- edit ------------------------------------------------------------------------------------

const STATUSES: readonly OrgStatus[] = ['onboarding', 'pilot', 'live', 'paused', 'ended'];

export function EditStorePanel({
  store,
  onClose,
  onDone,
}: {
  store: Organisation;
  onClose: () => void;
  onDone: () => void;
}) {
  const e = f.edit;
  const [name, setName] = useState(store.name);
  const [status, setStatus] = useState<OrgStatus>(store.status);
  const [fee, setFee] = useState(percentOfBps(store.platformFeeBps));
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const mutation = useUpdateStore(store.id);
  const bps = bpsOf(fee);
  const changes = {
    ...(name.trim() !== store.name ? { name: name.trim() } : {}),
    ...(status !== store.status ? { status } : {}),
    ...(bps !== null && bps !== store.platformFeeBps ? { platformFeeBps: bps } : {}),
  };
  const own = {
    name: (name.trim().length < 2 || name.trim().length > 80) && f.errors.name,
    platformFeeBps: bps === null && f.errors.fee,
    reason: reason.trim().length < REASON_MIN && f.errors.reason,
  };
  const err = useErrors(mutation.error, tried, own);
  const nothing = tried && Object.keys(changes).length === 0;
  return (
    <Panel
      title={e.title}
      submit={e.submit}
      pending={mutation.isPending}
      onClose={onClose}
      onSubmit={() => {
        setTried(true);
        if (Object.values(own).some((v) => v !== false) || Object.keys(changes).length === 0)
          return;
        mutation.mutate({ ...changes, reason: reason.trim() }, { onSuccess: onDone });
      }}
    >
      <TextField
        label={e.name}
        maxLength={80}
        value={name}
        {...err('name', f.errors.name)}
        onChange={(ev) => {
          setName(ev.target.value);
        }}
      />
      <SelectField
        label={e.status}
        value={status}
        onChange={(ev) => {
          setStatus(ev.target.value as OrgStatus);
        }}
      >
        {STATUSES.map((s) => (
          <option key={s} value={s}>
            {en.stores.status[s]}
          </option>
        ))}
      </SelectField>
      {status === 'ended' && store.status !== 'ended' && (
        <Feedback kind="alert" tone="warning" title={e.endWarning} />
      )}
      <TextField
        kind="number"
        label={e.fee}
        value={fee}
        {...err('platformFeeBps', f.errors.fee)}
        onChange={(ev) => {
          setFee(ev.target.value);
        }}
      />
      <ReasonField
        value={reason}
        onChange={setReason}
        error={(tried && own.reason !== false) || badField(mutation.error) === 'reason'}
      />
      {nothing && <Feedback kind="alert" tone="info" title={f.errors.nothing} />}
      <FormError error={mutation.error} fields={['name', 'platformFeeBps', 'reason']} />
    </Panel>
  );
}

// ---- plan ------------------------------------------------------------------------------------

export function PlanPanel({
  store,
  onClose,
  onDone,
}: {
  store: Organisation;
  onClose: () => void;
  onDone: () => void;
}) {
  const p = f.plan;
  const [plan, setPlan] = useState<'pilot' | 'paid'>(store.plan === 'pilot' ? 'paid' : 'pilot');
  const [pilotEndsOn, setPilotEndsOn] = useState(store.pilotEndsOn ?? '');
  const [fee, setFee] = useState(percentOfBps(store.platformFeeBps || 200));
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const mutation = useChangePlan(store.id);
  const bps = bpsOf(fee);
  const own = {
    pilotEndsOn: plan === 'pilot' && pilotEndsOn === '' && f.errors.pilotEndsOn,
    platformFeeBps: bps === null && f.errors.fee,
    reason: reason.trim().length < REASON_MIN && f.errors.reason,
  };
  const err = useErrors(mutation.error, tried, own);
  return (
    <Panel
      title={p.title}
      submit={p.submit}
      pending={mutation.isPending}
      onClose={onClose}
      onSubmit={() => {
        setTried(true);
        if (Object.values(own).some((v) => v !== false) || bps === null) return;
        mutation.mutate(
          {
            plan,
            ...(plan === 'pilot' ? { pilotEndsOn } : {}),
            platformFeeBps: bps,
            reason: reason.trim(),
          },
          { onSuccess: onDone },
        );
      }}
    >
      <RadioGroup
        label={en.storeForms.add.plan}
        value={plan}
        onValueChange={(v) => {
          setPlan(v === 'pilot' ? 'pilot' : 'paid');
        }}
        options={[
          { value: 'pilot', label: p.plans.pilot },
          { value: 'paid', label: p.plans.paid },
        ]}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          kind="number"
          label={en.storeForms.add.fee}
          hint={en.storeForms.add.feeHint}
          value={fee}
          {...err('platformFeeBps', f.errors.fee)}
          onChange={(e) => {
            setFee(e.target.value);
          }}
        />
        {plan === 'pilot' && (
          <TextField
            kind="date"
            label={en.storeForms.add.pilotEndsOn}
            value={pilotEndsOn}
            {...err('pilotEndsOn', f.errors.pilotEndsOn)}
            onChange={(e) => {
              setPilotEndsOn(e.target.value);
            }}
          />
        )}
      </div>
      <ReasonField
        value={reason}
        onChange={setReason}
        error={(tried && own.reason !== false) || badField(mutation.error) === 'reason'}
      />
      <FormError error={mutation.error} fields={['pilotEndsOn', 'platformFeeBps', 'reason']} />
    </Panel>
  );
}

// ---- Paystack --------------------------------------------------------------------------------

export function PaystackPanel({
  store,
  onClose,
  onDone,
}: {
  store: Organisation;
  onClose: () => void;
  onDone: () => void;
}) {
  const p = f.paystack;
  const [bankCode, setBankCode] = useState('');
  const [account, setAccount] = useState('');
  const [tried, setTried] = useState(false);
  const { mutation, renew } = useCreateSubaccount(store.id);
  const banks = useQuery(banksQuery());
  const own = {
    bankCode: bankCode === '' && f.errors.bank,
    accountNumber: !/^[0-9]{10}$/.test(account) && f.errors.account,
  };
  const err = useErrors(mutation.error, tried, own);
  // The API names the account when Paystack refuses the details (not retryable).
  const apiMessage = f.errors.refused;
  const close = () => {
    renew();
    onClose();
  };
  return (
    <Panel
      title={p.title}
      submit={p.submit}
      pending={mutation.isPending}
      onClose={close}
      onSubmit={() => {
        setTried(true);
        if (Object.values(own).some((v) => v !== false)) return;
        mutation.mutate(
          { bankCode, accountNumber: account },
          {
            onSuccess: () => {
              renew();
              onDone();
            },
          },
        );
      }}
    >
      <p className="t-d-body m-0 text-secondary">{p.body}</p>
      <SelectField
        label={p.bank}
        value={bankCode}
        {...err('bankCode', f.errors.bank)}
        onChange={(e) => {
          setBankCode(e.target.value);
        }}
      >
        <option value="" disabled>
          {banks.isPending ? p.loadingBanks : p.chooseBank}
        </option>
        {(banks.data ?? []).map((b) => (
          <option key={b.code} value={b.code}>
            {b.name}
          </option>
        ))}
      </SelectField>
      {banks.isError && (
        <Feedback
          kind="alert"
          tone="error"
          title={p.banksFailed}
          action={{ label: en.common.tryAgain, onClick: () => void banks.refetch() }}
        />
      )}
      <TextField
        kind="number"
        label={p.account}
        maxLength={10}
        autoComplete="off"
        value={account}
        {...err('accountNumber', apiMessage)}
        onChange={(e) => {
          setAccount(e.target.value.replace(/\D/g, ''));
        }}
      />
      <FormError error={mutation.error} fields={['bankCode', 'accountNumber']} />
    </Panel>
  );
}

// ---- branch ----------------------------------------------------------------------------------

export function BranchPanel({
  store,
  onClose,
  onDone,
}: {
  store: Organisation;
  onClose: () => void;
  onDone: (name: string) => void;
}) {
  const b = f.branch;
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [area, setArea] = useState('');
  const [city, setCity] = useState('Lagos');
  const [phone, setPhone] = useState('');
  const [tried, setTried] = useState(false);
  const mutation = useCreateBranch(store.id);
  const short = (v: string) => (v.trim().length < 2 || v.trim().length > 160) && f.errors.field;
  const own = {
    code: !/^[A-Z]{2,4}$/.test(code) && f.errors.code,
    name: short(name),
    addressLine: short(address),
    area: short(area),
  };
  const err = useErrors(mutation.error, tried, own);
  const duplicate = mutation.error instanceof ApiError && mutation.error.code === 'SYS-409';
  return (
    <Panel
      title={b.title}
      submit={b.submit}
      pending={mutation.isPending}
      onClose={onClose}
      onSubmit={() => {
        setTried(true);
        if (Object.values(own).some((v) => v !== false)) return;
        mutation.mutate(
          {
            code,
            name: name.trim(),
            addressLine: address.trim(),
            area: area.trim(),
            ...(city.trim() === '' ? {} : { city: city.trim() }),
            ...(phone.trim() === '' ? {} : { phone: phone.trim() }),
          },
          {
            onSuccess: (branch) => {
              onDone(branch.branchName);
            },
          },
        );
      }}
    >
      <TextField
        label={b.code}
        hint={b.codeHint}
        maxLength={4}
        autoComplete="off"
        value={code}
        {...(duplicate ? { error: f.errors.codeTaken } : err('code', f.errors.code))}
        onChange={(e) => {
          setCode(e.target.value.toUpperCase());
        }}
      />
      <TextField
        label={b.name}
        maxLength={160}
        value={name}
        {...err('name', f.errors.field)}
        onChange={(e) => {
          setName(e.target.value);
        }}
      />
      <TextField
        label={b.address}
        maxLength={160}
        value={address}
        {...err('addressLine', f.errors.field)}
        onChange={(e) => {
          setAddress(e.target.value);
        }}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label={b.area}
          maxLength={160}
          value={area}
          {...err('area', f.errors.field)}
          onChange={(e) => {
            setArea(e.target.value);
          }}
        />
        <TextField
          label={b.city}
          optional
          maxLength={80}
          value={city}
          onChange={(e) => {
            setCity(e.target.value);
          }}
        />
      </div>
      <TextField
        kind="phone"
        label={b.phone}
        optional
        value={phone}
        onChange={(e) => {
          setPhone(e.target.value);
        }}
      />
      {!duplicate && (
        <FormError error={mutation.error} fields={['code', 'name', 'addressLine', 'area']} />
      )}
    </Panel>
  );
}

// ---- onboarding contacts (gap 79) ------------------------------------------------------------

/** The phone field shows "NG +234" itself: edit the national number ("0809 123 4567"). */
const nationalOf = (e164: string): string => (e164.startsWith('+234') ? `0${e164.slice(4)}` : e164);
/** Back to E.164: digits only, a leading 0 or 234 dropped, then +234. */
function e164Of(typed: string): string {
  const digits = typed.replace(/\D/g, '');
  if (digits === '') return '';
  const national = digits.startsWith('234') ? digits.slice(3) : digits.replace(/^0/, '');
  return `+234${national}`;
}

/** Active super admins and support agents: who can lead a store's onboarding. */
function useSkipaStaff() {
  const admins = useInfiniteQuery(usersQuery({ q: '', role: 'super_admin' }));
  const support = useInfiniteQuery(usersQuery({ q: '', role: 'support_agent' }));
  return [...(admins.data?.pages ?? []), ...(support.data?.pages ?? [])]
    .flatMap((p) => p.data)
    .filter((u) => u.status === 'active');
}

export function ContactsPanel({
  store,
  checklist,
  onClose,
  onDone,
}: {
  store: Organisation;
  checklist: Checklist;
  onClose: () => void;
  onDone: () => void;
}) {
  const c = f.contacts;
  const it = checklist.contacts?.it ?? null;
  const leadNow = checklist.contacts?.skipaLead?.id ?? '';
  const targetNow = checklist.targetGoLiveOn ?? '';
  const [itName, setItName] = useState(it?.name ?? '');
  const [itEmail, setItEmail] = useState(it?.email ?? '');
  const [itPhone, setItPhone] = useState(
    it === null || it.phone === null ? '' : nationalOf(it.phone),
  );
  const [lead, setLead] = useState(leadNow);
  const [target, setTarget] = useState(targetNow);
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const staff = useSkipaStaff();
  const mutation = useUpdateStore(store.id);

  const itNow = { name: it?.name ?? '', email: it?.email ?? '', phone: it?.phone ?? '' };
  const itTyped = { name: itName.trim(), email: itEmail.trim(), phone: e164Of(itPhone) };
  const itChanged =
    itTyped.name !== itNow.name || itTyped.email !== itNow.email || itTyped.phone !== itNow.phone;
  const changes = {
    ...(itChanged
      ? {
          itContact:
            itTyped.name === '' && itTyped.email === '' && itTyped.phone === ''
              ? null
              : {
                  name: itTyped.name,
                  ...(itTyped.email === '' ? {} : { email: itTyped.email }),
                  ...(itTyped.phone === '' ? {} : { phone: itTyped.phone }),
                },
        }
      : {}),
    ...(lead !== leadNow ? { skipaLeadUserId: lead === '' ? null : lead } : {}),
    ...(target !== targetNow ? { targetGoLiveOn: target === '' ? null : target } : {}),
  };
  const anyIt = itTyped.email !== '' || itTyped.phone !== '';
  const own = {
    itContact:
      ((anyIt && itTyped.name.length < 2) || (itTyped.email !== '' && !isEmail(itTyped.email))) &&
      c.itBad,
    itPhone: itTyped.phone !== '' && !/^\+234\d{10}$/.test(itTyped.phone) && c.phoneBad,
    reason: reason.trim().length < REASON_MIN && f.errors.reason,
  };
  const err = useErrors(mutation.error, tried, own);
  const nothing = tried && Object.keys(changes).length === 0;
  return (
    <Panel
      title={c.title(store.name)}
      submit={c.submit}
      pending={mutation.isPending}
      onClose={onClose}
      onSubmit={() => {
        setTried(true);
        if (Object.values(own).some((v) => v !== false) || Object.keys(changes).length === 0)
          return;
        mutation.mutate({ ...changes, reason: reason.trim() }, { onSuccess: onDone });
      }}
    >
      <p className="t-d-body m-0 text-secondary">{c.body}</p>
      <TextField
        label={c.itName}
        maxLength={120}
        autoComplete="off"
        value={itName}
        {...err('itContact', c.itBad)}
        onChange={(ev) => {
          setItName(ev.target.value);
        }}
      />
      <TextField
        kind="email"
        label={c.itEmail}
        autoComplete="off"
        value={itEmail}
        onChange={(ev) => {
          setItEmail(ev.target.value);
        }}
      />
      <TextField
        kind="phone"
        label={c.itPhone}
        autoComplete="off"
        value={itPhone}
        {...(tried && own.itPhone !== false ? { error: c.phoneBad } : {})}
        onChange={(ev) => {
          setItPhone(ev.target.value);
        }}
      />
      <SelectField
        label={c.lead}
        value={lead}
        {...err('skipaLeadUserId', c.leadBad)}
        onChange={(ev) => {
          setLead(ev.target.value);
        }}
      >
        <option value="">{c.noLead}</option>
        {staff.map((u) => (
          <option key={u.id} value={u.id}>
            {c.leadOption(u.name, en.roles[u.role])}
          </option>
        ))}
      </SelectField>
      <TextField
        kind="date"
        label={c.target}
        hint={c.targetHint}
        value={target}
        {...err('targetGoLiveOn', c.targetBad)}
        onChange={(ev) => {
          setTarget(ev.target.value);
        }}
      />
      <ReasonField
        value={reason}
        onChange={setReason}
        error={(tried && own.reason !== false) || badField(mutation.error) === 'reason'}
      />
      {nothing && <Feedback kind="alert" tone="info" title={f.errors.nothing} />}
      <FormError
        error={mutation.error}
        fields={['itContact', 'skipaLeadUserId', 'targetGoLiveOn', 'reason']}
      />
    </Panel>
  );
}
