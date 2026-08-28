/**
 * Bundle-size runtime identity (M5.4 §10, ADR-0010).
 *
 * The rule the whole record turns on: this is a LOOKUP, never an inference.
 * A stale dictionary is safe precisely because an unknown size fails closed.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import corpus from '../scripts/runtime-pins/corpus.json';
import dictionary from '../src/entrypoints/panel/runtime-dictionary.json';
import {
  BUNDLE_FILENAMES,
  readLivewireAssetId,
  readLivewireBundleBytes,
} from '../src/shared/bundle-identity';
import {
  DICTIONARY_RELEASES,
  SMALLEST_KNOWN_BYTES,
  resolveRuntimeRelease,
} from '../src/entrypoints/panel/viewmodel/runtime-release';

type Release = { alpine: string; sizes: Record<string, number>; assetId?: string };
const releases = corpus.releases as unknown as Record<string, Release>;
const bySize = dictionary.bySize as Record<string, string[]>;
const byAssetId = dictionary.byAssetId as Record<string, string[]>;

describe('the shipped dictionary', () => {
  it('is derived from the corpus and covers every release', () => {
    expect(DICTIONARY_RELEASES).toBe(Object.keys(releases).length);
    for (const [version, release] of Object.entries(releases)) {
      for (const size of Object.values(release.sizes)) {
        expect(bySize[String(size)], `${version} size ${size}`).toContain(version);
      }
    }
  });

  // ADR-0010's central measurement: byte length separates 218 of 220 bundles.
  // If this ever regressed badly the feature would still be honest, but the
  // ranges would widen — so the ratio is worth pinning.
  it('resolves the overwhelming majority of sizes to a single runtime', () => {
    const groups = Object.values(bySize);
    const ambiguous = groups.filter(
      (group) => new Set(group.map((version) => releases[version]!.alpine)).size > 1,
    );
    expect(groups.length).toBeGreaterThan(200);
    expect(ambiguous.length).toBe(0);
  });
});

describe('resolving a release from a byte length', () => {
  const exactSize = Number(
    Object.keys(bySize).find((size) => bySize[size]!.length === 1),
  );
  const exactRelease = bySize[String(exactSize)]![0]!;

  it('names the release for a size only one release carries', () => {
    const resolved = resolveRuntimeRelease(exactSize, releases[exactRelease]!.alpine);
    expect(resolved).toStrictEqual({ kind: 'exact', release: exactRelease });
  });

  it('renders a byte-identical group as a range, never as one of its members', () => {
    const groupSize = Number(Object.keys(bySize).find((size) => bySize[size]!.length > 1));
    const group = bySize[String(groupSize)]!;
    const resolved = resolveRuntimeRelease(groupSize, releases[group[0]!]!.alpine);
    expect(resolved.kind).toBe('range');
    if (resolved.kind !== 'range') return;
    expect(resolved.releases).toStrictEqual(group);
    expect(resolved.label).toBe(`${group[0]}–${group[group.length - 1]}`);
  });

  // The property that makes a dictionary stale-by-construction safe to ship.
  it('fails closed on a size it does not know, rather than picking a neighbour', () => {
    for (const size of [exactSize + 1, 999_999_999]) {
      const resolved = resolveRuntimeRelease(size, null);
      expect(resolved.kind, String(size)).toBe('unmatched');
      // The size is carried so a reader can look it up instead of guessing.
      if (resolved.kind === 'unmatched') expect(resolved.bundleBytes).toBe(size);
    }
  });

  /**
   * Field-found, 2026-08-28: on a real application a 353,136-byte bundle was reported as
   * 78,665 — its gzipped length, and below anything Livewire has ever shipped.
   * Reporting that as "no match among the releases" blames the dictionary for
   * something that is not its doing.
   *
   * The cause is deliberately NOT named here, because it was not established.
   * Measured on the same machine: Chromium correct, Firefox 151 correct, and
   * the same Firefox 140.14.0esr binary correct in a clean profile over both
   * HTTP/1.1 and HTTP/2 with gzip. So the browser build is fine and something
   * profile-local is responsible. The floor check does not care which, which
   * is exactly why it is a floor check.
   */
  it('calls a size below the smallest known bundle unusable, not a missing release', () => {
    const resolved = resolveRuntimeRelease(78_665, '3.14.9');
    expect(resolved.kind).toBe('implausible');
    if (resolved.kind !== 'implausible') return;
    expect(resolved.bundleBytes).toBe(78_665);
    expect(resolved.smallestKnown).toBe(SMALLEST_KNOWN_BYTES);
  });

  it('derives the floor from the dictionary rather than choosing one', () => {
    const sizes = Object.keys(bySize).map(Number);
    expect(SMALLEST_KNOWN_BYTES).toBe(Math.min(...sizes));
    // A real bundle sits above it, so the floor never swallows a valid reading.
    expect(resolveRuntimeRelease(SMALLEST_KNOWN_BYTES, null).kind).not.toBe('implausible');
  });

  // Three ways of not knowing, with different causes and different fixes. The
  // panel must never assert one while observing another.
  it('distinguishes a size that never arrived from one that matched nothing', () => {
    for (const value of [null, undefined, 0, -1, 1.5, Number.NaN]) {
      expect(resolveRuntimeRelease(value, null).kind, String(value)).toBe('unreported');
    }
    expect(resolveRuntimeRelease(exactSize + 1, null).kind).toBe('unmatched');
  });

  // ADR-0010 decision 3 — the size says one thing, the runtime says another.
  // A contradiction is `unmatched`: a size DID arrive, it just resolved to
  // nothing we can stand behind.
  it('drops a candidate whose recorded Alpine contradicts the running one', () => {
    expect(resolveRuntimeRelease(exactSize, '0.0.0-not-a-real-alpine').kind).toBe('unmatched');
  });

  it('still answers when Alpine reported nothing, rather than discarding everything', () => {
    expect(resolveRuntimeRelease(exactSize, null)).toStrictEqual({
      kind: 'exact',
      release: exactRelease,
    });
  });

  it('resolves every release in the corpus from its own bundle size', () => {
    for (const [version, release] of Object.entries(releases)) {
      const resolved = resolveRuntimeRelease(release.sizes['js'], release.alpine);
      expect(resolved.kind, version).toMatch(/^(exact|range)$/);
      const named = resolved.kind === 'exact' ? [resolved.release] : (resolved as { releases: string[] }).releases;
      expect(named, version).toContain(version);
    }
  });
});

