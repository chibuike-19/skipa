// Edit a custom category: its name, products and check level (SD-Catalogue, CT-02, CT-03).
import { createFileRoute } from '@tanstack/react-router';

import { BuilderPage } from '../../features/catalogue/Builder.tsx';

function EditCategory() {
  const { categoryId } = Route.useParams();
  return <BuilderPage categoryId={categoryId} />;
}

export const Route = createFileRoute('/_app/catalogue/categories/$categoryId')({
  component: EditCategory,
});
