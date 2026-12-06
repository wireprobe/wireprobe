/**
 * Recorded dispatch targeting (M5 §3) — the documented `effects.dispatches`
 * entry fields of the pinned runtimes, and nothing else:
 *
 *   v3  `{ name, params, self, to }`
 *   v4  `{ name, params, self, component, ref, el }`
 *
 * Read from the shipped bundles at 3.8.2/4.3.3 and unchanged at 3.8.13/4.4.11
 * (re-verified at the 2026-12-06 re-pin).
 *
 * `to` (v3) and `component` (v4) are the same fact — a component NAME — so
 * they normalize onto one field and the panel never learns which Livewire
 * version produced a row. `ref` is a v4 ref name; `el` is a v4 CSS selector
 * scoped to the origin component. Both are recorded for DISPLAY only: they
 * resolve against a live element the panel does not own, so a replay through
 * them would target the wrong node — the panel disables replay instead of
 * guessing.
 *
 * Every read is defensive: a hostile getter degrades to "no target recorded",
 * which renders as no target claim at all.
 */

import { DISPATCH_NAME_MAX_CHARS, type DispatchTarget } from '../../protocol';

/**
 * Every `effects.dispatches` entry field either major has ever carried, and
 * the closed set `scripts/verify-runtime-pins.mjs` checks the corpus against.
 * A field appearing in a bundle that is NOT here is a fact we would silently
 * drop, which is why the build fails on it rather than a reviewer catching it.
 *
 * `name` and `params` are read by the adapters; the remaining five are the
 * targeting fields this module reads.
 */
export const KNOWN_DISPATCH_FIELDS: readonly string[] = [
  'name',
  'params',
  'self',
  'to',
  'component',
  'ref',
  'el',
];

const safeRead = (record: Record<string, unknown>, key: string): unknown => {
  try {
    return record[key];
  } catch {
    return undefined;
  }
};

const bounded = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0
    ? value.slice(0, DISPATCH_NAME_MAX_CHARS)
    : undefined;

export function readDispatchTarget(entry: Record<string, unknown>): DispatchTarget {
  const self = safeRead(entry, 'self');
  const targetName = bounded(safeRead(entry, 'to')) ?? bounded(safeRead(entry, 'component'));
  const targetRef = bounded(safeRead(entry, 'ref'));
  const targetEl = bounded(safeRead(entry, 'el'));

  return {
    ...(self === true ? { self: true } : {}),
    ...(targetName !== undefined ? { targetName } : {}),
    ...(targetRef !== undefined ? { targetRef } : {}),
    ...(targetEl !== undefined ? { targetEl } : {}),
  };
}
