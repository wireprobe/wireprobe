/**
 * Type badges from Livewire's dehydrated values.
 *
 * Livewire dehydrates rich property types as `[value, meta]` tuples where
 * `meta.s` names the synthesizer ('clctn', 'mdl', 'enm', 'cbn', …) and
 * `meta.class` carries the PHP class when relevant. A badge is a type hint
 * beside a value, never state. Shared by the agent, which reads a
 * component's snapshot for its metadata, and the panel, which reads the
 * snapshot a lazy component's mount parameters travel in.
 */

import { joinPath } from '../serialization';
import { isDehydratedTuple } from './dehydrated';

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
const isTuple = isDehydratedTuple;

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

export function collectBadges(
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
