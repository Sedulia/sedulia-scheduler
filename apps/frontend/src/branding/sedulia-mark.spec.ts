// The S. mark: the vendored brand SVGs are the brand files byte for byte, and the pages that show the product name show the mark.
import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SeduliaMark, markFiles, markClearSpace } from '../components/ui/sedulia-mark';
import { LogoTextComponent } from '../components/ui/logo-text.component';
import { Logo } from '../components/new-layout/logo';

const FRONTEND = join(__dirname, '..', '..');
const BRAND = join(FRONTEND, 'public');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

// sha256 of each brand source file (brand/sedulia/src), recorded here so the copy carries the source hash
const SOURCE_SHA: Record<string, string> = {
  'sedulia-mark-light.svg': '17fc05e945debb418f1a425b479b5447a5780b3bd520799515228c8c980e2b00',
  'sedulia-mark-dark.svg': 'c39ef72da5c78e08e3ae1fdbb01993fdde5afb2063b02c486c9a7a97166c2039',
  'sedulia-mark-small-light.svg': 'c0ea103c09baec17ea8e64e7db81cd321a6fb94c91675ef3516e42878b08d90f',
  'sedulia-mark-small-dark.svg': '5933178c7b80c86492a20f290454a7871464adff4563761893fa7affee6c0ec6',
};

describe('the vendored mark files', () => {
  const recorded = Object.fromEntries(
    readFileSync(join(BRAND, 'sedulia-mark.sha256'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => l.split(/\s+/).reverse() as [string, string])
  );
  it.each(Object.keys(SOURCE_SHA))('%s equals the hash beside it and the brand source hash', (name) => {
    const h = sha(readFileSync(join(BRAND, name)));
    expect(h).toBe(recorded[name]);
    expect(h).toBe(SOURCE_SHA[name]);
  });
  it('lists exactly the four files', () => {
    expect(Object.keys(recorded).sort()).toEqual(Object.keys(SOURCE_SHA).sort());
  });
});

describe('the mark on the pages', () => {
  const html = (el: React.ReactElement) => renderToStaticMarkup(el);

  it('uses the light file under the light class and the dark file under the dark class', () => {
    const out = html(React.createElement(SeduliaMark, { size: 40 }));
    expect(out).toMatch(/data-testid="sedulia-mark-light"[^>]*src="\/sedulia-mark-light\.svg"|src="\/sedulia-mark-light\.svg"[^>]*data-testid="sedulia-mark-light"/);
    expect(out).toMatch(/src="\/sedulia-mark-dark\.svg"/);
    expect(out).toMatch(/class="block dark:hidden"/);
    expect(out).toMatch(/class="hidden dark:block"/);
    expect(readFileSync(join(FRONTEND, 'tailwind.config.cjs'), 'utf8')).toMatch(/darkMode:\s*'class'/);
  });

  it('keeps one dot diameter of clear space on every side, measured from the vendored svg', () => {
    // dot diameter as a share of the 1000 unit box: 2 x circle r x the group scale
    const share = (file: string) => {
      const svg = readFileSync(join(BRAND, file), 'utf8');
      const r = Number(/<circle[^>]* r="([\d.]+)"/.exec(svg)![1]);
      const k = Number(/scale\(([\d.]+)\)/.exec(svg)![1]);
      return (2 * r * k) / 1000;
    };
    for (const size of [44, 72, 32, 20]) {
      const file = size < 24 ? 'sedulia-mark-small-light.svg' : 'sedulia-mark-light.svg';
      expect(Math.abs(markClearSpace(size) - share(file) * size)).toBeLessThanOrEqual(0.5);
      expect(html(React.createElement(SeduliaMark, { size }))).toContain(`margin:${markClearSpace(size)}px`);
    }
  });

  it('switches to the small drawing under 24 px', () => {
    expect(markFiles(23).light).toBe('/sedulia-mark-small-light.svg');
    expect(markFiles(23).dark).toBe('/sedulia-mark-small-dark.svg');
    expect(markFiles(24).light).toBe('/sedulia-mark-light.svg');
  });

  it('renders the mark next to the name on the sign in logo', () => {
    const out = html(React.createElement(LogoTextComponent));
    expect(out).toContain('data-testid="sedulia-mark"');
    expect(out.indexOf('data-testid="sedulia-mark"')).toBeLessThan(out.indexOf('Sedulia Social'));
  });

  it('renders the mark in the app shell logo', () => {
    expect(html(React.createElement(Logo))).toContain('data-testid="sedulia-mark"');
  });

  it('is placed in the sign in layout (form card and hero), the shell and the preview header', () => {
    const read = (...p: string[]) => readFileSync(join(FRONTEND, 'src', ...p), 'utf8');
    const auth = read('app', '(app)', 'auth', 'layout.tsx');
    expect(auth).toMatch(/<LogoTextComponent \/>/);
    expect(auth).toMatch(/<SeduliaMark size=\{72\}[^>]*\/>/);
    expect(read('components', 'new-layout', 'layout.component.tsx')).toMatch(/<Logo \/>/);
    expect(read('app', '(app)', '(preview)', 'p', '[id]', 'page.tsx')).toMatch(/<LogoTextComponent \/>/);
  });
});
