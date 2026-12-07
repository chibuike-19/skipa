// How a store's staff see the shopper on a refund, ticket or receipt (lead, 7 Dec 2026).
// A registered shopper who agreed to share their profile with this store (ST-09) shows as first
// name and initial; any other registered shopper as their masked number; a guest as "Guest".
// Nothing more: no full name, no full number, no email.

export interface LabelSource {
  name: string;
  phoneMasked: string;
  status: string;
  sharedWithStore: boolean;
}

/** "+234 803 *** 1180" → "803 *** 1180", as the dashboard writes numbers. */
function localMasked(masked: string): string {
  return masked.replace(/^\+234\s*/, '');
}

/** "Ngozi Adeyemi" → "Ngozi A."; a single name stays as it is. */
export function firstNameAndInitial(name: string): string {
  const [first, ...rest] = name.trim().split(/\s+/);
  const last = rest.at(-1);
  if (first === undefined || first === '') return '';
  return last === undefined ? first : `${first} ${last.charAt(0).toUpperCase()}.`;
}

export function shopperLabel(source: LabelSource | undefined): string {
  if (source === undefined) return 'Guest';
  if (source.status === 'deleted') return 'Former shopper';
  if (source.sharedWithStore) {
    const name = firstNameAndInitial(source.name);
    if (name !== '') return name;
  }
  return `Shopper · ${localMasked(source.phoneMasked)}`;
}
