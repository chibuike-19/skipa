// Sign in (Exit-F01, AD-04, RB-02): work email, then a 6-digit emailed code. Says when the server
// ended the shift session or the last checker handed over.
import { createFileRoute, redirect } from '@tanstack/react-router';

import { safeNext, SignInForm } from '../features/signin/SignInForm.tsx';
import { sessionQuery } from '../session.ts';

export { safeNext };

interface Search {
  next?: string;
  notice?: 'ended' | 'handedOver';
}

function SignIn() {
  const { next, notice } = Route.useSearch();
  return (
    <SignInForm
      {...(next === undefined ? {} : { next })}
      {...(notice === undefined ? {} : { notice })}
    />
  );
}

export const Route = createFileRoute('/sign-in')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(typeof search.next === 'string' ? { next: search.next } : {}),
    ...(search.notice === 'ended' || search.notice === 'handedOver'
      ? { notice: search.notice }
      : {}),
  }),
  beforeLoad: async ({ context, search }) => {
    const staff = await context.queryClient.query(sessionQuery);
    if (staff !== null) throw redirect({ to: safeNext(search.next) });
  },
  component: SignIn,
});
