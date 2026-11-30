// Scanner (canvas C-Shopper · Scanner, SH-F03 03.1): the camera view with the guide frame, the
// hint, torch and "Type the barcode", the offline notice and the "Added" toast. The app owns the
// camera stream and passes its <video>; this draws everything around it. The guide frame carries
// `data-scanner-frame` so the first-visit tour can point at it (SH-F11 store-1).
import type { ReactNode } from 'react';

import { Button } from './Button.tsx';
import { cx } from './cx.ts';
import { Icon } from './Icon.tsx';

export type ScannerState = 'starting' | 'ready' | 'reading' | 'added' | 'denied' | 'none';

export interface ScannerCopy {
  label: string;
  offline: string;
  torchOn: string;
  torchOff: string;
  typeBarcode: string;
  deniedTitle: string;
  deniedBody: string;
  noCameraTitle: string;
  noCameraBody: string;
  typeInstead: string;
}

export interface ScannerProps {
  state: ScannerState;
  /** The live camera view: a muted, inline <video>. */
  video?: ReactNode;
  /** Under the frame, e.g. "Point at a barcode. Hold still." */
  hint?: string;
  offline?: boolean;
  /** Only when the camera has a torch. */
  torch?: { on: boolean; onToggle: () => void };
  onType: () => void;
  /** The "Added" toast (ScanToast), shown above the controls. */
  toast?: ReactNode;
  copy: ScannerCopy;
  className?: string;
}

const CORNERS = [
  'top-[-2px] left-[-2px] border-t-[5px] border-l-[5px] rounded-tl-[16px]',
  'top-[-2px] right-[-2px] border-t-[5px] border-r-[5px] rounded-tr-[16px]',
  'bottom-[-2px] left-[-2px] border-b-[5px] border-l-[5px] rounded-bl-[16px]',
  'right-[-2px] bottom-[-2px] border-r-[5px] border-b-[5px] rounded-br-[16px]',
];

const roundButton =
  'flex h-[48px] items-center justify-center border-0 bg-(--white)/16 text-(--white) outline-none focus-visible:shadow-focus cursor-pointer';

export function Scanner({
  state,
  video,
  hint,
  offline = false,
  torch,
  onType,
  toast,
  copy,
  className,
}: ScannerProps) {
  const noCamera = state === 'denied' || state === 'none';
  const added = state === 'added';
  return (
    <section
      aria-label={copy.label}
      className={cx(
        'sk relative flex-1 overflow-hidden bg-inverse font-ui text-(--white)',
        className,
      )}
    >
      {!noCamera && video !== undefined && (
        <div aria-hidden className="absolute inset-0 [&>video]:size-full [&>video]:object-cover">
          {video}
        </div>
      )}

      {offline && (
        <div
          role="status"
          className="absolute inset-x-3 top-3 z-10 flex items-center gap-2 rounded-md bg-status-info px-3 py-2 text-status-on-info"
        >
          <Icon glyph="offline" size={20} />
          <span className="t-caption font-semibold">{copy.offline}</span>
        </div>
      )}

      {noCamera ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
          <span className="flex size-[64px] items-center justify-center rounded-full bg-(--white)/12">
            <Icon glyph="camera" size={32} />
          </span>
          <h2 className="t-h3 m-0">{state === 'denied' ? copy.deniedTitle : copy.noCameraTitle}</h2>
          <p className="t-body m-0 text-(--sand-200)">
            {state === 'denied' ? copy.deniedBody : copy.noCameraBody}
          </p>
          <Button variant="inverse" label={copy.typeInstead} onClick={onType} />
        </div>
      ) : (
        <>
          <div
            aria-hidden
            data-scanner-frame
            className="absolute top-[46%] left-1/2 h-[160px] w-[calc(100%-64px)] max-w-[280px] -translate-1/2 rounded-lg shadow-[0_0_0_999px_var(--color-bg-scrim)]"
          >
            {CORNERS.map((c) => (
              <span
                key={c}
                className={cx(
                  'absolute size-[36px]',
                  added ? 'border-status-success' : 'border-(--white)',
                  c,
                )}
              />
            ))}
            {state === 'reading' && (
              <span className="absolute inset-x-4 top-1/2 h-[3px] rounded-[2px] bg-brand-accent shadow-[0_0_12px_var(--color-brand-accent)]" />
            )}
            {added && (
              <span className="absolute top-1/2 left-1/2 flex size-[64px] -translate-1/2 items-center justify-center rounded-full bg-status-success text-status-on-success">
                <Icon glyph="check" size={40} />
              </span>
            )}
          </div>
          {hint !== undefined && !added && (
            <p
              aria-live="polite"
              className="t-body-strong absolute inset-x-6 top-[calc(46%+100px)] m-0 text-center"
            >
              {hint}
            </p>
          )}
          <div className="absolute inset-x-4 bottom-4 flex items-center justify-between">
            {torch === undefined ? (
              <span />
            ) : (
              <button
                type="button"
                aria-label={torch.on ? copy.torchOff : copy.torchOn}
                aria-pressed={torch.on}
                onClick={torch.onToggle}
                className={cx(roundButton, 'w-[48px] rounded-full', torch.on && 'bg-(--white)/40')}
              >
                <Icon glyph="torch" size={24} />
              </button>
            )}
            <button
              type="button"
              onClick={onType}
              className={cx(roundButton, 'rounded-pill px-4 text-[15px]/[22px] font-semibold')}
            >
              {copy.typeBarcode}
            </button>
          </div>
        </>
      )}
      {toast !== undefined && <div className="absolute inset-x-3 bottom-[76px] z-10">{toast}</div>}
    </section>
  );
}

export interface ScanToastProps {
  title: string;
  detail: string;
  undoLabel: string;
  onUndo: () => void;
}

/** "Added: Evaporated milk 160 g · ₦650 · 4 items · ₦12,100" with Undo (SH-F03 03.1 added). */
export function ScanToast({ title, detail, undoLabel, onUndo }: ScanToastProps) {
  return (
    <div
      role="status"
      className="sk flex items-center gap-3 rounded-md bg-surface py-3 pr-2 pl-4 font-ui text-primary shadow-2"
    >
      <span className="flex-none text-status-success">
        <Icon glyph="check-circle" size={24} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-body-strong">{title}</span>
        <span className="t-caption text-muted">{detail}</span>
      </span>
      <Button variant="tertiary" label={undoLabel} onClick={onUndo} />
    </div>
  );
}
