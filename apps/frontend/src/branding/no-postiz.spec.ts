// Sedulia Social shows no Postiz to a person or a reviewer. This spec fails the frontend build (it is the `prebuild` script)
// when a user visible "Postiz" comes back: in a page title, a string literal, JSX text, an attribute, or a translation value.
// What a person cannot see is not checked: comments, import paths, the translation KEYS (code identifiers), file names.
// Everything else that must keep the word is on the explicit ALLOW list below, each entry with its reason.
// Run from the repository root:  pnpm exec jest -c apps/frontend/jest.config.cjs src/branding
import * as ts from 'typescript';
import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { join, relative } from 'path';

const FRONTEND = join(__dirname, '..', '..');
const ROOT = join(FRONTEND, '..', '..');
// The frontend, the shared libraries, and the server code whose strings reach a person (emails, error messages, tool text).
const SCAN_DIRS = [
  join(FRONTEND, 'src'),
  join(ROOT, 'libraries', 'react-shared-libraries', 'src'),
  join(ROOT, 'libraries', 'nestjs-libraries', 'src'),
  ...['backend', 'orchestrator', 'workers', 'cron', 'commands'].map((a) => join(ROOT, 'apps', a, 'src')),
].filter((d) => existsSync(d));
const PUBLIC = join(FRONTEND, 'public');

