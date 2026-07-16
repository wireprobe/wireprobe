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

import { joinPath } from '../../shared/serialization';

export interface SnapshotMetadata {
  /** Component display name from `memo.name`, when present. */
  name: string | null;
  /** Top-level property names — the keys of the dehydrated data record. */
  propertyNames: string[];
  /** Type-badge labels keyed by canonical path. */
  badges: Record<string, string>;
}

/** Synth keys that only restate what the rendered value already shows —
 * badging them is noise. Their tuple VALUES are still descended for nested
 * semantic types. */
const STRUCTURAL_SYNTH_KEYS = new Set(['arr', 'int', 'float', 'std']);

/** Labels for semantic synth keys without a `class` in meta. Unknown keys
 * (custom synthesizers) fall back to the raw key. */
const SYNTH_KEY_LABELS: Record<string, string> = {
  cbn: 'Carbon',
  clctn: 'Collection',
  elcl: 'Collection',
  elcln: 'Collection',
  elmdl: 'Model',
  mdl: 'Model',
  enm: 'Enum',
  fil: 'File',
  form: 'Form',
  str: 'Stringable',
  wrbl: 'Wireable',
};

/** Badge walk depth bound — matches the serializer's visible depth; badges
 * deeper than the rendered state are unreachable in the panel. */
const MAX_BADGE_DEPTH = 6;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `[value, meta]` where meta carries a string `s`. A user array that
 * happens to match produces a spurious badge — acceptable: badges are type
 * hints, never state (spec §2.2). */
const isTuple = (value: unknown): value is [unknown, Record<string, unknown>] =>
  Array.isArray(value) &&
  value.length === 2 &&
  isRecord(value[1]) &&
  typeof value[1]['s'] === 'string';

function classBasename(cls: string): string {
  const parts = cls.split('\\');
  return parts[parts.length - 1] || cls;
}

function badgeFromMeta(meta: Record<string, unknown>): string | null {
  const key = meta['s'] as string;
  if (STRUCTURAL_SYNTH_KEYS.has(key)) return null;
  const cls = meta['class'];
  if (typeof cls === 'string' && cls.length > 0) return classBasename(cls);
  return SYNTH_KEY_LABELS[key] ?? key;
}

function collectBadges(
  dehydrated: unknown,
  path: string,
  depth: number,
  out: Record<string, string>,
): void {
  if (depth > MAX_BADGE_DEPTH || !isTuple(dehydrated)) return;
  const [value, meta] = dehydrated;
  const badge = badgeFromMeta(meta);
  if (badge !== null) out[path] = badge;
  // Tuples nest only inside a tuple's value (dehydration is recursive);
  // plain containers are never descended — no false positives there.
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectBadges(item, joinPath(path, index), depth + 1, out));
  } else if (isRecord(value)) {
    for (const key of Object.keys(value)) {
      collectBadges(value[key], joinPath(path, key), depth + 1, out);
    }
  }
}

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
