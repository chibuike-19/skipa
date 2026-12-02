import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { ASSET_RULES, ImageError, processImage } from './images.ts';

describe('processImage (BR-05)', () => {
  it('renders an SVG logo to WebP inside its box, never enlarged', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="500"><rect width="2000" height="500" fill="#7A1F4A"/></svg>',
    );
    const wide = await processImage(svg, 'logo_wide');
    expect(wide).toMatchObject({ width: 960, height: 240 });
    expect(wide.body.length).toBeLessThanOrEqual(ASSET_RULES.logo_wide.maxBytes);
    expect((await sharp(wide.body).metadata()).format).toBe('webp');
    expect(wide.hash).toMatch(/^[0-9a-f]{12}$/);

    const small = await sharp({
      create: { width: 40, height: 40, channels: 3, background: '#F2B705' },
    })
      .png()
      .toBuffer();
    expect(await processImage(small, 'logo_square')).toMatchObject({ width: 40, height: 40 });
  });

  it('refuses empty files, non-images and formats outside the list', async () => {
    await expect(processImage(Buffer.alloc(0), 'cover')).rejects.toThrow(ImageError);
    await expect(processImage(Buffer.from('hello'), 'cover')).rejects.toThrow(ImageError);
    const gif = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#000' } })
      .gif()
      .toBuffer();
    await expect(processImage(gif, 'cover')).rejects.toThrow(/JPEG, PNG, WebP or SVG/);
  });
});
