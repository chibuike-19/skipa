// The exit top bar (EX-App): "Exit · Lekki Phase 1", ink while online, red while checks are paused
// (Exit-F04), with the checker's name. Tapping the name opens the shift summary, where they hand over or end the shift
// (canvas: "tap it to hand over"). `data-exit-name` is the tour's step 4.
import { cx, Icon } from '@skipa/ui';
import { Link } from '@tanstack/react-router';

import { en } from '../../i18n/en.ts';
import type { ConnectionState } from '../connection/controller.ts';

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}]/gu, '').slice(0, 1))
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export function ExitBar({
  name,
  branch,
  state,
}: {
  name: string;
  /** The checker's branch; "Exit mode" until the session names it. */
  branch: string | null;
  state: ConnectionState;
}) {
  const online = state === 'online';
  return (
    <header
      className={cx(
        'flex h-[56px] flex-none items-center justify-between gap-3 pr-3 pl-4 text-(--white) md:pr-6',
        online ? 'bg-(--ink)' : 'bg-status-error',
      )}
    >
      <span className="flex min-w-0 items-center gap-[10px]">
        <Icon glyph="exit" size={22} />
        <span className="flex min-w-0 flex-col">
          <b className="t-label truncate whitespace-nowrap">
            {branch === null ? en.bar.title : en.bar.titleAt(branch)}
          </b>
          <span className="t-micro whitespace-nowrap opacity-80" aria-live="polite">
            {state === 'online'
              ? en.bar.online
              : state === 'reconnecting'
                ? en.bar.reconnecting
                : en.bar.paused}
          </span>
        </span>
      </span>
      <Link
        to="/shift"
        data-exit-name
        className="inline-flex h-[40px] items-center gap-2 rounded-pill bg-(--white)/14 pr-3 pl-[6px] text-[14px]/[20px] font-semibold text-(--white) no-underline outline-none focus-visible:shadow-focus"
      >
        <span
          aria-hidden
          className="flex size-[28px] items-center justify-center rounded-full bg-(--ochre-500) text-[12px]/[1] font-bold text-(--ink)"
        >
          {initials(name)}
        </span>
        {/* The name is said as shown (WCAG 2.5.3, label in name); the rest is for screen readers. */}
        <span className="sr-only">{en.bar.signedInAs} </span>
        <span>{name}</span>
        <span className="sr-only">{en.bar.nameMenu}</span>
        <Icon glyph="chevron-down" size={16} />
      </Link>
    </header>
  );
}
