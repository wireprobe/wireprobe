/**
 * Runtime surface pins (M5.4 §4, Tier 2) — Class A, against real bundles.
 *
 * No demo app, no Laravel, no extension: a Livewire `dist/livewire.js` boots
 * in a blank page with nothing but a `livewireScriptConfig`. Measured on both
 * majors, 3.0.0 through 4.4.2. That is what makes this tier cheap enough to
 * point at every published release instead of the two the demos pin.
 *
 * What it buys over the static corpus check: a **signature**, not a presence.
 * `scripts/verify-runtime-pins.mjs` can see that a name exists in the bundle
 * text; only a running runtime can say whether calling it returns what the
 * previous version returned — which is the `$wire.$watch`-unwatch change that
 * produced ADR-0009 in the first place.
 *
 * Versions: the anchor set (each major's oldest and newest, which currently
 * includes both demo pins) by default; `RUNTIME_PIN_VERSIONS=3.5.0,4.2.0` for
 * a specific list, `RUNTIME_PIN_VERSIONS=all` to sweep the whole corpus.
 *
 * Bundles come from `.runtime-pins-cache/`, which `pnpm corpus` fills and
 * `.gitignore` excludes. A missing cache SKIPS with the command to fix it —
 * it never silently passes, and it never reaches the network from here.
 */

import { expect, test, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { detectVersion } from '../../src/adapters/livewire/detect';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CACHE = `${ROOT}.runtime-pins-cache`;
const corpus = JSON.parse(readFileSync(`${ROOT}scripts/runtime-pins/corpus.json`, 'utf8')) as {
  releases: Record<string, { alpine: string; hooks: string[]; detect: { interceptRequest: boolean } }>;
};

const majorOf = (version: string): number => Number(version.split('.')[0]);
const bySemver = (a: string, b: string): number => {
  const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)];
  return x[0]! - y[0]! || x[1]! - y[1]! || x[2]! - y[2]!;
};

const allVersions = Object.keys(corpus.releases).sort(bySemver);

/** Each major's first and last release. Both demo pins fall in here today,
 * which is the point — the tier that sweeps everything still covers what the
 * heavyweight tier tests, so a disagreement between them is visible. */
function anchorVersions(): string[] {
  const anchors = new Set<string>();
  for (const major of [3, 4]) {
    const scoped = allVersions.filter((version) => majorOf(version) === major);
    if (scoped.length > 0) {
      anchors.add(scoped[0]!);
      anchors.add(scoped.at(-1)!);
    }
  }
  return [...anchors].sort(bySemver);
}

function selectedVersions(): string[] {
  const requested: string | undefined = process.env['RUNTIME_PIN_VERSIONS'];
  if (requested === undefined || requested.trim() === '') return anchorVersions();
  if (requested.trim() === 'all') return allVersions;
  return requested
    .split(',')
    .map((version: string) => version.trim())
    .filter(Boolean)
    .sort(bySemver);
}

const bundlePath = (version: string): string => `${CACHE}/v${version}.js`;

/**
 * Boots one bundle in a blank page.
 *
 * `livewireScriptConfig.progressBar` is deliberately NOT set to false: on 3.x
 * that branch calls `Alpine.navigate.disableProgressBar()` at module top level,
 * before `window.Alpine` is assigned, and the bundle throws on load. Real apps
 * do not hit it because the flag is unset by default. Measured, and recorded
 * here because it cost a wrong conclusion once already.
 */
async function bootBundle(page: Page, version: string, body = '<div id="probe"></div>'): Promise<string[]> {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await page.setContent(
    '<!doctype html><html><head><script>' +
      'window.livewireScriptConfig={csrf:"test",uri:"/livewire/update",nonce:""}' +
      `</script></head><body>${body}</body></html>`,
  );
  await page.addScriptTag({ content: readFileSync(bundlePath(version), 'utf8') });
  await page.waitForFunction(() => 'Livewire' in window, undefined, { timeout: 10_000 });
  return pageErrors;
}

