/**
 * Cycle-safe, deterministic JSON serializer (spec §2.2, M2 §2) — every state
 * value and dispatch parameter passes through here BEFORE entering the
 * protocol. Nothing it returns can make frame validation or postMessage
 * fail: unsupported values (undefined, functions, symbols, bigint,
 * non-finite numbers, DOM nodes, host objects) become bounded stubs.
 *
 * Depth semantics: a top-level property's value sits at depth 1; children of
 * a container at depth d sit at d+1. A NON-EMPTY container whose children
 * would exceed `maxDepth` is replaced by a depth stub instead of descending —
 * scalars stay visible through depth `maxDepth` exactly.
 *
 * The 10 KB cap applies to the ENCODED UTF-8 JSON size of each top-level
 * property (and of each dispatch parameter — same discipline).
 *
 * M2 renders stubs as non-expandable previews; lazy inspection is M3
 * (`cmd:inspect`).
 */

import type { JsonRecord, JsonValue } from '../../protocol';
import { joinPath } from './paths';

export type StubReason = 'depth' | 'size' | 'cycle' | 'unsupported';

/** A type alias, not an interface: aliases get an implicit index signature,
 * which keeps stubs assignable to protocol `JsonValue`. */
export type SerializedStub = {
  __lw_stub: true;
  /** What the replaced value was: 'array', 'object', a scalar typeof, or a host constructor name. */
  type: string;
  /** Measured UTF-8 JSON byte size when measurable; a bounded estimate (or 0 = unknown) otherwise. */
  size: number;
  /** Canonical escaped path of the replaced value. */
  path: string;
  reason: StubReason;
  /** Short display text for unsupported values ("NaN", "42n", "ƒ inc()"). */
  preview?: string;
};

export const SERIALIZATION_DEFAULTS = {
  maxDepth: 6,
  maxPropertyBytes: 10 * 1024,
} as const;

export interface SerializeOptions {
  maxDepth?: number;
  maxPropertyBytes?: number;
}

export const INSPECT_RESULT_MAX_BYTES = 256 * 1024;

export function isSerializedStub(value: unknown): value is SerializedStub {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Record<string, unknown>)['__lw_stub'] === true
  );
}

export function isInspectableStub(value: unknown): value is SerializedStub {
  return isSerializedStub(value) && (value.reason === 'depth' || value.reason === 'size');
}

/**
 * True when a serialized value carries a stub ANYWHERE inside it — i.e. part
 * of it was elided at capture time. Replay refuses such payloads (M5 §3): a
 * truncated dispatch would send data the page never actually saw.
 */
export function containsStub(value: JsonValue): boolean {
  if (isSerializedStub(value)) return true;
  if (Array.isArray(value)) return value.some(containsStub);
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).some(containsStub);
  }
  return false;
}

const utf8 = new TextEncoder();

const byteLength = (text: string): number => utf8.encode(text).length;

/** Ceiling for size ESTIMATES (depth stubs) so hostile/huge values cannot
 * make the estimator itself expensive. Exact measurements are not capped. */
const ESTIMATE_BUDGET_BYTES = 128 * 1024;

function stub(
  type: string,
  size: number,
  path: string,
  reason: StubReason,
  preview?: string,
): SerializedStub {
  return { __lw_stub: true, type, size, path, reason, ...(preview !== undefined ? { preview } : {}) };
}

/** Prototype check — host objects and class instances are never descended
 * into. Values from another realm (iframe) fail this and stub out too. */
function isPlainRecord(value: object): boolean {
  try {
    const proto: unknown = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  } catch {
    return false;
  }
}

/** Display label for a value we refuse to descend into. All introspection is
 * guarded — hostile host objects may throw on any property access. */
function typeLabel(value: unknown): string {
  if (value === null) return 'null';
  const t = typeof value;
  if (t !== 'object') return t;
  try {
    if (Array.isArray(value)) return 'array';
    if (typeof Node !== 'undefined' && value instanceof Node) {
      return `DOM<${(value as Node).nodeName}>`;
    }
    if (isPlainRecord(value as object)) return 'object';
    const name = (value as { constructor?: { name?: unknown } }).constructor?.name;
    if (typeof name === 'string' && name.length > 0) return name;
  } catch {
    // fall through
  }
  return 'object';
}

function unsupportedPreview(value: unknown): string | undefined {
  try {
    switch (typeof value) {
      case 'undefined':
        return 'undefined';
      case 'number':
        return String(value); // NaN / Infinity / -Infinity
      case 'bigint':
        return `${String(value)}n`;
      case 'function':
        return `ƒ ${(value as { name?: string }).name || 'anonymous'}()`;
      case 'symbol':
        return String(value);
      case 'object':
        if (value instanceof Date) return value.toISOString();
        return undefined;
      default:
        return undefined;
    }
  } catch {
    return undefined;
  }
}

/** Bounded byte estimate for values we did not fully serialize (depth
 * stubs). Never throws, never descends a node twice, stops at the budget. */
function boundedByteEstimate(value: unknown): number {
  let bytes = 0;
  const seen = new Set<object>();

  const visit = (v: unknown): void => {
    if (bytes > ESTIMATE_BUDGET_BYTES) return;
    if (v === null) {
      bytes += 4;
      return;
    }
    switch (typeof v) {
      case 'string':
        bytes += byteLength(v) + 2;
        return;
      case 'number':
      case 'boolean':
        bytes += String(v).length;
        return;
      case 'object':
        break;
      default:
        bytes += 4; // would become a stub-sized placeholder anyway
        return;
    }
    const obj = v as object;
    if (seen.has(obj)) return;
    seen.add(obj);
    try {
      if (Array.isArray(obj)) {
        bytes += 2 + obj.length;
        for (const item of obj) visit(item);
      } else if (isPlainRecord(obj)) {
        bytes += 2;
        for (const key of Object.keys(obj)) {
          bytes += byteLength(key) + 4;
          visit((obj as Record<string, unknown>)[key]);
        }
      } else {
        bytes += 2;
      }
    } catch {
      // hostile host object mid-walk — keep what we counted
    }
  };

  visit(value);
  return Math.min(bytes, ESTIMATE_BUDGET_BYTES);
}

