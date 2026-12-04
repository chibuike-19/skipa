// /analytics opens the first report (the sidebar links here).
import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/analytics/')({
  beforeLoad: () => {
    throw redirect({ to: '/analytics/$report', params: { report: 'growth' }, replace: true });
  },
});
