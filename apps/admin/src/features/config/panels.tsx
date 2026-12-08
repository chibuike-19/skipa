// The Configuration side panels: change a flag (on or off, who gets it, and why: SA-04), a group of
// settings (CS-06), add a standard category (7.2), and a new version of a message template (NT-03).
// Each checks the API's rules before sending and shows the API's answer when it refuses.
import { ApiError } from '@skipa/api-client';
import {
  Button,
  Checkbox,
  Feedback,
  SelectField,
  SidePanel,
  TextArea,
  TextField,
  Toggle,
} from '@skipa/ui';
import { useState, type ReactNode } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import {
  categoryProblem,
  fromInput,
  GROUP_FIELDS,
  keyFromName,
  REASON_MIN,
  templateCheck,
  toInput,
  useCreateCategory,
  type StandardCategory,
  useUpdateCategory,
  useSaveTemplate,
  useUpdateFlag,
  useUpdateSettings,
  type Flag,
  type Settings,
  type SettingsGroup,
  type TemplateGroup,
} from './config.ts';

const c = en.config;

function Panel({
  title,
  onClose,
  onSubmit,
  error,
  saving,
  saveLabel = c.save,
  children,
}: {
  title: string;
  onClose: () => void;
  onSubmit: () => void;
  error: unknown;
  saving: boolean;
  saveLabel?: string;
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
        {error !== null && error !== undefined && (
          <Feedback kind="alert" tone="error" title={describeError(error).body} />
        )}
        <div className="mt-auto flex justify-end gap-2">
          <Button type="button" variant="secondary" label={c.cancel} onClick={onClose} />
          <Button type="submit" label={saveLabel} loading={saving} />
        </div>
      </form>
    </SidePanel>
  );
}

type Who = 'everyone' | 'some';

