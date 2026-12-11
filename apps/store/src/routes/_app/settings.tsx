// Settings (Store-B13, SD-Settings, CS-06): five tabs. Switch-off for each branch in view (SD-03,
// press and hold with a reason); flagging rules and random checks (6.2, EX-07); limits and payment
// channels (5.3, PY-08, PY-11); the person's own alert channels (NT-04); and entrance QR codes with
// printable signs (SD-08). Settings belong to one branch: head office viewing all branches picks
// one here. Only head office changes flagging and limits; managers read them.
// Each branch's card says when it was last switched off; flagging shows last week's random checks;
// each payment channel its success rate and share; and the QR tab draws the sign beside the list.
// A session that lists no branches says so: every tab but the alerts needs one.
// Staff alerts have no SMS (AD-05: dashboard, email and Telegram).
import { Feedback, SelectField, SkeletonTable, State, Tabs } from '@skipa/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import { NotificationsTab, QrTab, SwitchTab } from '../../features/settings/OtherTabs.tsx';
import { FlaggingTab, LimitsTab } from '../../features/settings/RulesTabs.tsx';
import { settingsQuery } from '../../features/settings/settings.ts';
import { useBranchScope } from '../../features/shell/branch.tsx';
import { useFlash } from '../../features/shell/flash.ts';
import { en } from '../../i18n/en.ts';
import { sessionQuery, useStaff } from '../../session.ts';

const s = en.settings;

type Tab = 'switch-off' | 'flagging' | 'limits' | 'notifications' | 'qr';
const TABS: readonly Tab[] = ['switch-off', 'flagging', 'limits', 'notifications', 'qr'];

function SettingsPage() {
  const staff = useStaff();
  const scope = useBranchScope();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { tab = 'switch-off' } = Route.useSearch();
  const [picked, setPicked] = useState<string | null>(null);
  const [done, setDone] = useFlash();

  // The branch these settings belong to: the one in the top bar, or one picked here.
  const branchId = scope.branchId ?? picked ?? scope.branches[0]?.id ?? '';
  const branchName = scope.branches.find((b) => b.id === branchId)?.name ?? '';
  const perBranch = tab === 'flagging' || tab === 'limits' || tab === 'qr';
  const settings = useQuery({
    ...settingsQuery(branchId),
    enabled: branchId !== '' && (tab === 'flagging' || tab === 'limits'),
  });

  if (staff === null) return null;
  const may = (p: string) => staff.permissions.includes(p);
  const where = scope.branchId === null ? en.live.allBranches(scope.branches.length) : scope.name;
  const switchBranches =
    scope.branchId === null
      ? scope.branches
      : scope.branches.filter((b) => b.id === scope.branchId);

  const rules = () => {
    if (settings.isError)
      return (
        <ErrorScreen
          error={settings.error}
          onRetry={() => void settings.refetch()}
          onHome={() => void settings.refetch()}
        />
      );
    if (settings.isPending) return <SkeletonTable label={s.loading} rows={5} />;
    // A fresh form per branch and per saved version.
    const formKey = `${branchId}-${JSON.stringify(settings.data)}`;
    const props = {
      settings: settings.data,
      branchId,
      branchName,
      onSaved: setDone,
    };
    return tab === 'flagging' ? (
      <FlaggingTab key={formKey} {...props} mayEdit={may('settings.flagging.update')} />
    ) : (
      <LimitsTab
        key={formKey}
        {...props}
        mayEdit={may('settings.limits.update') && may('settings.channels.update')}
      />
    );
  };

  const panel = () => {
    if (scope.branches.length === 0 && tab !== 'notifications')
      return (
        <State
          art="inbox"
          title={s.noBranches.title}
          body={s.noBranches.body}
          action={{
            label: s.noBranches.retry,
            onClick: () => void queryClient.refetchQueries({ queryKey: sessionQuery.queryKey }),
          }}
        />
      );
    switch (tab) {
      case 'switch-off':
        return (
          <SwitchTab
            branches={switchBranches}
            who={staff.name}
            maySwitch={may('branch.switch')}
            onDone={setDone}
          />
        );
      case 'flagging':
      case 'limits':
        return rules();
      case 'notifications':
        return <NotificationsTab onDone={setDone} />;
      case 'qr':
        return (
          <QrTab
            key={branchId}
            branchId={branchId}
            branchName={branchName}
            mayAdd={may('branch.details.update')}
            onDone={setDone}
          />
        );
    }
  };

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{s.title}</h1>
          <span className="t-d-body text-secondary">
            {s.sub(perBranch && scope.branchId === null ? branchName : where)}
          </span>
        </div>
        {perBranch && scope.branchId === null && scope.branches.length > 1 && (
          <SelectField
            className="w-[240px]"
            label={s.branch}
            value={branchId}
            onChange={(e) => {
              setPicked(e.target.value);
            }}
          >
            {scope.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </SelectField>
        )}
      </div>
      {done !== null && <Feedback kind="toast" tone="success" title={done} />}
      <Tabs
        label={s.tabsLabel}
        items={TABS.map((x) => ({ value: x, label: s.tabs[x] }))}
        value={tab}
        onValueChange={(next) => {
          void navigate({
            to: '/settings',
            search: next === 'switch-off' ? {} : { tab: next as Tab },
            replace: true,
          });
        }}
      >
        <div className="flex flex-col gap-4">{panel()}</div>
      </Tabs>
    </main>
  );
}

export const Route = createFileRoute('/_app/settings')({
  validateSearch: (search: Record<string, unknown>): { tab?: Tab } =>
    TABS.includes(search.tab as Tab) && search.tab !== 'switch-off'
      ? { tab: search.tab as Tab }
      : {},
  component: SettingsPage,
});
