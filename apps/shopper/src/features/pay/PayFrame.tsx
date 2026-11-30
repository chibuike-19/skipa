// The frame of the pay, confirming and receipt screens: a plain header with the store's logo and
// name (Q05), and Skipa's fixed colours below it in every store (BR-06). Only the logo is the
// store's; buttons, status colours and the exit QR never take its brand.
import { StoreHeader } from '@skipa/ui';
import type { ReactNode } from 'react';

import { en } from '../../i18n/en.ts';
import type { BrandTokens } from '../../lib/brand.ts';

export function PayFrame({
  brand,
  branchName,
  onBack,
  children,
}: {
  brand: BrandTokens | null;
  branchName?: string;
  onBack?: () => void;
  children: ReactNode;
}) {
  return (
    <div data-brand="skipa" className="flex flex-1 flex-col bg-surface">
      <StoreHeader
        variant="pay"
        storeName={brand?.displayName ?? en.app.name}
        logoUrl={brand?.logoWideUrl ?? null}
        {...(branchName === undefined ? {} : { branch: branchName })}
        {...(onBack === undefined ? {} : { onBack })}
        copy={{ back: en.header.back }}
      />
      {children}
    </div>
  );
}
