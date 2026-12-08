// The staff screen's panels and dialogs (SD-Staff): add a team member (role, name, work email,
// branches; everyone by email, AD-04), edit someone's role and branches with a logged reason, and
// the confirmations for suspending, restoring, removing and cancelling an invite. Each is mounted
// for one person, so the invite's Idempotency-Key lives as long as its panel.
import { ApiError } from '@skipa/api-client';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  Feedback,
  RadioGroup,
  SelectField,
  SidePanel,
  TextArea,
  TextField,
} from '@skipa/ui';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import {
  branchesFor,
  branchProblem,
  isEmail,
  surfaceOf,
  useInvite,
  useStaffAction,
  type StaffMember,
  type StoreRole,
} from './staff.ts';

const s = en.staff;

export interface BranchOption {
  id: string;
  name: string;
}

function ErrorAlert({ error }: { error: unknown }) {
  return <Feedback kind="alert" tone="error" title={describeError(error).body} />;
}

/** A field the API named in a SYS-400 (details.field), and why. */
export function fieldError(error: unknown): { field: string; reason: string } | null {
  if (!(error instanceof ApiError) || error.code !== 'SYS-400') return null;
  const field = error.detail('field');
  const reason = error.detail('reason');
  return field === null || reason === null ? null : { field, reason };
}

function RoleChoice({
  roles,
  value,
  onChange,
}: {
  roles: StoreRole[];
  value: StoreRole;
  onChange: (role: StoreRole) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="t-d-label">{s.invite.role}</span>
      <RadioGroup
        label={s.invite.role}
        options={roles.map((r) => ({ value: r, label: s.roles[r], description: s.roleHelp[r] }))}
        value={value}
        onValueChange={(v) => {
          onChange(v as StoreRole);
        }}
      />
    </div>
  );
}

function BranchChoice({
  role,
  branches,
  value,
  onChange,
  error,
}: {
  role: StoreRole;
  branches: BranchOption[];
  value: string[];
  onChange: (ids: string[]) => void;
  error: string | null;
}) {
  if (role === 'head_office_admin')
    return (
      <div className="flex flex-col gap-1">
        <span className="t-d-label">{s.invite.branches}</span>
        <span className="t-d-body text-secondary">{s.invite.everyBranch}</span>
      </div>
    );
  const one = role === 'exit_checker';
  return (
    <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
      <legend className="t-d-label mb-1 p-0">{one ? s.invite.branch : s.invite.branches}</legend>
      {one ? (
        <RadioGroup
          label={s.invite.branch}
          options={branches.map((b) => ({ value: b.id, label: b.name }))}
          value={value[0]}
          onValueChange={(id) => {
            onChange([id]);
          }}
        />
      ) : (
        branches.map((b) => (
          <Checkbox
            key={b.id}
            label={b.name}
            checked={value.includes(b.id)}
            invalid={error !== null}
            onCheckedChange={(on) => {
              onChange(on ? [...value, b.id] : value.filter((x) => x !== b.id));
            }}
          />
        ))
      )}
      {one && <span className="t-d-caption text-secondary">{s.invite.branchHint}</span>}
      {error !== null && (
        <span role="alert" className="t-d-caption text-status-error-text">
          {error}
        </span>
      )}
    </fieldset>
  );
}

/** Branches kept when the role changes: an exit checker keeps only the first. */
const fit = (role: StoreRole, ids: string[]): string[] =>
  role === 'exit_checker' ? ids.slice(0, 1) : ids;

