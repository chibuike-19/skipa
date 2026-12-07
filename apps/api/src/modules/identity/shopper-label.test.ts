import { describe, expect, it } from 'vitest';

import { firstNameAndInitial, shopperLabel } from './shopper-label.ts';

const shopper = {
  name: 'Ngozi Chiamaka Adeyemi',
  phoneMasked: '+234 803 *** 1180',
  status: 'active',
  sharedWithStore: false,
};

describe('shopper label for store staff', () => {
  it('names a shopper only when they shared their profile with this store', () => {
    expect(shopperLabel({ ...shopper, sharedWithStore: true })).toBe('Ngozi A.');
    expect(shopperLabel(shopper)).toBe('Shopper · 803 *** 1180');
  });

  it('calls a purchase without an account a guest', () => {
    expect(shopperLabel(undefined)).toBe('Guest');
  });

  it('shows nothing of a deleted account', () => {
    expect(shopperLabel({ ...shopper, status: 'deleted', sharedWithStore: true })).toBe(
      'Former shopper',
    );
  });

  it('keeps a single name and ignores spacing', () => {
    expect(firstNameAndInitial('  Sola  ')).toBe('Sola');
    expect(firstNameAndInitial('bisi   kuti')).toBe('bisi K.');
  });
});
