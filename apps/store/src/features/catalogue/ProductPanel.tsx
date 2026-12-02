// Product settings (SD-Catalogue "Product settings", CT-04, CT-07, 5.3): extra checks for one
// product, whether it is sold through Skipa or kept till-only, its weight, and its category. Every
// change needs a reason, logged with the person's name (CT-09). Name, price, barcode and stock
// come from the POS and are shown, not edited.
import {
  Button,
  Feedback,
  RadioGroup,
  SelectField,
  SidePanel,
  TextArea,
  TextField,
  Toggle,
} from '@skipa/ui';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { naira } from '../../lib/format.ts';
import {
  parseGrams,
  REASON_MIN,
  useCatalogueAction,
  type Category,
  type Product,
} from './catalogue.ts';

const c = en.catalogue;
const p = c.product;

const known = (x: number | null | undefined): x is number => x !== null && x !== undefined;

export function ProductPanel({
  product,
  categories,
  branchId,
  onClose,
  onDone,
}: {
  product: Product;
  categories: readonly Category[];
  /** The branch in the top bar (its price and stock), or null for all branches. */
  branchId: string | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [extra, setExtra] = useState(product.extraChecks);
  const [sold, setSold] = useState(product.soldThroughSkipa);
  const [weight, setWeight] = useState(
    known(product.weightGrams) ? String(product.weightGrams) : '',
  );
  const [categoryId, setCategoryId] = useState(product.categoryId ?? '');
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const action = useCatalogueAction();

  const category = categories.find((x) => x.id === categoryId);
  const current = categories.find((x) => x.id === product.categoryId);
  const grams = weight.trim() === '' ? null : parseGrams(weight);
  const weightBad = weight.trim() !== '' && grams === null;
  const reasonBad = reason.trim().length < REASON_MIN;

  const patch = {
    ...(extra !== product.extraChecks ? { extraChecks: extra } : {}),
    ...(sold !== product.soldThroughSkipa ? { soldThroughSkipa: sold } : {}),
    ...(grams !== null && grams !== product.weightGrams ? { weightGrams: grams } : {}),
    ...(categoryId !== '' && categoryId !== (product.categoryId ?? '') ? { categoryId } : {}),
  };
  const changed = Object.keys(patch).length > 0;

  const submit = () => {
    setTried(true);
    if (!changed || weightBad || reasonBad) return;
    action.mutate(
      {
        kind: 'update-product',
        productId: product.id,
        patch: { ...patch, reason: reason.trim() },
      },
      {
        onSuccess: () => {
          onDone(c.done.product(product.name));
        },
      },
    );
  };

  const price =
    product.branchPrices?.find((x) => x.branchId === branchId) ?? product.branchPrices?.[0];
  const facts = [
    product.barcode ?? c.products.noBarcode,
    ...(price === undefined ? [] : [naira(price.priceKobo)]),
    ...(known(product.weightGrams) ? [`${product.weightGrams.toLocaleString('en-NG')} g`] : []),
    ...(known(price?.stockQty) ? [p.inStock(price.stockQty)] : []),
    c.products.status[product.readiness],
  ];
  const categoryLevel = category?.checkLevel ?? 'standard';

  return (
    <SidePanel
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      eyebrow={p.eyebrow(current?.name ?? c.products.noCategory)}
      title={product.name}
    >
      <form
        noValidate
        className="flex flex-1 flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <span className="t-d-caption text-secondary">{facts.join(' · ')}</span>
        <section className="flex flex-col gap-2">
          <b className="t-d-label">{p.level}</b>
          {categoryLevel === 'extra' ? (
            <span className="t-d-caption text-secondary">{p.categoryExtra}</span>
          ) : (
            <>
              <span className="t-d-caption text-secondary">
                {p.levelHint(c.levels[categoryLevel])}
              </span>
              <RadioGroup
                label={p.level}
                value={extra ? 'extra' : 'standard'}
                onValueChange={(v) => {
                  setExtra(v === 'extra');
                }}
                options={[
                  { value: 'standard', label: p.fromCategory },
                  { value: 'extra', label: p.extra, description: p.extraNote },
                ]}
              />
            </>
          )}
        </section>
        <Toggle label={p.sold} description={p.soldHint} checked={sold} onCheckedChange={setSold} />
        <TextField
          kind="number"
          label={p.weight}
          hint={p.weightHint}
          value={weight}
          {...(tried && weightBad ? { error: p.errors.weight } : {})}
          onChange={(e) => {
            setWeight(e.target.value);
          }}
        />
        <SelectField
          label={p.category}
          value={categoryId}
          onChange={(e) => {
            setCategoryId(e.target.value);
          }}
        >
          {product.categoryId === null && <option value="">{c.products.noCategory}</option>}
          {categories.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </SelectField>
        <TextArea
          label={p.reason}
          hint={p.reasonHint}
          rows={2}
          value={reason}
          {...(tried && reasonBad ? { error: p.errors.reason } : {})}
          onChange={(e) => {
            setReason(e.target.value);
          }}
        />
        <span className="t-d-caption text-muted">{p.posNote}</span>
        {tried && !changed && <Feedback kind="alert" tone="info" title={p.nothing} />}
        {action.error !== null && (
          <Feedback kind="alert" tone="error" title={describeError(action.error).body} />
        )}
        <div className="mt-auto flex justify-end gap-2">
          <Button type="button" variant="secondary" label={p.cancel} onClick={onClose} />
          <Button type="submit" label={p.save} loading={action.isPending} />
        </div>
      </form>
    </SidePanel>
  );
}