export function FlagPanel({
  flag,
  stores,
  onClose,
  onDone,
}: {
  flag: Flag;
  stores: readonly { id: string; name: string }[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const p = c.flagPanel;
  const r = flag.rollout;
  const [enabled, setEnabled] = useState(flag.enabled);
  const [who, setWho] = useState<Who>(
    (r.organisationIds?.length ?? 0) > 0 || (r.branchIds?.length ?? 0) > 0 ? 'some' : 'everyone',
  );
  const [orgs, setOrgs] = useState<string[]>(r.organisationIds ?? []);
  const [percent, setPercent] = useState(String(r.percent ?? 100));
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const update = useUpdateFlag();

  const pct = /^\d{1,3}$/.test(percent.trim()) ? Number(percent) : Number.NaN;
  const problems = {
    percent: !(pct >= 0 && pct <= 100),
    stores: enabled && who === 'some' && orgs.length === 0 && (r.branchIds?.length ?? 0) === 0,
    reason: reason.trim().length < REASON_MIN,
  };

  const submit = () => {
    setTried(true);
    if (problems.reason || (enabled && (problems.percent || problems.stores))) return;
    const rollout = {
      // Branches can't be picked here; any the flag already has are kept.
      ...(who === 'some' && orgs.length > 0 ? { organisationIds: orgs } : {}),
      ...(who === 'some' && r.branchIds !== undefined ? { branchIds: r.branchIds } : {}),
      ...(pct === 100 ? {} : { percent: pct }),
    };
    update.mutate(
      { key: flag.key, enabled, rollout: enabled ? rollout : r, reason: reason.trim() },
      {
        onSuccess: () => {
          onDone(p.done(c.flagNames[flag.key] ?? flag.key));
        },
      },
    );
  };

  return (
    <Panel
      title={p.title(c.flagNames[flag.key] ?? flag.key)}
      onClose={onClose}
      onSubmit={submit}
      error={update.error}
      saving={update.isPending}
    >
      <span className="t-d-body text-secondary">{flag.description}</span>
      <Toggle label={p.on} checked={enabled} onCheckedChange={setEnabled} />
      {enabled && (
        <>
          <SelectField
            label={p.who}
            value={who}
            onChange={(e) => {
              setWho(e.target.value as Who);
            }}
          >
            <option value="everyone">{p.everyStore}</option>
            <option value="some">{p.someStores}</option>
          </SelectField>
          {who === 'some' && (
            <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
              <legend className="t-d-label mb-1 p-0">{p.stores}</legend>
              {stores.map((s) => (
                <Checkbox
                  key={s.id}
                  label={s.name}
                  checked={orgs.includes(s.id)}
                  invalid={tried && problems.stores}
                  onCheckedChange={(on) => {
                    setOrgs(on ? [...orgs, s.id] : orgs.filter((x) => x !== s.id));
                  }}
                />
              ))}
              {(r.branchIds?.length ?? 0) > 0 && (
                <span className="t-d-caption text-secondary">
                  {p.branchesKept(r.branchIds?.length ?? 0)}
                </span>
              )}
              {tried && problems.stores && (
                <span className="t-d-caption text-status-error-text">{p.errors.stores}</span>
              )}
            </fieldset>
          )}
          <TextField
            label={p.percent}
            hint={p.percentHint}
            inputMode="numeric"
            value={percent}
            {...(tried && problems.percent ? { error: p.errors.percent } : {})}
            onChange={(e) => {
              setPercent(e.target.value);
            }}
          />
        </>
      )}
      <TextArea
        label={p.reason}
        hint={p.reasonHint}
        rows={2}
        maxLength={500}
        value={reason}
        {...(tried && problems.reason ? { error: p.errors.reason } : {})}
        onChange={(e) => {
          setReason(e.target.value);
        }}
      />
    </Panel>
  );
}

export function SettingsPanel({
  group,
  settings,
  onClose,
  onDone,
}: {
  group: SettingsGroup;
  settings: Settings;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const fields = GROUP_FIELDS[group];
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f.key, toInput(f.unit, settings[group][f.key])])),
  );
  const [tried, setTried] = useState(false);
  const update = useUpdateSettings();
  const parsed = fields.map((f) => ({
    ...f,
    value: fromInput(f.key, f.unit, values[f.key] ?? ''),
  }));
  const s = c.settings;

  const submit = () => {
    setTried(true);
    if (parsed.some((f) => f.value === null)) return;
    update.mutate(
      {
        group,
        current: settings,
        values: Object.fromEntries(parsed.map((f) => [f.key, f.value ?? 0])),
      },
      {
        onSuccess: () => {
          onDone(s.done(s.groups[group]));
        },
      },
    );
  };

  return (
    <Panel
      title={s.editTitle(s.groups[group])}
      onClose={onClose}
      onSubmit={submit}
      error={update.error}
      saving={update.isPending}
    >
      <span className="t-d-body text-secondary">{s.groupNotes[group]}</span>
      {parsed.map((f) => (
        <TextField
          key={f.key}
          label={s.labels[f.key] ?? f.key}
          hint={s.units[f.unit]}
          inputMode="decimal"
          value={values[f.key] ?? ''}
          {...(tried && f.value === null
            ? { error: f.key === 'emailDailyReserve' ? s.errors.reserve : s.errors.number }
            : {})}
          onChange={(e) => {
            setValues({ ...values, [f.key]: e.target.value });
          }}
        />
      ))}
    </Panel>
  );
}

