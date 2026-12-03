// Sign in (SA-Signin): see features/signin/SignInForm.tsx.
import { createFileRoute, redirect } from '@tanstack/react-router';

import { safeNext, SignInForm } from '../features/signin/SignInForm.tsx';
import { sessionQuery, signInStateQuery, useSignInState } from '../session.ts';

export { safeNext };

function SignIn() {
  const { next } = Route.useSearch();
  const { secondStep, ended } = useSignInState();
  return (
    <SignInForm {...(next === undefined ? {} : { next })} ended={ended} secondStep={secondStep} />
  );
}

export const Route = createFileRoute('/sign-in')({
  validateSearch: (search: Record<string, unknown>): { next?: string } =>
    typeof search.next === 'string' ? { next: search.next } : {},
  beforeLoad: async ({ context, search }) => {
    const staff = await context.queryClient.query(sessionQuery);
    // Signed in, unless the second step is still to come (AUTH-009 from any call).
    const { secondStep } = context.queryClient.getQueryData(signInStateQuery.queryKey) ?? {
      secondStep: false,
    };
    if (staff !== null && !secondStep) throw redirect({ to: safeNext(search.next) });
  },
  component: SignIn,
});
