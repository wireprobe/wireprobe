/**
 * The byte length of the Livewire bundle this page loaded (ADR-0010).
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
 */

interface ResourceTimingLike {
  name?: unknown;
  initiatorType?: unknown;
  decodedBodySize?: unknown;
}

interface PerformanceLike {
  getEntriesByType?: (type: string) => unknown;
}

/** The published route is always `/livewire/livewire.js`, whichever file the
 * server picked off disk — minified or not, CSP or not, all four are served
 * under this one name, which is why the dictionary spans every variant. */
const BUNDLE_FILENAME = 'livewire.js';

const lastSegment = (url: string): string => {
  const withoutQuery = url.split(/[?#]/)[0] ?? '';
  return withoutQuery.slice(withoutQuery.lastIndexOf('/') + 1);
};

export function readLivewireBundleBytes(win: unknown): number | undefined {
  try {
    const performance = (win as { performance?: PerformanceLike } | null | undefined)?.performance;
    const entries = performance?.getEntriesByType?.('resource');
    if (!Array.isArray(entries)) return undefined;

    const sizes = new Set<number>();
    for (const raw of entries as ResourceTimingLike[]) {
      if (raw?.initiatorType !== 'script') continue;
      if (typeof raw.name !== 'string' || lastSegment(raw.name) !== BUNDLE_FILENAME) continue;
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
