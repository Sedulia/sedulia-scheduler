// The favicon a browser fetches is the Sedulia "S." mark: public/favicon.png and the 32 px frame of public/favicon.ico are
// byte for byte the committed brand asset (public/brand/favicon-32.png, taken from Sedulia/sedulia-web assets), and the ico
// holds 16, 32 and 48 px. TikTok's reviewer compared the app icon to the favicon; they must agree.
import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';

const PUBLIC = join(__dirname, '..', '..', 'public');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

// sha256 of public/brand/favicon-32.png as committed (sedulia-web assets/favicon-32.png)
const BRAND_32_SHA = 'ebd532fc85641a1b531f5d9403fe67e04cfc2f60ea3bb2e488360d281098f6ba';

describe('the favicon served is the Sedulia mark', () => {
  const brand = (n: number) => readFileSync(join(PUBLIC, 'brand', `favicon-${n}.png`));
  const png = readFileSync(join(PUBLIC, 'favicon.png'));
  const ico = readFileSync(join(PUBLIC, 'favicon.ico'));
  // the pixel width and height of a PNG, from its header
  const pngSize = (b: Buffer) => [b.readUInt32BE(16), b.readUInt32BE(20)];

  it('commits the brand assets it compares to, at their sizes, the 32 px one unchanged from sedulia-web', () => {
    expect(sha(brand(32))).toBe(BRAND_32_SHA);
    for (const n of [16, 32, 48]) expect(pngSize(brand(n))).toEqual([n, n]);
  });

  it('serves favicon.png with the hash of the committed 32 px asset', () => {
    expect(sha(png)).toBe(sha(brand(32)));
  });

  it('serves a favicon.ico of 16, 32 and 48 px whose every frame is its committed asset', () => {
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    const count = ico.readUInt16LE(4);
    const frames = Array.from({ length: count }, (_, i) => {
      const o = 6 + i * 16;
      const len = ico.readUInt32LE(o + 8);
      const off = ico.readUInt32LE(o + 12);
      const data = ico.subarray(off, off + len);
      return { size: pngSize(data)[0], dirSize: ico.readUInt8(o), data };
    });
    expect(frames.map((f) => f.size).sort((a, b) => a - b)).toEqual([16, 32, 48]);
    for (const f of frames) {
      expect(f.dirSize).toBe(f.size);
      expect(sha(f.data)).toBe(sha(brand(f.size)));
    }
  });

  it('is the brand mark in every frame: the red dot is present, not a black glyph on transparent', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { PNG } = require('pngjs');
    for (const n of [16, 32, 48]) {
      const img = PNG.sync.read(brand(n));
      let red = 0;
      let opaque = 0;
      for (let i = 0; i < img.data.length; i += 4) {
        const [r, g, b, a] = [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
        if (a > 200) opaque++;
        if (a > 200 && r > 180 && g < 90 && b < 90) red++;
      }
      expect(red).toBeGreaterThan(0);
      expect(opaque).toBeGreaterThan(n * n * 0.9);
    }
  });
});
