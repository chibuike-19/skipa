// A staff invite opened on the dashboard (Store-B01, RB-03, NF-28): GET /v1/auth/invites/{token}
// shows who it is for, then sign-in with that email and the invite token. Expired, used or
// cancelled invites say so (AUTH-007); an exit checker's invite points to the store phone.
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
  // A used or expired invite says so first, whoever it was for.
  const forExit = info.status === 'pending' && info.role === 'exit_checker';
  if (info.status !== 'pending' || forExit)
    return (
      <main className="mx-auto flex w-full max-w-[520px] flex-1 flex-col justify-center p-6">
        <State
          art="error"
          title={forExit ? en.invite.exitTitle : renderUserMessage('AUTH-007')}
          body={forExit ? en.invite.exitBody : en.invite.askNew}
          action={{ label: en.invite.signInInstead, onClick: toSignIn }}
        />
      </main>
    );
  const role = en.roles[info.role].toLowerCase();
  return (
    <SignInForm
      invite={{
        token,
        email: info.email,
        welcome:
          info.organisationName === null
            ? en.invite.welcomeNoOrg(role)
            : en.invite.welcome(info.organisationName, role),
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
