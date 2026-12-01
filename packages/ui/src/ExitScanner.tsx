// ExitScanner (canvas EX-App · ready / checking, Exit-F02, Exit-TAB, EX-01): the camera view at the
// exit. A square guide for the receipt QR (240 px, 420 px on a tablet), "Type receipt number" and the
// torch, and "Checking receipt…" over the frame while the API answers. The app owns the camera and
// passes its <video>. `data-exit-frame` and `data-exit-type` are the first-shift tour's targets.
import type { ReactNode } from 'react';

import { Button } from './Button.tsx';
import { cx } from './cx.ts';
import { Icon } from './Icon.tsx';

export type ExitScannerState = 'starting' | 'ready' | 'checking' | 'denied' | 'none';

export interface ExitScannerCopy {
  label: string;
  title: string;
  hint: string;
  checking: string;
  typeNumber: string;
  torchOn: string;
  torchOff: string;
  deniedTitle: string;
  deniedBody: string;
  noCameraTitle: string;
  noCameraBody: string;
}

export interface ExitScannerProps {
  state: ExitScannerState;
  video?: ReactNode;
  /** Only when the camera has a torch. */
  torch?: { on: boolean; onToggle: () => void };
  onType: () => void;
  /** A message over the frame, e.g. "That isn't a Skipa receipt." */
  notice?: ReactNode;
  copy: ExitScannerCopy;
  className?: string;
}

const CORNER = 'absolute size-[48px] border-(--ochre-500) @min-[700px]:size-[72px]';
const CORNERS = [
  'top-0 left-0 border-t-[6px] border-l-[6px] rounded-tl-[18px]',
  'top-0 right-0 border-t-[6px] border-r-[6px] rounded-tr-[18px]',
  'bottom-0 left-0 border-b-[6px] border-l-[6px] rounded-bl-[18px]',
  'right-0 bottom-0 border-r-[6px] border-b-[6px] rounded-br-[18px]',
];

export function ExitScanner({
  state,
  video,
  torch,
  onType,
  notice,
  copy,
  className,
}: ExitScannerProps) {
  const noCamera = state === 'denied' || state === 'none';
  return (
    // data-brand="skipa": exit mode is never a store's brand, whatever wraps it (BR-06).
    <section
      data-brand="skipa"
      aria-label={copy.label}
      className={cx(
        'sk @container relative flex min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-hidden bg-inverse p-6 text-center font-ui text-(--white)',
        className,
      )}
    >
      {!noCamera && video !== undefined && (
        <div
          aria-hidden
          className="absolute inset-0 opacity-60 [&>video]:size-full [&>video]:object-cover"
        >
          {video}
        </div>
      )}

      {noCamera ? (
        <div className="relative flex flex-col items-center gap-4">
          <span className="flex size-[64px] items-center justify-center rounded-full bg-(--white)/12">
            <Icon glyph="camera" size={32} />
          </span>
          <h2 className="t-h2 m-0">{state === 'denied' ? copy.deniedTitle : copy.noCameraTitle}</h2>
          <p className="t-body m-0 max-w-[420px] text-(--sand-300)">
            {state === 'denied' ? copy.deniedBody : copy.noCameraBody}
          </p>
        </div>
      ) : (
        <div data-exit-frame className="relative size-[240px] @min-[700px]:size-[420px]">
          {CORNERS.map((c) => (
            <span key={c} aria-hidden className={cx(CORNER, c)} />
          ))}
          {/* Over the frame while the API answers (canvas EX-App checking). */}
          {state === 'checking' && (
            <div
              role="status"
              className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-[18px] bg-inverse/70"
            >
              <span
                aria-hidden
                className="sk-spin size-[48px] rounded-full border-[5px] border-(--white)/25 border-t-(--white)"
              />
              <b className="t-h3">{copy.checking}</b>
            </div>
          )}
        </div>
      )}

      {!noCamera && (
        <div className="relative flex flex-col items-center gap-1">
          <b className="t-h1 @min-[700px]:text-[32px]/[36px]">{copy.title}</b>
          <span className="t-body text-(--sand-300)">{copy.hint}</span>
        </div>
      )}

      {notice !== undefined && (
        <div
          role="alert"
          className="relative flex max-w-[420px] items-center gap-2 rounded-md bg-status-error px-4 py-3 text-left text-status-on-error"
        >
          <Icon glyph="alert" size={20} />
          <span className="t-body-strong">{notice}</span>
        </div>
      )}

      <div className="relative flex gap-[10px]">
        <span data-exit-type className="inline-flex rounded-pill">
          <Button
            variant="inverse"
            size="lg"
            icon="receipt"
            label={copy.typeNumber}
            onClick={onType}
          />
        </span>
        {torch !== undefined && (
          <Button
            variant="inverse"
            size="lg"
            icon="torch"
            iconOnly
            label={torch.on ? copy.torchOff : copy.torchOn}
            aria-pressed={torch.on}
            onClick={torch.onToggle}
          />
        )}
      </div>
    </section>
  );
}