describe('reading the size off the page', () => {
  const perf = (entries: unknown[]): unknown => ({
    performance: { getEntriesByType: (type: string) => (type === 'resource' ? entries : []) },
  });
  const entry = (name: string, decodedBodySize: number, initiatorType = 'script'): unknown => ({
    name,
    initiatorType,
    decodedBodySize,
  });

  it('reads decodedBodySize for the bundle route, query string and all', () => {
    expect(
      readLivewireBundleBytes(perf([entry('http://app.test/livewire/livewire.js?id=abc', 253_749)])),
    ).toBe(253_749);
  });

  /**
   * Field regression, 2026-08-28: with `APP_DEBUG=false` Livewire serves
   * `livewire.min.js`, and a reader matching only `livewire.js` found nothing
   * — no size and no id — so the release stopped being identified on every
   * production-mode app. The dictionary had indexed all four variants from the
   * start; the reader had not.
   */
  it.each([
    ['livewire.js', 353_136],
    ['livewire.min.js', 150_178],
    ['livewire.csp.js', 400_000],
    ['livewire.csp.min.js', 170_000],
  ])('reads %s — every variant the server may pick', (file, bytes) => {
    expect(readLivewireBundleBytes(perf([entry(`https://app.test/livewire/${file}?id=x`, bytes)]))).toBe(bytes);
  });

  it('reads the asset id off every variant too', () => {
    for (const file of ['livewire.js', 'livewire.min.js', 'livewire.csp.js', 'livewire.csp.min.js']) {
      expect(
        readLivewireAssetId({
          performance: { getEntriesByType: () => [entry(`/livewire/${file}?id=657d57c2`, 1)] },
          document: { scripts: [] },
        }),
        file,
      ).toBe('657d57c2');
    }
  });

  // The dictionary and the reader must know the same variants: one the
  // dictionary indexes and the reader misses is a release we could name and do
  // not, which is exactly the regression above.
  it('resolves a minified bundle to its release, as the dictionary always could', () => {
    const min = releases['4.3.3']!.sizes['min'];
    expect(resolveRuntimeRelease(min, '3.15.12', releases['4.3.3']!.assetId)).toStrictEqual({
      kind: 'exact',
      release: '4.3.3',
    });
  });

  it('ignores everything that is not the bundle', () => {
    expect(
      readLivewireBundleBytes(
        perf([
          entry('http://app.test/app.js', 1000),
          entry('http://app.test/livewire/livewire.js', 42, 'fetch'),
          entry('http://app.test/vendor/livewire-extras.js', 99),
        ]),
      ),
    ).toBeUndefined();
  });

  // 0 is the cross-origin sentinel — a bundle is never 0 bytes, and reporting
  // it would mean looking up a size that cannot exist.
  it('treats a zero or absent size as no reading', () => {
    expect(readLivewireBundleBytes(perf([entry('/livewire/livewire.js', 0)]))).toBeUndefined();
    expect(readLivewireBundleBytes(perf([{ name: '/livewire/livewire.js', initiatorType: 'script' }]))).toBeUndefined();
  });

  it('declines rather than choosing when two different bundles are present', () => {
    expect(
      readLivewireBundleBytes(
        perf([entry('/livewire/livewire.js', 100_000), entry('/other/livewire.js', 200_000)]),
      ),
    ).toBeUndefined();
  });

  it('accepts the same bundle reported twice', () => {
    expect(
      readLivewireBundleBytes(
        perf([entry('/livewire/livewire.js', 100_000), entry('/livewire/livewire.js?id=x', 100_000)]),
      ),
    ).toBe(100_000);
  });

  it('never throws on a hostile or absent performance object', () => {
    expect(readLivewireBundleBytes(undefined)).toBeUndefined();
    expect(readLivewireBundleBytes({})).toBeUndefined();
    expect(
      readLivewireBundleBytes({
        get performance(): never {
          throw new Error('hostile');
        },
      }),
    ).toBeUndefined();
    expect(readLivewireBundleBytes({ performance: { getEntriesByType: () => 'not-an-array' } })).toBeUndefined();
  });
});

