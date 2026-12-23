/**
 * Type-badge metadata from Livewire dehydrated snapshots (spec §2.2, M2 §2).
 *
 * Livewire dehydrates rich property types as `[value, meta]` tuples where
 * `meta.s` names the synthesizer ('clctn', 'mdl', 'enm', 'cbn', …) and
 * `meta.class` carries the PHP class when relevant. Two compliant sources:
 *
 * - the `wire:snapshot` attribute, parsed ONCE per component init — for
 *   METADATA ONLY, never for values (hard constraint #4);
 * - response snapshots observed via the documented `commit` hook, refreshed
 *   per commit.
 *
 * Property NAMES are metadata too: they key the live `$wire` reads. A
 * malformed or unexpectedly shaped snapshot degrades to null — no badges,
 * no names — and must never block state capture or emit an error (M2 §2);
 * the component then fills its names in from its first commit response.
 */

import { collectBadges } from '../../shared/requests/badges';
import { joinPath } from '../../shared/serialization';

export interface SnapshotMetadata {
  /** Component display name from `memo.name`, when present. */
  name: string | null;
  /** Top-level property names — the keys of the dehydrated data record. */
  propertyNames: string[];
  /** Type-badge labels keyed by canonical path. */
  badges: Record<string, string>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function extract(parsed: unknown): SnapshotMetadata | null {
  if (!isRecord(parsed)) return null;
  const data = parsed['data'];
  if (!isRecord(data)) return null;

  // Null prototype: a property named `__proto__` must key an own badge.
  const badges: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const prop of Object.keys(data)) {
    collectBadges(data[prop], joinPath('', prop), 1, badges);
  }

  const memo = parsed['memo'];
  const memoName = isRecord(memo) ? memo['name'] : undefined;

  return {
    name: typeof memoName === 'string' && memoName.length > 0 ? memoName : null,
    propertyNames: Object.keys(data),
    badges,
  };
}

/**
 * One-time `wire:snapshot` attribute parse at component init (metadata
 * ONLY). Returns null on anything malformed — silent degradation.
 */
export function parseSnapshotAttribute(raw: unknown): SnapshotMetadata | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  try {
    return extract(JSON.parse(raw));
  } catch {
    return null;
  }
}

/**
 * Metadata from a commit response snapshot observed via the documented
 * `commit` hook — accepts the parsed object or its JSON-string form. The
 * raw response is read here and never retained (M2 §4).
 */
export function metadataFromResponseSnapshot(snapshot: unknown): SnapshotMetadata | null {
  if (typeof snapshot === 'string') return parseSnapshotAttribute(snapshot);
  try {
    return extract(snapshot);
  } catch {
    return null;
  }
}
