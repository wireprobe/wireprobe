/**
 * What the Requests tab's list row and detail sub-tabs show (M6.5, outcome B
 * modernized): the row's identity, the state changes grouped by property, the
 * query summary, and the pairing with the Server tab. Read only from what the
 * buffer holds; nothing is inferred.
 */

import type { CompanionPayload, JsonValue, RequestStartEntry, RequestSuccessEntry } from '../../../protocol';
import { isDehydratedTuple } from '../../../shared/requests/dehydrated';
import { isSerializedStub, joinPath, splitPath } from '../../../shared/serialization';
import { callLines, diffRequestRow, eventCallName, type DiffKind, type RequestDiffEntry, type RequestRow } from './requests';
import { allRows, isNPlusOne, rowLabel, type ServerListRow } from './server';

// ---------------------------------------------------------------------------
// The list row: what the request did

/** `call`: a method ran; `event`: listeners answered a dispatched event;
 * `update`: only properties were synced (`$commit`). */
export type RequestKind = 'call' | 'event' | 'update' | 'none';

export interface RequestIdentity {
  /** The first component's name, if the capture has one. */
  component: string | null;
  /** Further components in the same request. */
  moreComponents: number;
  /** `searchPlate()`, or `update query` when nothing was called. */
  label: string | null;
  /** Further calls (or further updates, for an update-only request). */
  moreLabels: number;
  kind: RequestKind;
}

/** Livewire's sync-only marker: a request that called nothing, only sent updates. */
const SYNC_ONLY = '$commit';

const updatePaths = (updates: JsonValue | undefined): string[] =>
  updates !== undefined && typeof updates === 'object' && updates !== null && !Array.isArray(updates) && !isSerializedStub(updates)
    ? Object.keys(updates)
    : [];

export function requestIdentity(row: RequestRow, masked = false): RequestIdentity {
  const entries: (RequestStartEntry | RequestSuccessEntry)[] =
    row.start?.entries ?? (row.terminal?.type === 'request:success' ? row.terminal.entries : []);
  const first = entries[0];
  const component = first?.name ?? null;
  const moreComponents = Math.max(0, entries.length - 1);
  const calls = (row.start?.entries ?? []).flatMap((entry) => entry.calls ?? []).filter((call) => call.method !== SYNC_ONLY);
  if (calls.length > 0) {
    const event = eventCallName(calls[0]!);
    // Several listeners answering one event pool into one request: one event, not N calls.
    const others = event === null ? calls.length - 1 : calls.filter((c) => eventCallName(c) !== event).length;
    return event !== null
      ? { component, moreComponents, label: `on ${event}`, moreLabels: others, kind: 'event' }
      : { component, moreComponents, label: callLines([calls[0]!], masked)[0] ?? null, moreLabels: others, kind: 'call' };
  }
  const paths = (row.start?.entries ?? []).flatMap((entry) => updatePaths(entry.updates));
  if (paths.length > 0) {
    return { component, moreComponents, label: `update ${paths[0]}`, moreLabels: paths.length - 1, kind: 'update' };
  }
  return { component, moreComponents, label: null, moreLabels: 0, kind: 'none' };
}

// ---------------------------------------------------------------------------
// Changes: the diff grouped by top-level property

/** A value in property form: Livewire's `[value, meta]` tuples unwrapped. */
export function propertyValue(value: JsonValue | undefined): JsonValue | undefined {
  if (value === undefined) return undefined;
  if (isDehydratedTuple(value)) return propertyValue(value[0] as JsonValue);
  if (isSerializedStub(value)) return value;
  if (Array.isArray(value)) return value.map((item) => propertyValue(item) as JsonValue);
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, JsonValue> = {};
    for (const [key, child] of Object.entries(value)) out[key] = propertyValue(child) as JsonValue;
    return out;
  }
  return value;
}

export interface PropertyChange {
  property: string;
  kind: DiffKind;
  /** The property's whole value, sent and returned, in property form. */
  before: JsonValue | undefined;
  after: JsonValue | undefined;
  /** True when the change is the property itself (a scalar), not leaves under it. */
  scalar: boolean;
  leaves: RequestDiffEntry[];
  added: number;
  changed: number;
  removed: number;
}

export interface ComponentChanges {
  componentId: string;
  name: string | null;
  changed: PropertyChange[];
  unchanged: { property: string; value: JsonValue | undefined }[];
  leafCount: number;
}

const isContainer = (value: JsonValue | undefined): boolean =>
  typeof value === 'object' && value !== null && !isSerializedStub(value);

