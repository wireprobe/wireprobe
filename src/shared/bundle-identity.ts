/**
 * What the page can passively tell us about which Livewire bundle it loaded
 * (ADR-0010 and its amendment 1): the bundle's byte length, and the asset-id
 * hash Livewire renders into the script URL.
 *
 * Livewire publishes no version to the browser — no global, no meta tag,
 * nothing in `livewireScriptConfig`. What it does leave behind is the asset
 * itself, and the asset's size identifies the release: 218 distinct byte
 * lengths across 220 distinct bundles, measured over all 110 published 3.x/4.x
 * releases. The panel resolves it against a shipped dictionary; this module
 * only reads the number.
 *
 * ## Why this is allowed where fetching the bundle is not
 *
 * `PerformanceResourceTiming` is a W3C API reporting a request the PAGE
 * already made. Nothing here fetches, nothing needs a permission, and the page
 * is not touched — the read is as passive as reading `Alpine.version`.
 * Fetching the asset to hash it would be a network request the extension may
 * not make (constraint #5) and would show up in the app's own Network panel
 * and server logs.
 *
 * ## `decodedBodySize`, and nothing else
 *
 * `encodedBodySize` and `transferSize` both vary with the server: measured on
 * one bundle, 253 749 raw, 83 804 under gzip, 73 146 under brotli, and 0 when
 * served from cache. `decodedBodySize` is measured after content-decoding, so
 * it is the true byte length under every one of those, including a cache hit
 * where no network request happens at all.
 *
 * Every failure returns `undefined`, never a guess: an app that bundles
 * Livewire through its own build has no such resource, a cross-origin CDN
 * without `Timing-Allow-Origin` reports 0, and a busy page can evict the entry
 * from the timing buffer. "Not identified" is the honest answer to all three.
 *
 * ## Why the size is not enough on its own
 *
 * Measured in the field: Firefox reports the COMPRESSED length here for a
 * compressed response served from its cache — the normal state after a first
 * visit — so the size is unavailable for most Firefox sessions. The asset id
 * is read for that reason: it lives in the URL, and caching cannot alter it.
 */

interface ResourceTimingLike {
  name?: unknown;
  initiatorType?: unknown;
  decodedBodySize?: unknown;
}

interface PerformanceLike {
  getEntriesByType?: (type: string) => unknown;
}

/**
 * Every file name Livewire may serve the bundle under.
 *
 * The route was assumed to be `/livewire/livewire.js` whatever the server
 * picked off disk. **That is wrong, and it cost a field regression**: with
 * `APP_DEBUG=false` Livewire serves `livewire.min.js`, under that name, and a
 * reader matching only `livewire.js` finds nothing at all — no size and no id,
 * so the release stops being identified on every production-mode app.
 *
 * The dictionary has always indexed all four variants. This is the list it was
 * built from, and the two must stay in step: a variant the dictionary knows
 * and the reader does not is a release we could name and do not.
 */
export const BUNDLE_FILENAMES: ReadonlySet<string> = new Set([
  'livewire.js',
  'livewire.min.js',
  'livewire.csp.js',
  'livewire.csp.min.js',
]);

const lastSegment = (url: string): string => {
  const withoutQuery = url.split(/[?#]/)[0] ?? '';
  return withoutQuery.slice(withoutQuery.lastIndexOf('/') + 1);
};

/** Entries for the bundle route, however the page reached it. */
function bundleEntries(win: unknown): ResourceTimingLike[] {
  const performance = (win as { performance?: PerformanceLike } | null | undefined)?.performance;
  const entries = performance?.getEntriesByType?.('resource');
  if (!Array.isArray(entries)) return [];
  return (entries as ResourceTimingLike[]).filter(
    (raw) =>
      raw?.initiatorType === 'script' &&
      typeof raw.name === 'string' &&
      BUNDLE_FILENAMES.has(lastSegment(raw.name)),
  );
}

export function readLivewireBundleBytes(win: unknown): number | undefined {
  try {
    const sizes = new Set<number>();
    for (const raw of bundleEntries(win)) {
      const bytes = raw.decodedBodySize;
      // 0 is the cross-origin sentinel, not a size. A bundle is never 0 bytes.
      if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes <= 0) continue;
      sizes.add(bytes);
    }

    // Two different `livewire.js` resources on one page is not a situation to
    // resolve by picking one — it is one to decline. A wrong release is worse
    // than none, which is the whole shape of ADR-0010.
    return sizes.size === 1 ? [...sizes][0] : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The `?id=` asset hash on the bundle's URL — Livewire's own
 * `dist/manifest.json` value, and a key into the same release dictionary the
 * byte length keys into (ADR-0010 amendment 1).
 *
 * Read from the resource-timing entry where there is one, and from the DOM
 * where there is not: a page busy enough to evict the timing entry still has
 * the `<script>` tag, so this recovers a case the size cannot.
 *
 * It is deliberately shape-checked rather than trusted. This is an
 * UNDOCUMENTED scheme (hard constraint #3, accepted as a cost in the
 * amendment), so anything that is not a plain short hex-ish token is treated
 * as absent — a changed scheme must fail closed, never resolve to something.
 */
export function readLivewireAssetId(win: unknown): string | undefined {
  try {
    const urls: string[] = bundleEntries(win)
      .map((raw) => raw.name)
      .filter((name): name is string => typeof name === 'string');

    if (urls.length === 0) {
      const scripts = (win as { document?: { scripts?: ArrayLike<{ src?: unknown }> } } | null | undefined)
        ?.document?.scripts;
      for (let index = 0; index < (scripts?.length ?? 0); index += 1) {
        const src = scripts![index]?.src;
        if (typeof src === 'string' && BUNDLE_FILENAMES.has(lastSegment(src))) urls.push(src);
      }
    }

    const ids = new Set<string>();
    for (const url of urls) {
      const match = /[?&]id=([^&#]+)/.exec(url);
      const id = match?.[1];
      if (id !== undefined && /^[A-Za-z0-9]{4,64}$/.test(id)) ids.add(id);
    }
    // Two different bundles on one page is a situation to decline, not resolve.
    return ids.size === 1 ? [...ids][0] : undefined;
  } catch {
    return undefined;
  }
}
