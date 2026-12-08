// Where a store view starts and ends (SA-03, SA-ViewAs). The super admin opens
// /view-as#token=…&expiresAt=…&reason=… in a new tab: the view is kept for this tab, the fragment is
// removed from the address bar and history, and Live view opens read-only. Without a view (it
// ended, or the link was opened again later) the page says so and offers the staff sign-in.
import { State } from '@skipa/ui';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { acceptViewAs, currentViewAs, forgetViewAs } from '../features/viewas/viewAs.ts';
import { en } from '../i18n/en.ts';

const t = en.viewAs;

function ViewAsEntry() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Read once: the fragment is the view being opened; without one, the view this tab holds.
  const [view] = useState(() => {
    const hash = window.location.hash;
    const v = hash.length > 1 ? acceptViewAs(hash) : currentViewAs();
    // The token never stays in the address bar or the tab's history.
    if (hash.length > 1) window.history.replaceState(null, '', window.location.pathname);
    return v;
  });
  const ended = view === null;

  useEffect(() => {
    if (ended) return;
    // Anything cached under the tab's own staff sign-in is not this view's.
    queryClient.clear();
    void navigate({ to: '/live', replace: true });
  }, [ended, navigate, queryClient]);

  if (!ended)
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <span role="status" className="t-d-body text-secondary">
          {t.opening}
        </span>
      </main>
    );
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <State
        art="off"
        title={t.endedTitle}
        body={t.endedBody}
        action={{
          label: t.signIn,
          variant: 'secondary',
          onClick: () => {
            forgetViewAs();
            void navigate({ to: '/sign-in' });
          },
        }}
      />
    </main>
  );
}

export const Route = createFileRoute('/view-as')({ component: ViewAsEntry });
