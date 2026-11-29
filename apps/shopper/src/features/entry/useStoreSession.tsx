import { useParams } from '@tanstack/react-router';

import { shoppingSession, type ShoppingSession } from '../../lib/visits.ts';

/** The check-in this /s/$sessionId screen belongs to, from the phone; null if it isn't here. */
export function useStoreSession(): ShoppingSession | null {
  const { sessionId } = useParams({ strict: false });
  return sessionId === undefined ? null : shoppingSession(sessionId);
}
