/**
 * Alpine-in-context protocol values (M4 §6).
 *
 * These values are always owned by a Livewire component snapshot. They do
 * not form a second registry and deliberately contain no cross-snapshot
 * identity: scope indexes are rebuilt for every capture.
 */

import type { JsonRecord } from './json';
import { isJsonRecord, isPlainRecord } from './json';

export const ALPINE_WIRE_MARKER = '__wireprobe_alpine' as const;

export interface AlpineWireMarker extends JsonRecord {
  [ALPINE_WIRE_MARKER]: 'wire';
  componentId: string;
}

export interface AlpineScopeSnapshot {
  componentId: string;
  index: number;
  parentScope: number | null;
  label: string;
  /** Measured serialized byte size before any component-level degradation. */
  size: number;
  /** Omitted by the label-only and count-only degradation levels. */
  data?: JsonRecord;
  /** Keys not read because this scope exhausted its materialization budget. */
  unreadKeys?: number;
  /**
   * Keys this scope inherits unchanged from `parentScope` and therefore does
   * not repeat. `Alpine.$data` returns the MERGED scope, so without this a
   * deep scope restates every ancestor key — the same collections counted
   * once per level, in the payload and on screen alike.
   */
  inheritedKeys?: number;
}

/**
 * How much of the forest survived the per-component byte budget:
 * - `none`    every scope kept its data;
 * - `partial` the largest scopes gave up their data so the rest could keep
 *             theirs — in a nested forest those are also the most redundant,
 *             since `Alpine.$data` merges ancestors into every child;
 * - `labels`  no scope kept data; labels, sizes and structure remain;
 * - `count`   not even the labels fitted, so only the count is reported.
 */
export type AlpineDegradation = 'none' | 'partial' | 'labels' | 'count';

export interface AlpineScopeForest {
  count: number;
  scopes: AlpineScopeSnapshot[];
  degraded: AlpineDegradation;
  /**
   * Present when the per-property cap was tightened below the serialization
   * default to fit the component budget: values over this many bytes became
   * stubs. Structure is unaffected — every key, type and scalar survives a
   * tightening, which is why it is tried before any scope loses its data.
   */
  valueCapBytes?: number;
}

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

const isNonNegativeInteger = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0;

const isFiniteNonNegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

export function isAlpineScopeSnapshot(value: unknown): value is AlpineScopeSnapshot {
  if (!isPlainRecord(value)) return false;
  return (
    isNonEmptyString(value['componentId']) &&
    isNonNegativeInteger(value['index']) &&
    (value['parentScope'] === null || isNonNegativeInteger(value['parentScope'])) &&
    typeof value['label'] === 'string' &&
    isFiniteNonNegative(value['size']) &&
    (value['data'] === undefined || isJsonRecord(value['data'])) &&
    (value['unreadKeys'] === undefined || isNonNegativeInteger(value['unreadKeys'])) &&
    (value['inheritedKeys'] === undefined || isNonNegativeInteger(value['inheritedKeys']))
  );
}

export function isAlpineScopeForest(value: unknown): value is AlpineScopeForest {
  if (!isPlainRecord(value)) return false;
  if (!isNonNegativeInteger(value['count'])) return false;
  if (
    value['degraded'] !== 'none' &&
    value['degraded'] !== 'partial' &&
    value['degraded'] !== 'labels' &&
    value['degraded'] !== 'count'
  ) return false;
  if (!Array.isArray(value['scopes']) || !value['scopes'].every(isAlpineScopeSnapshot)) {
    return false;
  }
  if (value['valueCapBytes'] !== undefined && !isNonNegativeInteger(value['valueCapBytes'])) {
    return false;
  }
  const scopes = value['scopes'] as AlpineScopeSnapshot[];
  const count = value['count'] as number;
  if (value['degraded'] === 'count') {
    if (scopes.length !== 0) return false;
  } else if (scopes.length !== count) {
    return false;
  }
  if (value['degraded'] === 'none' && scopes.some((scope) => scope.data === undefined)) {
    return false;
  }
  if (value['degraded'] === 'labels' && scopes.some((scope) => scope.data !== undefined)) {
    return false;
  }
  // `partial` is the only level that MIXES: it must have shed at least one
  // scope and kept at least one, or it is really `none` or `labels` mislabelled.
  if (
    value['degraded'] === 'partial' &&
    !(
      scopes.some((scope) => scope.data === undefined) &&
      scopes.some((scope) => scope.data !== undefined)
    )
  ) {
    return false;
  }
  return scopes.every(
    (scope, position) =>
      scope.index === position &&
      (scope.parentScope === null || scope.parentScope < scope.index),
  );
}
