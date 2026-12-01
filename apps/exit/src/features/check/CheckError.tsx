// A failed completion or weigh, said in place with the reference (ER-07, ER-08). Network failures
// are the connection controller's to show (checks pause).
import { ApiError } from '@skipa/api-client';
import { Feedback } from '@skipa/ui';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';

export function CheckError({ error }: { error: unknown }) {
  if (error === null || (error instanceof ApiError && error.kind === 'network')) return null;
  const view = describeError(error);
  return (
    <Feedback
      kind="alert"
      tone="error"
      title={view.body}
      {...(view.reference === null ? {} : { body: `${en.common.reference} ${view.reference}` })}
    />
  );
}
