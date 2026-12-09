// Skipa home (SH-F10) on the mocks: the four tabs for guests and registered shoppers, store search
// with Near me (NF-29: no coordinates leave the phone), the store page and the avatar picker.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderAt, sent, sentEvents, signInSeededShopper, setupMockApi } from '../test/harness.tsx';

setupMockApi();

// Near Lekki Phase 1 (6.4474, 3.4723): Lekki is nearest, then Victoria Island, then Ikeja.
const HERE = { latitude: 6.4433, longitude: 3.4812 };

function stubLocation(result: 'ok' | 'denied') {
  const getCurrentPosition = vi.fn((ok: PositionCallback, fail: PositionErrorCallback) => {
    if (result === 'ok') ok({ coords: HERE } as GeolocationPosition);
    else fail({ code: 1 } as GeolocationPositionError);
  });
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition },
  });
  return getCurrentPosition;
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'geolocation');
});

describe('Home tab', () => {
  it('offers guests the QR scanner, Find a store and Register', async () => {
    renderAt('/');
    await screen.findByRole('heading', { name: 'Skip the queue at supermarkets near you' });
    expect(screen.getByRole('button', { name: 'Scan store QR code' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Find a Skipa store near you' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Keep every receipt' })).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Skipa' });
    expect(within(nav).getByRole('link', { name: 'Home' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(await sentEvents()).toContainEqual(
      expect.objectContaining({ name: 'skipa_home_viewed', properties: { tab: 'home' } }),
    );
  });

  it('greets a registered shopper with stars and recent receipts in naira', async () => {
    await signInSeededShopper();
    renderAt('/');
    await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening), Ada$/ });
    expect(screen.getByText('42 stars')).toBeTruthy();
    await screen.findByText('Adunni Mart · Lekki Phase 1');
    expect(screen.getByText('₦800')).toBeTruthy();
    expect(screen.getByText('₦8,950')).toBeTruthy();
    // Each recent receipt opens (SH-F05).
    const recent = screen.getAllByRole('link', { name: /^Adunni Mart · Lekki Phase 1/ })[0];
    expect(recent?.getAttribute('href')).toMatch(/^\/receipts\/[^/]+$/);
    expect(screen.getByRole('button', { name: 'Your profile' })).toBeTruthy();
  });
});

describe('Stores tab', () => {
  it('searches by name or area', async () => {
    renderAt('/stores');
    await screen.findByText('3 Skipa stores');
    fireEvent.change(screen.getByLabelText('Search stores or areas'), {
      target: { value: 'lekki' },
    });
    await screen.findByText('1 Skipa store');
    expect(screen.getByText('Adunni Mart · Lekki Phase 1')).toBeTruthy();
    expect(await sentEvents()).toContainEqual(
      expect.objectContaining({
        name: 'store_search_performed',
        properties: { query_type: 'name_or_area', result_count: 1 },
      }),
    );
  });

  it('says when an area has no store yet', async () => {
    renderAt('/stores');
    fireEvent.change(await screen.findByLabelText('Search stores or areas'), {
      target: { value: 'Ajah' },
    });
    await screen.findByRole('heading', { name: 'No Skipa stores in Ajah yet' });
    fireEvent.click(screen.getByRole('button', { name: 'Show all stores' }));
    await screen.findByText('3 Skipa stores');
  });

  it('Near me asks once, sorts by distance on the phone and never sends the location (NF-29)', async () => {
    const ask = stubLocation('ok');
    renderAt('/stores');
    await screen.findByText('3 Skipa stores');
    fireEvent.click(screen.getByRole('button', { name: 'Near me' }));
    await screen.findByRole('heading', { name: 'Find stores near you' });
    expect(ask).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Use my location' }));
    await screen.findByText('3 Skipa stores · nearest first');
    const rows = screen.getAllByRole('link', { name: /·/ }).map((a) => a.textContent);
    expect(rows[0]).toMatch(/Lekki Phase 1.*1\.\d km/);
    expect(rows[1]).toMatch(/Victoria Island/);
    expect(rows[2]).toMatch(/Ikeja GRA.*\d+ km/);
    const events = await sentEvents();
    expect(events).toContainEqual(
      expect.objectContaining({
        name: 'store_search_performed',
        properties: { query_type: 'near_me', result_count: 3 },
      }),
    );
    // Nothing that left the phone carries the position, in any form.
    const lat = String(HERE.latitude);
    const lng = String(HERE.longitude);
    expect(sent.length).toBeGreaterThan(0);
    for (const r of sent) {
      const all = `${r.url} ${r.body}`;
      expect(all).not.toContain(lat);
      expect(all).not.toContain(lng);
      expect(all).not.toMatch(/"(lat|lng|lon|latitude|longitude|location|coords)"/i);
      expect(new URL(r.url).searchParams.has('lat')).toBe(false);
    }
  });

  it('falls back to search when location is refused', async () => {
    stubLocation('denied');
    renderAt('/stores');
    fireEvent.click(await screen.findByRole('button', { name: 'Near me' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Use my location' }));
    await screen.findByText('We couldn’t get your location. Search by store name or area instead.');
  });

  it('opens a store page in that store’s brand', async () => {
    const { router } = renderAt('/stores');
    fireEvent.click(await screen.findByRole('link', { name: /Harbour Grocers · Victoria Island/ }));
    await screen.findByRole('heading', { name: 'Harbour Grocers, Victoria Island' });
    expect(router.state.location.pathname).toBe('/stores/0193a1f2-0000-7000-8000-0000000000b1');
    expect(document.querySelector('[data-brand="store"]')).not.toBeNull();
    expect(screen.getByText('Start at the store')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'I’m here' })).toBeTruthy();
    expect(screen.getByText('Powered by')).toBeTruthy();
  });
});

describe('Support tab', () => {
  it('lists Skipa’s common questions, with answers', async () => {
    renderAt('/support');
    const q = await screen.findByText('My payment is taking long');
    fireEvent.click(q);
    expect(screen.getByText(/Don’t pay again/)).toBeTruthy();
  });

  it('shows a registered shopper’s conversations and the unread badge', async () => {
    await signInSeededShopper();
    renderAt('/support');
    await screen.findByText('Adunni Mart Lekki');
    expect(screen.getByText('Harbour Grocers V.I.')).toBeTruthy();
    expect(screen.getByLabelText('1 unread')).toBeTruthy();
  });
});

describe('Profile and avatar', () => {
  it('offers guests Register and sign-in', async () => {
    renderAt('/profile');
    await screen.findByRole('heading', { name: 'You’re shopping as a guest' });
    expect(screen.getByRole('button', { name: 'I’ve used Skipa before' })).toBeTruthy();
  });

  it('changes the avatar and shows it on Profile', async () => {
    await signInSeededShopper();
    const { router } = renderAt('/profile');
    await screen.findByText('Ada Nwosu');
    fireEvent.click(screen.getByRole('link', { name: 'Change avatar' }));
    const ata = await screen.findByRole('radio', { name: 'Ata the scotch bonnet pepper' });
    fireEvent.click(ata);
    fireEvent.click(screen.getByRole('button', { name: 'Save avatar' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/profile');
    });
    expect(
      await screen.findByRole('img', { name: 'Avatar: Ata the scotch bonnet pepper' }),
    ).toBeTruthy();
    expect(await sentEvents()).toContainEqual(
      expect.objectContaining({ name: 'avatar_changed', properties: { avatar: 'ata' } }),
    );
  });

  it('signs out back to a guest', async () => {
    await signInSeededShopper();
    renderAt('/profile');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    await screen.findByRole('heading', { name: 'Skip the queue at supermarkets near you' });
  });
});
