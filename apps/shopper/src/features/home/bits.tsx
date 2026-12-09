// Small pieces shared by Skipa home's screens.
import { useState } from 'react';
import { Icon, cx } from '@skipa/ui';

import { en } from '../../i18n/en.ts';

/** Total stars on Skipa home and Profile (canvas Stars · badge-total). */
export function StarsBadge({ count, className }: { count: number; className?: string }) {
  return (
    <span
      className={cx(
        't-caption inline-flex h-[28px] items-center gap-1 rounded-pill bg-brand-accent-subtle px-3 font-semibold text-primary',
        className,
      )}
    >
      <Icon glyph="star" size={16} className="text-brand-accent" />
      {en.home.stars(count)}
    </span>
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .map((w) => w.charAt(0))
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

/**
 * A store's square logo (BrandTokens.logoSquareUrl, hashed R2 URL), or its initials on Skipa's
 * colour when it has none (BR-07) or the image doesn't load. Decorative: the store's name is
 * always written next to it.
 */
export function StoreMark({
  name,
  logoUrl,
  size = 40,
}: {
  name: string;
  logoUrl: string | null | undefined;
  size?: number;
}) {
  // The URL that failed, so a new URL (another store, a republished logo) is tried again.
  const [failed, setFailed] = useState<string | null>(null);
  if (logoUrl !== null && logoUrl !== undefined && logoUrl !== '' && failed !== logoUrl)
    return (
      <img
        src={logoUrl}
        onError={() => {
          setFailed(logoUrl);
        }}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        className="flex-none rounded-sm object-cover"
      />
    );
  return (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className="flex flex-none items-center justify-center rounded-sm bg-skipa-primary font-display text-[15px]/[1] font-extrabold text-skipa-on-primary"
    >
      {initials(name)}
    </span>
  );
}

export const CARD = 'rounded-lg border border-subtle bg-surface';
