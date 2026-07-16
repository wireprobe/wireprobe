/**
 * Protocol-owned JSON values (M2 §1).
 *
 * Everything crossing a boundary inside events and snapshots is JSON-safe by
 * construction — the serializer guarantees it at the producer. Validation is
 * structural and RECURSIVE so malformed nested state, host objects, and
 * non-JSON types are rejected at the bridge, not trusted (hard constraint #2,
 * spec §1.2 threat model).
 */

export type JsonValue = null | boolean | number | string | JsonArray | JsonRecord;

/** Interface (not `JsonValue[]`) so TS expands the recursion lazily — an
 * inline union array blows the instantiation limit once these types flow
 * through Vue/Pinia reactivity unwrapping. */
export interface JsonArray extends Array<JsonValue> {}

export interface JsonRecord {
  [key: string]: JsonValue;
}

/**
 * Recursion bound for the validator — far above the serializer's depth limit
 * (6) plus envelope overhead. A deeper value is malformed by definition and
 * must not be able to exhaust the validator's stack (page-origin input).
 */
export const MAX_JSON_VALIDATION_DEPTH = 32;

/**
 * Structural JSON check. Rejects non-finite numbers (JSON cannot carry them),
 * functions/symbols/bigints/undefined, and any object whose prototype is not
 * plain — an `Error` or DOM node survives structured clone as its host type
 * and must never validate as protocol state.
 */
export function isJsonValue(value: unknown, depth = 0): value is JsonValue {
  if (depth > MAX_JSON_VALIDATION_DEPTH) return false;
  if (value === null) return true;
  switch (typeof value) {
    case 'boolean':
    case 'string':
      return true;
    case 'number':
      return Number.isFinite(value);
    case 'object':
      break;
    default:
      return false;
  }
  if (Array.isArray(value)) {
    return value.every((item) => isJsonValue(item, depth + 1));
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  return Object.values(value).every((item) => isJsonValue(item, depth + 1));
}

export function isJsonRecord(value: unknown, depth = 0): value is JsonRecord {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    isJsonValue(value, depth)
  );
}
