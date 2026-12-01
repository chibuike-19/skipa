// POST /v1/exit/lookups (EX-01–03): the API validates the receipt, applies the flagging plan and,
// for a receipt that isn't flagged, records the clear check in the same step. Each scan is a new
// action with its own Idempotency-Key; a double tap on "Check receipt" joins the request in flight.
import { idempotencyHeader, unwrap } from '@skipa/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useRef } from 'react';

import { api } from '../../api.ts';
import { checkStore, type Decision } from '../check/store.ts';
import { shiftQuery } from '../shift/shift.ts';

export type Lookup = { qrPayload: string } | { receiptNumber: string };

export function useLookup() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const inFlight = useRef<Promise<Decision> | null>(null);
  return useMutation({
    mutationFn: (lookup: Lookup): Promise<Decision> => {
      inFlight.current ??= unwrap(
        api.POST('/v1/exit/lookups', {
          params: { header: idempotencyHeader(crypto.randomUUID()) },
          body: lookup,
        }),
      ).finally(() => {
        inFlight.current = null;
      });
      return inFlight.current;
    },
    onSuccess: async (decision) => {
      checkStore.add(decision);
      void queryClient.invalidateQueries({ queryKey: shiftQuery.queryKey });
      await navigate({ to: '/result/$checkId', params: { checkId: decision.checkId } });
    },
  });
}
