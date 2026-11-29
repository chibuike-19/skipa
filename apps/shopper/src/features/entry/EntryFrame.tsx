// Registration and sign-in wear the store's brand when they start in a store (SH-F02), and
// Skipa's when they start from Skipa home (D-13).
import { SkipaHeader } from '@skipa/ui';
import type { ReactNode } from 'react';

import { en } from '../../i18n/en.ts';
import { shoppingSession } from '../../lib/visits.ts';
import { StoreFrame } from '../home/StoreFrame.tsx';

export function EntryFrame({
  sessionId,
  onBack,
  children,
}: {
  sessionId: string | undefined;
  onBack?: () => void;
  children: ReactNode;
}) {
  const session = sessionId === undefined ? null : shoppingSession(sessionId);
  if (session !== null)
    return (
      <StoreFrame
        brand={session.branch.brand}
        branchName={session.branch.branchName}
        footer={false}
        {...(onBack === undefined ? {} : { onBack })}
      >
        {children}
      </StoreFrame>
    );
  return (
    <>
      <SkipaHeader {...(onBack === undefined ? {} : { onBack })} copy={{ back: en.header.back }} />
      {children}
    </>
  );
}
