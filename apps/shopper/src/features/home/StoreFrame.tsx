// The frame every store-branded screen shares: the store's colours (brief §9), its header, and
// "Powered by Skipa" at the foot (BR-08).
import { BrandScope, StoreHeader, Wordmark } from '@skipa/ui';
import type { ReactNode } from 'react';

import { en } from '../../i18n/en.ts';
import { brandColours, type BrandTokens } from '../../lib/brand.ts';
import { HelpHost, type HelpTarget } from '../help/HelpHost.tsx';

export function StoreFrame({
  brand,
  branchName,
  onBack,
  onSwitchStore,
  help,
  children,
  footer = true,
}: {
  brand: BrandTokens;
  branchName?: string;
  onBack?: () => void;
  onSwitchStore?: () => void;
  /** Need help in the header (SH-F08), with what it should know about this screen. */
  help?: HelpTarget;
  children: ReactNode;
  footer?: boolean;
}) {
  return (
    <BrandScope brand={brandColours(brand)} className="flex flex-1 flex-col bg-page">
      <HelpHost target={help}>
        {(openHelp) => (
          <>
            <StoreHeader
              storeName={brand.displayName}
              logoUrl={brand.logoWideUrl ?? null}
              {...(branchName === undefined ? {} : { branch: branchName })}
              {...(onBack === undefined ? {} : { onBack })}
              {...(onSwitchStore === undefined ? {} : { onSwitchStore })}
              {...(help === undefined
                ? {}
                : {
                    onHelp: () => {
                      openHelp();
                    },
                  })}
              copy={{
                back: en.header.back,
                switchStore: en.header.switchStore,
                help: en.header.help,
              }}
            />
            {children}
            {footer && (
              <footer className="t-caption flex items-center justify-center gap-[6px] py-3 text-muted">
                {en.storePage.poweredBy} <Wordmark height={14} />
              </footer>
            )}
          </>
        )}
      </HelpHost>
    </BrandScope>
  );
}

/** Store cover image, or the brand-pattern placeholder when the store has none. */
export function StoreCover({
  url,
  height = 104,
}: {
  url: string | null | undefined;
  height?: number;
}) {
  if (url !== null && url !== undefined && url !== '')
    return (
      <img
        src={url}
        alt=""
        style={{ height }}
        className="block w-full flex-none object-cover"
        decoding="async"
      />
    );
  return (
    <div
      aria-hidden
      style={{
        height,
        backgroundImage:
          'radial-gradient(circle at 20px 20px, var(--color-brand-primary) 3px, transparent 3.5px), radial-gradient(circle at 40px 40px, var(--color-brand-accent) 4px, transparent 4.5px)',
        backgroundSize: '40px 40px, 40px 40px',
      }}
      className="flex-none bg-brand-primary-subtle"
    />
  );
}
