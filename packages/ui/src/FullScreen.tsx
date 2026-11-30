// A full-screen dialog (canvas SH-F08 Help): a header with the title, a line of context and Close,
// then the content. Radix Dialog moves focus in, keeps it there, returns it on close and closes on
// Escape (NF-30). It portals into the nearest BrandScope, so it keeps the store's colours.
import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';

import { usePortalContainer } from './BrandScope.tsx';
import { Button } from './Button.tsx';
import { cx } from './cx.ts';
import { useReturnFocus } from './focus.ts';

export interface FullScreenProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Under the title: "Adunni Mart · on Cart" */
  subtitle?: string;
  closeLabel: string;
  children: ReactNode;
  className?: string;
}

export function FullScreen({
  open,
  onOpenChange,
  title,
  subtitle,
  closeLabel,
  children,
  className,
}: FullScreenProps) {
  const focus = useReturnFocus();
  const container = usePortalContainer();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal container={container}>
        <Dialog.Content
          {...focus}
          aria-describedby={undefined}
          className={cx(
            'sk fixed inset-0 z-50 mx-auto flex max-w-[480px] flex-col bg-page font-ui text-primary outline-none',
            className,
          )}
        >
          <header className="flex h-[64px] flex-none items-center justify-between border-b border-subtle bg-surface pr-2 pl-4">
            <span className="flex flex-col">
              <Dialog.Title className="t-h3 m-0">{title}</Dialog.Title>
              {subtitle !== undefined && <span className="t-caption text-muted">{subtitle}</span>}
            </span>
            <Dialog.Close asChild>
              <Button variant="tertiary" icon="close" iconOnly label={closeLabel} />
            </Dialog.Close>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
