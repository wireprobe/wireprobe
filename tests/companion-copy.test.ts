/**
 * Companion copy rules (M6.md M6.3 §3, M6.3 brief unit 5), checked against the
 * source with comments stripped — a comment is never something a reader sees,
 * and several comments quote the very phrases banned here.
 *
 * The rendered-view tests (server-view, panel-companion, validation-view)
 * assert what a given state shows; this file asserts what no state can show.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PHASE_LABEL } from '../src/entrypoints/panel/viewmodel/server';
import { NOT_OBSERVED_CAUSES } from '../src/entrypoints/panel/viewmodel/companion';

const ROOT = resolve(__dirname, '..');
const PANEL = join(ROOT, 'src/entrypoints/panel');

function walk(dir: string, match: RegExp): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path, match));
    else if (match.test(name)) out.push(path);
  }
  return out;
}

/** Template comments, block comments and line comments out; strings stay. */
function stripComments(source: string): string {
  return source
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

const read = (path: string): string => stripComments(readFileSync(path, 'utf8'));

/** Files whose every string is companion or mask copy. */
const COMPANION_FILES = [
  ...walk(join(PANEL, 'components/server'), /\.vue$/),
  join(PANEL, 'components/MaskToggle.vue'),
  join(PANEL, 'components/ValidationLines.vue'),
  join(PANEL, 'components/ui/MaskGlyph.vue'),
  join(PANEL, 'components/ui/MaskTag.vue'),
  join(PANEL, 'components/ui/MaskedText.vue'),
  join(PANEL, 'viewmodel/companion.ts'),
  join(PANEL, 'viewmodel/server.ts'),
  join(PANEL, 'viewmodel/mask.ts'),
  join(PANEL, 'viewmodel/validation.ts'),
  join(PANEL, 'views/ServerView.vue'),
];

/** Files that mix companion copy with Livewire copy, which may legitimately
 * say "not detected" (Livewire, Alpine). */
const MIXED_FILES = [
  'App.vue',
  'components/ComponentState.vue',
  'components/StateNode.vue',
  'views/DiagnosticsView.vue',
  'views/RequestsView.vue',
  'views/ComponentsView.vue',
].map((file) => join(PANEL, file));

const name = (path: string): string => relative(ROOT, path);

describe('companion copy — what it never says', () => {
  it('covers files that exist', () => {
    for (const file of [...COMPANION_FILES, ...MIXED_FILES]) expect(statSync(file).isFile(), name(file)).toBe(true);
  });

  it('never says "not installed" or "not detected" about the companion', () => {
    for (const file of COMPANION_FILES) {
      expect(read(file), name(file)).not.toMatch(/not installed|not detected/i);
    }
    for (const file of MIXED_FILES) {
      const text = read(file);
      expect(text, name(file)).not.toMatch(/not installed/i);
      for (const line of text.split('\n')) {
        if (/companion|server|package/i.test(line)) expect(line, name(file)).not.toMatch(/not detected/i);
      }
    }
  });

  it('offers the not-observed causes as possibilities, never a diagnosis', () => {
    for (const parts of NOT_OBSERVED_CAUSES) {
      const cause = parts.map((part) => (typeof part === 'string' ? part : part.code)).join('');
      expect(cause, cause).toMatch(/\bmay\b|\bcould\b/);
      expect(cause).not.toMatch(/not installed|not detected/i);
    }
  });

  it('names a gate denying in local among the causes — a defined gate applies there too', () => {
    const causes = NOT_OBSERVED_CAUSES.map((parts) =>
      parts.map((part) => (typeof part === 'string' ? part : part.code)).join(''),
    );
    const gate = causes.find((c) => c.includes('viewWireprobe'))!;
    expect(gate).toMatch(/may deny this user/);
    expect(gate).toMatch(/every environment, local included/);
    expect(gate).toMatch(/outside the local environment, none may be defined/);
  });

  it('sells nothing — no licensing, pricing or purchase words', () => {
    const selling = /\blicen[cs]e|\bpric(e|ing)\b|\bbuy\b|\bpurchase|\bupgrade\b|\bpremium\b|\bsubscribe\b|\btrial\b/i;
    for (const file of COMPANION_FILES) expect(read(file), name(file)).not.toMatch(selling);
  });

  it('presents no redaction step as what makes anything safe (rule 4)', () => {
    const claim = /\b(is|are|now|stays?) (safe|secure|private)\b|safe to share|\bprotects?\b/i;
    for (const file of COMPANION_FILES) expect(read(file), name(file)).not.toMatch(claim);
  });

  it('never shortens "net memory change" to "memory" (the request peak is its own figure)', () => {
    for (const file of [...COMPANION_FILES, join(PANEL, 'views/RequestsView.vue')]) {
      for (const [phrase] of read(file).matchAll(/\b[A-Za-z]+ memory\b/gi)) {
        expect(phrase.toLowerCase(), name(file)).toMatch(/^(net|peak) memory$/);
      }
    }
  });
});

describe('companion copy — exact wording', () => {
  it('names the phases exactly Mount, Hydrate, Updates, Actions, Render, View and Dehydrate', () => {
    expect(Object.values(PHASE_LABEL)).toEqual(['Mount', 'Hydrate', 'Updates', 'Actions', 'Render', 'Dehydrate']);
    const performance = read(join(PANEL, 'components/server/ServerPerformance.vue'));
    for (const label of ['Mount / Hydrate', 'Updates', 'Actions', 'Render', 'View', 'Dehydrate']) {
      expect(performance).toContain(`'${label}'`);
    }
  });

  it('carries every label §3 requires, in the source that renders it', () => {
    const all = COMPANION_FILES.map(read).join('\n');
    for (const phrase of [
      'N+1 suspected',
      'threshold',
      'withheld by the companion — framework credential table',
      'withheld by the companion — framework credential column',
      'withheld by application rule',
      'Net memory change',
      'incl. children',
      'timings unavailable — not reported by the companion',
      'not observed on this page',
      'It is not a security boundary',
    ]) {
      expect(all, phrase).toContain(phrase);
    }
  });

  it('never calls an application-rule row a framework table', () => {
    const companion = read(join(PANEL, 'viewmodel/companion.ts'));
    for (const line of companion.split('\n').filter((l) => l.includes('application rule'))) {
      expect(line).not.toMatch(/framework/);
    }
  });
});

describe('tier language (M8 §1e) — strings, comments and docs alike', () => {
  const files = [...walk(join(ROOT, 'src'), /\.(ts|vue|css|json|html)$/), ...walk(join(ROOT, 'docs'), /\.md$/)];
  // The companion is a public package: its repository may be named, and the
  // waiting Server tab links to it. No other repository of the organization
  // may be named: only the extension's and the companion's. (`@wireprobe/…`
  // is a package scope, not a repository.)
  const banned =
    /\bPro\b|\bpaid\b|(?<!@|wireprobe\/)wireprobe\/(?!(?:wireprobe|companion)(?![\w-]|\.\w))[\w.-]+/;

  it('appears nowhere in src/ or docs/', () => {
    const hits = files.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .map((line, index) => ({ line, at: `${name(file)}:${index + 1}` }))
        .filter(({ line }) => banned.test(line))
        .map(({ at, line }) => `${at}: ${line.trim()}`),
    );
    expect(hits).toEqual([]);
  });
});
