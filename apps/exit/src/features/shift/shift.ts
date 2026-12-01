// This checker's shift (EX-06): GET /v1/exit/shift-summary. Refetched after every check.
import { unwrap, type Schema } from '@skipa/api-client';
import { queryOptions } from '@tanstack/react-query';

import { api } from '../../api.ts';

export type ShiftSummary = Schema<'ShiftSummary'>;

export const shiftQuery = queryOptions({
  queryKey: ['exit', 'shift'],
  queryFn: () => unwrap(api.GET('/v1/exit/shift-summary')),
  staleTime: 15_000,
});
