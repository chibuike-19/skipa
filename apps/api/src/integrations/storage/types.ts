// Public brand images (BR-05): stored under hashed, immutable keys and served from the assets
// domain (R2_PUBLIC_BASE_URL), cached by browsers for a year.
export interface AssetStore {
  readonly kind: 'r2' | 'local';
  put(key: string, body: Buffer, contentType: string): Promise<void>;
}

export const IMMUTABLE = 'public, max-age=31536000, immutable';
