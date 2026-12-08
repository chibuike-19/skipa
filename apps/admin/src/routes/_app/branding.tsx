// Branding (Admin-A10, SA-Branding; 11.1, BR-07, BR-09): every store's published look, newest
// changes across stores, one store's history, and a reset to Skipa's default look with a logged
// reason (head office is emailed). Each card shows the store in its own colours (server tokens,
// contrast-checked); a store with nothing published shows the default look (BR-07).
//
// History comes from the audit log (publishes and resets): the API has no per-store version list
// for the Skipa team (progress log, gap 101).
import { hasPermission } from '@skipa/domain/rbac';
import {
  BrandScope,
  Button,
  ConfirmDialog,
  Feedback,
  SidePanel,
  SkeletonTable,
  State,
  Table,
  TextArea,
  Wordmark,
  type TableColumn,
} from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { describeError, ErrorScreen } from '../../errors.tsx';
import {
  brandColours,
  brandingChangesQuery,
  brandingQuery,
  changedFields,
  hasLogo,
  lowestRatio,
  ratioText,
  RESET_REASON,
  useResetBranding,
  versionOf,
  type AuditEntry,
  type BrandingVersion,
} from '../../features/brand/brand.ts';
import { storesQuery } from '../../features/stores/stores.ts';
import { en } from '../../i18n/en.ts';
import { useFlash } from '../../lib/flash.ts';
import { watDayTime, watShortDay } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

const t = en.branding;

interface StoreCard {
  organisationId: string;
  name: string;
  live: BrandingVersion | null;
}

/** "Bode A." from "Bode Akinola", as the canvas shows people in tables. */
const shortName = (name: string) => {
  const [first, ...rest] = name.trim().split(/\s+/);
  const last = rest.at(-1);
  return last === undefined ? (first ?? name) : `${first ?? ''} ${last.charAt(0)}.`;
};

function changeText(e: AuditEntry): string {
  if (e.action === 'branding.reset') return t.resetChange(e.reason ?? null);
  const fields = changedFields(e).map((f) => t.fields[f] ?? f);
  if (fields.length === 0) return t.nothingChanged;
  const list = fields.join(', ');
  return e.before === null
    ? t.firstPublish(list)
    : t.changed(list.charAt(0).toUpperCase() + list.slice(1));
}

function versionText(e: AuditEntry): string {
  const v = versionOf(e);
  if (v === null) return '';
  return e.action === 'branding.reset' ? t.resetVersion(v) : t.version(v);
}

const columns = (withStore: boolean): TableColumn<AuditEntry>[] => [
  { id: 'when', header: t.columns.when, cell: (e) => watDayTime(e.occurredAt) },
  ...(withStore
    ? [{ id: 'store', header: t.columns.store, cell: (e: AuditEntry) => e.organisationName ?? '' }]
    : []),
  {
    id: 'who',
    header: t.columns.who,
    cell: (e) => t.who(shortName(e.actorName), t.roles[e.actorRole] ?? e.actorRole),
  },
  {
    id: 'change',
    header: t.columns.change,
    cell: (e) => <span className="block max-w-[420px] whitespace-normal">{changeText(e)}</span>,
  },
  { id: 'version', header: t.columns.version, cell: versionText },
];

function Swatch({ card }: { card: StoreCard }) {
  const live = card.live;
  if (live === null)
    return (
      <BrandScope
        brand="skipa"
        className="flex h-[88px] items-center justify-center bg-brand-primary"
      >
        <Wordmark height={30} fg="var(--paper)" />
      </BrandScope>
    );
  const logo = live.tokens.logoWideUrl ?? live.tokens.logoSquareUrl ?? null;
  return <BrandSwatch live={live} logo={logo} store={card.name} />;
}

