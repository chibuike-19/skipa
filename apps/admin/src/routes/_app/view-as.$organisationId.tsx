// View as store (SA-ViewAs, SA-03): a super admin opens a store's own dashboard read-only, for all
// branches (head office) or one, with a reason the store's audit log keeps. The store dashboard
// opens in a new tab and shows the read-only banner; the API refuses every write there (AUTH-008).
//
// The tab is opened before the token is asked for (browsers allow new tabs only straight from a
// click) and sent to the store dashboard once the token arrives; if the browser stopped it, the
// link is shown here instead.
import { ApiError } from '@skipa/api-client';
import { hasPermission } from '@skipa/domain/rbac';
import {
  Breadcrumbs,
  Button,
  Feedback,
  SelectField,
  SkeletonRows,
  State,
  TextField,
  type RenderLink,
} from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { describeError, ErrorScreen } from '../../errors.tsx';
import { storeQuery, type Organisation } from '../../features/stores/stores.ts';
import {
  branchesQuery,
  useStartViewAs,
  VIEW_AS_REASON,
  viewAsUrl,
} from '../../features/viewas/viewAs.ts';
import { en } from '../../i18n/en.ts';
import { watTime } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

const t = en.viewAs;
const ALL = 'all';

const link: RenderLink = ({ href, children, ...rest }) => (
  <Link to={href} {...rest}>
    {children}
  </Link>
);

function StartForm({ store }: { store: Organisation }) {
  const navigate = useNavigate();
  const branches = useQuery(branchesQuery(store.id));
  const start = useStartViewAs();
  const [branchId, setBranchId] = useState(ALL);
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const [opened, setOpened] = useState<{ url: string; expiresAt: string; tab: boolean } | null>(
    null,
  );
  const reasonBad = reason.trim().length < VIEW_AS_REASON.min;

  const submit = () => {
    setTried(true);
    if (reasonBad) return;
    // Opened now, while this is still the click; pointed at the store view once it is ready.
    const tab = window.open('', '_blank');
    const trimmed = reason.trim();
    start.mutate(
      { organisationId: store.id, branchId: branchId === ALL ? null : branchId, reason: trimmed },
      {
        onSuccess: (view) => {
          const url = viewAsUrl(view, trimmed);
          if (tab !== null) {
            tab.opener = null;
            tab.location.href = url;
          }
          setOpened({ url, expiresAt: view.expiresAt, tab: tab !== null });
        },
        onError: () => {
          tab?.close();
        },
      },
    );
  };

  return (
    <form
      noValidate
      className="flex max-w-[560px] flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <ul className="t-d-body m-0 flex list-disc flex-col gap-1 pl-5 text-secondary">
        {t.rules.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ul>
      {branches.isPending ? (
        <SkeletonRows rows={1} label={t.branchesLoading} />
      ) : (
        <SelectField
          label={t.branch}
          value={branchId}
          onChange={(e) => {
            setBranchId(e.target.value);
          }}
        >
          <option value={ALL}>{t.allBranches}</option>
          {(branches.data ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              {`${b.name} · ${b.area}`}
            </option>
          ))}
        </SelectField>
      )}
      <TextField
        label={t.reason}
        hint={t.reasonHint}
        maxLength={VIEW_AS_REASON.max}
        value={reason}
        {...(tried && reasonBad ? { error: t.reasonError } : {})}
        onChange={(e) => {
          setReason(e.target.value);
          setOpened(null);
        }}
      />
      {start.isError && (
        <Feedback kind="alert" tone="error" title={describeError(start.error).body} />
      )}
      {opened !== null &&
        (opened.tab ? (
          <Feedback kind="toast" tone="success" title={t.opened(watTime(opened.expiresAt))} />
        ) : (
          <Feedback
            kind="alert"
            tone="warning"
            title={t.blocked}
            body={
              <a href={opened.url} target="_blank" rel="noopener noreferrer" className="text-link">
                {t.openLink}
              </a>
            }
          />
        ))}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" icon="eye" label={t.submit} loading={start.isPending} />
        <Button
          variant="secondary"
          label={t.cancel}
          onClick={() => {
            void navigate({ to: '/stores/$organisationId', params: { organisationId: store.id } });
          }}
        />
      </div>
    </form>
  );
}

function ViewAs() {
  const { organisationId } = Route.useParams();
  const navigate = useNavigate();
  const staff = useStaff();
  const store = useQuery(storeQuery(organisationId));
  const allowed = staff !== null && hasPermission(staff.role, 'admin.view_as');

  if (store.isPending)
    return (
      <main className="px-6 py-5 xl:px-10 xl:py-7">
        <SkeletonRows rows={4} label={en.store.loading} />
      </main>
    );
  if (store.isError) {
    const missing = store.error instanceof ApiError && store.error.code === 'SYS-404';
    return (
      <main className="px-6 py-5 xl:px-10 xl:py-7">
        {missing ? (
          <State
            art="inbox"
            title={en.store.notFound}
            body={en.store.notFoundBody}
            action={{ label: en.store.back, onClick: () => void navigate({ to: '/stores' }) }}
          />
        ) : (
          <ErrorScreen
            error={store.error}
            onRetry={() => void store.refetch()}
            onHome={() => void navigate({ to: '/' })}
          />
        )}
      </main>
    );
  }
  const org = store.data;
  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <Breadcrumbs
        renderLink={link}
        items={[
          { label: en.store.crumb, href: '/stores' },
          { label: org.name, href: `/stores/${org.id}` },
          { label: t.crumb },
        ]}
      />
      <div className="flex flex-col gap-1">
        <h1 className="t-d-h1 m-0">{t.title(org.name)}</h1>
        <span className="t-d-body text-secondary">{t.sub}</span>
      </div>
      {allowed ? (
        <StartForm store={org} />
      ) : (
        <State
          art="off"
          title={t.notAllowed}
          body={t.notAllowedBody}
          action={{
            label: t.cancel,
            variant: 'secondary',
            onClick: () =>
              void navigate({ to: '/stores/$organisationId', params: { organisationId: org.id } }),
          }}
        />
      )}
    </main>
  );
}

export const Route = createFileRoute('/_app/view-as/$organisationId')({ component: ViewAs });
