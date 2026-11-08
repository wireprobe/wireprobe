/**
 * Events-view derivation (M5 §3).
 *
 * Pure derivation over the same mirrored history the Timeline reads — the
 * Events view is a catalog + detail + replay surface, not a second store.
 *
 * THE RULE THIS FILE EXISTS TO ENFORCE: the three provenances are different
 * kinds of fact and are never merged. A server-driven dispatch (recorded from
 * a response effect), a DOM CustomEvent (observed in a component subtree),
 * and a lifecycle event (a documented document-level signal) each keep their
 * own row shape and badge, and NOTHING here asserts that one caused another —
 * no commit correlation is exposed as causation, and no ordering is presented
 * as a relationship.
 */

import type { JsonValue, NormalizedEvent } from '../../../protocol';
import { containsStub } from '../../../shared/serialization';
import type { EventSource } from '../prefs';
import { commitLinkage, requestIdsByCommit, type CommitLinkage } from './timeline';

export type EventProvenance = EventSource;

export type ReplayState =
  | { replayable: true }
  | { replayable: false; reason: string };

export interface EventRow {
  /** Stable across re-derivation and buffer eviction — selection survives. */
  key: string;
  provenance: EventProvenance;
  ts: number;
  name: string;
  /** One-line origin summary. NULL means "no target information at all",
   * and the row then renders no origin line rather than an empty one. */
  origin: string | null;
  componentId: string | null;
  componentName: string | null;
  payload: JsonValue;
  /** The commit whose response dispatched it — server-driven rows only. */
  commitId?: string;
  /** Present only for a server-driven row that recorded one. */
  targetName?: string;
  targetRef?: string;
  targetEl?: string;
  self?: boolean;
  replay: ReplayState;
}

const NOT_REPLAYABLE_TRUNCATED =
  'payload was truncated when captured, so re-dispatching would send incomplete data';
const NOT_REPLAYABLE_ELEMENT =
  'this event targeted a specific element, which Wireprobe cannot resolve again';
const NOT_REPLAYABLE_LIFECYCLE =
  'lifecycle events are fired by Livewire and Alpine themselves — Wireprobe does not re-fire them';

export interface EventFilters {
  search?: string;
  source?: EventProvenance | null;
  componentId?: string | null;
  showLifecycle?: boolean;
  /** Rows at or before this timestamp are hidden by the Clear watermark. */
  clearedAt?: number;
}

export function buildEventRows(
  events: readonly NormalizedEvent[],
  nameOf: (componentId: string) => string | null = () => null,
): EventRow[] {
  const rows: EventRow[] = [];
  const ordinals = new Map<string, number>();

  const key = (provenance: EventProvenance, name: string, ts: number): string => {
    const base = `${provenance}|${name}|${ts}`;
    const next = (ordinals.get(base) ?? 0) + 1;
    ordinals.set(base, next);
    return `${base}|${next}`;
  };

  for (const event of events) {
    if (event.type === 'event:dispatched') {
      const componentName = nameOf(event.componentId);
      const targeted = event.targetRef !== undefined || event.targetEl !== undefined;
      rows.push({
        key: key('server', event.name, event.ts),
        provenance: 'server',
        ts: event.ts,
        name: event.name,
        origin: originForServer(event.targetName, componentName),
        componentId: event.componentId,
        componentName,
        payload: event.params,
        commitId: event.commitId,
        ...(event.self !== undefined ? { self: event.self } : {}),
        ...(event.targetName !== undefined ? { targetName: event.targetName } : {}),
        ...(event.targetRef !== undefined ? { targetRef: event.targetRef } : {}),
        ...(event.targetEl !== undefined ? { targetEl: event.targetEl } : {}),
        replay: containsStub(event.params)
          ? { replayable: false, reason: NOT_REPLAYABLE_TRUNCATED }
          : targeted
            ? { replayable: false, reason: NOT_REPLAYABLE_ELEMENT }
            : { replayable: true },
      });
      continue;
    }

    if (event.type === 'dom:event') {
      rows.push({
        key: key('dom', event.name, event.ts),
        provenance: 'dom',
        ts: event.ts,
        name: event.name,
        origin: event.target.length > 0 ? `target: ${event.target}` : null,
        componentId: event.componentId,
        componentName: nameOf(event.componentId),
        payload: event.detail,
        replay: containsStub(event.detail)
          ? { replayable: false, reason: NOT_REPLAYABLE_TRUNCATED }
          : { replayable: true },
      });
      continue;
    }

    if (event.type === 'lifecycle:event') {
      rows.push({
        key: key('lifecycle', event.name, event.ts),
        provenance: 'lifecycle',
        ts: event.ts,
        name: event.name,
        // A lifecycle event belongs to the document, not to a component.
        origin: null,
        componentId: null,
        componentName: null,
        payload: null,
        replay: { replayable: false, reason: NOT_REPLAYABLE_LIFECYCLE },
      });
    }
  }

  return rows;
}

/** `from X` only when we actually recorded where it came from or went. */
function originForServer(targetName: string | undefined, componentName: string | null): string | null {
  if (targetName !== undefined) return `to ${targetName}`;
  if (componentName !== null) return `from ${componentName}`;
  return null;
}

export function filterEventRows(rows: readonly EventRow[], filters: EventFilters): EventRow[] {
  const search = (filters.search ?? '').trim().toLowerCase();
  const clearedAt = filters.clearedAt ?? 0;

  return rows.filter((row) => {
    if (row.ts <= clearedAt) return false;
    // Lifecycle rows are opt-in and off by default; the source filter can
    // still single them out once the toggle is on.
    if (row.provenance === 'lifecycle' && filters.showLifecycle !== true) return false;
    if (filters.source != null && row.provenance !== filters.source) return false;
    if (filters.componentId != null && row.componentId !== filters.componentId) return false;
    if (search.length === 0) return true;
    return (
      row.name.toLowerCase().includes(search) ||
      (row.componentName ?? '').toLowerCase().includes(search) ||
      (row.origin ?? '').toLowerCase().includes(search)
    );
  });
}

/** Newest first, matching every other list in the panel. */
export const newestFirst = (rows: readonly EventRow[]): EventRow[] =>
  [...rows].sort((a, b) => b.ts - a.ts || (a.key < b.key ? 1 : a.key > b.key ? -1 : 0));

/**
 * Where a server-driven event came from (M6.5): the commit whose response
 * dispatched it, the call that commit carried, and its request — only where
 * the runtime itself linked commit and request (Livewire 4). The listeners the
 * event then triggered are NOT paired: nothing the runtime records ties their
 * request to this event, and matching by name and payload would be a guess.
 */
export interface EventOrigin {
  commitId: string;
  call: string | null;
  requestId: string | null;
  linkage: CommitLinkage;
}

export function eventOrigin(row: EventRow, events: readonly NormalizedEvent[]): EventOrigin | null {
  if (row.provenance !== 'server' || row.commitId === undefined) return null;
  const commitId = row.commitId;
  const action = events.find((e) => e.type === 'action:start' && e.commitId === commitId);
  return {
    commitId,
    call: action?.type === 'action:start' ? action.method : null,
    requestId: requestIdsByCommit(events).get(commitId) ?? null,
    linkage: commitLinkage(events),
  };
}
