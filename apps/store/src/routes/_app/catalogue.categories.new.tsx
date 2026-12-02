// New custom category (SD-Catalogue "Custom category", CT-02, CT-03, CT-04).
import { createFileRoute } from '@tanstack/react-router';

import { BuilderPage } from '../../features/catalogue/Builder.tsx';

export const Route = createFileRoute('/_app/catalogue/categories/new')({
  component: () => <BuilderPage />,
});
