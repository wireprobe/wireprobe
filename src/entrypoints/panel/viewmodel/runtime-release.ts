/**
 * Resolving a Livewire release from what the page loaded (ADR-0010 and its
 * amendment 1): the bundle's byte length, and the `?id=` asset hash on its URL.
 *
 * Livewire publishes no version to the browser, so this is a LOOKUP and never
 * an inference. A size the dictionary does not contain resolves to "not
 * identified" — it never interpolates to a neighbour, never picks the newest
 * known release, and never widens a range beyond what the corpus recorded.
 * That is what makes shipping a dictionary that is stale by construction safe:
 * a release published after this build simply does not match.
 *
 * ## Two keys, and why the answer is their intersection
 *
 * Neither key has priority over the other, and that is deliberate — they are
 * intersected, not ranked. The byte length is the one we would rather depend
 * on, because it derives from nothing but the file itself while the id
 * depends on an undocumented scheme; but it is unavailable whenever the
 * browser reports a compressed length for a cached response, which Firefox
 * does — the normal state after a first visit. The asset id survives that,
 * because it lives in the URL.
 *
 * Ranking them would mean resolving a disagreement in one signal's favour.
 * Intersecting means a disagreement resolves to "not identified", which is
 * what two signals contradicting each other actually supports.
 *
 * They are not equivalent. Measured across the corpus, the id is a STRICT
 * REFINEMENT: 93 groups against the size's 90, splitting three byte-identical
 * pairs and sharing no id between releases with different JavaScript. So
 * intersecting is not a compromise — a finer id inside a coarser size range
 * yields the exact release, and disjoint answers mean the two signals
 * contradict each other and we know nothing.
 *
 * ## Why a range is an answer, not a hedge
 *
 * Releases sharing a size ship byte-identical JavaScript — a PHP-only release
 * reuses its predecessor's bundle. For a devtool every observable property is
 * therefore identical across the group, and `3.7.5–3.7.9` is the true answer.
 * Naming one member would be the guess this record exists to avoid.
 */

import dictionary from '../runtime-dictionary.json';

export type RuntimeRelease =
  | { kind: 'exact'; release: string }
  /** Byte-identical releases: the same runtime under several version numbers. */
  | { kind: 'range'; releases: string[]; label: string }
  /**
   * No size reached the panel at all. Distinct from `unmatched` on purpose:
   * "the dictionary has no entry for this size" is a claim about the
   * dictionary, and making it when no size ever arrived would be inventing a
   * cause we did not observe. The two have different fixes, too — an app that
   * bundles Livewire itself, or a cross-origin asset, versus a release newer
   * than this build.
   */
  | { kind: 'unreported' }
  /**
   * A size arrived that is smaller than any bundle Livewire has ever shipped,
   * so it is not one. Established in the field 2026-08-28: **Firefox serving
   * the bundle from its cache** reports the COMPRESSED length here. Ticking
   * "Disable cache" and reloading the same page makes the same browser report
   * the real size, and the release resolves.
   *
   * A warm cache is the normal state after a first visit, so this branch is
   * the common Firefox outcome rather than an exotic one. The size cannot be
   * recovered — there is no other passive source — so the honest move is to
   * name the reading unusable and hand over the remedy, which is a different
   * thing from a release we have never seen. Saying "no match" here would
   * blame the dictionary for something that is not its doing.
   */
  | { kind: 'implausible'; bundleBytes: number; smallestKnown: number }
  | { kind: 'unmatched'; bundleBytes: number };

const bySize = dictionary.bySize as Record<string, string[]>;
const byAssetId = dictionary.byAssetId as Record<string, string[]>;
const alpineOf = dictionary.alpine as Record<string, string>;

/** How many releases this dictionary was built from — shown so a reader can
 * tell "no entry" from "no dictionary". */
export const DICTIONARY_RELEASES: number = dictionary.releases;

/** The smallest bundle any known release ships, across all four served
 * variants. Derived, not chosen: it is the floor below which a reported size
 * cannot be a Livewire bundle at all. */
export const SMALLEST_KNOWN_BYTES: number = Object.keys(bySize).reduce(
  (smallest, size) => Math.min(smallest, Number(size)),
  Number.POSITIVE_INFINITY,
);

/**
 * ADR-0010 decision 3 — a candidate whose recorded Alpine contradicts the
 * running one is dropped. Applied only when Alpine actually reported a
 * version: an Alpine-less page would otherwise discard every candidate and
 * turn a good match into a false "not identified".
 */
function agreeingWithAlpine(candidates: string[], alpineVersion: string | null | undefined): string[] {
  if (typeof alpineVersion !== 'string' || alpineVersion.length === 0) return candidates;
  return candidates.filter((release) => alpineOf[release] === alpineVersion);
}

export function resolveRuntimeRelease(
  bundleBytes: number | null | undefined,
  alpineVersion: string | null | undefined,
  bundleAssetId?: string | null,
): RuntimeRelease {
  const sized =
    typeof bundleBytes === 'number' && Number.isInteger(bundleBytes) && bundleBytes > 0
      ? (bySize[String(bundleBytes)] ?? [])
      : null;
  const identified =
    typeof bundleAssetId === 'string' && bundleAssetId.length > 0
      ? (byAssetId[bundleAssetId] ?? [])
      : null;

  const fromSize = sized === null ? null : agreeingWithAlpine(sized, alpineVersion);
  const fromId = identified === null ? null : agreeingWithAlpine(identified, alpineVersion);

  // Both keys answering is the good case: intersect, so a finer id inside a
  // coarser size range names the exact release.
  let candidates: string[] | null = null;
  if (fromSize && fromSize.length > 0 && fromId && fromId.length > 0) {
    candidates = fromId.filter((release) => fromSize.includes(release));
    // Disjoint answers are a contradiction, not a near-miss. Two signals that
    // disagree about the same file leave us knowing nothing.
    if (candidates.length === 0) return unresolved(bundleBytes, sized, identified);
  } else if (fromSize && fromSize.length > 0) {
    candidates = fromSize;
  } else if (fromId && fromId.length > 0) {
    candidates = fromId;
  }

  if (candidates === null || candidates.length === 0) return unresolved(bundleBytes, sized, identified);
  if (candidates.length === 1) return { kind: 'exact', release: candidates[0]! };
  return {
    kind: 'range',
    releases: candidates,
    label: `${candidates[0]}–${candidates[candidates.length - 1]}`,
  };
}

/**
 * Which flavour of "we do not know" this is. The distinctions exist because
 * they have different causes and different fixes, and asserting one while
 * observing another would be inventing a cause.
 */
function unresolved(
  bundleBytes: number | null | undefined,
  sized: string[] | null,
  identified: string[] | null,
): RuntimeRelease {
  // Nothing was reported at all: no size and no id.
  if (sized === null && identified === null) return { kind: 'unreported' };
  // A size arrived that no bundle could be — the cached-compressed reading.
  if (
    typeof bundleBytes === 'number' &&
    sized !== null &&
    sized.length === 0 &&
    bundleBytes < SMALLEST_KNOWN_BYTES
  ) {
    return { kind: 'implausible', bundleBytes, smallestKnown: SMALLEST_KNOWN_BYTES };
  }
  // Something plausible arrived and matched nothing we know.
  return typeof bundleBytes === 'number' && bundleBytes > 0
    ? { kind: 'unmatched', bundleBytes }
    : { kind: 'unreported' };
}
