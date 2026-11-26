// Quiet Precision: the theme layer is the brand tokens and nothing else.
//   * the vendored copy of brand/sedulia/tokens.json matches its recorded hash (a token change shows as a diff of the copy);
//   * colors.scss is exactly what scripts/sedulia-theme.mjs makes from the copy, and each --sed-* color, type and radius equals the source;
//   * the shell, composer and sign in pairs meet the contrast floor the tokens declare;
//   * no Postiz purple is left in the theme layer or in the class names.
// Run from the repository root: pnpm exec jest -c apps/frontend/jest.config.cjs src/theme
import { createHash } from 'crypto';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

const FRONTEND = join(__dirname, '..', '..');
const tokens = JSON.parse(readFileSync(join(__dirname, 'sedulia-tokens.json'), 'utf8'));
const map = JSON.parse(readFileSync(join(__dirname, 'sedulia-theme.map.json'), 'utf8'));
const scss = readFileSync(join(FRONTEND, 'src', 'app', 'colors.scss'), 'utf8');

const block = (mode: 'light' | 'dark') => {
  const start = scss.indexOf(`  .${mode} {`);
  return scss.slice(start, scss.indexOf('\n  }', start));
};
const declared = (mode: 'light' | 'dark', name: string) =>
  new RegExp(`--${name}: ([^;]+);`).exec(block(mode))?.[1];

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const hex = (mode: 'light' | 'dark', name: string) => tokens.tokens.find((t: any) => t.name === name)[mode];

describe('vendored tokens', () => {
  it('match the recorded hash of brand/sedulia/tokens.json', () => {
    const recorded = readFileSync(join(__dirname, 'sedulia-tokens.json.sha256'), 'utf8').trim();
    expect(createHash('sha256').update(readFileSync(join(__dirname, 'sedulia-tokens.json'))).digest('hex')).toBe(recorded);
  });
});

describe('the theme layer', () => {
  it('carries every token color for both modes, equal to the source', () => {
    for (const mode of ['light', 'dark'] as const) {
      for (const t of tokens.tokens) expect(declared(mode, `sed-${t.name}`)).toBe(t[mode]);
    }
  });

  it('carries the focus block, the type stacks and the radii of the design (section 4.3)', () => {
    expect(scss).toContain(`--sed-focus-width: ${tokens.focus.width};`);
    expect(scss).toContain(`--sed-focus-offset: ${tokens.focus.offset};`);
    expect(declared('light', 'sed-focus')).toBe(`var(--sed-${tokens.focus.color})`);
    expect(map.type.display).toBe('"Helvetica Neue", Helvetica, Arial, sans-serif');
    expect(map.type.text).toBe('system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif');
    expect(scss).toContain(`--sed-font-display: ${map.type.display};`);
    expect(scss).toContain(`--sed-font-text: ${map.type.text};`);
    expect([map.radius.small, map.radius.control, map.radius.row, map.radius.panel]).toEqual(['8px', '12px', '16px', '24px']);
    for (const k of ['small', 'control', 'row', 'panel']) expect(scss).toContain(`--sed-radius-${k}: ${map.radius[k]};`);
  });

  it('is exactly what the generator writes', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { render } = require(join(FRONTEND, 'scripts', 'sedulia-theme.cjs'));
    expect(scss).toBe(render());
  });

  it('keeps the app variables on tokens, not on hard coded colors (social previews excepted)', () => {
    for (const mode of ['light', 'dark'] as const) {
      const lines = block(mode).split('\n').filter((l) => /--(new|color)-/.test(l));
      for (const l of lines) {
        const m = /(--[\w-]+): (#[0-9a-fA-F]{3,8});/.exec(l);
        if (m) expect(['--color-custom10', '--color-custom25', '--color-custom26', '--color-custom27', '--color-custom46']).toContain(m[1]);
      }
    }
  });
});

