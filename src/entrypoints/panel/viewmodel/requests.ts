/** Request rows and within-row snapshot diffs derived from mirrored history. */

import type {
  JsonValue,
  NormalizedEvent,
  RequestErrorEvent,
  RequestStartEntry,
  RequestStartEvent,
  RequestSuccessEntry,
  RequestSuccessEvent,
} from '../../../protocol';
import { REQUEST_SIZE_WARNING_BYTES } from '../../../shared/requests/constants';
import { isSerializedStub, joinPath } from '../../../shared/serialization';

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

function compare(before: JsonValue, after: JsonValue, path: string, out: RequestDiffEntry[]): void {
  const beforeStub = isSerializedStub(before) ? before : null;
  const afterStub = isSerializedStub(after) ? after : null;
  if (beforeStub || afterStub) {
    if (!beforeStub || !afterStub || beforeStub.size !== afterStub.size) {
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