/**
 * A hydrated component, with no server anywhere.
 *
 * Livewire hydrates from `wire:snapshot` on the initial tree walk, and the
 * checksum is a SERVER-side guard — the client never verifies it. So a
 * synthetic snapshot produces a real component with a real `$wire`.
 *
 * `Livewire.start()` is explicit because the bundle is injected after
 * DOMContentLoaded has already fired, so its own boot never runs. The tests
 * assert the component actually appeared: if this fixture's shape ever stops
 * hydrating, they fail rather than passing with nothing probed.
 */
const SNAPSHOT = JSON.stringify({
  data: { count: 1 },
  memo: {
    id: 'probe1', name: 'probe', path: '/', method: 'GET',
    children: [], scripts: [], assets: [], errors: [], locale: 'en',
  },
  checksum: '0',
});

async function bootWithComponent(page: Page, version: string): Promise<void> {
  await bootBundle(
    page,
    version,
    `<div wire:id="probe1" wire:snapshot='${SNAPSHOT}' wire:effects='{}'></div>`,
  );
  await page.evaluate(() => {
    (window as typeof window & { Livewire: { start: () => void } }).Livewire.start();
  });
  await page.waitForFunction(
    () => (window as typeof window & { Livewire: { all: () => unknown[] } }).Livewire.all().length > 0,
    undefined,
    { timeout: 10_000 },
  );
}

/** The surface shape, as booleans — functions cannot cross `evaluate`. */
const readSurface = (page: Page) =>
  page.evaluate(() => {
    const scope = window as typeof window & {
      Livewire?: Record<string, unknown>;
      Alpine?: Record<string, unknown>;
      livewire?: unknown;
    };
    const kind = (host: Record<string, unknown> | undefined, name: string): string =>
      host === undefined ? 'absent' : typeof host[name];
    return {
      livewirePresent: scope.Livewire !== undefined,
      alpinePresent: scope.Alpine !== undefined,
      alpineVersion: typeof scope.Alpine?.['version'] === 'string' ? (scope.Alpine['version'] as string) : null,
      legacyGlobal: scope.livewire !== undefined,
      livewire: {
        hook: kind(scope.Livewire, 'hook'),
        all: kind(scope.Livewire, 'all'),
        find: kind(scope.Livewire, 'find'),
        dispatch: kind(scope.Livewire, 'dispatch'),
        dispatchTo: kind(scope.Livewire, 'dispatchTo'),
        interceptRequest: kind(scope.Livewire, 'interceptRequest'),
      },
      alpine: {
        effect: kind(scope.Alpine, 'effect'),
        $data: kind(scope.Alpine, '$data'),
        reactive: kind(scope.Alpine, 'reactive'),
      },
    };
  });

const versions = selectedVersions();

