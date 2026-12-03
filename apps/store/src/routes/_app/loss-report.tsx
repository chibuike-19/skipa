// The weekly loss report (brief §6.3 `/loss-report`, SD-07) lives on Analytics' Exit and loss tab,
// for pilot stores; paid-plan stores land on the tab without it (CS-07).
import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/loss-report')({
  validateSearch: (s: Record<string, unknown>): { weekStart?: string } =>
    typeof s.weekStart === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.weekStart)
      ? { weekStart: s.weekStart }
      : {},
  beforeLoad: ({ search }) => {
    throw redirect({
      to: '/analytics/$report',
      params: { report: 'exit' },
      search,
      replace: true,
    });
  },
});
