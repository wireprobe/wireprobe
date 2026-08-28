/**
 * Resolving a Livewire release from the bundle's byte length (ADR-0010).
 *
 * Livewire publishes no version to the browser, so this is a LOOKUP and never
 * an inference. A size the dictionary does not contain resolves to "not
 * identified" — it never interpolates to a neighbour, never picks the newest
 * known release, and never widens a range beyond what the corpus recorded.
 * That is what makes shipping a dictionary that is stale by construction safe:
 * a release published after this build simply does not match.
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

export function resolveRuntimeRelease(
  bundleBytes: number | null | undefined,
  alpineVersion: string | null | undefined,
): RuntimeRelease {
  if (typeof bundleBytes !== 'number' || !Number.isInteger(bundleBytes) || bundleBytes <= 0) {
    return { kind: 'unreported' };
  }
  const matched = bySize[String(bundleBytes)];
  if (!matched || matched.length === 0) {
    return bundleBytes < SMALLEST_KNOWN_BYTES
      ? { kind: 'implausible', bundleBytes, smallestKnown: SMALLEST_KNOWN_BYTES }
      : { kind: 'unmatched', bundleBytes };
  }

  /**
   * ADR-0010 decision 3. Two different bundles CAN share a byte length — two
   * do, out of 220 measured — and a future release could collide with a past
   * one. The panel already knows the running Alpine version, so a candidate
   * whose recorded Alpine disagrees with the page is dropped.
   *
   * Only applied when Alpine actually reported a version: an Alpine-less page
   * would otherwise discard every candidate and turn a good size match into a
   * false "not identified".
   */
  const candidates =
    typeof alpineVersion === 'string' && alpineVersion.length > 0
      ? matched.filter((release) => alpineOf[release] === alpineVersion)
      : matched;

  // The cross-check ruling everything out is a contradiction, not a near-miss:
  // the size says one thing and the runtime says another, so we know nothing.
  // It counts as `unmatched` — a size WAS reported, it just resolved to no
  // release we can stand behind.
  if (candidates.length === 0) return { kind: 'unmatched', bundleBytes };
  if (candidates.length === 1) return { kind: 'exact', release: candidates[0]! };
  return {
    kind: 'range',
    releases: candidates,
    label: `${candidates[0]}–${candidates[candidates.length - 1]}`,
  };
}
