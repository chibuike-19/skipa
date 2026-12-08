// Which branch the dashboard shows (DashNav branch menu, SD-Live): a store manager sees their
// branches; head office also gets "All branches" (every query then omits `branchId`, which the API
// reads as the whole organisation). Remembered per person on this computer.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

import type { StaffMe } from '../../session.ts';

export const ALL = 'all';

export interface BranchScope {
  /** A branch ID, or null for all branches (head office only). */
  branchId: string | null;
  /** The name in the top bar. */
  name: string;
  /** Branches this person can choose, in the session's order. */
  branches: { id: string; name: string; code: string }[];
  /** Head office: "All branches" is offered (and is where they start). */
  canSeeAll: boolean;
  select: (id: string) => void;
}

const Context = createContext<BranchScope | null>(null);

const key = (staffId: string) => `skipa.store.branch.${staffId}`;

function remembered(staffId: string): string | null {
  try {
    return localStorage.getItem(key(staffId));
  } catch {
    return null;
  }
}

export function BranchScopeProvider({
  staff,
  allLabel,
  children,
}: {
  staff: StaffMe;
  allLabel: string;
  children: ReactNode;
}) {
  const branches = useMemo(
    () => staff.branches ?? staff.branchIds.map((id) => ({ id, name: id, code: '' })),
    [staff],
  );
  // "All branches" only means something with two or more (a store view of one branch has one).
  const canSeeAll = staff.role === 'head_office_admin' && branches.length > 1;
  const [chosen, setChosen] = useState<string | null>(() => remembered(staff.id));
  const valid = (id: string | null): id is string =>
    id !== null && ((id === ALL && canSeeAll) || branches.some((b) => b.id === id));
  const current = valid(chosen) ? chosen : canSeeAll ? ALL : (branches[0]?.id ?? ALL);

  const select = useCallback(
    (id: string) => {
      setChosen(id);
      try {
        localStorage.setItem(key(staff.id), id);
      } catch {
        // Private mode: the choice lasts until reload.
      }
    },
    [staff.id],
  );

  const value = useMemo<BranchScope>(
    () => ({
      branchId: current === ALL ? null : current,
      name: current === ALL ? allLabel : (branches.find((b) => b.id === current)?.name ?? ''),
      branches,
      canSeeAll,
      select,
    }),
    [current, allLabel, branches, canSeeAll, select],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useBranchScope(): BranchScope {
  const scope = useContext(Context);
  if (scope === null) throw new Error('useBranchScope outside BranchScopeProvider');
  return scope;
}
