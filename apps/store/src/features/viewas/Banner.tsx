// The store view's banner and notice (SA-ViewAs): a striped bar across the top naming the store,
// the branch (or all branches), who is viewing, when they started and why, with "Exit store view";
// and a note at the bottom that buttons are switched off (the API answers AUTH-008 to any write).
import { formatWatTime } from '@skipa/domain/time';
import { Button, Icon } from '@skipa/ui';

import { en } from '../../i18n/en.ts';
import type { StaffMe } from '../../session.ts';
import type { ViewAs } from './viewAs.ts';

const t = en.viewAs;

export function ViewAsBanner({
  view,
  staff,
  onExit,
}: {
  view: ViewAs;
  staff: StaffMe;
  onExit: () => void;
}) {
  const branches = staff.branches ?? [];
  // One branch chosen: the session holds just that branch.
  const where =
    staff.branchIds.length === 1 && branches.length === 1
      ? (branches[0]?.name ?? t.allBranches)
      : t.allBranches;
  return (
    <div
      role="status"
      className="flex min-h-[52px] flex-none flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-[repeating-linear-gradient(135deg,var(--clay-700)_0_14px,var(--ink)_14px_28px)] px-5 py-2 text-(--white)"
    >
      <span className="flex min-w-0 flex-wrap items-center gap-x-[10px] gap-y-1">
        <span className="text-(--ochre-500)">
          <Icon glyph="eye" size={20} />
        </span>
        <b className="t-d-label">{t.banner(staff.organisationName ?? '', where)}</b>
        <span className="t-d-caption text-(--sand-300)">
          {t.detail(staff.name, formatWatTime(new Date(view.startedAt)), view.reason)}
        </span>
      </span>
      <Button variant="inverse" size="sm" label={t.exit} onClick={onExit} />
    </div>
  );
}

export function ViewAsNotice() {
  return (
    <div
      role="note"
      className="pointer-events-none fixed bottom-6 left-1/2 z-30 flex -translate-x-1/2 items-center gap-[10px] rounded-md bg-(--ink) px-4 py-[10px] text-(--white) shadow-4"
    >
      <span className="text-(--ochre-500)">
        <Icon glyph="lock" size={18} />
      </span>
      <span className="t-d-body">{t.notice}</span>
    </div>
  );
}