describe('the email theme', () => {
  const email = readFileSync(join(FRONTEND, '..', '..', 'libraries', 'nestjs-libraries', 'src', 'services', 'email.theme.ts'), 'utf8');
  it('holds the light token values', () => {
    for (const t of tokens.tokens) expect(email).toContain(`"${t.name}": "${t.light}"`);
  });
  it('writes font names with single quotes, since they sit inside style attributes', () => {
    const fonts = email.split('\n').filter((l) => /^  font/.test(l));
    expect(fonts).toHaveLength(2);
    for (const l of fonts) expect(l.slice(l.indexOf(': ') + 2).slice(1, -2)).not.toContain('"');
  });
});

describe('contrast at the tokens floor', () => {
  it('meets each pair the tokens declare', () => {
    for (const c of tokens.contrast) {
      for (const mode of ['light', 'dark'] as const) {
        if (c[mode] === undefined) continue;
        expect(ratio(hex(mode, c.fg), hex(mode, c.bg))).toBeGreaterThanOrEqual(c[mode] - 0.1);
      }
    }
  });

  // The pairs the shell, the composer and the sign in page actually draw (variables of colors.scss resolved to tokens).
  const resolveVar = (mode: 'light' | 'dark', name: string): string => {
    const v = declared(mode, name)!;
    const m = /^var\(--sed-([\w-]+)\)$/.exec(v);
    if (m) return hex(mode, m[1]);
    const n = /^var\((--[\w-]+)\)$/.exec(v);
    return n ? resolveVar(mode, n[1].slice(2)) : v;
  };
  const PAIRS: Array<[string, string, number, string]> = [
    ['--new-btn-text', '--new-bgColor', 4.5, 'body text on the page'],
    ['--new-btn-text', '--new-bgColorInner', 4.5, 'text on a form or the composer'],
    ['--new-textItemBlur', '--new-bgColor', 4.5, 'supporting text on the page'],
    ['--new-textItemBlur', '--new-bgColorInner', 4.5, 'supporting text on a form'],
    ['--new-table-text', '--new-table-header', 4.5, 'table text on its header'],
    ['--new-textItemFocused', '--new-boxFocused', 4.5, 'the selected menu item'],
    ['--new-btn-text', '--new-btn-simple', 4.5, 'a quiet button label'],
  ];
  for (const mode of ['light', 'dark'] as const) {
    for (const [fg, bg, floor, what] of PAIRS) {
      it(`${what} (${mode}): ${fg} on ${bg}`, () => {
        expect(ratio(resolveVar(mode, fg.slice(2)), resolveVar(mode, bg.slice(2)))).toBeGreaterThanOrEqual(floor);
      });
    }
    it(`a filled control reads (${mode}): canvas text on ink`, () => {
      expect(ratio(hex(mode, 'canvas'), hex(mode, 'ink'))).toBeGreaterThanOrEqual(4.5);
    });
    it(`input edges hold 3 to 1 on a surface (${mode})`, () => {
      expect(ratio(hex(mode, 'edge'), hex(mode, 'surface'))).toBeGreaterThanOrEqual(3);
    });
  }
});

describe('no Postiz purple', () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });
  const files = [...walk(join(FRONTEND, 'src')), ...walk(join(FRONTEND, '..', '..', 'libraries', 'react-shared-libraries', 'src'))].filter(
    (f) => /\.(tsx?|scss)$/.test(f) && !/\.spec\./.test(f) && !f.endsWith('polonto.css')
  );
  const PURPLE = /#(612bd3|612ad5|fc69ff|5520cb|d82d7e|aa0fa4|7b3ff2|7236f1|8155dd|7950f2|832ad5|4f46e5)\b/i;
  it('is gone from the sources', () => {
    const hits = files.filter((f) => PURPLE.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });
  it('is gone from the theme', () => {
    expect(PURPLE.test(scss)).toBe(false);
  });
  it('does not default to the dark theme', () => {
    const layout = readFileSync(join(FRONTEND, 'src', 'app', '(app)', 'layout.tsx'), 'utf8');
    expect(layout).toContain("'light text-primary !bg-primary'");
    expect(readFileSync(join(FRONTEND, 'src', 'components', 'layout', 'mode.component.tsx'), 'utf8')).toContain("useCookie('mode', 'light')");
  });
});
