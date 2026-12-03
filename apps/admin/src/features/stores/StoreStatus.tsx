// A store's status as a chip. "Paused" and "Ended" are a store's own words (the chip's "paused" says
// "Switched off", which is a branch's).
import { StatusChip } from '@skipa/ui';

import { en } from '../../i18n/en.ts';
import type { OrgStatus } from './stores.ts';

export function StoreStatus({ status, size = 'sm' }: { status: OrgStatus; size?: 'sm' | 'md' }) {
  const label = en.stores.status[status];
  switch (status) {
    case 'live':
      return <StatusChip status="live" size={size} />;
    case 'pilot':
      return <StatusChip status="pilot" size={size} label={label} />;
    case 'onboarding':
      return <StatusChip status="onboarding" size={size} />;
    case 'paused':
      return <StatusChip status="paused" size={size} label={label} />;
    case 'ended':
      return <StatusChip status="draft" size={size} label={label} />;
  }
}
