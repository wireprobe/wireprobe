/** Request rows and within-row snapshot diffs derived from mirrored history. */

import type {
  JsonRecord,
  JsonValue,
  NormalizedEvent,
  RequestErrorEvent,
  RequestStartEntry,
  RequestStartEvent,
  RequestSuccessEntry,
  RequestSuccessEvent,
} from '../../../protocol';
import { REQUEST_SIZE_WARNING_BYTES } from '../../../shared/requests/constants';
import { isDehydratedTuple } from '../../../shared/requests/dehydrated';
import { lazyLoadArgument } from '../../../shared/requests/lazy-load';
import { isSerializedStub, joinPath } from '../../../shared/serialization';
import { jsonText, MASK_GLYPH } from './mask';

export interface RequestRow {
  requestId: string;
  ts: number;
  start?: RequestStartEvent;
  terminal?: RequestSuccessEvent | RequestErrorEvent;
  warned: boolean;
}

export type DiffKind = 'added' | 'removed' | 'changed';
export interface RequestDiffEntry {
  path: string;
  kind: DiffKind;
  before?: JsonValue;
  after?: JsonValue;
}

export interface ComponentRequestDiff {
  componentId: string;
  changes: RequestDiffEntry[];
}

const stableCompare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function deriveRequestRows(events: readonly NormalizedEvent[]): RequestRow[] {
  const rows = new Map<string, RequestRow>();
  for (const event of events) {
    if (
      event.type !== 'request:start' &&
      event.type !== 'request:success' &&
      event.type !== 'request:error'
    ) continue;
    const row: RequestRow = rows.get(event.requestId) ?? {
      requestId: event.requestId,
      ts: event.ts,
      warned: false,
    };
    row.ts = Math.min(row.ts, event.ts);
    if (event.type === 'request:start') row.start = event;
    else row.terminal = event;
    rows.set(event.requestId, row);
  }
  for (const row of rows.values()) {
    row.warned =
      (row.start?.payloadBytes ?? 0) >= REQUEST_SIZE_WARNING_BYTES ||
      (row.terminal?.responseBytes ?? 0) >= REQUEST_SIZE_WARNING_BYTES;
  }
  return [...rows.values()].sort((a, b) => b.ts - a.ts || stableCompare(a.requestId, b.requestId));
}

const isContainer = (value: JsonValue): value is JsonValue[] | Record<string, JsonValue> =>
  typeof value === 'object' && value !== null && !isSerializedStub(value);

const orderedKeys = (value: JsonValue[] | Record<string, JsonValue>): string[] =>
  Object.keys(value).sort((a, b) => {
    if (Array.isArray(value)) return Number(a) - Number(b);
    return stableCompare(a, b);
  });

function flattenOneSide(
  value: JsonValue,
  path: string,
  kind: 'added' | 'removed',
  out: RequestDiffEntry[],
): void {
  if (isDehydratedTuple(value)) {
    flattenOneSide(value[0] as JsonValue, path, kind, out);
    return;
  }
  if (isContainer(value)) {
    const keys = orderedKeys(value);
    if (keys.length > 0) {
      for (const key of keys) {
        flattenOneSide(
          (value as Record<string, JsonValue>)[key]!,
          joinPath(path, Array.isArray(value) ? Number(key) : key),
          kind,
          out,
        );
      }
      return;
    }
  }
  out.push(kind === 'added' ? { path, kind, after: value } : { path, kind, before: value });
}

