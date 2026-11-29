// Add Skipa to your home screen (SH-F09 09.1): always Skipa's brand and name (D-15). The receipt
// screen (F3) calls offerInstall() when the visit is complete; useInstallOffer keeps it to once.
import { BrandScope, Icon, Sheet, Wordmark } from '@skipa/ui';
import { useCallback, useState } from 'react';

import { en } from '../../i18n/en.ts';
import {
  canOfferInstall,
  promptInstall,
  recordInstallOffered,
  useInstallPlatform,
} from '../../lib/install.ts';

export function useInstallOffer() {
  const [open, setOpen] = useState(false);
  const offerInstall = useCallback(() => {
    if (!canOfferInstall()) return false;
    recordInstallOffered();
    setOpen(true);
    return true;
  }, []);
  return { open, setOpen, offerInstall };
}

export function InstallPrompt({
  open,
  onOpenChange,
  storeName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The store the shopper just visited, one tap away from Skipa home. */
  storeName: string | null;
}) {
  const platform = useInstallPlatform();
  const close = (): void => {
    onOpenChange(false);
  };
  return (
    <BrandScope brand="skipa">
      <Sheet
        open={open && platform !== null}
        onOpenChange={onOpenChange}
        art={
          <span className="flex size-[64px] flex-none items-center justify-center rounded-[14px] bg-skipa-primary">
            <Wordmark height={19} fg="var(--paper)" />
          </span>
        }
        title={en.install.title}
        body={en.install.body(storeName)}
        primary={
          platform === 'android'
            ? {
                label: en.install.add,
                onClick: () => {
                  void promptInstall().finally(close);
                },
              }
            : { label: en.install.gotIt, onClick: close }
        }
        secondary={{ label: en.install.notNow, onClick: close }}
      >
        {platform === 'ios' && (
          <ol className="m-0 flex list-none flex-col gap-[10px] p-0">
            {en.install.iosSteps.map((s) => (
              <li key={s.strong} className="t-body flex items-center gap-3">
                <span className="flex size-[36px] flex-none items-center justify-center rounded-[10px] bg-sunken">
                  <Icon glyph={s.glyph} size={20} />
                </span>
                <span>
                  {s.before}
                  <b>{s.strong}</b>
                  {s.after}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Sheet>
    </BrandScope>
  );
}
