/**
 * Component snapshot (M2 §1) — the JSON-safe registry representation shared
 * by `component:init`, `commit:success`, and the `sync:full` components
 * array. Never exposes adapter or Livewire implementation objects; `state`
 * is serializer output only (spec §2.2).
 */

import type { AlpineScopeForest } from './alpine';
import { isAlpineScopeForest } from './alpine';
import type { JsonRecord } from './json';
import { isJsonRecord, isPlainRecord } from './json';

export interface ComponentSnapshot {
  id: string;
  /** Display name — the component alias, e.g. "counter". */
  name: string;
  /** Nearest containing `[wire:id]` ancestor's id; null at a root (M2 §3). */
  parentId: string | null;
  /**
   * Document-order index at emit time (MAX_SAFE_INTEGER when the root is
   * not currently in the DOM). The panel sorts siblings by it so
   * incremental upserts land in DOM order between full syncs.
   */
  order: number;
  /** Serialized top-level state, keyed by property name. */
  state: JsonRecord;
  /** Type-badge labels keyed by canonical path (spec §2.2). */
  badges: Record<string, string>;
  /**
   * Root-element descriptor — `div#cargo.panel` (M5 §2). Additive and
   * optional: absent when the component has no live root element, and absent
   * on every snapshot captured before M5, which render unchanged.
   */
  descriptor?: string;
  /** Present only when this component currently owns in-boundary x-data. */
  alpine?: AlpineScopeForest;
}

/**
 * Registry census (M5 follow-up) — the two numbers behind the components
 * tree's "what was scanned" line.
 *
 * `domRoots` is deliberately NOT derived from the registry: it counts the
 * `wire:id` roots Livewire's own markup put in the document, so it is an
 * INDEPENDENT cross-check. Equality with `registered` is the only honest way
 * to say "this short list is the whole page"; a shortfall is the only honest
 * way to show a discovery gap instead of hiding it behind a short list.
 *
 * Both numbers are always read at the same instant, so the panel never
 * compares an agent-side census against its own mirrored count — that race
 * would flicker a discrepancy that never existed.
 */
export interface RegistryScan {
  /** Distinct `wire:id` values present in the document at the last rescan. */
  domRoots: number;
  /** Components in the agent registry at that same moment. */
  registered: number;
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

export function isRegistryScan(value: unknown): value is RegistryScan {
  if (typeof value !== 'object' || value === null) return false;
  const scan = value as Record<string, unknown>;
  return isCount(scan['domRoots']) && isCount(scan['registered']);
}

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

/** Matches the bound the descriptor is produced under (shared/dom). */
const DESCRIPTOR_MAX_CHARS = 160;

export function isComponentSnapshot(value: unknown): value is ComponentSnapshot {
  if (typeof value !== 'object' || value === null) return false;
  const snap = value as Record<string, unknown>;
  if (!isNonEmptyString(snap['id'])) return false;
  if (typeof snap['name'] !== 'string') return false;
  if (snap['parentId'] !== null && !isNonEmptyString(snap['parentId'])) return false;
  const order = snap['order'];
  if (typeof order !== 'number' || !Number.isFinite(order) || order < 0) return false;
  if (!isJsonRecord(snap['state'])) return false;
  if (
    snap['descriptor'] !== undefined &&
    (typeof snap['descriptor'] !== 'string' || snap['descriptor'].length > DESCRIPTOR_MAX_CHARS)
  ) {
    return false;
  }
  if (snap['alpine'] !== undefined && !isAlpineScopeForest(snap['alpine'])) return false;
  const badges = snap['badges'];
  // Shape-checked like state: a host object with no enumerable props must
  // not slip through an every() over empty values.
  if (!isPlainRecord(badges)) return false;
  return Object.values(badges).every((label) => typeof label === 'string');
}
