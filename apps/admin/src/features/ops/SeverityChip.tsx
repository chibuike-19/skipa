// Severity pill (SA-Errors): critical red, high amber, medium blue, low and store grey. The word is
// always shown, so colour is never the only signal.
import { cx } from '@skipa/ui';

import { en } from '../../i18n/en.ts';
import type { Severity } from './ops.ts';

const TONE: Record<Severity, string> = {
  critical: 'bg-status-error-bg text-status-error-text',
  high: 'bg-status-warning-bg text-status-warning-text',
  medium: 'bg-status-info-bg text-status-info-text',
  low: 'bg-sunken text-secondary',
  store: 'bg-sunken text-secondary',
};

export function SeverityChip({ severity }: { severity: Severity }) {
  return (
    <span
      className={cx(
        'inline-flex whitespace-nowrap rounded-pill px-2 font-ui text-[12px]/[18px] font-bold',
        TONE[severity],
      )}
    >
      {en.severity[severity]}
    </span>
  );
}