test.describe('Livewire runtime surface, per published release', () => {
  for (const version of versions) {
    const major = majorOf(version);

    test(`v${version} exposes the documented surface the adapters call`, async ({ page }) => {
      test.skip(
        !existsSync(bundlePath(version)),
        `bundle not cached — run \`pnpm corpus\` to populate .runtime-pins-cache/`,
      );

      const pageErrors = await bootBundle(page, version);
      const surface = await readSurface(page);

      expect(pageErrors, `v${version} threw while booting`).toStrictEqual([]);
      expect(surface.livewirePresent).toBe(true);
      expect(surface.alpinePresent).toBe(true);

      // Class A — every named surface the adapters call, on both majors.
      expect(surface.livewire.hook, 'Livewire.hook').toBe('function');
      expect(surface.livewire.all, 'Livewire.all').toBe('function');
      expect(surface.livewire.find, 'Livewire.find').toBe('function');
      expect(surface.livewire.dispatch, 'Livewire.dispatch').toBe('function');
      expect(surface.livewire.dispatchTo, 'Livewire.dispatchTo').toBe('function');
      expect(surface.alpine.effect, 'Alpine.effect').toBe('function');
      expect(surface.alpine.$data, 'Alpine.$data').toBe('function');
      expect(surface.alpine.reactive, 'Alpine.reactive').toBe('function');
    });

    test(`v${version} is detected as major ${major} by the shipped detectVersion`, async ({ page }) => {
      test.skip(!existsSync(bundlePath(version)), 'bundle not cached — run `pnpm corpus`');

      await bootBundle(page, version);
      const surface = await readSurface(page);

      // ADR-0009 §2: v4 KEEPS Livewire.hook, so the specific test must come
      // first or every v4 app misdetects as v3. Asserted by running the real
      // function over the real runtime's shape — functions cannot cross the
      // evaluate boundary, so the shape is rebuilt with the same typeof-ness,
      // which is all detectVersion ever reads.
      const globals = {
        Livewire: {
          ...(surface.livewire.interceptRequest === 'function' ? { interceptRequest: () => {} } : {}),
          ...(surface.livewire.hook === 'function' ? { hook: () => {} } : {}),
        },
        ...(surface.legacyGlobal ? { livewire: {} } : {}),
      };
      expect(detectVersion(globals)).toBe(major);
      expect(surface.livewire.interceptRequest === 'function').toBe(major === 4);
      // The corpus said the same thing from the bundle text; disagreement here
      // means the static extractor and the runtime have diverged.
      expect(surface.livewire.interceptRequest === 'function').toBe(
        corpus.releases[version]!.detect.interceptRequest,
      );
    });

    test(`v${version} reports the Alpine version the corpus recorded`, async ({ page }) => {
      test.skip(!existsSync(bundlePath(version)), 'bundle not cached — run `pnpm corpus`');

      await bootBundle(page, version);
      const surface = await readSurface(page);

      // `readAlpineVersion` reads this documented global; the corpus reads the
      // literal out of the bundle. They must agree, or one of them is lying —
      // and Livewire 4.0.0 ships an OLDER Alpine (3.15.4) than Livewire 3.8.0
      // does (3.15.12), so neither can be inferred from the Livewire major.
      expect(surface.alpineVersion).toBe(corpus.releases[version]!.alpine);
    });
    /**
     * The `$wire` probes ADR-0009 §2 forbids in the field.
     *
     * In a user's page every one of these is unsafe: `$wire` answers every
     * property with a callable and CALLING a name that does not exist fires a
     * real server commit. Here the page is ours and there is no server, so the
     * cost is nothing — which turns the one surface the ADR calls undetectable
     * into the one this tier can pin hardest.
     */
    test(`v${version} answers $wire the way ADR-0009 says it does`, async ({ page }) => {
      test.skip(!existsSync(bundlePath(version)), 'bundle not cached — run `pnpm corpus`');

      await bootWithComponent(page, version);
      const probe = await page.evaluate(() => {
        const wire = (
          window as typeof window & { Livewire: { all: () => { $wire?: Record<string, unknown> }[] } }
        ).Livewire.all()[0]?.$wire as Record<string, unknown> | undefined;
        if (wire === undefined) return null;
        const get = wire['$get'] as ((path: string) => unknown) | undefined;
        const watch = wire['$watch'] as ((path: string, cb: () => void) => unknown) | undefined;
        return {
          nonexistentIsCallable: typeof wire['thisNameIsNotAnythingAtAll'],
          inOperatorOnRealKey: 'count' in wire,
          ownKeys: Object.keys(wire).length,
          getReadsState: typeof get === 'function' ? get('count') : 'no-$get',
          watchReturns: typeof watch === 'function' ? typeof watch('count', () => {}) : 'no-$watch',
        };
      });

      expect(probe, 'the synthetic snapshot no longer hydrates — the fixture needs updating').not.toBeNull();

      // Measured in ADR-0007 finding 3, now asserted rather than remembered:
      // there is no sound feature test on `$wire`, on any published release.
      expect(probe!.nonexistentIsCallable, 'every name is a function').toBe('function');
      expect(probe!.inOperatorOnRealKey, "`in` is false even for a REAL key").toBe(false);
      expect(probe!.ownKeys, 'the proxy enumerates empty').toBe(0);
      expect(probe!.getReadsState, '$get still reads the component state').toBe(1);

      // The return value of `$watch` VARIES BY VERSION — undefined on every
      // 3.x, a function from 4.0.0 — which is why ADR-0009 §2 forbids
      // depending on it and M5.3 uses a guarded `Alpine.effect` instead.
      //
      // A failure here is a SIGNAL, not a breakage: it means the signature
      // moved again, and ADR-0009's §2 example needs re-measuring. It does not
      // mean the extension broke — nothing we ship calls `$wire.$watch`.
      expect(probe!.watchReturns, '$wire.$watch return signature').toBe(
        major === 3 ? 'undefined' : 'function',
      );
    });
  }
});
