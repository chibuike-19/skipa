// Sign in (SD-Signin): see features/signin/SignInForm.tsx.
import { createFileRoute, redirect } from '@tanstack/react-router';

import { safeNext, SignInForm } from '../features/signin/SignInForm.tsx';
import { sessionQuery } from '../session.ts';

export { safeNext };

function SignIn() {
  const { next } = Route.useSearch();
  return <SignInForm {...(next === undefined ? {} : { next })} />;
}

export const Route = createFileRoute('/sign-in')({
  validateSearch: (search: Record<string, unknown>): { next?: string } =>
    typeof search.next === 'string' ? { next: search.next } : {},
  beforeLoad: async ({ context, search }) => {
    const staff = await context.queryClient.query(sessionQuery);
    if (staff !== null) throw redirect({ to: safeNext(search.next) });
  },
  component: SignIn,
});