/**
 * The asset id (ADR-0010 amendment 1) — the key that survives what the byte
 * length does not: a browser reporting a cached compressed response's encoded
 * length. Measured in the field on both Livewire majors.
 */
describe('the asset-id key', () => {
  it('covers every release the corpus knows', () => {
    for (const [version, release] of Object.entries(releases)) {
      expect(release.assetId, version).toMatch(/^[A-Za-z0-9]{4,64}$/);
      expect(byAssetId[release.assetId!], version).toContain(version);
    }
  });

  // It is a STRICT REFINEMENT of the byte length, not an equal — the first
  // reading of this claimed they group identically and they do not.
  it('never merges two releases that ship different JavaScript', () => {
    for (const [id, group] of Object.entries(byAssetId)) {
      const alpines = new Set(group.map((version) => releases[version]!.alpine));
      expect(alpines.size, `${id} spans runtimes`).toBe(1);
    }
    expect(Object.keys(byAssetId).length).toBeGreaterThan(Object.keys(bySize).length / 3);
  });

  it('resolves the field cases exactly, both majors', () => {
    // Two real applications (Livewire 3.7.0 and 4.3.3), measured 2026-08-28.
    expect(resolveRuntimeRelease(null, '3.14.9', 'f084fdfb')).toStrictEqual({
      kind: 'exact', release: '3.7.0',
    });
    expect(resolveRuntimeRelease(null, '3.15.12', '657d57c2')).toStrictEqual({
      kind: 'exact', release: '4.3.3',
    });
  });

  it('answers alone when the size reading is unusable — the whole point', () => {
    // 78,665 is the cached gzipped length one of them reported in Firefox.
    const resolved = resolveRuntimeRelease(78_665, '3.14.9', 'f084fdfb');
    expect(resolved).toStrictEqual({ kind: 'exact', release: '3.7.0' });
  });

  it('narrows a byte-identical range to the exact release', () => {
    // 4.3.2 and 4.3.3 ship one file; only the id can tell them apart.
    const size = releases['4.3.3']!.sizes['js'];
    expect(resolveRuntimeRelease(size, '3.15.12', undefined).kind).toBe('range');
    expect(resolveRuntimeRelease(size, '3.15.12', releases['4.3.3']!.assetId)).toStrictEqual({
      kind: 'exact', release: '4.3.3',
    });
  });

  // Two signals disagreeing about one file means we know nothing — the same
  // discipline the Alpine cross-check applies.
  it('refuses to answer when the two keys contradict each other', () => {
    const resolved = resolveRuntimeRelease(releases['3.7.0']!.sizes['js'], null, '657d57c2');
    expect(resolved.kind).not.toBe('exact');
    expect(resolved.kind).not.toBe('range');
  });

  it('fails closed on an id it has never seen, rather than falling back to a guess', () => {
    expect(resolveRuntimeRelease(null, null, 'deadbeef').kind).toBe('unreported');
    expect(resolveRuntimeRelease(null, null, '').kind).toBe('unreported');
  });
});

