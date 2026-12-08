// A store's onboarding contacts (SA-Onboarding, gap 79): head office, IT contact, Skipa lead and
// target go-live. Super admins change the IT contact, lead and target (with a reason).
import { Button } from '@skipa/ui';
import { useState } from 'react';

import { en } from '../../i18n/en.ts';
import { calendarDate, phone } from '../../lib/format.ts';
import { ContactsPanel } from './StoreForms.tsx';
import type { Checklist, Organisation } from './stores.ts';

const c = en.onboarding.contacts;

export function Contacts({
  store,
  checklist,
  canEdit,
  onSaved,
}: {
  store: Organisation;
  checklist: Checklist;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const people = checklist.contacts;
  const it = people?.it ?? null;
  const head = people?.headOffice ?? null;
  const target = checklist.targetGoLiveOn ?? null;
  const rows: [string, string][] = [
    [c.headOffice, head === null ? c.none : `${head.name} · ${head.email}`],
    [
      c.it,
      it === null
        ? c.none
        : [it.name, it.phone === null ? null : phone(it.phone), it.email]
            .filter((x) => x !== null)
            .join(' · '),
    ],
    [c.lead, people?.skipaLead?.name ?? c.none],
    [c.target, target === null ? c.notSet : calendarDate(target)],
  ];
  return (
    <section
      aria-labelledby="contacts-title"
      className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface px-5 py-[18px]"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="contacts-title" className="t-d-h3 m-0">
          {c.title}
        </h2>
        {canEdit && (
          <Button
            variant="tertiary"
            size="sm"
            icon="edit"
            label={c.edit}
            onClick={() => {
              setEditing(true);
            }}
          />
        )}
      </div>
      <dl className="t-d-body m-0 grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-2">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-secondary">{k}</dt>
            <dd className="m-0 break-words">{v}</dd>
          </div>
        ))}
      </dl>
      {editing && (
        <ContactsPanel
          store={store}
          checklist={checklist}
          onClose={() => {
            setEditing(false);
          }}
          onDone={() => {
            setEditing(false);
            onSaved();
          }}
        />
      )}
    </section>
  );
}