/** A synthesizer meta as a comparable string — key order is not meaning. */
function metaKey(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(metaKey).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${metaKey(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

/**
 * Compares the snapshot data sent and returned in PROPERTY form (M6.5 R1c).
 * Livewire dehydrates rich types as `[value, meta]` tuples; walking that
 * form raw put the wrapper in every path (`items.0.0.0.name` for
 * `items.0.name`) and reported the synthesizer metadata as state
 * (`items.0.1.s added`). Tuples are unwrapped on both sides at every depth,
 * so a path names a property. A meta that changed while the value did not —
 * a model collection whose keys changed (models dehydrate to a null value),
 * a date that changed its type — is one change on the property.
 */
function compare(before: JsonValue, after: JsonValue, path: string, out: RequestDiffEntry[]): void {
  const beforeStub = isSerializedStub(before) ? before : null;
  const afterStub = isSerializedStub(after) ? after : null;
  if (beforeStub || afterStub) {
    if (!beforeStub || !afterStub || beforeStub.size !== afterStub.size) {
      out.push({ path, kind: 'changed', before, after });
    }
    return;
  }

  const beforeTuple = isDehydratedTuple(before);
  const afterTuple = isDehydratedTuple(after);
  if (beforeTuple || afterTuple) {
    const mark = out.length;
    compare(
      beforeTuple ? (before[0] as JsonValue) : before,
      afterTuple ? (after[0] as JsonValue) : after,
      path,
      out,
    );
    if (out.length === mark && beforeTuple && afterTuple && metaKey(before[1]) !== metaKey(after[1])) {
      out.push({ path, kind: 'changed', before, after });
    }
    return;
  }

  if (isContainer(before) && isContainer(after)) {
    if (Array.isArray(before) !== Array.isArray(after)) {
      out.push({ path, kind: 'changed', before, after });
      return;
    }
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort((a, b) =>
      Array.isArray(before) ? Number(a) - Number(b) : stableCompare(a, b),
    );
    for (const key of keys) {
      const childPath = joinPath(path, Array.isArray(before) ? Number(key) : key);
      const hasBefore = Object.prototype.hasOwnProperty.call(before, key);
      const hasAfter = Object.prototype.hasOwnProperty.call(after, key);
      if (!hasBefore) {
        flattenOneSide((after as Record<string, JsonValue>)[key]!, childPath, 'added', out);
      } else if (!hasAfter) {
        flattenOneSide((before as Record<string, JsonValue>)[key]!, childPath, 'removed', out);
      } else {
        compare(
          (before as Record<string, JsonValue>)[key]!,
          (after as Record<string, JsonValue>)[key]!,
          childPath,
          out,
        );
      }
    }
    return;
  }

  // Strict equality, not Object.is: JSON round-trips can turn 0.0 into -0
  // (PHP json_encode(-0.0) emits -0.0), and Object.is would report a phantom
  // change between two values that both render as "0". NaN cannot occur in
  // protocol values — validators reject non-finite numbers.
  if (before !== after) out.push({ path, kind: 'changed', before, after });
}

export function diffRequestRow(row: RequestRow): ComponentRequestDiff[] {
  if (!row.start || row.terminal?.type !== 'request:success') return [];
  const sent = new Map<string, RequestStartEntry>();
  for (const entry of row.start.entries) {
    if (entry.componentId && entry.data !== undefined) sent.set(entry.componentId, entry);
  }
  const diffs: ComponentRequestDiff[] = [];
  for (const returned of row.terminal.entries as RequestSuccessEntry[]) {
    if (!returned.componentId || returned.data === undefined) continue;
    const outgoing = sent.get(returned.componentId);
    if (!outgoing || outgoing.data === undefined) continue;
    const changes: RequestDiffEntry[] = [];
    compare(outgoing.data, returned.data, '', changes);
    if (changes.length > 0) diffs.push({ componentId: returned.componentId, changes });
  }
  return diffs.sort((a, b) => stableCompare(a.componentId, b.componentId));
}

// ---------------------------------------------------------------------------
// Per-entry information design (M5 §4). These turn the JSON blocks M3 already
// captures into the four labelled reads the design calls for. Every one of
// them renders ONLY what was captured — nothing is inferred or filled in.

const MAX_LINES = 200;

/** One value as a line shows it. Masked, a stub keeps its type and size and
 * loses its preview; everything else is the glyph. */
const scalar = (value: JsonValue, masked = false): string => {
  if (masked && !isSerializedStub(value)) {
    return typeof value === 'object' && value !== null ? jsonText(value, true) : MASK_GLYPH;
  }
  if (isSerializedStub(value)) {
    if (masked && value.reason === 'unsupported') return MASK_GLYPH;
    switch (value.reason) {
      case 'size':
        return `[${value.type} capped — ${value.size} bytes]`;
      case 'depth':
        return `[${value.type} beyond depth limit]`;
      case 'cycle':
        return '[circular reference]';
      default:
        return value.preview ?? `[${value.type}]`;
    }
  }
  if (typeof value === 'string') return JSON.stringify(value);
  // A container reaching here is empty, or is an argument shown inline:
  // print its JSON, never `[object Object]`.
  if (typeof value === 'object' && value !== null) {
    try {
      return JSON.stringify(value) ?? String(value);
    } catch {
      return Array.isArray(value) ? 'Array' : 'Object';
    }
  }
  return String(value);
};

/** What a leaf value is, for the state tree's value colours. */
export type LeafType = 'string' | 'number' | 'boolean' | 'null' | 'stub' | 'other';
const leafType = (value: JsonValue): LeafType =>
  isSerializedStub(value)
    ? 'stub'
    : value === null
      ? 'null'
      : typeof value === 'string'
        ? 'string'
        : typeof value === 'number'
          ? 'number'
          : typeof value === 'boolean'
            ? 'boolean'
            : 'other';

/** One changed leaf the client sent up: its path, its value as text, what the value is. */
export interface UpdateEntry {
  path: string;
  value: string;
  type: LeafType;
}

/** One entry per changed leaf the client sent up. An empty updates bag yields
 * none: the block then reads "—", which is the truth, rather than a `(root)`
 * line that says nothing. */
export function updateEntries(updates: JsonValue | undefined, masked = false): UpdateEntry[] {
  if (updates === undefined) return [];
  if (
    typeof updates === 'object' &&
    updates !== null &&
    !isSerializedStub(updates) &&
    Object.keys(updates).length === 0
  ) {
    return [];
  }
  const entries: UpdateEntry[] = [];
  const walk = (value: JsonValue, path: string): void => {
    if (entries.length >= MAX_LINES) return;
    if (
      typeof value === 'object' &&
      value !== null &&
      !isSerializedStub(value) &&
      Object.keys(value).length > 0
    ) {
      for (const [key, child] of Object.entries(value)) {
        // The top-level keys are Livewire's own update paths, already dotted
        // (`items.1.qty`): kept as written, never escaped as one segment.
        const next = path === '' && !Array.isArray(value) ? key : joinPath(path, Array.isArray(value) ? Number(key) : key);
        walk(child as JsonValue, next);
      }
      return;
    }
    entries.push({ path: path || '(root)', value: scalar(value, masked), type: leafType(value) });
  };
  walk(updates, '');
  return entries;
}

/** `manifest.0.qty = 14` — the same entries, each as one line of text. */
export function updateLines(updates: JsonValue | undefined, masked = false): string[] {
  return updateEntries(updates, masked).map((entry) => `${entry.path} = ${entry.value}`);
}

/**
 * Livewire's event delivery: a listener answering a dispatched event runs as
 * the internal call `__dispatch(name, params)`. Read as the event it answered.
 */
export function eventCallName(call: { method: string; params: JsonValue }): string | null {
  if (call.method !== '__dispatch' || !Array.isArray(call.params)) return null;
  const name = call.params[0];
  return typeof name === 'string' ? name : null;
}

/** `jettison(3)` — method plus its captured arguments; `on beacon-pinged {…}` for an event. */
export function callLines(
  calls: readonly { method: string; params: JsonValue }[] | undefined,
  masked = false,
): string[] {
  if (!calls) return [];
  return calls.slice(0, MAX_LINES).map((call) => {
    const event = eventCallName(call);
    if (event !== null) {
      const payload = (call.params as JsonValue[])[1];
      return payload === undefined ? `on ${event}` : `on ${event} ${jsonText(payload, masked)}`;
    }
    // A lazy component's argument is an encoded snapshot: the Overview shows
    // what it holds, so the line does not repeat 1 KB of Base64.
    if (lazyLoadArgument(call) !== null) return `${call.method}(…)`;
    const params = call.params;
    const args = Array.isArray(params)
      ? params.map((param) => scalar(param, masked)).join(', ')
      : params === undefined || params === null
        ? ''
        : scalar(params, masked);
    return `${call.method}(${args})`;
  });
}

/**
 * Returned effects as an EXPANDABLE tree, not a summary line.
 *
 * The capture already holds the whole serialized value — an `Array(47)` that
 * cannot be opened is data we collected and then hid. These entries feed the
 * same recursive value tree the state inspector and the Events payload use,
 * so a returned effect opens exactly like component state does.
 *
 * Two keys are handled rather than passed through:
 * - `dispatches` is dropped; it has its own labelled block beside this one.
 * - `htmlBytes` becomes an `html` row carrying a size stub. The morph
 *   fragment genuinely is size-only here (its bounded excerpt has its own
 *   section), and a stub is how this panel says "elided, N bytes" everywhere
 *   else — so it renders italic and non-expandable, truthfully.
 */
export function effectTreeEntries(
  effects: JsonRecord | undefined,
): { key: string; value: JsonValue }[] {
  if (!effects) return [];
  const entries: { key: string; value: JsonValue }[] = [];
  for (const [key, value] of Object.entries(effects)) {
    if (key === 'dispatches') continue;
    if (key === 'htmlBytes' && typeof value === 'number') {
      entries.push({ key: 'html', value: morphFragmentStub(value) });
      continue;
    }
    entries.push({ key, value });
    if (entries.length >= MAX_LINES) break;
  }
  return entries;
}

/** Reuses the serializer's stub shape so the tree renders it like any other
 * elided value: `[morph fragment capped — 14336 bytes]`, italic, no caret. */
const morphFragmentStub = (bytes: number): JsonValue => ({
  __lw_stub: true,
  type: 'morph fragment',
  size: bytes,
  path: 'html',
  reason: 'size',
});

/** A dispatched event read straight off the captured effect: its name, and its params as text. */
export function dispatchedEvents(effects: JsonRecord | undefined, masked = false): { name: string; params: string | null }[] {
  const dispatches = effects?.['dispatches'];
  if (!Array.isArray(dispatches)) return [];
  const events: { name: string; params: string | null }[] = [];
  for (const entry of dispatches) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue;
    const record = entry as Record<string, JsonValue>;
    const name = record['name'];
    if (typeof name !== 'string') continue;
    const params = record['params'];
    events.push({ name, params: params === undefined ? null : summarizeParams(params, masked) });
    if (events.length >= MAX_LINES) break;
  }
  return events;
}

/** `beacon-pinged {pings: 4}` — the same events, each as one line of text. */
export function dispatchedEventLines(effects: JsonRecord | undefined, masked = false): string[] {
  return dispatchedEvents(effects, masked).map((event) => (event.params === null ? event.name : `${event.name} ${event.params}`));
}

function summarizeParams(params: JsonValue, masked: boolean): string {
  return jsonText(params, masked);
}

/** Slow past a panel-local threshold — presentation only, no protocol change. */
export const isSlow = (row: RequestRow, thresholdMs: number): boolean =>
  (row.terminal?.durationMs ?? 0) >= thresholdMs;

/** Text a request row is searchable by. */
export const requestSearchText = (row: RequestRow): string =>
  [
    row.start?.method ?? '',
    row.start?.uri ?? '',
    String(row.terminal && 'status' in row.terminal ? (row.terminal.status ?? '') : ''),
    ...(row.start?.entries ?? []).map((entry) => entry.name ?? ''),
    // What the request called: the list row shows it, so search finds it.
    ...(row.start?.entries ?? []).flatMap((entry) =>
      (entry.calls ?? []).map((call) => eventCallName(call) ?? call.method),
    ),
  ].join(' ');
