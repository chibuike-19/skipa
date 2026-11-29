import { describe, expect, it } from 'vitest';

import { ProviderError } from '../../integrations/http.ts';
import { classify } from './availability.ts';

describe('classify (NF-05)', () => {
  it('counts timeouts, network errors, 429 and 5xx as Paystack failing', () => {
    expect(classify(new ProviderError('paystack', 'timeout', true))).toEqual({
      ok: false,
      timeout: true,
    });
    expect(classify(new ProviderError('paystack', 'network', true))).toEqual({
      ok: false,
      timeout: false,
    });
    expect(classify(new ProviderError('paystack', 'HTTP 503', true, 503)).ok).toBe(false);
    expect(classify(new Error('boom')).ok).toBe(false);
  });

  it('treats a 4xx answer as Paystack being up', () => {
    expect(classify(new ProviderError('paystack', 'HTTP 400', false, 400))).toEqual({
      ok: true,
      timeout: false,
    });
  });
});