/** The logo on the brand colour; the store's name when there is none or it doesn't load. */
function BrandSwatch({
  live,
  logo,
  store,
}: {
  live: BrandingVersion;
  logo: string | null;
  store: string;
}) {
  const [broken, setBroken] = useState(false);
  return (
    <BrandScope
      brand={brandColours(live)}
      className="flex h-[88px] items-center justify-center bg-brand-primary px-4"
    >
      {logo === null || broken ? (
        <span className="t-d-h3 truncate text-brand-on-primary">{live.tokens.displayName}</span>
      ) : (
        <img
          src={logo}
          alt={t.logoAlt(store)}
          className="max-h-[36px] max-w-full object-contain"
          onError={() => {
            setBroken(true);
          }}
        />
      )}
    </BrandScope>
  );
}

function Card({
  card,
  canReset,
  onHistory,
  onReset,
}: {
  card: StoreCard;
  canReset: boolean;
  onHistory: () => void;
  onReset: () => void;
}) {
  const live = card.live;
  const ratio = live === null ? null : lowestRatio(live);
  return (
    <section className="flex flex-col overflow-hidden rounded-lg border border-subtle bg-surface">
      <Swatch card={card} />
      <div className="flex flex-col gap-[6px] px-4 py-[14px]">
        <b className="t-d-label">{card.name}</b>
        <span className="t-d-caption text-secondary">
          {live === null || live.publishedAt === null || live.publishedAt === undefined
            ? t.defaultLook
            : t.published(live.version, watShortDay(live.publishedAt))}
        </span>
        <span className="t-d-caption text-muted">
          {live === null
            ? t.nothingYet
            : !hasLogo(live)
              ? t.noLogo
              : ratio === null
                ? ''
                : t.contrast(ratioText(ratio))}
        </span>
        <div className="mt-[6px] flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon="clock"
            label={t.history}
            aria-label={t.historyLabel(card.name)}
            onClick={onHistory}
          />
          {canReset && live !== null && (
            <Button
              variant="tertiary"
              size="sm"
              icon="refresh"
              label={t.reset}
              aria-label={t.resetLabel(card.name)}
              onClick={onReset}
            />
          )}
        </div>
      </div>
    </section>
  );
}

