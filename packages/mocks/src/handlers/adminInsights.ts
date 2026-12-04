// Super admin · Analytics and Loss and exit checks (Admin-A08: 13.4, 11.1), as apps/api
// reports/routes.ts answers getPlatformReport: support agents read too.
import { PLATFORM_REPORTS, type PlatformReport } from '@skipa/domain/reports';

import { isFailure } from '../analytics.ts';
import { apiError, json, mock, type MockDefinition } from '../http.ts';
import { platformReport, type PlatformFailure } from '../platform.ts';
import { getScenario } from '../scenarios.ts';
import { adminGate } from './admin.ts';

const ADMIN = {
  headers: { 'X-Skipa-Client': 'admin/0.0.0' },
  signIn: { surface: 'admin' as const },
};

export const adminInsightsMocks: MockDefinition[] = [
  mock(
    'getPlatformReport',
    ({ request, params, url }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const report = params.report as PlatformReport;
      if (!(PLATFORM_REPORTS as readonly string[]).includes(report)) return apiError('SYS-404');
      const from = url.searchParams.get('from') ?? undefined;
      const to = url.searchParams.get('to') ?? undefined;
      const result = platformReport(
        report,
        { ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) },
        { empty: getScenario() === 'empty-states' },
      );
      if (isFailure<PlatformFailure>(result))
        return apiError('SYS-400', result.message, {}, { field: result.field });
      return json(result as never);
    },
    [
      { ...ADMIN, params: { report: 'growth' } },
      { ...ADMIN, params: { report: 'store_comparison' }, query: { from: '2026-11-01' } },
      { ...ADMIN, params: { report: 'loss' }, query: { from: '2026-09-01', to: '2026-11-30' } },
      { ...ADMIN, params: { report: 'revenue' }, query: { from: '2026-01-01' } },
      { ...ADMIN, params: { report: 'product_health' }, query: { to: 'yesterday' } },
      { ...ADMIN, params: { report: 'sales' } },
    ],
  ),
];
