// Users and roles' two changes (super admin, `admin.users`): invite a Skipa team member, and end
// someone's sessions with a reason. Both are in the audit log.
import { ApiError } from '@skipa/api-client';
import { Button, ConfirmDialog, Feedback, RadioGroup, SidePanel, TextField } from '@skipa/ui';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { badField } from '../stores/stores.ts';
import { useEndSessions, useInviteTeamMember, type TeamRole, type User } from './users.ts';

const t = en.users;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ROLES: TeamRole[] = ['support_agent', 'super_admin'];

export function InvitePanel({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const p = t.invitePanel;
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TeamRole>('support_agent');
  const [tried, setTried] = useState(false);
  const invite = useInviteTeamMember();
  const nameBad = name.trim().length < 2 || name.trim().length > 80;
  const emailBad = !EMAIL.test(email.trim());
  const server = badField(invite.error);
  const taken = invite.error instanceof ApiError && invite.error.code === 'SYS-409';
  const nameError = (tried && nameBad) || server === 'name' ? p.errors.name : undefined;
  const emailError =
    (tried && emailBad) || server === 'email' ? p.errors.email : taken ? p.errors.taken : undefined;

  return (
    <SidePanel
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={p.title}
    >
      <form
        noValidate
        className="flex flex-1 flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setTried(true);
          if (nameBad || emailBad || invite.isPending) return;
          invite.mutate(
            { name: name.trim(), email: email.trim(), role },
            {
              onSuccess: (user) => {
                onDone(p.done(user.name, user.email));
              },
            },
          );
        }}
      >
        <TextField
          label={p.name}
          maxLength={80}
          autoComplete="off"
          value={name}
          {...(nameError === undefined ? {} : { error: nameError })}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
        <TextField
          label={p.email}
          kind="email"
          maxLength={254}
          autoComplete="off"
          value={email}
          {...(emailError === undefined ? {} : { error: emailError })}
          onChange={(e) => {
            invite.reset();
            setEmail(e.target.value);
          }}
        />
        <RadioGroup
          label={p.role}
          value={role}
          onValueChange={(v) => {
            setRole(v as TeamRole);
          }}
          options={ROLES.map((value) => ({
            value,
            label: p.roles[value],
            description: p.roleHints[value],
          }))}
        />
        <span className="t-d-caption text-muted">{p.note}</span>
        {invite.error !== null && server === null && !taken && (
          <Feedback kind="alert" tone="error" title={describeError(invite.error).body} />
        )}
        <div className="mt-auto flex justify-end gap-2 pt-2">
          <Button variant="secondary" label={en.common.cancel} onClick={onClose} />
          <Button type="submit" label={p.send} loading={invite.isPending} />
        </div>
      </form>
    </SidePanel>
  );
}

export function EndSessionsDialog({
  user,
  onClose,
  onDone,
}: {
  user: User;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const d = t.endDialog;
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const end = useEndSessions();
  const reasonBad = reason.trim().length < 10;
  const own = end.error instanceof ApiError && end.error.code === 'SYS-409';
  const submit = () => {
    setTried(true);
    if (reasonBad || end.isPending) return;
    end.mutate(
      { userId: user.id, reason: reason.trim() },
      {
        onSuccess: () => {
          onDone(d.done(user.name));
        },
      },
    );
  };

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      alert
      glyph="power"
      tone="error"
      title={d.title(user.name)}
      description={d.body(user.activeSessions ?? 0)}
      actions={
        <>
          <Button variant="tertiary" label={en.common.cancel} onClick={onClose} />
          <Button
            variant="destructive"
            icon="power"
            label={d.confirm}
            loading={end.isPending}
            onClick={submit}
          />
        </>
      }
    >
      <TextField
        label={d.reason}
        hint={d.reasonHint}
        maxLength={500}
        value={reason}
        {...(tried && reasonBad ? { error: d.errors.reason } : {})}
        onChange={(e) => {
          setReason(e.target.value);
        }}
      />
      {end.error !== null && (
        <Feedback
          kind="alert"
          tone="error"
          title={own ? d.errors.own : describeError(end.error).body}
        />
      )}
    </ConfirmDialog>
  );
}
