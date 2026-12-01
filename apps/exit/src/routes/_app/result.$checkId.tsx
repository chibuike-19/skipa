// The result of a lookup (Exit-F02/F03, ExitResult, EX-02, EX-03, 6.2): clear, flagged, large
// basket, random check, mismatch, or invalid. Fixed colours, no animation. The check lives only in
// this phone's memory (no GET for a check in the contract), so a reload goes back to the scanner.
import { ExitResult } from '@skipa/ui';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';

import { describeCheck } from '../../features/check/describe.ts';
import { checkStore, useChecks } from '../../features/check/store.ts';
import { en } from '../../i18n/en.ts';

function Result() {
  const { checkId } = Route.useParams();
  const navigate = useNavigate();
  useChecks();
  const check = checkStore.get(checkId);
  if (check === undefined) return null;
  const view = describeCheck(check);
  return (
    <ExitResult
      kind={view.kind}
      tag={view.tag}
      title={view.title}
      detail={view.detail}
      facts={view.facts}
      {...(view.reference === undefined ? {} : { reference: view.reference })}
      listTitle={en.result.listTitle}
      listSummary={view.listSummary}
      items={view.items}
      action={{
        label: view.action.label,
        onClick: () => {
          if (view.action.next === 'scan') void navigate({ to: '/' });
          else if (view.action.next === 'weigh')
            void navigate({ to: '/check/$checkId/weigh', params: { checkId } });
          else void navigate({ to: '/check/$checkId/items', params: { checkId } });
        },
      }}
    />
  );
}

export const Route = createFileRoute('/_app/result/$checkId')({
  beforeLoad: ({ params }) => {
    if (checkStore.get(params.checkId) === undefined) throw redirect({ to: '/' });
  },
  component: Result,
});
