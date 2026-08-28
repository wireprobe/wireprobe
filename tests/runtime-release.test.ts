/**
 * Bundle-size runtime identity (M5.4 §10, ADR-0010).
 *
 * The rule the whole record turns on: this is a LOOKUP, never an inference.
 * A stale dictionary is safe precisely because an unknown size fails closed.
 */

import { describe, expect, it } from 'vitest';
import corpus from '../scripts/runtime-pins/corpus.json';
import dictionary from '../src/entrypoints/panel/runtime-dictionary.json';
import { readLivewireBundleBytes } from '../src/shared/bundle-size';
import {
  DICTIONARY_RELEASES,
  SMALLEST_KNOWN_BYTES,
  resolveRuntimeRelease,
} from '../src/entrypoints/panel/viewmodel/runtime-release';

type Release = { alpine: string; sizes: Record<string, number> };
const releases = corpus.releases as unknown as Record<string, Release>;
const bySize = dictionary.bySize as Record<string, string[]>;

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
