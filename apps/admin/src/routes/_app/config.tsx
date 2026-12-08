// Configuration (Admin-A10, SA-Config; 11.1, SA-04, CS-06, 7.2, NT-03): feature flags and who gets
// them, defaults for new stores and timeouts, the standard category list, and message templates.
// The tab is in the URL. Changes need `admin.flags` (flags) or `admin.config` (the rest) and are in
// the audit log; support agents read.
import { hasPermission } from '@skipa/domain/rbac';
import {
  Button,
  Feedback,
  SkeletonTable,
  State,
  StatusChip,
  Table,
  Tabs,
  type TableColumn,
} from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import {
  categoriesQuery,
  CONFIG_TABS,
  flagsQuery,
  GROUP_FIELDS,
  isConfigTab,
  rolloutParts,
  settingsQuery,
  templateGroups,
  templatesQuery,
  type ConfigTab,
  type Flag,
  type Settings,
  type SettingsGroup,
  type StandardCategory,
  type TemplateGroup,
  type Unit,
} from '../../features/config/config.ts';
import {
  CategoryPanel,
  FlagPanel,
  SettingsPanel,
  TemplatePanel,
} from '../../features/config/panels.tsx';
import { storesQuery } from '../../features/stores/stores.ts';
import { en } from '../../i18n/en.ts';
import { useFlash } from '../../lib/flash.ts';
import { naira, watDate, watDay } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

const c = en.config;

function Failed({ error, retry }: { error: Error; retry: () => void }) {
  const navigate = useNavigate();
  return <ErrorScreen error={error} onRetry={retry} onHome={() => void navigate({ to: '/' })} />;
}

function Flags({ canEdit, show }: { canEdit: boolean; show: (m: string) => void }) {
  const flags = useQuery(flagsQuery);
  const stores = useQuery(storesQuery({ q: '', status: null }));
  const [editing, setEditing] = useState<Flag | null>(null);
  const storeList = (stores.data ?? []).map((s) => ({ id: s.id, name: s.name }));
  const storeName = (id: string) => storeList.find((s) => s.id === id)?.name;
  const f = c.flags;

  const who = (flag: Flag) => {
    const w = rolloutParts(flag, storeName);
    if (w.kind === 'nobody') return f.nobody;
    if (w.kind === 'everyone') return f.everyone;
    const where = [
      ...(w.stores.length > 0 ? [w.stores.join(', ')] : []),
      ...(w.branches > 0 ? [f.branches(w.branches)] : []),
    ];
    const place = where.length === 0 ? f.everyStore : where.join(' · ');
    return w.percent === undefined ? place : f.percentAt(w.percent, place);
  };

  const columns: TableColumn<Flag>[] = [
    {
      id: 'feature',
      header: f.columns.feature,
      cell: (x) => (
        <span className="flex max-w-[360px] flex-col whitespace-normal">
          <b className="t-d-label">{c.flagNames[x.key] ?? x.key}</b>
          <span className="t-d-caption text-muted">{x.description}</span>
        </span>
      ),
    },
    {
      id: 'state',
      header: f.columns.state,
      cell: (x) =>
        x.enabled ? (
          <StatusChip status="live" label={f.on} size="sm" />
        ) : (
          <StatusChip status="paused" label={f.off} size="sm" />
        ),
    },
    {
      id: 'who',
      header: f.columns.who,
      cell: (x) => <span className="inline-block max-w-[300px] whitespace-normal">{who(x)}</span>,
    },
    {
      id: 'changed',
      header: f.columns.changed,
      cell: (x) =>
        x.updatedAt === undefined ? (
          '—'
        ) : (
          <span className="flex flex-col">
            <span>{watDay(new Date(x.updatedAt))}</span>
            {typeof x.updatedByName === 'string' && (
              <span className="t-d-caption text-muted">{f.by(x.updatedByName)}</span>
            )}
          </span>
        ),
    },
    ...(canEdit
      ? [
          {
            id: 'action',
            header: f.columns.action,
            align: 'right' as const,
            cell: (x: Flag) => (
              <Button
                variant="tertiary"
                size="sm"
                label={c.edit}
                aria-label={f.editLabel(c.flagNames[x.key] ?? x.key)}
                onClick={() => {
                  setEditing(x);
                }}
              />
            ),
          },
        ]
      : []),
  ];

  if (flags.isError) return <Failed error={flags.error} retry={() => void flags.refetch()} />;
  return (
    <>
      {flags.isPending ? (
        <SkeletonTable label={c.loading} rows={5} />
      ) : (
        <Table
          caption={f.caption}
          rows={flags.data}
          rowKey={(x) => x.key}
          minWidth={880}
          empty={<State art="off" title={f.empty} body={f.emptyBody} />}
          columns={columns}
        />
      )}
      <span className="t-d-caption text-muted">{f.note}</span>
      {editing !== null && (
        <FlagPanel
          flag={editing}
          stores={storeList}
          onClose={() => {
            setEditing(null);
          }}
          onDone={(m) => {
            setEditing(null);
            show(m);
          }}
        />
      )}
    </>
  );
}

