/**
 * Timeline derivation (M2 §5): commit rows are built from normalized events
 * grouped by EXPLICIT correlation ID — never by timestamps or array
 * position. Incomplete spans render truthfully: a start without a terminal
 * stays `pending`; a terminal whose start was evicted renders with a null
 * start; nothing is ever synthesized. Morph rows carry only their component
 * — no commit relationship is guessed from timing.
 *
 * Pure derivation over the bounded mirrored history — the panel never grows
 * a second event store.
 */

import type { JsonValue, NormalizedEvent } from '../../../protocol';

export interface DispatchSummary {
  ts: number;
  name: string;
  params: JsonValue;
}

export interface CommitRow {
  kind: 'commit';
  /** Stable across re-derivation and buffer eviction — the keyboard
   * cursor survives new events arriving above it. */
  key: string;
  commitId: string;
  componentId: string;
  componentName: string;
  /** Null when the start event was lost (e.g. evicted from the buffer). */
  startTs: number | null;
  status: 'pending' | 'success' | 'error' | 'skipped';
  /** Null until a terminal event arrives. */
  durationMs: number | null;
  error: string | null;
  dispatches: DispatchSummary[];
  actions: ActionRow[];
  /**
   * The request this commit rode in, from the runtime's OWN documented
   * linkage (v4 `commitIds`) and nothing else. Null means no linkage was
   * recorded — the row then offers no "open request" affordance at all. No
   * timing inference, ever (M3 rule).
   */
  requestId: string | null;
}

export interface ActionRow {
  kind: 'action';
  key: string;
  actionId: string;
  commitId: string | null;
  componentId: string;
  componentName: string;
  method: string;
  startTs: number | null;
  terminalTs: number | null;
  status: 'pending' | 'success' | 'error' | 'cancelled';
  durationMs: number | null;
  error: string | null;
  params?: JsonValue;
}

export interface MorphRow {
  kind: 'morph';
  key: string;
  componentId: string;
  componentName: string;
  ts: number;
  durationMs: number;
}

export interface NavigationRow {
  kind: 'navigated';
  key: string;
  ts: number;
}

/** Documented Livewire/Alpine document event (M5 §3), closed name set. */
export interface LifecycleRow {
  kind: 'lifecycle';
  key: string;
  ts: number;
  name: string;
}

export interface DomEventRow {
  kind: 'dom-event';
  key: string;
  componentId: string;
  componentName: string;
  ts: number;
  name: string;
  target: string;
  detail: JsonValue;
  dropped: number;
}

export type TimelineRow =
  | CommitRow
  | ActionRow
  | MorphRow
  | NavigationRow
  | DomEventRow
  | LifecycleRow;

/**
 * commitId → requestId, built ONLY from the documented linkage the runtime
 * puts on request entries. v3 records none, so v3 rows simply never gain the
 * affordance — which is the whole point: absent linkage, no claim.
 */
export function requestIdsByCommit(
  events: readonly NormalizedEvent[],
): Map<string, string> {
  const map = new Map<string, string>();
  for (const event of events) {
    if (event.type !== 'request:start' && event.type !== 'request:success') continue;
    for (const entry of event.entries) {
      for (const commitId of entry.commitIds ?? []) {
        if (!map.has(commitId)) map.set(commitId, event.requestId);
      }
    }
  }
  return map;
}

/**
 * `nameOf` resolves a display name from the current registry; commit rows
 * prefer the name denormalized onto `commit:start`, then the lookup, then
 * the raw component id — rows stay renderable after destroy/eviction.
 */
