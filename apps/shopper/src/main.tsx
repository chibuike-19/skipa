import './styles.css';

import { startMonitoring } from '@skipa/analytics/monitoring';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { createQueryClient } from './api.ts';
import { listenForInstall } from './lib/install.ts';
import { createAppRouter } from './router.tsx';
import { SessionProvider } from './session.tsx';

// Read import.meta.env.* directly: Vite replaces those with constants, which is what removes the
// mock and service-worker code from builds where they don't apply.
startMonitoring({
  app: 'shopper',
  dsn: import.meta.env.VITE_SENTRY_DSN,
  apiUrl: import.meta.env.VITE_API_URL,
  release: import.meta.env.VITE_RELEASE,
  environment: import.meta.env.MODE,
});

// Chrome offers installation early; keep the event for the prompt after a visit (SH-04).
listenForInstall();

// Unknown barcodes, ratings and refund requests left from earlier go to the API when the app opens
// online (iOS has no Background Sync). Only loaded when something is waiting, so Dexie stays out of first load.
function flushQueuedBarcodes(): void {
  if (localStorage.getItem('skipa.unknownBarcodesWaiting') === '1')
    void import('./features/scan/unknown-outbox.ts')
      .then((m) => m.flushUnknownBarcodes())
      .catch(() => undefined);
  // Ratings and refund requests made offline go the same way.
  if (localStorage.getItem('skipa.mutationsWaiting') === '1')
    void import('./features/outbox/mutations.ts')
      .then((m) => m.flushMutations())
      .catch(() => undefined);
}
window.addEventListener('online', flushQueuedBarcodes);
setTimeout(flushQueuedBarcodes, 3_000);

async function boot(): Promise<void> {
  // Mocks only in development builds with VITE_USE_MOCKS=true; the import is compiled out otherwise.
  if (import.meta.env.DEV && import.meta.env.VITE_USE_MOCKS === 'true') {
    const { startBrowserMocks } = await import('@skipa/mocks/browser');
    await startBrowserMocks(import.meta.env);
  }
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    const { registerSW } = await import('virtual:pwa-register');
    // registerType "prompt": the new version waits and applies on next launch (brief §10).
    registerSW({ immediate: false });
  }
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient);
  const root = document.getElementById('root');
  if (root === null) return;
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <RouterProvider router={router} />
        </SessionProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
}

void boot();