function shown(unit: Unit, value: number | undefined): string {
  if (value === undefined) return '—';
  const u = c.settings.shown;
  switch (unit) {
    case 'naira':
      return naira(value);
    case 'bps':
    case 'tolerance':
      return u.percent(value / 100);
    case 'days':
      return u.days(value);
    case 'hours':
      return u.hours(value);
    case 'minutes':
      return u.minutes(value);
    case 'percent':
      return u.percent(value);
    case 'count':
      return value.toLocaleString('en-NG');
  }
}

function SettingsCard({
  group,
  settings,
  canEdit,
  onEdit,
}: {
  group: SettingsGroup;
  settings: Settings;
  canEdit: boolean;
  onEdit: () => void;
}) {
  const s = c.settings;
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface px-5 py-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="t-d-h3 m-0">{s.groups[group]}</h2>
        {canEdit && (
          <Button
            variant="tertiary"
            size="sm"
            label={c.edit}
            aria-label={s.editTitle(s.groups[group])}
            onClick={onEdit}
          />
        )}
      </div>
      <dl className="t-d-body m-0 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2">
        {GROUP_FIELDS[group].map((f) => (
          <div key={f.key} className="contents">
            <dt className="text-muted">{s.labels[f.key] ?? f.key}</dt>
            <dd className="m-0 text-right font-medium">{shown(f.unit, settings[group][f.key])}</dd>
          </div>
        ))}
      </dl>
      <span className="t-d-caption text-muted">{s.groupNotes[group]}</span>
    </section>
  );
}

function Defaults({ canEdit, show }: { canEdit: boolean; show: (m: string) => void }) {
  const settings = useQuery(settingsQuery);
  const [editing, setEditing] = useState<SettingsGroup | null>(null);
  if (settings.isError)
    return <Failed error={settings.error} retry={() => void settings.refetch()} />;
  if (settings.isPending) return <SkeletonTable label={c.loading} rows={4} />;
  const groups: SettingsGroup[] = ['defaults', 'timeouts', 'reserves'];
  return (
    <>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 xl:grid-cols-3 xl:gap-6">
        {groups.map((g) => (
          <SettingsCard
            key={g}
            group={g}
            settings={settings.data}
            canEdit={canEdit}
            onEdit={() => {
              setEditing(g);
            }}
          />
        ))}
      </div>
      <span className="t-d-caption text-muted">{c.settings.note}</span>
      {editing !== null && (
        <SettingsPanel
          group={editing}
          settings={settings.data}
          onClose={() => {
            setEditing(null);
          }}
          onDone={(m) => {
            setEditing(null);
            show(m);
          }}
        />
      )}
    </>
  );
}

function Categories({ canEdit, show }: { canEdit: boolean; show: (m: string) => void }) {
  const list = useQuery(categoriesQuery);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<StandardCategory | null>(null);
  const k = c.categories;
  const columns: TableColumn<StandardCategory>[] = [
    {
      id: 'name',
      header: k.columns.name,
      cell: (x) => (
        <span className="flex max-w-[420px] flex-col whitespace-normal">
          <b className="t-d-label">{x.name}</b>
          {x.description !== undefined && x.description !== '' && (
            <span className="t-d-caption text-muted">{x.description}</span>
          )}
        </span>
      ),
    },
    {
      id: 'key',
      header: k.columns.key,
      cell: (x) => <code className="font-mono text-[12px]">{x.key}</code>,
    },
    {
      id: 'checks',
      header: k.columns.checks,
      cell: (x) =>
        x.defaultCheckLevel === 'extra' ? (
          <span className="font-semibold text-status-warning-text">{k.extra}</span>
        ) : (
          <span>{k.standard}</span>
        ),
    },
    {
      id: 'active',
      header: k.columns.active,
      cell: (x) =>
        x.active ? (
          <StatusChip status="live" label={k.offered} size="sm" />
        ) : (
          <StatusChip status="paused" label={k.notOffered} size="sm" />
        ),
    },
    ...(canEdit
      ? [
          {
            id: 'action',
            header: k.columns.action,
            align: 'right' as const,
            cell: (x: StandardCategory) => (
              <Button
                variant="tertiary"
                size="sm"
                label={c.edit}
                aria-label={k.editLabel(x.name)}
                onClick={() => {
                  setEditing(x);
                }}
              />
            ),
          },
        ]
      : []),
  ];
  if (list.isError) return <Failed error={list.error} retry={() => void list.refetch()} />;
  const extra = (list.data ?? []).filter((x) => x.defaultCheckLevel === 'extra').length;
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <span className="t-d-body max-w-[760px] text-secondary">{k.intro}</span>
        {canEdit && (
          <Button
            size="sm"
            icon="plus"
            label={k.add}
            onClick={() => {
              setAdding(true);
            }}
          />
        )}
      </div>
      {list.isPending ? (
        <SkeletonTable label={c.loading} rows={6} />
      ) : (
        <Table
          caption={k.caption}
          rows={list.data}
          rowKey={(x) => x.id}
          minWidth={720}
          footer={
            <span className="t-d-caption text-muted">{k.count(list.data.length, extra)}</span>
          }
          empty={<State art="basket" title={k.empty} body={k.emptyBody} />}
          columns={columns}
        />
      )}
      {adding && (
        <CategoryPanel
          onClose={() => {
            setAdding(false);
          }}
          onDone={(m) => {
            setAdding(false);
            show(m);
          }}
        />
      )}
      {editing !== null && (
        <CategoryPanel
          category={editing}
          onClose={() => {
            setEditing(null);
          }}
          onDone={(m) => {
            setEditing(null);
            show(m);
          }}
        />
      )}
    </>
  );
}