// Text that may keep the word, because it names a thing that exists under that name and renaming it would break it.
// A token is removed from the string before the check; the string must then be free of the word.
const ALLOW_TOKENS: { token: RegExp; reason: string }[] = [
  { token: /POSTIZ_[A-Z0-9_]+/g, reason: 'an environment variable name, shown in the API and CLI setup instructions' },
  { token: /npm install -g postiz\b/g, reason: 'the published npm package name of the command line tool' },
  { token: /gitroomhq\/postiz-agent/g, reason: 'the published skill repository the install command points at' },
  { token: /postiz upload/g, reason: 'the command of the command line tool, named in an MCP tool description' },
  { token: /postiz auth:login/g, reason: 'the command line tool installed by that package is called postiz' },
  // Link targets: an address is a destination, not a word a person reads, and these exist only under these names.
  { token: /https:\/\/github\.com\/Sedulia\/postiz-app/g, reason: 'the published fork: the AGPL source offer, a repository name' },
  { token: /https:\/\/(docs|affiliate)\.postiz\.com[^\s"'<]*/g, reason: 'upstream documentation and affiliate pages, link targets only' },
  { token: /https:\/\/(claude\.ai\/directory|cursor\.com\/marketplace)\/postiz/g, reason: 'directory listings of the upstream connector, link targets only' },
  { token: /https:\/\/www\.npmjs\.com\/package\/n8n-nodes-postiz/g, reason: 'an npm package page, link target only' },
  { token: /https:\/\/chromewebstore\.google\.com\/detail\/postiz\/[^\s"'<]*/g, reason: 'the browser extension store page, link target only' },
  { token: /postiz:\/\/integrations/g, reason: 'the browser extension deep link scheme' },
];

// Whole strings that may keep the word, by file (relative to the repository root) and the exact text.
const ALLOW_STRINGS: { file: string; text: string; reason: string }[] = [
  { file: 'apps/frontend/src/components/agents/agent.chat.tsx', text: 'postiz', reason: 'the name of the agent the chat runtime registers, a code identifier' },
  { file: 'apps/frontend/src/components/layout/dubAnalytics.tsx', text: 'postiz.pro', reason: 'a referral tracking domain, never rendered' },
  { file: 'apps/frontend/src/app/(app)/layout.tsx', text: 'postiz.com', reason: 'an analytics script attribute, never rendered' },
  { file: 'libraries/nestjs-libraries/src/sentry/initialize.sentry.ts', text: 'Postiz ', reason: 'error tracking label (template head), seen by operators in Sentry, never by a user' },
  { file: 'libraries/nestjs-libraries/src/integrations/social/tumblr.provider.ts', text: 'Postiz/1.0 (+https://postiz.com)', reason: 'HTTP User-Agent header sent to a vendor API, not shown to a person' },
  { file: 'libraries/nestjs-libraries/src/integrations/social/wordpress.provider.ts', text: 'Postiz/1.0 (+https://postiz.com)', reason: 'HTTP User-Agent header sent to a vendor API, not shown to a person' },
  { file: 'libraries/react-shared-libraries/src/sentry/initialize.sentry.next.basic.ts', text: 'Postiz Frontend', reason: 'error tracking label, seen by operators in Sentry, never by a user' },
];

const used = new Set<number>();

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    if (f === 'node_modules' || f === '.next') return [];
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const WORD = /postiz/i;
// Server code is full of lowercase identifiers (header names, URI schemes, agent and store names) that no person reads, and
// its prose says "Postiz" with a capital P, so in the server folders the check is the capitalised word only. The frontend and
// the translation files are checked case-insensitively.
const SERVER = /[\\/](nestjs-libraries|apps[\\/](backend|orchestrator|workers|cron|commands))[\\/]/;
const wordFor = (file: string) => (SERVER.test(file) ? /Postiz/ : WORD);

const hits = (file: string, text: string): string[] => {
  const rel = relative(ROOT, file);
  const idx = ALLOW_STRINGS.findIndex((a) => a.file === rel && a.text === text);
  if (idx >= 0) {
    used.add(idx);
    return [];
  }
  let rest = text;
  for (const a of ALLOW_TOKENS) rest = rest.replace(a.token, ' ');
  return wordFor(file).test(rest) ? [text] : [];
};

const sourceHits = (file: string): string[] => {
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const add = (t: string) => out.push(...hits(file, t));
  const visit = (n: ts.Node) => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isImportTypeNode(n)) return;
    if (ts.isCallExpression(n) && n.expression.getText() === 'require') return;
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) return;
    // t('translation_key', 'The visible fallback'): the key is a code identifier, the fallback is what a person reads.
    if (ts.isCallExpression(n) && n.expression.getText() === 't' && n.arguments.length > 0) {
      n.arguments.slice(1).forEach(visit);
      return;
    }
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) add(n.text);
    else if (ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) add(n.text);
    else if (ts.isJsxText(n)) add(n.text);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
};

const localeHits = (file: string): string[] => {
  const json = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
  return Object.values(json).flatMap((v) => (typeof v === 'string' ? hits(file, v) : []));
};

describe('no user visible Postiz', () => {
  const files = SCAN_DIRS.flatMap(walk);

  it('has no Postiz in any string, JSX text, attribute or page title of the frontend and shared libraries', () => {
    const found: Record<string, string[]> = {};
    for (const f of files) {
      if (/\.spec\.tsx?$/.test(f) || !/\.tsx?$/.test(f)) continue;
      const h = sourceHits(f);
      if (h.length) found[relative(ROOT, f)] = h;
    }
    expect(found).toEqual({});
  });

  it('has no Postiz in any translation value, in any language', () => {
    const found: Record<string, string[]> = {};
    for (const f of files) {
      if (!/translation\.json$/.test(f)) continue;
      const h = localeHits(f);
      if (h.length) found[relative(ROOT, f)] = h;
    }
    expect(found).toEqual({});
  });

  it('reads Sedulia Social in every page title that used to name the product', () => {
    const pages = files.filter((f) => /[\\/](page|layout)\.tsx$/.test(f) && /title:/.test(readFileSync(f, 'utf8')));
    expect(pages.length).toBeGreaterThan(8);
    for (const f of pages) {
      const src = readFileSync(f, 'utf8');
      if (/isGeneralServerSide\(\)\s*\?/.test(src)) {
        expect(src).toMatch(/isGeneralServerSide\(\)\s*\?\s*'Sedulia Social/);
      }
    }
  });

  it('shows the Sedulia mark on the preview page, not the Postiz logo file', () => {
    const src = readFileSync(join(FRONTEND, 'src', 'app', '(app)', '(preview)', 'p', '[id]', 'page.tsx'), 'utf8');
    expect(src).not.toMatch(/postiz\.svg/i);
    expect(src).toMatch(/Logo/);
  });

  it('serves no Postiz image or logo from public: not by name, not by content, not the old mark', () => {
    const pub = walk(PUBLIC);
    expect(pub.filter((f) => WORD.test(relative(PUBLIC, f)))).toEqual([]);
    // the Postiz mark's path heads, in any svg or script that is served
    const MARK = [/postiz/i, /M141\.5,?\s?33\.7/, /M41\.7953\s?5\.76801/];
    const bad = pub
      .filter((f) => /\.(svg|js|json|html|css)$/.test(f))
      .filter((f) => MARK.some((m) => m.test(readFileSync(f, 'utf8'))))
      .map((f) => relative(PUBLIC, f));
    expect(bad).toEqual([]);
    // no public/logo*.svg at all: the app draws the Sedulia mark in code (components/new-layout/logo.tsx)
    expect(pub.filter((f) => /logo.*\.svg$/.test(f))).toEqual([]);
  });

  it('keeps every allow list entry in use (a stale entry is a hole)', () => {
    // evaluated after the string scan above has run in this file
    ALLOW_STRINGS.forEach((_, i) => expect(used.has(i)).toBe(true));
  });

  it('keeps the AGPL Source code link pointing at the configured source, wording only', () => {
    const src = readFileSync(join(FRONTEND, 'src', 'components', 'layout', 'source.code.link.tsx'), 'utf8');
    expect(src).toMatch(/sourceCodeHref/);
    expect(src).toMatch(/href=\{href\}/);
    expect(existsSync(join(FRONTEND, 'src', 'components', 'layout', 'source.code.link.spec.ts'))).toBe(true);
  });
});
