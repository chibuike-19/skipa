// Links rendered by packages/ui (Kpi tiles, NavTabs) inside the app: client-side navigation, not a
// page load. A query string in the href becomes the route's search, e.g. "/disputes?tab=open".
// Only an exact match counts as active, so "/billing" isn't current on "/billing/receivables".
import type { RenderLink } from '@skipa/ui';
import { Link } from '@tanstack/react-router';

export const kpiLink: RenderLink = ({ href, children, ...rest }) => {
  const [path = '/', query = ''] = href.split('?');
  const search = Object.fromEntries(new URLSearchParams(query));
  return (
    <Link to={path} search={search} activeOptions={{ exact: true }} {...rest}>
      {children}
    </Link>
  );
};
