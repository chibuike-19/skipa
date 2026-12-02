// Brand image pipeline (BR-05): any JPEG, PNG, WebP or SVG up to 10 MB becomes a WebP within the
// size limit (logos ≤ 50 KB, cover ≤ 150 KB), metadata stripped, orientation applied. Quality is
// stepped down first, then the dimensions, until the file fits.
import { createHash } from 'node:crypto';

import sharp from 'sharp';

export const ASSET_KINDS = ['logo_square', 'logo_wide', 'cover'] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

interface Rule {
  maxBytes: number;
  width: number;
  height: number;
}

/** Bounding boxes keep the aspect ratio (fit inside); small images are never enlarged. */
export const ASSET_RULES: Readonly<Record<AssetKind, Rule>> = {
  logo_square: { maxBytes: 50_000, width: 512, height: 512 },
  logo_wide: { maxBytes: 50_000, width: 960, height: 320 },
  cover: { maxBytes: 150_000, width: 1440, height: 720 },
};

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const FORMATS = new Set(['jpeg', 'png', 'webp', 'svg']);
const QUALITIES = [82, 72, 62, 52, 42];

export class ImageError extends Error {
  override name = 'ImageError';
}

export interface ProcessedImage {
  body: Buffer;
  width: number;
  height: number;
  /** First 12 hex characters of the WebP's SHA-256, for the immutable key. */
  hash: string;
}

export async function processImage(input: Buffer, kind: AssetKind): Promise<ProcessedImage> {
  if (input.length === 0) throw new ImageError('the file is empty');
  if (input.length > MAX_UPLOAD_BYTES) throw new ImageError('the file is over 10 MB');
  const options = { limitInputPixels: 40_000_000, failOn: 'error' as const };
  let format: string;
  try {
    ({ format } = await sharp(input, options).metadata());
  } catch {
    throw new ImageError('this file is not an image we can read');
  }
  if (!FORMATS.has(format)) throw new ImageError('use a JPEG, PNG, WebP or SVG image');

  const rule = ASSET_RULES[kind];
  let width = rule.width;
  let height = rule.height;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    for (const quality of QUALITIES) {
      const { data, info } = await sharp(input, options)
        .rotate()
        .resize({ width, height, fit: 'inside', withoutEnlargement: true })
        .webp({ quality, effort: 4 })
        .toBuffer({ resolveWithObject: true });
      if (data.length <= rule.maxBytes)
        return {
          body: data,
          width: info.width,
          height: info.height,
          hash: createHash('sha256').update(data).digest('hex').slice(0, 12),
        };
    }
    width = Math.round(width * 0.75);
    height = Math.round(height * 0.75);
  }
  throw new ImageError('this image is too detailed to fit the size limit; try a simpler one');
}
