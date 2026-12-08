// The Skipa team's own changes in the super admin (SA-Users, gap 100): people invited to the team
// and accounts signed out everywhere. users.ts reads them; state.ts resets them with the rest.
export interface MockTeamInvite {
  id: string;
  name: string;
  email: string;
  role: 'super_admin' | 'support_agent';
}

const team = {
  invited: [] as MockTeamInvite[],
  signedOut: new Set<string>(),
  seq: 0,
};

export function resetTeam(): void {
  team.invited = [];
  team.signedOut = new Set();
  team.seq = 0;
}

export const skipaTeam = {
  invited: (): MockTeamInvite[] => [...team.invited],
  invite(input: Omit<MockTeamInvite, 'id'>): MockTeamInvite {
    team.seq += 1;
    // Ids sort after every seeded user's, so the newest invite lists first (newest id first).
    const row = {
      ...input,
      id: `0193a1f2-ffff-7000-8000-${String(team.seq).padStart(12, '0')}`,
    };
    team.invited.push(row);
    return row;
  },
  signOut(userId: string): void {
    team.signedOut.add(userId);
  },
  isSignedOut: (userId: string): boolean => team.signedOut.has(userId),
};
