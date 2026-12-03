// Analytics opens on Traffic (SD-Analytics).
import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/analytics/')({
  beforeLoad: () => {
    throw redirect({ to: '/analytics/$report', params: { report: 'traffic' }, replace: true });
  },
});