function Templates({ canEdit, show }: { canEdit: boolean; show: (m: string) => void }) {
  const list = useQuery(templatesQuery);
  const [editing, setEditing] = useState<TemplateGroup | null>(null);
  const t = c.templates;
  const columns: TableColumn<TemplateGroup>[] = [
    {
      id: 'template',
      header: t.columns.template,
      cell: (g) => (
        <span className="flex max-w-[440px] flex-col whitespace-normal">
          <b className="t-d-label">{c.templateNames[g.key] ?? g.key}</b>
          <span className="t-d-caption line-clamp-2 text-secondary">
            {g.live.subject ?? g.live.body}
          </span>
        </span>
      ),
    },
    { id: 'channel', header: t.columns.channel, cell: (g) => c.channels[g.channel] },
    {
      id: 'version',
      header: t.columns.version,
      cell: (g) => (
        <span className="flex flex-col">
          <span className="font-semibold">{t.inUse(g.live.version)}</span>
          <span className="t-d-caption text-muted">
            {typeof g.live.updatedAt === 'string'
              ? t.editedBy(watDate(g.live.updatedAt), g.live.updatedByName ?? null)
              : t.builtIn}
          </span>
          {g.latest.version !== g.live.version && (
            <span className="t-d-caption text-status-warning-text">
              {t.draft(g.latest.version)}
            </span>
          )}
        </span>
      ),
    },
    { id: 'versions', header: t.columns.versions, align: 'right', cell: (g) => g.versions },
    ...(canEdit
      ? [
          {
            id: 'action',
            header: t.columns.action,
            align: 'right' as const,
            cell: (g: TemplateGroup) => (
              <Button
                variant="tertiary"
                size="sm"
                label={c.edit}
                aria-label={t.editLabel(c.templateNames[g.key] ?? g.key, c.channels[g.channel])}
                onClick={() => {
                  setEditing(g);
                }}
              />
            ),
          },
        ]
      : []),
  ];
  if (list.isError) return <Failed error={list.error} retry={() => void list.refetch()} />;
  return (
    <>
      <span className="t-d-body max-w-[760px] text-secondary">{t.intro}</span>
      {list.isPending ? (
        <SkeletonTable label={c.loading} rows={6} />
      ) : (
        <Table
          caption={t.caption}
          rows={templateGroups(list.data)}
          rowKey={(g) => `${g.key}|${g.channel}`}
          minWidth={820}
          empty={<State art="inbox" title={t.empty} body={t.emptyBody} />}
          columns={columns}
        />
      )}
      {editing !== null && (
        <TemplatePanel
          group={editing}
          onClose={() => {
            setEditing(null);
          }}
          onDone={(m) => {
            setEditing(null);
            show(m);
          }}
        />
      )}
    </>
  );
}

function Configuration() {
  const navigate = useNavigate();
  const { tab = 'flags' } = Route.useSearch();
  const staff = useStaff();
  const canFlags = staff !== null && hasPermission(staff.role, 'admin.flags');
  const canConfig = staff !== null && hasPermission(staff.role, 'admin.config');
  const [flash, show] = useFlash();
  const canEdit = tab === 'flags' ? canFlags : canConfig;

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="t-d-h1 m-0">{c.title}</h1>
        <span className="t-d-body text-secondary">{c.sub}</span>
      </div>
      <Tabs
        label={c.tabsLabel}
        items={CONFIG_TABS.map((value) => ({ value, label: c.tabs[value] }))}
        value={tab}
        onValueChange={(next) => {
          void navigate({
            to: '/config',
            search: next === 'flags' ? {} : { tab: next as ConfigTab },
            replace: true,
          });
        }}
      >
        <div className="flex flex-col gap-4">
          {flash !== null && <Feedback kind="toast" tone="success" title={flash} />}
          {!canEdit && <Feedback kind="alert" tone="info" title={c.readOnly} />}
          {tab === 'flags' && <Flags canEdit={canFlags} show={show} />}
          {tab === 'defaults' && <Defaults canEdit={canConfig} show={show} />}
          {tab === 'categories' && <Categories canEdit={canConfig} show={show} />}
          {tab === 'templates' && <Templates canEdit={canConfig} show={show} />}
        </div>
      </Tabs>
    </main>
  );
}

interface Search {
  tab?: ConfigTab;
}

export const Route = createFileRoute('/_app/config')({
  validateSearch: (s: Record<string, unknown>): Search =>
    isConfigTab(s.tab) && s.tab !== 'flags' ? { tab: s.tab } : {},
  component: Configuration,
});