export function buildTimeline(
  events: readonly NormalizedEvent[],
  nameOf: (componentId: string) => string | null = () => null,
): TimelineRow[] {
  const requestForCommit = requestIdsByCommit(events);
  const rows: TimelineRow[] = [];
  const commits = new Map<string, CommitRow>();
  const actions = new Map<string, ActionRow>();

  /**
   * Row keys for the keyboard cursor. Commits and actions already carry a
   * correlation ID, so theirs is that ID; the timestamp-only kinds get an
   * ordinal so two morphs of the same component in the same millisecond stay
   * two distinct rows. Derived from CONTENT, never from array position, so
   * the same row keeps its key as events arrive and the buffer evicts.
   */
  const ordinals = new Map<string, number>();
  const key = (base: string): string => {
    const next = (ordinals.get(base) ?? 0) + 1;
    ordinals.set(base, next);
    return `${base}|${next}`;
  };

  const commitRow = (commitId: string, componentId: string, name?: string): CommitRow => {
    let row = commits.get(commitId);
    if (row === undefined) {
      row = {
        kind: 'commit',
        key: `commit|${commitId}`,
        commitId,
        componentId,
        componentName: name ?? nameOf(componentId) ?? componentId,
        startTs: null,
        status: 'pending',
        durationMs: null,
        error: null,
        dispatches: [],
        actions: [],
        requestId: requestForCommit.get(commitId) ?? null,
      };
      commits.set(commitId, row);
      rows.push(row);
    }
    if (name !== undefined && name.length > 0) row.componentName = name;
    return row;
  };

  const actionRow = (event: Extract<NormalizedEvent, { type: `action:${string}` }>): ActionRow => {
    let row = actions.get(event.actionId);
    if (row !== undefined) return row;
    const commitId = event.commitId ?? null;
    row = {
      kind: 'action',
      key: `action|${event.actionId}`,
      actionId: event.actionId,
      commitId,
      componentId: event.componentId,
      componentName: nameOf(event.componentId) ?? event.componentId,
      method: event.method,
      startTs: null,
      terminalTs: null,
      status: 'pending',
      durationMs: null,
      error: null,
    };
    actions.set(event.actionId, row);
    if (commitId === null) rows.push(row);
    else commitRow(commitId, event.componentId).actions.push(row);
    return row;
  };

  for (const event of events) {
    switch (event.type) {
      case 'commit:start': {
        const row = commitRow(
          event.commitId,
          event.componentId,
          event.componentName.length > 0 ? event.componentName : undefined,
        );
        row.startTs = event.ts;
        break;
      }
      case 'commit:success': {
        const row = commitRow(event.commitId, event.componentId);
        if (row.status === 'pending') {
          row.status = 'success';
          row.durationMs = event.durationMs;
        }
        break;
      }
      case 'commit:error': {
        const row = commitRow(event.commitId, event.componentId);
        if (row.status === 'pending') {
          row.status = 'error';
          row.durationMs = event.durationMs;
          row.error = event.error;
        }
        break;
      }
      case 'commit:skipped': {
        const row = commitRow(event.commitId, event.componentId);
        if (row.status === 'pending') {
          row.status = 'skipped';
          row.durationMs = row.startTs === null ? 0 : Math.max(0, event.ts - row.startTs);
        }
        break;
      }
      case 'action:start': {
        const row = actionRow(event);
        row.startTs = event.ts;
        row.method = event.method;
        if (event.params !== undefined) row.params = event.params;
        break;
      }
      case 'action:success': {
        const row = actionRow(event);
        if (row.status === 'pending') {
          row.status = 'success';
          row.terminalTs = event.ts;
          row.durationMs = event.durationMs;
        }
        break;
      }
      case 'action:error': {
        const row = actionRow(event);
        if (row.status === 'pending') {
          row.status = 'error';
          row.terminalTs = event.ts;
          row.durationMs = event.durationMs;
          row.error = event.error;
        }
        break;
      }
      case 'action:cancelled': {
        const row = actionRow(event);
        if (row.status === 'pending') {
          row.status = 'cancelled';
          row.terminalTs = event.ts;
          row.durationMs = event.durationMs ?? null;
          row.error = event.reason;
        }
        break;
      }
      case 'event:dispatched':
        commitRow(event.commitId, event.componentId).dispatches.push({
          ts: event.ts,
          name: event.name,
          params: event.params,
        });
        break;
      case 'morph:done':
        rows.push({
          kind: 'morph',
          key: key(`morph|${event.componentId}|${event.ts}`),
          componentId: event.componentId,
          componentName: nameOf(event.componentId) ?? event.componentId,
          ts: event.ts,
          durationMs: event.durationMs,
        });
        break;
      case 'dom:event':
        rows.push({
          kind: 'dom-event',
          key: key(`dom|${event.componentId}|${event.name}|${event.ts}`),
          componentId: event.componentId,
          componentName: nameOf(event.componentId) ?? event.componentId,
          ts: event.ts,
          name: event.name,
          target: event.target,
          detail: event.detail,
          dropped: event.dropped ?? 0,
        });
        break;
      case 'lifecycle:event':
        rows.push({
          kind: 'lifecycle',
          key: key(`lifecycle|${event.name}|${event.ts}`),
          ts: event.ts,
          name: event.name,
        });
        break;
      case 'page:navigated':
        rows.push({ kind: 'navigated', key: key(`navigated|${event.ts}`), ts: event.ts });
        break;
      default:
        break; // livewire:detected and component:* are not timeline rows
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Filtering (M5 §4). Presentation only — it hides rows, it never rewrites or
// reinterprets them.

export type TimelineKindFilter =
  | 'commits'
  | 'actions'
  | 'morphs'
  | 'events'
  | 'dom'
  | 'lifecycle';

export interface TimelineFilters {
  kinds: readonly TimelineKindFilter[];
  componentId?: string | null;
  search?: string;
  /** Rows at or before this timestamp are hidden by the Clear watermark. */
  clearedAt?: number;
}

const rowTs = (row: TimelineRow): number => {
  switch (row.kind) {
    case 'commit':
      return row.startTs ?? 0;
    case 'action':
      return row.startTs ?? row.terminalTs ?? 0;
    default:
      return row.ts;
  }
};

const rowComponentId = (row: TimelineRow): string | null => {
  switch (row.kind) {
    case 'commit':
    case 'action':
    case 'morph':
    case 'dom-event':
      return row.componentId;
    default:
      return null;
  }
};

const rowText = (row: TimelineRow): string => {
  switch (row.kind) {
    case 'commit':
      return [row.componentName, row.commitId, row.status, row.error ?? '',
        ...row.dispatches.map((d) => d.name),
        ...row.actions.map((a) => a.method)].join(' ');
    case 'action':
      return [row.method, row.componentName, row.actionId, row.status, row.error ?? ''].join(' ');
    case 'morph':
      return `morph ${row.componentName}`;
    case 'dom-event':
      return [row.name, row.target, row.componentName].join(' ');
    case 'lifecycle':
      return row.name;
    case 'navigated':
      return 'page navigated';
  }
};

const KIND_OF: Record<TimelineRow['kind'], TimelineKindFilter | null> = {
  commit: 'commits',
  action: 'actions',
  morph: 'morphs',
  'dom-event': 'dom',
  lifecycle: 'lifecycle',
  // Navigation markers are structure, not a row kind — they are never
  // filtered out, or the stream would lose its only reset boundary.
  navigated: null,
};

export function filterTimelineRows(
  rows: readonly TimelineRow[],
  filters: TimelineFilters,
): TimelineRow[] {
  const search = (filters.search ?? '').trim().toLowerCase();
  const clearedAt = filters.clearedAt ?? 0;
  const kinds = new Set(filters.kinds);

  return rows.filter((row) => {
    if (rowTs(row) <= clearedAt) return false;
    const kind = KIND_OF[row.kind];
    if (kind !== null && !kinds.has(kind)) return false;
    // A commit row carries its dispatched events; hiding "events" hides those
    // child lines, not the commit itself (that is what "commits" controls).
    if (filters.componentId != null) {
      const componentId = rowComponentId(row);
      if (componentId !== filters.componentId) return false;
    }
    if (search.length === 0) return true;
    return rowText(row).toLowerCase().includes(search);
  });
}

/** Dispatched-event child lines follow the `events` kind toggle. */
export const showsDispatches = (filters: TimelineFilters): boolean =>
  filters.kinds.includes('events');

/** Nested action lines follow the `actions` kind toggle. */
export const showsNestedActions = (filters: TimelineFilters): boolean =>
  filters.kinds.includes('actions');
