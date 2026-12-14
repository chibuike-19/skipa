// TEMPORARY, staging only: the form after a scan. The barcode is the product's identity (sending it
// again updates the product), so it can't be changed while correcting one.
import { ApiError } from '@skipa/api-client';
import { Button, Feedback, SelectField, TextField } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

import { describeError } from '../../errors.tsx';
import { staging } from '../../i18n/staging.ts';
import { naira } from '../../lib/format.ts';
import { categoriesQuery, fieldError, parseGrams } from '../catalogue/catalogue.ts';
import {
  NAME_LENGTH,
  parsePrice,
  toBarcode,
  useSaveTestProduct,
  type SavedProduct,
} from './testProducts.ts';

const f = staging.form;
const e = staging.errors;

export function TestProductForm({
  barcode: scanned,
  saved,
  categoryId: lastCategory,
  onSaved,
  onCancel,
}: {
  /** What the camera read, or empty to type it. */
  barcode: string;
  /** Saved earlier in this sitting: correct it. */
  saved: SavedProduct | null;
  /** The last category used, kept for the next product. */
  categoryId: string;
  onSaved: (saved: SavedProduct) => void;
  onCancel: () => void;
}) {
  const categories = useQuery(categoriesQuery());
  const [barcode, setBarcode] = useState(scanned);
  const [name, setName] = useState(saved?.input.name ?? '');
  const [price, setPrice] = useState(
    saved === null ? '' : naira(saved.input.priceKobo).replace('₦', ''),
  );
  const [categoryId, setCategoryId] = useState(saved?.input.categoryId ?? lastCategory);
  const [weight, setWeight] = useState(
    saved?.input.weightGrams === undefined ? '' : String(saved.input.weightGrams),
  );
  const [tried, setTried] = useState(false);
  const save = useSaveTestProduct();

  // Straight to the first empty field: the number when typing it, the name after a scan.
  const barcodeField = useRef<HTMLInputElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    (scanned === '' ? barcodeField : nameField).current?.focus();
  }, [scanned]);

  const code = toBarcode(barcode);
  const title = name.trim();
  const priceKobo = parsePrice(price);
  const grams = weight.trim() === '' ? null : parseGrams(weight);
  const bad = {
    barcode: code === null,
    name: title.length < NAME_LENGTH.min || title.length > NAME_LENGTH.max,
    price: priceKobo === null,
    category: categoryId === '',
    weight: weight.trim() !== '' && grams === null,
  };

  const refused = fieldError(save.error);
  const soldAs = save.error instanceof ApiError ? save.error.detail('productName') : null;
  const barcodeError =
    tried && bad.barcode
      ? e.barcode
      : refused?.field === 'barcode'
        ? refused.reason === 'in_use'
          ? e.inUse(soldAs ?? '')
          : e.barcode
        : undefined;
  const categoryError =
    (tried && bad.category) || refused?.field === 'categoryId' ? e.category : undefined;
  const elsewhere =
    save.error !== null && refused?.field !== 'barcode' && refused?.field !== 'categoryId';

  const submit = () => {
    setTried(true);
    if (save.isPending || code === null || priceKobo === null) return;
    if (bad.name || bad.category || bad.weight) return;
    const input = {
      barcode: code,
      name: title,
      priceKobo,
      categoryId,
      ...(grams === null ? {} : { weightGrams: grams }),
    };
    save.mutate(input, {
      onSuccess: (p) => {
        onSaved({ input, product: p });
      },
    });
  };

  return (
    <form
      noValidate
      aria-label={saved === null ? f.add : f.edit}
      className="flex min-h-full flex-col gap-4 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <h2 className="t-h2 m-0">{saved === null ? f.add : f.edit}</h2>
      <TextField
        ref={barcodeField}
        kind="number"
        label={f.barcode}
        hint={saved === null ? f.barcodeHint : f.barcodeFixed}
        autoComplete="off"
        disabled={saved !== null}
        value={barcode}
        onChange={(event) => {
          setBarcode(event.target.value);
          if (save.isError) save.reset();
        }}
        {...(barcodeError === undefined ? {} : { error: barcodeError })}
      />
      <TextField
        ref={nameField}
        label={f.name}
        hint={f.nameHint}
        autoComplete="off"
        value={name}
        onChange={(event) => {
          setName(event.target.value);
        }}
        {...(tried && bad.name ? { error: e.name } : {})}
      />
      <TextField
        label={f.price}
        hint={f.priceHint}
        inputMode="decimal"
        autoComplete="off"
        value={price}
        onChange={(event) => {
          setPrice(event.target.value);
        }}
        {...(tried && bad.price ? { error: e.price } : {})}
      />
      <SelectField
        label={f.category}
        value={categoryId}
        onChange={(event) => {
          setCategoryId(event.target.value);
          if (save.isError) save.reset();
        }}
        {...(categoryError === undefined ? {} : { error: categoryError })}
      >
        <option value="">{f.chooseCategory}</option>
        {(categories.data ?? []).map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </SelectField>
      {categories.isError && (
        <Feedback
          kind="alert"
          tone="error"
          title={f.categoriesFailed}
          action={{ label: f.retry, onClick: () => void categories.refetch() }}
        />
      )}
      <TextField
        kind="number"
        label={f.weight}
        hint={f.weightHint}
        optional
        optionalLabel={f.optional}
        autoComplete="off"
        value={weight}
        onChange={(event) => {
          setWeight(event.target.value);
        }}
        {...(tried && bad.weight ? { error: e.weight } : {})}
      />
      {elsewhere && <Feedback kind="alert" tone="error" title={describeError(save.error).body} />}
      <div className="mt-auto flex flex-col gap-2 pt-2">
        <Button
          type="submit"
          size="lg"
          full
          label={f.save}
          loading={save.isPending}
          loadingLabel={f.saving}
        />
        <Button
          type="button"
          variant="tertiary"
          size="lg"
          full
          label={f.cancel}
          onClick={onCancel}
        />
      </div>
    </form>
  );
}
