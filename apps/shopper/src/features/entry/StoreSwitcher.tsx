// Store switcher (D-14): for registered shoppers who have visited more than one store. Switching
// changes which store's receipts, stars and help they see; to shop there they still scan its QR.
import { RadioGroup, Sheet } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import { track } from '../../analytics.ts';
import { en } from '../../i18n/en.ts';
import { shortDate } from '../../lib/format.ts';
import { switchStore, useVisits } from '../../lib/visits.ts';
import { visitedStoresQuery } from '../../routes/profile.receipts.tsx';

export function useCanSwitchStore(registered: boolean): boolean {
  const stores = useQuery({ ...visitedStoresQuery, enabled: registered });
  return (stores.data?.length ?? 0) > 1;
}

export function StoreSwitcher({
  open,
  onOpenChange,
  hereOrg,
  hereName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hereOrg: string;
  hereName: string;
}) {
  const navigate = useNavigate();
  const stores = useQuery(visitedStoresQuery);
  const { org } = useVisits();
  const selected = org ?? hereOrg;
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      glyph="store"
      tone="info"
      title={en.switcher.title}
      body={`${en.switcher.savedTitle(hereName)}. ${en.switcher.savedBody}`}
      primary={{
        label: en.switcher.findAnother,
        variant: 'tertiary',
        onClick: () => void navigate({ to: '/stores' }),
      }}
    >
      <RadioGroup
        label={en.switcher.group}
        value={selected}
        onValueChange={(to) => {
          track('store_switched', { from_org: selected, to_org: to }, { screen: 'welcome' });
          switchStore(to);
          onOpenChange(false);
        }}
        options={(stores.data ?? []).map((s) => ({
          value: s.organisationId,
          label: s.storeName,
          description:
            s.organisationId === hereOrg
              ? en.switcher.here
              : en.switcher.lastVisit(shortDate(s.lastVisitAt)),
        }))}
      />
    </Sheet>
  );
}