describe('reading the asset id off the page', () => {
  const win = (entries: unknown[], scripts: unknown[] = []): unknown => ({
    performance: { getEntriesByType: (t: string) => (t === 'resource' ? entries : []) },
    document: { scripts },
  });
  const entry = (name: string): unknown => ({ name, initiatorType: 'script', decodedBodySize: 1 });

  it('reads the id from the bundle URL', () => {
    expect(readLivewireAssetId(win([entry('https://app.test/livewire/livewire.js?id=f084fdfb')]))).toBe('f084fdfb');
  });

  // A page busy enough to evict the timing entry still has the script tag.
  it('falls back to the DOM when no timing entry survives', () => {
    expect(
      readLivewireAssetId(win([], [{ src: 'https://app.test/livewire/livewire.js?id=657d57c2' }])),
    ).toBe('657d57c2');
  });

  // The scheme is undocumented, so a changed one must fail closed.
  it('refuses anything that is not a plain short token', () => {
    for (const bad of ['', 'dev', '../etc', 'a'.repeat(80), 'has-dash', 'has.dot']) {
      expect(readLivewireAssetId(win([entry(`/livewire/livewire.js?id=${bad}`)])), bad).toBeUndefined();
    }
    expect(readLivewireAssetId(win([entry('/livewire/livewire.js')]))).toBeUndefined();
  });

  it('declines when two different ids are present', () => {
    expect(
      readLivewireAssetId(win([entry('/livewire/livewire.js?id=aaaa1111'), entry('/x/livewire.js?id=bbbb2222')])),
    ).toBeUndefined();
  });

  it('never throws on a hostile or absent page', () => {
    expect(readLivewireAssetId(undefined)).toBeUndefined();
    expect(readLivewireAssetId({})).toBeUndefined();
  });
});

/**
 * The invariant the field regression actually broke.
 *
 * `build-corpus.mjs` indexes the dictionary over every file name Livewire may
 * serve; `bundle-identity.ts` decides which of them to read. They were out of
 * step — the dictionary knew `livewire.min.js` and the reader did not — so on
 * every production-mode app the release was identifiable and not identified.
 *
 * A comment saying "keep these in step" is what was there before. This is the
 * version that fails.
 */
describe('the reader and the corpus agree on which files are the bundle', () => {
  it('knows exactly the variants the dictionary is built over', () => {
    const builder = readFileSync(
      resolve(__dirname, '../scripts/runtime-pins/build-corpus.mjs'),
      'utf8',
    );
    const block = builder.match(/const VARIANTS = \{([\s\S]*?)\};/);
    expect(block, 'VARIANTS moved or changed shape in build-corpus.mjs').not.toBeNull();

    const indexed = [...block![1]!.matchAll(/'([^']+\.js)'/g)].map((match) => match[1]!);
    expect(indexed.length).toBeGreaterThan(1);
    expect([...indexed].sort()).toStrictEqual([...BUNDLE_FILENAMES].sort());
  });
});
