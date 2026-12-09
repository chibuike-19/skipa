// Where an alert's link opens in the super admin. The API writes `linkPath` in its own words
// (`/organisations/{id}`, `/orders/{id}`, `/disputes/{id}`): each is mapped to the screen that
// shows it here, so "Open" never lands on "We can't find that page". Links come from the server, so
// only paths inside this app are followed; a path with no screen of its own opens its section.

const RULES: readonly (readonly [RegExp, (m: RegExpMatchArray) => string])[] = [
  [/^\/organisations\/([^/?#]+)/, (m) => `/stores/${m[1] ?? ''}`],
  [/^\/orders\/([^/?#]+)/, (m) => `/transactions/${m[1] ?? ''}`],
  // One dispute, ticket or setting has no page of its own: open the list it sits in.
  [/^\/disputes\/[^?#]*/, () => '/disputes'],
  [/^\/support\/[^?#]*/, () => '/support'],
  [/^\/config\/[^?#]*/, () => '/config'],
];

/** The admin path an alert's link opens, or null for no link (or one leaving the app). */
export function alertHref(path: string | null | undefined): string | null {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return null;
  for (const [pattern, to] of RULES) {
    const m = path.match(pattern);
    if (m !== null) return to(m);
  }
  return path;
}
