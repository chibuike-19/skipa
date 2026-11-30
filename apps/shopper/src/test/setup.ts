// Loaded before every test file.
// Dexie reads indexedDB when it is imported.
import 'fake-indexeddb/auto';
import { vi } from 'vitest';

// The test browser has no camera, and the barcode reader's WebAssembly would be fetched from the
// network: the reader is stubbed, and items are typed through the same lookup.
vi.mock('../features/scan/detector.ts', () => ({
  createDetector: () => Promise.reject(new Error('no barcode reader in tests')),
  warmUpDetector: () => undefined,
}));