export function componentChanges(row: RequestRow): ComponentChanges[] {
  if (!row.start || row.terminal?.type !== 'request:success') return [];
  const sent = new Map(row.start.entries.filter((e) => e.componentId).map((e) => [e.componentId!, e]));
  const leavesById = new Map(diffRequestRow(row).map((group) => [group.componentId, group.changes]));
  const out: ComponentChanges[] = [];
  for (const returned of row.terminal.entries) {
    if (!returned.componentId || returned.data === undefined) continue;
    const outgoing = sent.get(returned.componentId);
    if (!outgoing || outgoing.data === undefined) continue;
    const before = (propertyValue(outgoing.data) ?? {}) as Record<string, JsonValue>;
    const after = (propertyValue(returned.data) ?? {}) as Record<string, JsonValue>;
    const leaves = leavesById.get(returned.componentId) ?? [];
    const byProperty = new Map<string, RequestDiffEntry[]>();
    for (const leaf of leaves) {
      const property = splitPath(leaf.path)[0] ?? '';
      const list = byProperty.get(property) ?? [];
      list.push(leaf);
      byProperty.set(property, list);
    }
    const changed: PropertyChange[] = [];
    for (const [property, list] of byProperty) {
      const b = before[property];
      const a = after[property];
      const scalar = list.length === 1 && list[0]!.path === joinPath('', property);
      const kind: DiffKind = b === undefined ? 'added' : a === undefined ? 'removed' : 'changed';
      changed.push({
        property,
        kind: scalar ? list[0]!.kind : kind,
        before: b,
        after: a,
        scalar: scalar && !isContainer(b) && !isContainer(a),
        leaves: list,
        added: list.filter((l) => l.kind === 'added').length,
        changed: list.filter((l) => l.kind === 'changed').length,
        removed: list.filter((l) => l.kind === 'removed').length,
      });
    }
    // Scalar changes first (the searched value, the step), then the collections that
    // filled or emptied, so two small changes are never lost below fifty leaves.
    changed.sort((x, y) => Number(y.scalar) - Number(x.scalar));
    const unchanged = Object.keys(after)
      .filter((property) => !byProperty.has(property))
      .map((property) => ({ property, value: after[property] }));
    out.push({ componentId: returned.componentId, name: returned.name ?? outgoing.name ?? null, changed, unchanged, leafCount: leaves.length });
  }
  return out;
}

/** Strings past this many characters are shortened by `shapeText`. */
export const SHAPE_TEXT_MAX = 80;

/** A short description of a value's shape: `3 records`, `[ ]`, `"IGF0088"`. */
export function shapeText(value: JsonValue | undefined): string {
  if (value === undefined) return '—';
  if (isSerializedStub(value)) return `${value.type} · ${value.size} B`;
  if (Array.isArray(value)) {
    if (value.length === 0) return '[ ]';
    const records = value.every((item) => typeof item === 'object' && item !== null && !Array.isArray(item) && !isSerializedStub(item));
    return `${value.length} ${records ? (value.length === 1 ? 'record' : 'records') : value.length === 1 ? 'item' : 'items'}`;
  }
  if (typeof value === 'object' && value !== null) {
    const n = Object.keys(value).length;
    return n === 0 ? '{ }' : `{${n} ${n === 1 ? 'key' : 'keys'}}`;
  }
  if (typeof value === 'string') return JSON.stringify(value.length > SHAPE_TEXT_MAX ? `${value.slice(0, SHAPE_TEXT_MAX - 1)}…` : value);
  return String(value);
}

/** How many characters a string value has when `shapeText` shortened it, else null. */
export function shortenedLength(value: JsonValue | undefined): number | null {
  return typeof value === 'string' && value.length > SHAPE_TEXT_MAX ? value.length : null;
}

/**
 * A side of a change, whole, for the clipboard — the form a diff viewer wants:
 * a string as its own text (real line breaks, no quotes or escapes), anything
 * else as indented JSON, one key or item per line. Null where there is nothing
 * to copy: the side is absent (added, removed), or the capture kept only a
 * stub of it.
 */
export function changeCopyText(value: JsonValue | undefined): string | null {
  if (value === undefined || isSerializedStub(value)) return null;
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2);
}

/** Leaves of one property, grouped by record (`items.0.*`, `items.1.*`) when it is a list. */
export function leafGroups(change: PropertyChange): { key: string | null; leaves: RequestDiffEntry[] }[] {
  const groups = new Map<string | null, RequestDiffEntry[]>();
  for (const leaf of change.leaves) {
    const segments = splitPath(leaf.path);
    const key = segments.length >= 3 ? segments[1]! : null;
    const list = groups.get(key) ?? [];
    list.push(leaf);
    groups.set(key, list);
  }
  return [...groups].map(([key, leaves]) => ({ key, leaves }));
}

/** The leaf's path below its property and record: `vbh` for `items.0.vbh`. */
export function leafLabel(change: PropertyChange, leaf: RequestDiffEntry, grouped: boolean): string {
  const segments = splitPath(leaf.path).slice(grouped ? 2 : 1);
  return segments.length === 0 ? change.property : segments.reduce((path, segment) => joinPath(path, segment), '');
}

/** The Changes sub-tab's count, per change kind: `{changed: 4, added: 0, removed: 0}`. */
export function changeCounts(changes: readonly ComponentChanges[]): Record<DiffKind, number> {
  const counts: Record<DiffKind, number> = { changed: 0, added: 0, removed: 0 };
  for (const component of changes) for (const change of component.changed) counts[change.kind] += 1;
  return counts;
}

// ---------------------------------------------------------------------------
// The query summary (R4): the full list lives in the Server tab

export interface QuerySummary {
  count: number;
  timeMs: number;
  repeated: number;
  nPlusOne: number;
  withheld: number;
}

export function querySummary(data: CompanionPayload): QuerySummary | null {
  const queries = data.request?.queries;
  if (queries === undefined) return null;
  const rows = allRows(data);
  const labels = rows.map((row) => rowLabel(row)?.kind);
  const across = (queries.across ?? []).filter((entry) => isNPlusOne(entry));
  return {
    count: queries.count,
    timeMs: queries.time_ms,
    repeated: labels.filter((kind) => kind === 'repeated').length,
    nPlusOne: labels.filter((kind) => kind === 'n+1').length + across.length,
    withheld: rows.filter((row) => row.withheld !== undefined).length,
  };
}

// ---------------------------------------------------------------------------
// Requests ↔ Server, paired by the request id the payload carries

/** The Server list row for a request, or null (no payload, or it left the list). */
export function serverKeyForRequest(rows: readonly ServerListRow[], requestId: string): string | null {
  return rows.find((row) => row.event.requestId === requestId)?.key ?? null;
}
