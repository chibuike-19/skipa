// Exit QR (canvas C-Pay · QR, NF-10, BR-06): the signed exit token as a QR code, drawn as SVG from
// the module matrix so it is crisp at any size. Never branded: dark ink on white with the standard
// quiet zone, the highest contrast scanners read best in bright store light. Error correction H
// leaves room for the Skipa mark in the middle.
// Apps compile this file from source, so they need the declaration pulled in from here.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./qrcode.d.ts" />
import { create } from 'qrcode';
import { useMemo } from 'react';

import { Mark } from './Brand.tsx';
import { cx } from './cx.ts';

export interface ExitQrProps {
  /** Receipt.exit.qrPayload */
  value: string;
  /** Accessible name, e.g. "Exit code for receipt LK-04822". */
  label: string;
  size?: number;
  /** Expired or used: faded, with nothing to scan by mistake. */
  invalid?: boolean;
  className?: string;
}

const QUIET = 4;

export function ExitQr({ value, label, size = 208, invalid = false, className }: ExitQrProps) {
  const path = useMemo(() => {
    const { modules } = create(value, { errorCorrectionLevel: 'H' });
    let d = '';
    for (let r = 0; r < modules.size; r++)
      for (let c = 0; c < modules.size; c++)
        if (modules.get(r, c)) d += `M${String(c + QUIET)} ${String(r + QUIET)}h1v1h-1z`;
    return { d, n: modules.size + QUIET * 2 };
  }, [value]);
  return (
    <div
      role="img"
      aria-label={label}
      style={{ width: size, height: size }}
      className={cx('relative', invalid && 'opacity-25 grayscale', className)}
    >
      <svg
        viewBox={`0 0 ${String(path.n)} ${String(path.n)}`}
        width={size}
        height={size}
        shapeRendering="crispEdges"
        aria-hidden
        className="block"
      >
        <rect width={path.n} height={path.n} className="fill-(--white)" />
        <path d={path.d} className="fill-(--ink)" />
      </svg>
      {!invalid && (
        <span
          aria-hidden
          className="absolute top-1/2 left-1/2 -translate-1/2 rounded-[10px] bg-(--white) p-[6px] leading-none"
        >
          <Mark size={Math.round(size / 6)} label="" />
        </span>
      )}
    </div>
  );
}
