// Loaded before every test file.
// Dexie reads indexedDB when it is imported.
import 'fake-indexeddb/auto';
import { configure } from '@testing-library/react';
import { vi } from 'vitest';

// Screens wait on the mocks, the outbox and IndexedDB. Testing Library's 1 s default for find* and
// waitFor was too short on busy CI runners (scan.test and tours.test failed waiting for
// "Start scanning" and "We can’t find a camera", 3 Dec); 5 s costs nothing when a test passes.
configure({ asyncUtilTimeout: 5_000 });

// The test browser has no camera, and the barcode reader's WebAssembly would be fetched from the
// network: the reader is stubbed, and items are typed through the same lookup.
vi.mock('@skipa/scan/detector', () => ({
  createDetector: () => Promise.reject(new Error('no barcode reader in tests')),
  warmUpDetector: () => undefined,
}));

// happy-dom keeps its own HTTP cache and throws on a 304 it holds no copy of (the catalogue's
// sinceVersion answer). Browsers don't; tests opt out of happy-dom's cache.
const realFetch = globalThis.fetch;
globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const request = new Request(input, init);
  request.headers.set('Cache-Control', 'no-cache');
  return realFetch(request);
};