export function InvitePanel({
  roles,
  branches,
  defaultBranch,
  onClose,
  onDone,
}: {
  roles: StoreRole[];
  branches: BranchOption[];
  defaultBranch: string | null;
  onClose: () => void;
  onDone: (member: StaffMember) => void;
}) {
  const i = s.invite;
  const [role, setRole] = useState<StoreRole>(roles[0] ?? 'exit_checker');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const first = defaultBranch ?? (branches.length === 1 ? (branches[0]?.id ?? null) : null);
  const [branchIds, setBranchIds] = useState<string[]>(first === null ? [] : [first]);
  const [tried, setTried] = useState(false);
  const invite = useInvite();

  const nameBad = name.trim().length < 2 || name.trim().length > 80;
  const emailBad = !isEmail(email);
  const branchBad = branchProblem(role, branchIds);
  const server = fieldError(invite.error);
  const emailServer =
    server?.field === 'email'
      ? server.reason === 'already_invited'
        ? i.errors.alreadyInvited
        : i.errors.alreadyRegistered
      : null;

  const submit = () => {
    setTried(true);
    if (nameBad || emailBad || branchBad !== null) return;
    invite.mutate(
      {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        role,
        branchIds: branchesFor(role, branchIds),
      },
      { onSuccess: onDone },
    );
  };

  return (
    <SidePanel
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={i.title}
    >
      <form
        noValidate
        className="flex flex-1 flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <RoleChoice
          roles={roles}
          value={role}
          onChange={(r) => {
            setRole(r);
            setBranchIds((ids) => fit(r, ids));
          }}
        />
        <TextField
          label={i.name}
          autoComplete="off"
          maxLength={80}
          value={name}
          {...(tried && nameBad ? { error: i.errors.name } : {})}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
        <TextField
          kind="email"
          label={i.email}
          autoComplete="off"
          hint={surfaceOf(role) === 'exit' ? i.emailHint.exit : i.emailHint.store}
          value={email}
          {...(tried && emailBad
            ? { error: i.errors.email }
            : emailServer !== null
              ? { error: emailServer }
              : {})}
          onChange={(e) => {
            setEmail(e.target.value);
            invite.reset();
          }}
        />
        <BranchChoice
          role={role}
          branches={branches}
          value={branchIds}
          onChange={setBranchIds}
          error={tried && branchBad !== null ? i.errors[branchBad] : null}
        />
        {invite.error !== null && emailServer === null && <ErrorAlert error={invite.error} />}
        <div className="mt-auto flex justify-end gap-2">
          <Button type="button" variant="secondary" label={i.cancel} onClick={onClose} />
          <Button type="submit" icon="send" label={i.send} loading={invite.isPending} />
        </div>
      </form>
    </SidePanel>
  );
}