/** Add a standard category, or (with `category`) change one: never its key. */
export function CategoryPanel({
  category,
  onClose,
  onDone,
}: {
  category?: StandardCategory;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const p = c.categoryPanel;
  const [name, setName] = useState(category?.name ?? '');
  const [key, setKey] = useState(category?.key ?? '');
  const [keyTouched, setKeyTouched] = useState(category !== undefined);
  const [description, setDescription] = useState(category?.description ?? '');
  const [extra, setExtra] = useState(category?.defaultCheckLevel === 'extra');
  const [active, setActive] = useState(category?.active ?? true);
  const [tried, setTried] = useState(false);
  const create = useCreateCategory();
  const update = useUpdateCategory();
  const theKey = keyTouched ? key : keyFromName(name);
  const problem = categoryProblem({ key: theKey, name });
  const taken = create.error instanceof ApiError && create.error.code === 'SYS-409';

  const submit = () => {
    setTried(true);
    if (problem.key || problem.name) return;
    if (category !== undefined) {
      const level: StandardCategory['defaultCheckLevel'] = extra ? 'extra' : 'standard';
      const patch = {
        ...(name.trim() === category.name ? {} : { name: name.trim() }),
        ...(description.trim() === (category.description ?? '')
          ? {}
          : { description: description.trim() }),
        ...(level === category.defaultCheckLevel ? {} : { defaultCheckLevel: level }),
        ...(active === category.active ? {} : { active }),
      };
      if (Object.keys(patch).length === 0) {
        onClose();
        return;
      }
      update.mutate(
        { id: category.id, patch },
        {
          onSuccess: (saved) => {
            onDone(
              patch.active === false
                ? p.retired(saved.name)
                : patch.active === true
                  ? p.offered(saved.name)
                  : p.saved(saved.name),
            );
          },
        },
      );
      return;
    }
    create.mutate(
      {
        key: theKey.trim(),
        name: name.trim(),
        description: description.trim(),
        defaultCheckLevel: extra ? 'extra' : 'standard',
        active,
      },
      {
        onSuccess: () => {
          onDone(p.done(name.trim()));
        },
      },
    );
  };

  return (
    <Panel
      title={category === undefined ? p.title : p.editTitle(category.name)}
      onClose={onClose}
      onSubmit={submit}
      error={category === undefined ? (taken ? null : create.error) : update.error}
      saving={create.isPending || update.isPending}
      saveLabel={category === undefined ? p.add : c.save}
    >
      <TextField
        label={p.name}
        maxLength={60}
        value={name}
        {...(tried && problem.name ? { error: p.errors.name } : {})}
        onChange={(e) => {
          setName(e.target.value);
        }}
      />
      <TextField
        label={p.key}
        hint={category === undefined ? p.keyHint : p.keyFixed}
        maxLength={40}
        value={theKey}
        readOnly={category !== undefined}
        {...(tried && problem.key
          ? { error: p.errors.key }
          : taken
            ? { error: p.errors.taken(theKey.trim()) }
            : {})}
        onChange={(e) => {
          create.reset();
          setKeyTouched(true);
          setKey(e.target.value);
        }}
      />
      <TextField
        label={p.description}
        value={description}
        onChange={(e) => {
          setDescription(e.target.value);
        }}
      />
      <Toggle
        label={p.extra}
        description={p.extraHint}
        checked={extra}
        onCheckedChange={setExtra}
      />
      <Toggle
        label={p.active}
        {...(category === undefined ? {} : { description: p.activeHint })}
        checked={active}
        onCheckedChange={setActive}
      />
    </Panel>
  );
}

export function TemplatePanel({
  group,
  onClose,
  onDone,
}: {
  group: TemplateGroup;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const p = c.templatePanel;
  const [subject, setSubject] = useState(group.latest.subject ?? '');
  const [body, setBody] = useState(group.latest.body);
  const [activate, setActivate] = useState(true);
  const [tried, setTried] = useState(false);
  const save = useSaveTemplate();
  const problem = templateCheck(group, subject, body);
  const name = c.templateNames[group.key] ?? group.key;

  const submit = () => {
    setTried(true);
    if (problem !== null) return;
    save.mutate(
      { group, subject, body, activate },
      {
        onSuccess: (saved) => {
          onDone(activate ? p.doneLive(name, saved.version) : p.doneDraft(name, saved.version));
        },
      },
    );
  };

  return (
    <Panel
      title={p.title(name, c.channels[group.channel])}
      onClose={onClose}
      onSubmit={submit}
      error={save.error}
      saving={save.isPending}
      saveLabel={p.saveVersion(group.latest.version + 1)}
    >
      <span className="t-d-body text-secondary">{p.intro(group.live.version)}</span>
      {group.channel === 'email' && (
        <TextField
          label={p.subject}
          value={subject}
          onChange={(e) => {
            setSubject(e.target.value);
          }}
        />
      )}
      <TextArea
        label={p.body}
        hint={group.channel === 'sms' ? p.smsHint : p.emailHint}
        rows={group.channel === 'sms' ? 4 : 10}
        maxLength={5000}
        value={body}
        {...(tried && problem !== null ? { error: p.problem(problem) } : {})}
        onChange={(e) => {
          setBody(e.target.value);
        }}
      />
      <div className="flex flex-col gap-1">
        <span className="t-d-label">{p.placeholders}</span>
        <span className="flex flex-wrap gap-1">
          {group.placeholders.map((ph) => (
            <code key={ph} className="rounded-sm bg-sunken px-1.5 py-0.5 font-mono text-[12px]">
              {`{{${ph}}}`}
            </code>
          ))}
        </span>
        <span className="t-d-caption text-secondary">{p.placeholdersHint}</span>
      </div>
      <Toggle
        label={p.activate}
        description={p.activateHint}
        checked={activate}
        onCheckedChange={setActivate}
      />
    </Panel>
  );
}