function History({ card, onClose }: { card: StoreCard; onClose: () => void }) {
  const changes = useQuery(brandingChangesQuery(card.organisationId));
  return (
    <SidePanel
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t.historyTitle(card.name)}
      closeLabel={t.close}
    >
      {changes.isError ? (
        <Feedback kind="alert" tone="error" title={describeError(changes.error).body} />
      ) : changes.isPending ? (
        <SkeletonTable label={t.loading} rows={4} />
      ) : changes.data.length === 0 ? (
        <State art="inbox" title={t.historyEmpty} body={t.historyEmptyBody} />
      ) : (
        <ol className="m-0 flex list-none flex-col p-0">
          {changes.data.map((e) => (
            <li
              key={e.id}
              className="flex flex-col gap-1 border-t border-subtle py-3 first:border-t-0"
            >
              <span className="flex justify-between gap-3">
                <b className="t-d-label">{versionText(e)}</b>
                <span className="t-d-caption text-muted">{watDayTime(e.occurredAt)}</span>
              </span>
              <span className="t-d-body">{changeText(e)}</span>
              <span className="t-d-caption text-secondary">
                {t.who(e.actorName, t.roles[e.actorRole] ?? e.actorRole)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </SidePanel>
  );
}

function ResetDialog({
  card,
  onClose,
  onDone,
}: {
  card: StoreCard;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const d = t.resetDialog;
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const reset = useResetBranding();
  const bad = reason.trim().length < RESET_REASON.min;
  const submit = () => {
    setTried(true);
    if (bad) return;
    reset.mutate(
      { organisationId: card.organisationId, reason: reason.trim() },
      {
        onSuccess: () => {
          onDone(d.done(card.name));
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
      title={d.title(card.name)}
      description={d.body(card.name)}
      className="w-[min(560px,calc(100vw-32px))]"
      actions={
        <>
          <Button variant="tertiary" label={d.cancel} onClick={onClose} />
          <Button
            variant="destructive"
            icon="refresh"
            label={d.confirm}
            loading={reset.isPending}
            onClick={submit}
          />
        </>
      }
    >
      <TextArea
        label={d.reason(card.name)}
        rows={2}
        maxLength={RESET_REASON.max}
        value={reason}
        {...(tried && bad ? { error: d.reasonError } : {})}
        onChange={(e) => {
          setReason(e.target.value);
        }}
      />
      {reset.isError && (
        <Feedback kind="alert" tone="error" title={describeError(reset.error).body} />
      )}
    </ConfirmDialog>
  );
}

function Branding() {
  const navigate = useNavigate();
  const staff = useStaff();
  const canReset = staff !== null && hasPermission(staff.role, 'admin.stores');
  const branding = useQuery(brandingQuery);
  const stores = useQuery(storesQuery({ q: '', status: null }));
  const changes = useQuery(brandingChangesQuery(null));
  const [history, setHistory] = useState<StoreCard | null>(null);
  const [resetting, setResetting] = useState<StoreCard | null>(null);
  const [flash, show] = useFlash();

  const failed = branding.error ?? stores.error;
  if (failed !== null)
    return (
      <ErrorScreen
        error={failed}
        onRetry={() => {
          void branding.refetch();
          void stores.refetch();
        }}
        onHome={() => void navigate({ to: '/' })}
      />
    );

  // Stores with a published look first (newest first, as the API lists them), then the rest.
  const cards: StoreCard[] | undefined =
    branding.data === undefined || stores.data === undefined
      ? undefined
      : [
          ...branding.data.map((live) => ({
            organisationId: live.organisationId ?? '',
            name:
              stores.data.find((s) => s.id === live.organisationId)?.name ??
              live.storeName ??
              live.tokens.displayName,
            live,
          })),
          ...stores.data
            .filter((s) => !branding.data.some((b) => b.organisationId === s.id))
            .map((s) => ({ organisationId: s.id, name: s.name, live: null })),
        ];

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="t-d-h1 m-0">{t.title}</h1>
        <span className="t-d-body text-secondary">{t.sub}</span>
      </div>
      {flash !== null && <Feedback kind="toast" tone="success" title={flash} />}
      {!canReset && <Feedback kind="alert" tone="info" title={t.readOnly} />}
      {cards === undefined ? (
        <SkeletonTable label={t.loading} rows={3} />
      ) : cards.length === 0 ? (
        <State art="basket" title={t.noStores} body={t.noStoresBody} />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {cards.map((card) => (
            <Card
              key={card.organisationId}
              card={card}
              canReset={canReset}
              onHistory={() => {
                setHistory(card);
              }}
              onReset={() => {
                setResetting(card);
              }}
            />
          ))}
        </div>
      )}
      <div className="flex flex-col gap-[10px]">
        <h2 className="t-d-h3 m-0">{t.changes}</h2>
        {changes.isError ? (
          <Feedback kind="alert" tone="error" title={describeError(changes.error).body} />
        ) : changes.isPending ? (
          <SkeletonTable label={t.loading} rows={4} />
        ) : (
          <Table
            caption={t.changesCaption}
            rows={changes.data}
            rowKey={(e) => e.id}
            minWidth={760}
            columns={columns(true)}
            footer={<span className="t-d-caption text-muted">{t.changesNote}</span>}
            empty={<State art="inbox" title={t.empty} body={t.emptyBody} />}
          />
        )}
      </div>
      {history !== null && (
        <History
          card={history}
          onClose={() => {
            setHistory(null);
          }}
        />
      )}
      {resetting !== null && (
        <ResetDialog
          card={resetting}
          onClose={() => {
            setResetting(null);
          }}
          onDone={(m) => {
            setResetting(null);
            show(m);
          }}
        />
      )}
    </main>
  );
}

export const Route = createFileRoute('/_app/branding')({ component: Branding });
