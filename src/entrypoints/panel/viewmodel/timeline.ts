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
}

export interface ActionRow {
  kind: 'action';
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
  componentId: string;
  componentName: string;
  ts: number;
  durationMs: number;
}

export interface NavigationRow {
  kind: 'navigated';
  ts: number;
}

export interface DomEventRow {
  kind: 'dom-event';
  componentId: string;
  componentName: string;
  ts: number;
  name: string;
  target: string;
  detail: JsonValue;
  dropped: number;
}

export type TimelineRow = CommitRow | ActionRow | MorphRow | NavigationRow | DomEventRow;

/**
 * `nameOf` resolves a display name from the current registry; commit rows
 * prefer the name denormalized onto `commit:start`, then the lookup, then
 * the raw component id — rows stay renderable after destroy/eviction.
 */
export function buildTimeline(
  events: readonly NormalizedEvent[],
  nameOf: (componentId: string) => string | null = () => null,
): TimelineRow[] {
  const rows: TimelineRow[] = [];
  const commits = new Map<string, CommitRow>();
  const actions = new Map<string, ActionRow>();

  const commitRow = (commitId: string, componentId: string, name?: string): CommitRow => {
    let row = commits.get(commitId);
    if (row === undefined) {
      row = {
        kind: 'commit',
        commitId,
        componentId,
        componentName: name ?? nameOf(componentId) ?? componentId,
        startTs: null,
        status: 'pending',
        durationMs: null,
        error: null,
        dispatches: [],
        actions: [],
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
          componentId: event.componentId,
          componentName: nameOf(event.componentId) ?? event.componentId,
          ts: event.ts,
          durationMs: event.durationMs,
        });
        break;
      case 'dom:event':
        rows.push({
          kind: 'dom-event',
          componentId: event.componentId,
          componentName: nameOf(event.componentId) ?? event.componentId,
          ts: event.ts,
          name: event.name,
          target: event.target,
          detail: event.detail,
          dropped: event.dropped ?? 0,
        });
        break;
      case 'page:navigated':
        rows.push({ kind: 'navigated', ts: event.ts });
        break;
      default:
        break; // livewire:detected and component:* are not timeline rows
    }
  }
  return rows;
}
