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
import { checkClosedSet, checkRegisteredHooks } from '../scripts/runtime-pins/rules.mjs';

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
      specialEffects: releases[version]!.specialEffects,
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
  // `effects` is an OPEN record — a new key is serialized generically and
  // needs no change here. These four are the ones lifted out of that path, so
  // a rename of one is silent: redirects would simply stop being reported.
  it('confirms every specially-handled response effect still exists', () => {
    for (const [version, release] of Object.entries(releases)) {
      const { specialEffects } = release;
      expect(specialEffects.html, version).toBe(true);
      expect(specialEffects.redirect, version).toBe(true);
      expect(specialEffects.redirectUsingNavigate, version).toBe(true);
      expect(specialEffects.download, version).toBe(true);
      expect(specialEffects.downloadFields, version).toContain('name');
      expect(specialEffects.downloadFields, version).toContain('contentType');
    }
  });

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

// The three directions of M5.4 §2, on a synthetic corpus so each rule is
// exercised in isolation rather than inferred from the real one passing.
describe('the three comparison rules (M5.4 §2)', () => {
  const synthetic = {
    '3.0.0': { magics: ['$a', '$b'] },
    '3.1.0': { magics: ['$a', '$b', '$late'] },
    '4.0.0': { magics: ['$a', '$b', '$late'] },
  };
  const check = (ours: string[], extras?: Record<string, string>) =>
    checkClosedSet({
      label: 'MAGICS',
      ours: new Set(ours),
      releases: synthetic,
      factOf: (release) => release.magics,
      extras,
    });

  it('rule 1: a name the runtime has and we do not is a failure, named with its release', () => {
    const { failures } = check(['$a', '$b']);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("'$late' (since 3.1.0)");
  });

  it('rule 2: a name of ours absent from OLDER releases passes, and is reported', () => {
    const { failures, notes } = check(['$a', '$b', '$late']);
    expect(failures).toStrictEqual([]);
    expect(notes.some((note) => note.includes("'$late' exists from 3.1.0"))).toBe(true);
  });

  it('rule 3: a name of ours absent from the NEWEST release is a failure', () => {
    const { failures } = check(['$a', '$b', '$late', '$gone']);
    expect(failures.every((failure) => failure.includes("'$gone'"))).toBe(true);
    expect(failures.length).toBeGreaterThan(0);
  });

  it('rule 3 skips a deliberate extra, so a documented denial is not a removal', () => {
    const { failures } = check(['$a', '$b', '$late', '$ours'], { $ours: 'never published as such' });
    expect(failures).toStrictEqual([]);
  });

  it('scopes to the majors it is given, so a per-major denylist is not cross-checked', () => {
    const perMajor = checkClosedSet({
      label: 'MAGICS',
      ours: new Set(['$a', '$b']),
      releases: synthetic,
      factOf: (release) => release.magics,
      majors: [4],
    });
    expect(perMajor.failures[0]).toContain('(since 4.0.0)');
  });
});

describe('registered hook names (M5.4 §2, the reverse direction)', () => {
  const releases = {
    '3.0.0': { hooks: ['commit', 'morph'] },
    '3.6.0': { hooks: ['commit', 'morph', 'morphed'] },
  };

  it('fails on a hook the newest release does not fire — it would never be called', () => {
    const { failures } = checkRegisteredHooks({
      names: ['commit', 'imaginary'],
      releases,
      major: 3,
      source: 'v3/index.ts',
    });
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("'imaginary'");
  });

  // ADR-0009 §5: a feature that is absent on an older runtime is a loss the
  // user must be able to see, so the rule surfaces it rather than staying quiet.
  it('reports the release a hook became available, rather than passing silently', () => {
    const { failures, notes } = checkRegisteredHooks({
      names: ['morphed'],
      releases,
      major: 3,
      source: 'v3/index.ts',
    });
    expect(failures).toStrictEqual([]);
    expect(notes[0]).toContain("'morphed' exists from 3.6.0");
  });
});

/**
 * The docs state two behavioural floors by release number. Those numbers come
 * from the corpus, so they can go stale the same way a hand-maintained set
 * can — which is the failure this milestone exists to remove. Deriving them
 * here and requiring the prose to match closes that loop.
 */
describe('the floors docs/installation.md states', () => {
  const installation = readFileSync(resolve(__dirname, '../docs/installation.md'), 'utf8');
  const v3 = Object.keys(releases)
    .filter((version) => majorOf(version) === 3)
    .sort((a, b) => {
      const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)];
      return x[0]! - y[0]! || x[1]! - y[1]! || x[2]! - y[2]!;
    });

  const firstWith = (has: (release: Release) => boolean): string =>
    v3.find((version) => has(releases[version]!))!;

  it('names the release where navigate lifecycle rows became possible', () => {
    const since = firstWith((release) => release.lifecycle.includes('livewire:navigate'));
    expect(installation).toContain(since);
    expect(installation).toMatch(new RegExp(`${since.replace(/\./g, '\\.')}[\\s\\S]{0,120}navigate`));
  });

  it('names the release where morph durations became possible', () => {
    const since = firstWith((release) => release.hooks.includes('morphed'));
    expect(installation).toContain(since);
    expect(installation).toMatch(new RegExp(`${since.replace(/\./g, '\\.')}[\\s\\S]{0,120}[Mm]orph`));
  });

  // The gate ADR-0009 rejects: Livewire publishes no version to the browser,
  // so a minimum-version requirement would be a claim we cannot check.
  it('states no minimum Livewire version as a requirement', () => {
    // Quoted spans are stripped: the page names the gate ADR-0009 rejects in
    // order to reject it, and discussing a claim is not making one.
    const requirements = installation
      .slice(0, installation.indexOf('## From the browser stores'))
      .replace(/"[^"]*"/g, '');
    expect(requirements).not.toMatch(/requires Livewire\s*[≥>]/i);
    // What it says in place of a minimum: a release that lacks something
    // costs one feature, never the panel.
    expect(requirements.replace(/\s+/g, ' ')).toContain(
      'that feature is missing and the rest of the panel works',
    );
  });
});
