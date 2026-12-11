// Where an alert's link opens in the store dashboard. The API writes `linkPath` in its own words
// (`/refunds/{id}`, `/exit-log?check=…`, `/exit-devices`): each is mapped to the screen that shows
// it here, so "Open" never lands on "We can't find that page". Links come from the server, so only
// paths inside this app are followed; a path with no screen of its own opens its section.

const RULES: readonly (readonly [RegExp, string])[] = [
  // One refund has no page of its own: it sits in the Refunds list.
  [/^\/refunds\/[^?#]*/, '/refunds'],
  // A mismatch opens that check in the log (EX-06).
  [/^\/exit-log(?=\?check=[0-9a-f-]{36}$)/i, '/exit-checks'],
  [/^\/exit-log(?:[/?#].*)?$/, '/exit-checks'],
  [/^\/exit-devices(?:[/?#].*)?$/, '/exit-checks'],
];

/** The dashboard path an alert's link opens, or null for no link (or one leaving the app). */
export function alertHref(path: string | null | undefined): string | null {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return null;
  for (const [pattern, to] of RULES) if (pattern.test(path)) return path.replace(pattern, to);
  return path;
}
