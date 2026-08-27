import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import corpus from '../scripts/runtime-pins/corpus.json';
import {
  ExtractionError,
  extractAll,
  extractAlpineVersion,
  extractDispatchFields,
  extractHooks,
  extractMagics,
  extractWireAliases,
} from '../scripts/runtime-pins/extract.mjs';

const FIXTURES = ['3.0.0', '3.8.6', '4.0.0', '4.4.2'] as const;

const excerpt = (version: string): string =>
  readFileSync(resolve(__dirname, `fixtures/runtime-bundles/${version}.js`), 'utf8');

type Release = (typeof corpus)['releases'][keyof (typeof corpus)['releases']];
const releases = corpus.releases as Record<string, Release>;
const majorOf = (version: string): number => Number(version.split('.')[0]);

describe('runtime-pin extractors (M5.4 §1)', () => {
  // The excerpt is only useful while it still represents the bundle it came
  // from. Comparing against the corpus — which was built from the FULL file —
  // is what keeps a trimmed fixture from quietly becoming a different input.
  it.each(FIXTURES)('extracts %s exactly as the full bundle did', (version) => {
    expect(extractAll(excerpt(version))).toStrictEqual({
      alpine: releases[version]!.alpine,
      magics: releases[version]!.magics,
      lifecycle: releases[version]!.lifecycle,
      hooks: releases[version]!.hooks,
      wireAliases: releases[version]!.wireAliases,
      wireProperties: releases[version]!.wireProperties,
      dispatchFields: releases[version]!.dispatchFields,
      detect: releases[version]!.detect,
    });
  });

  it('reads the two majors apart on the sets that actually differ', () => {
    expect(extractAll(excerpt('3.8.6')).dispatchFields).toStrictEqual(['name', 'params', 'self', 'to']);
    expect(extractAll(excerpt('4.4.2')).dispatchFields).toStrictEqual([
      'component', 'el', 'name', 'params', 'ref', 'self',
    ]);
  });
});

// Finding 6: the bundler renames `trigger` to `trigger2` from 3.5.0 on, so a
// pattern anchored on the identifier silently matches nothing from then on —
// and an empty set reads exactly like "no drift". Every extractor must treat
// "found nothing" as its own failure, never as a result.
describe('extractors fail loudly rather than returning an empty set', () => {
  it('throws when the hook pattern matches nothing', () => {
    const stripped = excerpt('4.4.2').replace(/\btrigger(?:Async)?\d*\(/g, 'renamedCall(');
    expect(() => extractHooks(stripped)).toThrow(ExtractionError);
  });

  it('throws when the magic pattern matches nothing', () => {
    expect(() => extractMagics('// a bundle shaped differently')).toThrow(ExtractionError);
  });

  it('throws when the alias block is gone rather than reporting no aliases', () => {
    const stripped = excerpt('3.8.6').replace('var aliases = {', 'var somethingElse = {');
    expect(() => extractWireAliases(stripped)).toThrow(ExtractionError);
  });

  it('throws when the dispatch destructure is gone', () => {
    const stripped = excerpt('4.4.2').replace('dispatches.forEach(({', 'entries.forEach(({');
    expect(() => extractDispatchFields(stripped)).toThrow(ExtractionError);
  });

  it('throws on an ambiguous Alpine version rather than picking one', () => {
    expect(() => extractAlpineVersion('version: "3.16.3" … version: "9.9.9"')).toThrow(ExtractionError);
    expect(() => extractAlpineVersion('no version here')).toThrow(ExtractionError);
  });

  it('names what it could not extract, so a failing build says which pattern died', () => {
    expect(() => extractMagics('')).toThrow(/Alpine magic names/);
    expect(() => extractHooks('')).toThrow(/hook names/);
  });
});

describe('the corpus itself (every published 3.x/4.x release)', () => {
  const versions = Object.keys(releases);

  it('covers both majors', () => {
    expect(versions.filter((version) => majorOf(version) === 3).length).toBeGreaterThan(80);
    expect(versions.filter((version) => majorOf(version) === 4).length).toBeGreaterThan(20);
  });

  // ADR-0009 §2: v4 KEEPS Livewire.hook, so detectVersion must test the
  // specific surface first. Pinned here against the whole published history
  // rather than against whichever two releases the demos happen to pin.
  it('confirms interceptRequest separates the majors and hook does not', () => {
    for (const [version, release] of Object.entries(releases)) {
      expect(release.detect.hook, `${version} fires no commit hook`).toBe(true);
      expect(release.detect.interceptRequest, `${version} interceptRequest`).toBe(majorOf(version) === 4);
    }
  });

  it('records a plausible, complete fact set for every release', () => {
    for (const [version, release] of Object.entries(releases)) {
      expect(release.alpine, version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(release.magics.length, version).toBeGreaterThanOrEqual(13);
      expect(release.lifecycle.length, version).toBeGreaterThanOrEqual(10);
      expect(release.dispatchFields, version).toContain('name');
      expect(release.digest, version).toMatch(/^[0-9a-f]{12}$/);
    }
  });

  // ADR-0010: sizes are byte lengths of the served file. A compressed length
  // would be smaller, server-dependent, and useless — and it is the mistake
  // the builder is written to make, so it is worth an assertion here too.
  it('records byte lengths, never compressed lengths', () => {
    for (const [version, release] of Object.entries(releases)) {
      expect(release.sizes.js, version).toBeGreaterThan(200_000);
      for (const size of Object.values(release.sizes)) {
        expect(Number.isInteger(size), version).toBe(true);
        expect(size, version).toBeGreaterThan(0);
      }
    }
  });
});
