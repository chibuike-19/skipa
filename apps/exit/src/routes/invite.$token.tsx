// A staff invite opened on the exit phone (RB-03, NF-28): GET /v1/auth/invites/{token} shows who it
// is for, then sign-in with that email and the invite token. Expired, used or cancelled invites
// say so (AUTH-007); an invite for another role points to the store dashboard.
import { unwrap } from '@skipa/api-client';
import { renderUserMessage } from '@skipa/contracts/errors';
import { Spinner, State } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';

import { api } from '../api.ts';
import { ErrorScreen } from '../errors.tsx';
import { SignInForm } from '../features/signin/SignInForm.tsx';
import { en } from '../i18n/en.ts';
import { sessionQuery } from '../session.ts';

function Invite() {
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const invite = useQuery({
    queryKey: ['invite', token],
    queryFn: () => unwrap(api.GET('/v1/auth/invites/{token}', { params: { path: { token } } })),
    retry: false,
  });
  const toSignIn = () => {
    void navigate({ to: '/sign-in' });
  };

  if (invite.isPending)
    return (
      <main className="flex flex-1 items-center justify-center p-6">
        <Spinner label={en.invite.loading} />
      </main>
    );
  if (invite.isError)
    return (
      <main className="flex flex-1 flex-col justify-center p-6">
        <ErrorScreen error={invite.error} onRetry={() => void invite.refetch()} onHome={toSignIn} />
      </main>
    );
  const info = invite.data;
  if (info.status !== 'pending' || info.role !== 'exit_checker')
    return (
      <main className="flex flex-1 flex-col justify-center p-6">
        <State
          art="error"
          title={info.status !== 'pending' ? renderUserMessage('AUTH-007') : en.invite.notExitTitle}
          body={info.status !== 'pending' ? en.invite.askNew : en.invite.notExit}
          action={{ label: en.invite.signInInstead, onClick: toSignIn }}
        />
      </main>
    );
  return (
    <SignInForm
      invite={{
        token,
        email: info.email,
        welcome:
          info.organisationName === null
            ? en.invite.welcomeNoOrg
            : en.invite.welcome(info.organisationName),
      }}
    />
  );
}

export const Route = createFileRoute('/invite/$token')({
  beforeLoad: async ({ context }) => {
    const staff = await context.queryClient.query(sessionQuery);
    if (staff !== null) throw redirect({ to: '/' });
  },
  component: Invite,
});