function serializeInner(
  value: unknown,
  path: string,
  depth: number,
  ancestors: Set<object>,
  maxDepth: number,
): JsonValue {
  if (value === null) return null;

  switch (typeof value) {
    case 'string':
    case 'boolean':
      return value;
    case 'number':
      return Number.isFinite(value)
        ? value
        : stub('number', 0, path, 'unsupported', unsupportedPreview(value));
    case 'object':
      break;
    default:
      // undefined, function, symbol, bigint
      return stub(typeof value, 0, path, 'unsupported', unsupportedPreview(value));
  }

  const obj = value as object;
  const isArr = Array.isArray(obj);
  if (!isArr && !isPlainRecord(obj)) {
    return stub(typeLabel(obj), 0, path, 'unsupported', unsupportedPreview(obj));
  }

  // Ancestor set, not a global seen set: repeated NON-cyclic references
  // serialize fully; only a true cycle stubs (M2 §2).
  if (ancestors.has(obj)) {
    return stub(isArr ? 'array' : 'object', 0, path, 'cycle');
  }

  const keys = isArr ? null : Object.keys(obj);
  const isEmpty = isArr ? (obj as unknown[]).length === 0 : keys!.length === 0;
  if (!isEmpty && depth >= maxDepth) {
    return stub(isArr ? 'array' : 'object', boundedByteEstimate(obj), path, 'depth');
  }

  ancestors.add(obj);
  try {
    if (isArr) {
      return (obj as unknown[]).map((_, index) => {
        let item: unknown;
        try {
          item = (obj as unknown[])[index];
        } catch {
          return stub('unknown', 0, joinPath(path, index), 'unsupported');
        }
        return serializeInner(item, joinPath(path, index), depth + 1, ancestors, maxDepth);
      });
    }
    // Null prototype: a key literally named `__proto__` (valid decoded
    // JSON) must become an own property, not a prototype assignment that
    // silently vanishes from the encoded output.
    const out: JsonRecord = Object.create(null) as JsonRecord;
    for (const key of keys!) {
      const childPath = joinPath(path, key);
      let item: unknown;
      try {
        item = (obj as Record<string, unknown>)[key]; // getters may throw
      } catch {
        out[key] = stub('unknown', 0, childPath, 'unsupported');
        continue;
      }
      out[key] = serializeInner(item, childPath, depth + 1, ancestors, maxDepth);
    }
    return out;
  } finally {
    ancestors.delete(obj);
  }
}

/**
 * Serialize ONE top-level component property (or one dispatch parameter):
 * depth-limits, then applies the encoded-size cap to the whole property.
 */
export function serializeProperty(
  name: string | number,
  value: unknown,
  opts: SerializeOptions = {},
): JsonValue {
  const maxDepth = opts.maxDepth ?? SERIALIZATION_DEFAULTS.maxDepth;
  const maxBytes = opts.maxPropertyBytes ?? SERIALIZATION_DEFAULTS.maxPropertyBytes;
  const path = joinPath('', name);
  const serialized = serializeInner(value, path, 1, new Set(), maxDepth);
  const size = byteLength(JSON.stringify(serialized));
  if (size > maxBytes) {
    return stub(typeLabel(value), size, path, 'size');
  }
  return serialized;
}

/** Serialize a freshly inspected value while preserving its existing
 * canonical root path. The depth budget restarts at that root. */
export function serializeValueAtPath(
  path: string,
  value: unknown,
  opts: SerializeOptions = {},
): JsonValue {
  const maxDepth = opts.maxDepth ?? SERIALIZATION_DEFAULTS.maxDepth;
  const maxBytes = opts.maxPropertyBytes ?? INSPECT_RESULT_MAX_BYTES;
  const serialized = serializeInner(value, path, 1, new Set(), maxDepth);
  const size = byteLength(JSON.stringify(serialized));
  if (size > maxBytes) return stub(typeLabel(value), size, path, 'size');
  return serialized;
}

/** Serialize a top-level state record — the cap applies per property. */
export function serializeState(
  state: Record<string, unknown>,
  opts: SerializeOptions = {},
): JsonRecord {
  const out: JsonRecord = Object.create(null) as JsonRecord; // own `__proto__` keys stay own
  for (const key of Object.keys(state)) {
    let value: unknown;
    try {
      value = state[key];
    } catch {
      out[key] = stub('unknown', 0, joinPath('', key), 'unsupported');
      continue;
    }
    out[key] = serializeProperty(key, value, opts);
  }
  return out;
}

/**
 * Serialize dispatch parameters (M2 §1 `event:dispatched`). The size cap
 * applies per parameter — array entries and named keys are each one
 * parameter; a scalar payload is a single one.
 */
export function serializeParams(params: unknown, opts: SerializeOptions = {}): JsonValue {
  if (Array.isArray(params)) {
    return params.map((param, index) => serializeProperty(index, param, opts));
  }
  if (typeof params === 'object' && params !== null && isPlainRecord(params)) {
    return serializeState(params as Record<string, unknown>, opts);
  }
  return serializeProperty(0, params, opts);
}