function ReasonField({
  label,
  value,
  onChange,
  error,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: boolean;
  hint?: string;
}) {
  return (
    <TextArea
      label={label}
      rows={2}
      maxLength={500}
      value={value}
      {...(hint === undefined ? {} : { hint })}
      {...(error ? { error: s.reasonShort } : {})}
      onChange={(e) => {
        onChange(e.target.value);
      }}
    />
  );
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().join() === [...b].sort().join();

export function EditPanel({
  member,
  roles,
  branches,
  onClose,
  onDone,
  onRemove,
}: {
  member: StaffMember;
  roles: StoreRole[];
  branches: BranchOption[];
  onClose: () => void;
  onDone: () => void;
  onRemove: () => void;
}) {
  const e = s.edit;
  const start = member.role as StoreRole;
  const [role, setRole] = useState<StoreRole>(start);
  // Only branches this person can see can be chosen (the API's rule for managers).
  const visible = branches.map((b) => b.id);
  const [branchIds, setBranchIds] = useState<string[]>(
    member.branchIds.filter((id) => visible.includes(id)),
  );
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const action = useStaffAction();

  const roleChanged = role !== start;
  const branchesChanged = !sameSet(branchesFor(role, branchIds), member.branchIds);
  const changed = roleChanged || branchesChanged;
  const branchBad = branchProblem(role, branchIds);
  const reasonBad = reason.trim().length < 3;

  const submit = () => {
    setTried(true);
    if (!changed || branchBad !== null || reasonBad) return;
    action.mutate(
      {
        kind: 'update',
        userId: member.id,
        patch: {
          reason: reason.trim(),
          ...(roleChanged ? { role } : {}),
          branchIds: branchesFor(role, branchIds),
        },
      },
      { onSuccess: onDone },
    );
  };

  return (
    <SidePanel
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={e.title(member.name)}
      eyebrow={s.roles[member.role]}
    >
      <form
        noValidate
        className="flex flex-1 flex-col gap-4"
        onSubmit={(ev) => {
          ev.preventDefault();
          submit();
        }}
      >
        <dl className="t-d-body m-0 grid grid-cols-[96px_minmax(0,1fr)] gap-x-3">
          <dt className="text-muted">{e.email}</dt>
          <dd className="m-0 break-words">{member.email}</dd>
        </dl>
        <RoleChoice
          roles={roles}
          value={role}
          onChange={(r) => {
            setRole(r);
            setBranchIds((ids) => fit(r, ids));
          }}
        />
        <BranchChoice
          role={role}
          branches={branches}
          value={branchIds}
          onChange={setBranchIds}
          error={tried && branchBad !== null ? s.invite.errors[branchBad] : null}
        />
        <ReasonField
          label={e.reason}
          hint={e.reasonHint}
          value={reason}
          onChange={setReason}
          error={tried && reasonBad}
        />
        {tried && !changed && <Feedback kind="alert" tone="info" title={e.noChange} />}
        {action.error !== null && <ErrorAlert error={action.error} />}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="tertiary"
            icon="close"
            label={e.remove}
            onClick={onRemove}
          />
          <div className="flex gap-2">
            <Button type="button" variant="secondary" label={e.cancel} onClick={onClose} />
            <Button type="submit" label={e.save} loading={action.isPending} />
          </div>
        </div>
      </form>
    </SidePanel>
  );
}

const SUSPEND_REASONS = ['review', 'leave', 'left', 'other'] as const;
type SuspendReason = (typeof SUSPEND_REASONS)[number];

export function SuspendDialog({
  member,
  onClose,
  onDone,
}: {
  member: StaffMember;
  onClose: () => void;
  onDone: () => void;
}) {
  const d = s.suspend;
  const [choice, setChoice] = useState<SuspendReason>('review');
  const [other, setOther] = useState('');
  const [tried, setTried] = useState(false);
  const action = useStaffAction();
  const reason = choice === 'other' ? other.trim() : d.reasons[choice];
  const bad = reason.length < 3;
  return (
    <ConfirmDialog
      open
      tone="error"
      glyph="lock"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={d.title(member.name)}
      description={d.body(member.name, member.activeSessions ?? 0)}
      actions={
        <>
          <Button variant="tertiary" label={d.cancel} onClick={onClose} />
          <Button
            variant="destructive"
            label={d.confirm}
            loading={action.isPending}
            onClick={() => {
              setTried(true);
              if (bad) return;
              action.mutate(
                { kind: 'update', userId: member.id, patch: { status: 'suspended', reason } },
                { onSuccess: onDone },
              );
            }}
          />
        </>
      }
    >
      <SelectField
        label={d.reason}
        value={choice}
        onChange={(e) => {
          setChoice(e.target.value as SuspendReason);
        }}
      >
        {SUSPEND_REASONS.map((r) => (
          <option key={r} value={r}>
            {d.reasons[r]}
          </option>
        ))}
      </SelectField>
      {choice === 'other' && (
        <ReasonField label={d.other} value={other} onChange={setOther} error={tried && bad} />
      )}
      {action.error !== null && <ErrorAlert error={action.error} />}
    </ConfirmDialog>
  );
}

export function RestoreDialog({
  member,
  onClose,
  onDone,
}: {
  member: StaffMember;
  onClose: () => void;
  onDone: () => void;
}) {
  const d = s.restore;
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const action = useStaffAction();
  const bad = reason.trim().length < 3;
  return (
    <ConfirmDialog
      open
      glyph="check"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={d.title(member.name)}
      description={d.body}
      actions={
        <>
          <Button variant="tertiary" label={d.cancel} onClick={onClose} />
          <Button
            label={d.confirm}
            loading={action.isPending}
            onClick={() => {
              setTried(true);
              if (bad) return;
              action.mutate(
                {
                  kind: 'update',
                  userId: member.id,
                  patch: { status: 'active', reason: reason.trim() },
                },
                { onSuccess: onDone },
              );
            }}
          />
        </>
      }
    >
      <ReasonField label={d.reason} value={reason} onChange={setReason} error={tried && bad} />
      {action.error !== null && <ErrorAlert error={action.error} />}
    </ConfirmDialog>
  );
}

/** Remove someone, or cancel a pending invite: one confirmation, no reason in the contract. */
export function EndDialog({
  member,
  kind,
  onClose,
  onDone,
}: {
  member: StaffMember;
  kind: 'remove' | 'cancel';
  onClose: () => void;
  onDone: () => void;
}) {
  const d = kind === 'remove' ? s.remove : s.cancelInvite;
  const action = useStaffAction();
  return (
    <ConfirmDialog
      open
      tone="error"
      glyph="close"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={d.title(member.name)}
      description={d.body}
      actions={
        <>
          <Button variant="tertiary" label={d.cancel} onClick={onClose} />
          <Button
            variant="destructive"
            label={d.confirm}
            loading={action.isPending}
            onClick={() => {
              action.mutate({ kind, userId: member.id }, { onSuccess: onDone });
            }}
          />
        </>
      }
    >
      {action.error !== null && <ErrorAlert error={action.error} />}
    </ConfirmDialog>
  );
}
