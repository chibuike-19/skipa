// TEMPORARY, staging only: the call behind "Add a test product" (docs/progress/backend.md, 14 Dec
// 2026). POST /v1/staging/products is left out of the API contract on purpose, so the generated
// client doesn't know it: this is the one place in the app that calls fetch itself. Errors come
// back as the same ApiError every other call gives.
import { reportApiError } from '@skipa/analytics/monitoring';
import { errorFromResponse, networkError, type ApiError } from '@skipa/api-client';
import { parseNaira } from '@skipa/domain/money';
import { isValidBarcode, lookupKeys, type BarcodeFormat } from '@skipa/scan/barcode';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { APP, APP_VERSION } from '../../api.ts';
import type { Product } from '../catalogue/catalogue.ts';
import { viewAsHeaders } from '../viewas/viewAs.ts';

export interface TestProductInput {
  barcode: string;
  name: string;
  priceKobo: number;
  categoryId: string;
  weightGrams?: number;
}

/** A product saved in this sitting: what was sent, and what the API made of it. */
export interface SavedProduct {
  input: TestProductInput;
  product: Product;
}

export const NAME_LENGTH = { min: 2, max: 200 } as const;
export const MAX_PRICE_KOBO = 100_000_000;

/**
 * The number to send, or null when it isn't a barcode. One form per product, as the shopper app
 * looks it up: UPC-E expanded, and UPC-A written as EAN-13, so a phone that reads the same label
 * the other way updates the product instead of adding it twice.
 */
export const toBarcode = (raw: string, format?: BarcodeFormat): string | null =>
  lookupKeys(raw, format).find(isValidBarcode) ?? null;

/** "1,250.50" → 125050; not an amount, zero or over ₦1,000,000 → null. */
export function parsePrice(text: string): number | null {
  try {
    const amount = parseNaira(text);
    return amount > 0 && amount <= MAX_PRICE_KOBO ? amount : null;
  } catch {
    return null;
  }
}

async function saveTestProduct(input: TestProductInput): Promise<Product> {
  const path = '/v1/staging/products';
  const requestId = crypto.randomUUID();
  const failed = (error: ApiError): ApiError => {
    reportApiError(error, { method: 'POST', path, requestId });
    return error;
  };
  let response: Response;
  try {
    response = await fetch(`${import.meta.env.VITE_API_URL}${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Skipa-Client': `${APP}/${APP_VERSION}`,
        'X-Request-Id': requestId,
        ...viewAsHeaders(),
      },
      body: JSON.stringify(input),
    });
  } catch (cause) {
    throw failed(networkError(cause));
  }
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) throw failed(errorFromResponse(response, body));
  return body as Product;
}

export function useSaveTestProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: saveTestProduct,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['store', 'catalogue'] });
    },
  });
}
