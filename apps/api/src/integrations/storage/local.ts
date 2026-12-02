// Brand images on local disk (local development and tests): FILES_DIR/brand-assets/<key>. In
// local mode the API serves them at /dev-assets/<key> (see branding/routes.ts).
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, normalize, sep } from 'node:path';

import type { AssetStore } from './types.ts';

export class LocalAssetStore implements AssetStore {
  readonly kind = 'local' as const;
  readonly root: string;

  constructor(filesDir: string) {
    this.root = join(filesDir, 'brand-assets');
  }

  /** The file for a key, or undefined if the key would leave the folder. */
  pathOf(key: string): string | undefined {
    const path = normalize(join(this.root, key));
    return path.startsWith(this.root + sep) ? path : undefined;
  }

  async put(key: string, body: Buffer): Promise<void> {
    const path = this.pathOf(key);
    if (path === undefined) throw new Error('asset key outside the store');
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body, { mode: 0o644 });
  }
}
