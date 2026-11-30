// The frame of the pay, confirming and receipt screens: a plain header with the store's logo and
// name (Q05), and Skipa's fixed colours below it in every store (BR-06). Only the logo is the
// store's; buttons, status colours and the exit QR never take its brand.
import { StoreHeader } from '@skipa/ui';
import type { ReactNode } from 'react';

import { en } from '../../i18n/en.ts';
import type { BrandTokens } from '../../lib/brand.ts';
import { HelpHost, type HelpTarget } from '../help/HelpHost.tsx';

export function PayFrame({
  brand,
  branchName,
  onBack,
  help,
  children,
}: {
  brand: BrandTokens | null;
  branchName?: string;
  onBack?: () => void;
  /** Need help in the header (SH-F08). */
  help?: HelpTarget;
  /** Content, or a function given `openHelp` for in-screen "Need help?" buttons. */
  children: ReactNode | ((openHelp: (mode?: 'chat' | 'form') => void) => ReactNode);
}) {
  return (
    <div data-brand="skipa" className="flex flex-1 flex-col bg-surface">
      <HelpHost target={help}>
        {(openHelp) => (
          <>
            <StoreHeader
              variant="pay"
              storeName={brand?.displayName ?? en.app.name}
              logoUrl={brand?.logoWideUrl ?? null}
              {...(branchName === undefined ? {} : { branch: branchName })}
              {...(onBack === undefined ? {} : { onBack })}
              {...(help === undefined
                ? {}
                : {
                    onHelp: () => {
                      openHelp();
                    },
                  })}
              copy={{ back: en.header.back, help: en.header.help }}
            />
            {typeof children === 'function' ? children(openHelp) : children}
          </>
        )}
      </HelpHost>
    </div>
  );
}
