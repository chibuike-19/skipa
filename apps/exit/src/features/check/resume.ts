// A reload during a flagged check (AD §6.5): the check lives in this phone's memory, so after a
// reload the routes ask the API for it (GET /v1/exit/checks/{checkId}, open checks only) and carry
// on from the lookup's answer. Ticks and a typed weight are not kept by the API, so the checker
// ticks again. A check the API no longer has open (completed, abandoned, another branch) or a
// failed request goes back to the scanner, where scanning the receipt again resumes it.
import { unwrap } from '@skipa/api-client';
import { redirect } from '@tanstack/react-router';

import { api } from '../../api.ts';
import { checkStore, type CheckState } from './store.ts';

export async function loadCheck(checkId: string): Promise<CheckState> {
  const known = checkStore.get(checkId);
  if (known !== undefined) return known;
  try {
    const decision = await unwrap(
      api.GET('/v1/exit/checks/{checkId}', { params: { path: { checkId } } }),
    );
    return checkStore.add(decision);
  } catch {
    throw redirect({ to: '/' });
  }
}

/** The checklist, weigh and mismatch screens: only while the check is still open. */
export async function loadOpenCheck(checkId: string): Promise<CheckState> {
  const check = await loadCheck(checkId);
  if (check.outcome !== null) throw redirect({ to: '/' });
  return check;
}
