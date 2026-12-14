// TEMPORARY, staging only: "Add a test product" (features/staging/TestProductsPage.tsx). Outside
// the dashboard's frame, which is too wide for a phone. Without VITE_STAGING_TOOLS the address is
// not found and the page isn't in the build at all.
import { createFileRoute, lazyRouteComponent, notFound, redirect } from '@tanstack/react-router';

import { sessionQuery } from '../session.ts';

// The condition is written out each time so the bundler drops the import with the branch.
const Page =
  import.meta.env.VITE_STAGING_TOOLS === 'true'
    ? lazyRouteComponent(
        () => import('../features/staging/TestProductsPage.tsx'),
        'TestProductsPage',
      )
    : () => null;

export const Route = createFileRoute('/test-products')({
  beforeLoad: async ({ context, location }) => {
    if (import.meta.env.VITE_STAGING_TOOLS !== 'true') throw notFound();
    const staff = await context.queryClient.query(sessionQuery);
    if (staff === null) throw redirect({ to: '/sign-in', search: { next: location.href } });
  },
  component: Page,
});
