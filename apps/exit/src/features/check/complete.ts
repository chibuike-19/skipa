// POST /v1/exit/checks/{checkId}/complete (EX-06, 6.5): match or mismatch, with the lines ticked.
// The Idempotency-Key is made when the checker first taps and reused if the request is lost on the
// way (a retry records once); after an answer from the API the next tap is a new action.
import { ApiError, idempotencyHeader, unwrap, type Schema } from '@skipa/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';

import { api } from '../../api.ts';
import { shiftQuery } from '../shift/shift.ts';
import { checkStore } from './store.ts';

export type MismatchReason = NonNullable<Schema<'ExitComplete'>['mismatchReasons']>[number];

export interface Completion {
  result: 'match' | 'mismatch';
  mismatchReasons?: MismatchReason[];
  notes?: string;
}

export function useComplete(checkId: string) {
  const queryClient = useQueryClient();
  const key = useRef<string | null>(null);
  return useMutation({
    mutationFn: (completion: Completion) => {
      key.current ??= crypto.randomUUID();
      const notes = completion.notes?.trim() ?? '';
      return unwrap(
        api.POST('/v1/exit/checks/{checkId}/complete', {
          params: { path: { checkId }, header: idempotencyHeader(key.current) },
          body: {
            result: completion.result,
            tickedOrderItemIds: [...(checkStore.get(checkId)?.ticked ?? [])],
            ...(completion.mismatchReasons === undefined
              ? {}
              : { mismatchReasons: completion.mismatchReasons }),
            ...(notes === '' ? {} : { notes }),
          },
        }),
      );
    },
    onSuccess: (_check, completion) => {
      checkStore.finish(checkId, completion.result);
      void queryClient.invalidateQueries({ queryKey: shiftQuery.queryKey });
    },
    onError: (error) => {
      // The API answered: what the checker sends next is a new request (same key, new body = 409).
      if (!(error instanceof ApiError && error.kind === 'network')) key.current = null;
    },
  });
}
