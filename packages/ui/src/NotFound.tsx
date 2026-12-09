// NotFound: the page for a link that leads nowhere, in every app. An empty shop shelf with a "404"
// price tag and a tomato rolling off, then one way back home. Not on the canvas (added with the
// lead, 9 Dec 2026); built from State's parts. The drawing's colours are token variables and it
// never moves, so it is the same with reduced motion and in exit mode.
import { Button } from './Button.tsx';
import { cx } from './cx.ts';
import type { Glyph } from './Icon.tsx';

function Shelf() {
  return (
    <svg width="200" height="150" viewBox="0 0 160 120" aria-hidden>
      <ellipse cx="80" cy="113" rx="66" ry="5" className="fill-(--sand-200)" />
      {/* The shelf unit */}
      <rect x="14" y="8" width="6" height="104" rx="3" className="fill-(--clay-400)" />
      <rect x="140" y="8" width="6" height="104" rx="3" className="fill-(--clay-400)" />
      <rect x="14" y="40" width="132" height="6" rx="3" className="fill-(--clay-500)" />
      <rect x="14" y="84" width="132" height="6" rx="3" className="fill-(--clay-500)" />
      {/* Where the page should be: an empty space on the top shelf */}
      <rect
        x="62"
        y="13"
        width="36"
        height="25"
        rx="4"
        fill="none"
        className="stroke-(--clay-400)"
        strokeWidth="2"
        strokeDasharray="4 4"
      />
      <path d="M32 38V26h14v12M108 38V22h16v16" className="fill-(--sand-300)" />
      {/* The price tag reads 404 */}
      <rect
        x="60"
        y="47"
        width="40"
        height="24"
        rx="3"
        className="fill-(--white) stroke-(--sand-300)"
        strokeWidth="1.5"
      />
      <path
        d="M66 51v10M68.5 51v10M72 51v10M74 51v10M77.5 51v10M81 51v10M83 51v10M86.5 51v10M89 51v10M92.5 51v10M94 51v10"
        className="stroke-(--ink)"
        strokeWidth="1.4"
      />
      <text
        x="80"
        y="68.5"
        textAnchor="middle"
        className="fill-(--ink) font-ui"
        fontSize="7"
        fontWeight="700"
        letterSpacing="1.5"
      >
        404
      </text>
      {/* A tomato rolling off the bottom shelf */}
      <path
        d="M90 68h10M94 75h8M98 82h5"
        className="stroke-(--clay-400)"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <circle cx="120" cy="72" r="12" className="fill-(--red-700)" />
      <path
        d="M120 61l2.5 3.5 4-1-2 3.5 3 2.5-4.5-.5-3 3-3-3-4.5.5 3-2.5-2-3.5 4 1z"
        className="fill-(--green-700)"
      />
      <ellipse cx="115" cy="69" rx="3" ry="4" className="fill-(--white)" opacity="0.35" />
      {/* An empty basket waiting on the floor */}
      <path
        d="M32 96c0-12 24-12 24 0"
        fill="none"
        className="stroke-(--ochre-500)"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <rect x="26" y="95" width="36" height="16" rx="6" className="fill-skipa-primary" />
      <path
        d="M34 103h20"
        className="stroke-(--white)"
        strokeWidth="3"
        strokeLinecap="round"
        opacity="0.5"
      />
    </svg>
  );
}

export interface NotFoundProps {
  title: string;
  body: string;
  /** The way back: each app's home (Skipa home, the dashboard, scanning). */
  action: { label: string; onClick: () => void; icon?: Glyph };
  className?: string;
}

export function NotFound({ title, body, action, className }: NotFoundProps) {
  return (
    <main
      className={cx(
        'sk flex flex-1 flex-col items-center justify-center gap-3 px-5 py-10 text-center font-ui text-primary',
        className,
      )}
    >
      <Shelf />
      <h1 className="t-h2 m-0">{title}</h1>
      <p className="t-body m-0 max-w-[360px] text-secondary">{body}</p>
      <div className="pt-2">
        <Button
          size="lg"
          icon={action.icon ?? 'home'}
          label={action.label}
          onClick={action.onClick}
        />
      </div>
    </main>
  );
}
