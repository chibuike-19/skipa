// Skipa home tour (SH-F11, D-22, SH-31): once per phone, skippable, replayable from Profile.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { openScanner, renderAt, sent, sentEvents, setupMockApi } from '../../test/harness.tsx';

setupMockApi();

beforeEach(() => {
  localStorage.removeItem('skipa.tour.skipa_home');
});

const tourReports = () =>
  sent
    .filter((r) => r.url.endsWith('/v1/tours/skipa_home'))
    .map((r) => JSON.parse(r.body) as Record<string, unknown>);

describe('Skipa home tour', () => {
  it('welcomes a first-time phone and walks through the four steps', async () => {
    renderAt('/');
    const card = await screen.findByRole('dialog', { name: 'Welcome to Skipa' });
    expect(within(card).getByText('Quick tour · 30 seconds')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Show me' }));

    await screen.findByRole('dialog', { name: 'Start at the store’s QR code' });
    expect(screen.getByText('1 of 4')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('dialog', { name: 'Find stores near you' });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await screen.findByRole('dialog', { name: 'Start at the store’s QR code' });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    await screen.findByRole('dialog', { name: 'Help when you need it' });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    const last = await screen.findByRole('dialog', { name: 'Your receipts and stars' });
    // No Skip on the last step.
    expect(within(last).queryByRole('button', { name: 'Skip tour' })).toBeNull();
    fireEvent.click(within(last).getByRole('button', { name: 'Got it' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    await waitFor(() => {
      expect(tourReports()).toContainEqual({ status: 'completed', stepReached: 4 });
    });
    const events = await sentEvents();
    expect(events).toContainEqual(
      expect.objectContaining({
        name: 'tour_started',
        properties: { tour: 'skipa_home', step_reached: 0, replay: false },
      }),
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        name: 'tour_completed',
        properties: { tour: 'skipa_home', step_reached: 4, replay: false },
      }),
    );
  });

  it('shows once: "Not now" ends it and it does not come back', async () => {
    renderAt('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(localStorage.getItem('skipa.tour.skipa_home')).toBe('skipped');
    expect(await sentEvents()).toContainEqual(
      expect.objectContaining({
        name: 'tour_skipped',
        properties: { tour: 'skipa_home', step_reached: 0, replay: false },
      }),
    );
  });

  it('Escape skips from any step (NF-30)', async () => {
    renderAt('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Show me' }));
    const card = await screen.findByRole('dialog', { name: 'Start at the store’s QR code' });
    fireEvent.keyDown(card, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(localStorage.getItem('skipa.tour.skipa_home')).toBe('skipped');
  });

  it('replays from Profile → Help and app tour, starting at step 1', async () => {
    localStorage.setItem('skipa.tour.skipa_home', 'completed');
    const { router } = renderAt('/profile');
    fireEvent.click(await screen.findByRole('link', { name: 'Help and app tour' }));
    await screen.findByRole('dialog', { name: 'Start at the store’s QR code' });
    await waitFor(() => {
      expect(router.state.location.search).toEqual({});
    });
    fireEvent.click(screen.getByRole('button', { name: 'Skip tour' }));
    expect(await sentEvents()).toContainEqual(
      expect.objectContaining({
        name: 'tour_skipped',
        properties: { tour: 'skipa_home', step_reached: 1, replay: true },
      }),
    );
  });
});

describe('first store visit tour (SH-F11 store-…)', () => {
  it('shows once on the scanner: what to scan, the total, Pay, Need help', async () => {
    localStorage.removeItem('skipa.tour.store_first_visit');
    await openScanner();
    const first = await screen.findByRole('dialog', { name: 'Scan as you shop' });
    expect(within(first).getByText('1 of 4')).toBeTruthy();
    expect(within(first).getByText(/anything Adunni Mart sells on Skipa/)).toBeTruthy();
    fireEvent.click(within(first).getByRole('button', { name: 'Next' }));
    await screen.findByRole('dialog', { name: 'Your total, as you go' });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('dialog', { name: 'Pay on your phone' });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    const last = await screen.findByRole('dialog', { name: 'Stuck? Ask for help' });
    expect(
      within(last).getByText(/gets Adunni Mart’s team for anything about payment/),
    ).toBeTruthy();
    // The step points at the real Need help button in the store header.
    expect(document.querySelector('[data-help]')).not.toBeNull();
    fireEvent.click(within(last).getByRole('button', { name: 'Start shopping' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    const reports = sent
      .filter((r) => r.url.endsWith('/v1/tours/store_first_visit'))
      .map((r) => JSON.parse(r.body) as Record<string, unknown>);
    expect(reports).toContainEqual({ status: 'completed', stepReached: 4 });
    const events = await sentEvents();
    expect(events).toContainEqual(
      expect.objectContaining({
        name: 'tour_started',
        properties: { tour: 'store_first_visit', step_reached: 1, replay: false },
      }),
    );
    expect(localStorage.getItem('skipa.tour.store_first_visit')).toBe('completed');
  });
});
