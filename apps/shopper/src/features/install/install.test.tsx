// Add to home screen (SH-F09, SH-04): Android uses the browser's prompt, iPhone shows the steps,
// and the offer is made once per phone, only when it can be acted on.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { canOfferInstall, forgetInstallPrompt, listenForInstall } from '../../lib/install.ts';
import { InstallPrompt, useInstallOffer } from './InstallPrompt.tsx';

const UA = navigator.userAgent;
const setUserAgent = (ua: string) => {
  Object.defineProperty(navigator, 'userAgent', { configurable: true, value: ua });
};

beforeAll(() => {
  listenForInstall();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  setUserAgent(UA);
  forgetInstallPrompt();
});

function Offer({ store = 'Adunni Mart' }: { store?: string }) {
  const { open, setOpen, offerInstall } = useInstallOffer();
  return (
    <>
      <button type="button" onClick={() => offerInstall()}>
        visit complete
      </button>
      <InstallPrompt open={open} onOpenChange={setOpen} storeName={store} />
    </>
  );
}

function chromeOffersInstall() {
  const prompt = vi.fn(() => Promise.resolve());
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt,
    userChoice: Promise.resolve({ outcome: 'accepted' as const }),
  });
  window.dispatchEvent(event);
  return { prompt, event };
}

describe('install prompt', () => {
  it('is not offered when the browser can’t install', () => {
    setUserAgent('Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0');
    expect(canOfferInstall()).toBe(false);
  });

  it('Android: shows the sheet once, then the browser’s own prompt', async () => {
    const { prompt, event } = chromeOffersInstall();
    expect(event.defaultPrevented).toBe(true);
    render(<Offer />);
    fireEvent.click(screen.getByRole('button', { name: 'visit complete' }));
    await screen.findByRole('dialog', { name: 'Add Skipa to your home screen' });
    expect(screen.getByText(/with Adunni Mart one tap away/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add to home screen' }));
    await waitFor(() => {
      expect(prompt).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    // Offered once per phone.
    chromeOffersInstall();
    fireEvent.click(screen.getByRole('button', { name: 'visit complete' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('iPhone Safari: shows the Share → Add to Home Screen steps', async () => {
    setUserAgent(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
    );
    render(<Offer />);
    fireEvent.click(screen.getByRole('button', { name: 'visit complete' }));
    await screen.findByRole('dialog', { name: 'Add Skipa to your home screen' });
    expect(screen.getByText('Share')).toBeTruthy();
    expect(screen.getByText('Add to Home Screen')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('not offered offline', () => {
    chromeOffersInstall();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    expect(canOfferInstall()).toBe(false);
    Reflect.deleteProperty(navigator, 'onLine');
  });
});
