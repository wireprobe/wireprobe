/**
 * Normalized event types (spec §2, §6; M2 §1).
 *
 * ALL replayable data travels as events inside `evt` batches — never as
 * standalone frames — so it inherits ring-buffer replay and seq dedup.
 * Every event carries `ts` as epoch milliseconds. Events that form a span
 * correlate by an opaque, page-agent-generated ID — the panel must never
 * derive identity from timestamps or array position (M2 §1).
 *
 * `pro:data` joins with companion payload support (M6).
 */

import type { ComponentSnapshot } from './component';
import { isComponentSnapshot } from './component';
import type { JsonValue } from './json';
import { isJsonValue } from './json';
import type { RequestEvent } from './requests';
import { isRequestEvent } from './requests';

export type LivewireVersion = 3 | 4 | 'legacy' | null;

/** Emitted once when the page agent detects Livewire at `livewire:init`. */
export interface LivewireDetectedEvent {
  type: 'livewire:detected';
  version: Exclude<LivewireVersion, null>;
  ts: number;
}

/** `wire:navigate` soft reset within the same agent session (M2 §3). */
export interface PageNavigatedEvent {
  type: 'page:navigated';
  ts: number;
}

/** A component entered the registry; carries its complete snapshot. */
export interface ComponentInitEvent {
  type: 'component:init';
  ts: number;
  component: ComponentSnapshot;
}

/** Cleanup removed a component from the registry (M2 §3). */
export interface ComponentDestroyEvent {
  type: 'component:destroy';
  ts: number;
  componentId: string;
}

/**
 * A commit span opened. `componentName` is denormalized so timeline rows
 * stay renderable after the component is destroyed or its `component:init`
 * scrolls out of the replay buffer.
 */
export interface CommitStartEvent {
  type: 'commit:start';
  ts: number;
  commitId: string;
  componentId: string;
  componentName: string;
}

/**
 * Terminal success for a `commit:start` (same `commitId`). `component` is
 * the refreshed snapshot — omitted when the component disappeared during the
 * commit (M2 §3).
 */
export interface CommitSuccessEvent {
  type: 'commit:success';
  ts: number;
  commitId: string;
  componentId: string;
  durationMs: number;
  component?: ComponentSnapshot;
}

/**
 * Terminal failure for a `commit:start`. `error` is a short, sanitized local
 * summary — never a serialized host object, response body, or stack trace
 * (M2 §4).
 */
export interface CommitErrorEvent {
  type: 'commit:error';
  ts: number;
  commitId: string;
  componentId: string;
  durationMs: number;
  error: string;
}

/** Component-level morph duration (v3: `morph`/`morphed` pair; M2 §4). */
export interface MorphDoneEvent {
  type: 'morph:done';
  ts: number;
  componentId: string;
  durationMs: number;
}

/** One event per `effects.dispatches` entry, correlated to its commit. */
export interface EventDispatchedEvent {
  type: 'event:dispatched';
  ts: number;
  commitId: string;
  componentId: string;
  name: string;
  /** Serialized dispatch parameters (serializer output, JSON-safe). */
  params: JsonValue;
}

export type NormalizedEvent =
  | LivewireDetectedEvent
  | PageNavigatedEvent
  | ComponentInitEvent
  | ComponentDestroyEvent
  | CommitStartEvent
  | CommitSuccessEvent
  | CommitErrorEvent
  | MorphDoneEvent
  | EventDispatchedEvent
  | RequestEvent;

// ---------------------------------------------------------------------------
// Builders

export const componentInit = (ts: number, component: ComponentSnapshot): ComponentInitEvent => ({
  type: 'component:init',
  ts,
  component,
});

export const componentDestroy = (ts: number, componentId: string): ComponentDestroyEvent => ({
  type: 'component:destroy',
  ts,
  componentId,
});

export const commitStart = (
  ts: number,
  commitId: string,
  componentId: string,
  componentName: string,
): CommitStartEvent => ({ type: 'commit:start', ts, commitId, componentId, componentName });

export const commitSuccess = (
  ts: number,
  commitId: string,
  componentId: string,
  durationMs: number,
  component?: ComponentSnapshot,
): CommitSuccessEvent => ({
  type: 'commit:success',
  ts,
  commitId,
  componentId,
  durationMs,
  ...(component !== undefined ? { component } : {}),
});

export const commitError = (
  ts: number,
  commitId: string,
  componentId: string,
  durationMs: number,
  error: string,
): CommitErrorEvent => ({ type: 'commit:error', ts, commitId, componentId, durationMs, error });

export const morphDone = (
  ts: number,
  componentId: string,
  durationMs: number,
): MorphDoneEvent => ({ type: 'morph:done', ts, componentId, durationMs });

export const eventDispatched = (
  ts: number,
  commitId: string,
  componentId: string,
  name: string,
  params: JsonValue,
): EventDispatchedEvent => ({ type: 'event:dispatched', ts, commitId, componentId, name, params });

export const pageNavigated = (ts: number): PageNavigatedEvent => ({ type: 'page:navigated', ts });

// ---------------------------------------------------------------------------
// Validation (structural — unknown event types are rejected, M2 §1)

const isTs = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

/** Span durations are non-negative finite milliseconds. */
const isDuration = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

export function isNormalizedEvent(value: unknown): value is NormalizedEvent {
  if (typeof value !== 'object' || value === null) return false;
  const ev = value as Record<string, unknown>;
  if (!isTs(ev['ts'])) return false;

  if (
    ev['type'] === 'request:start' ||
    ev['type'] === 'request:success' ||
    ev['type'] === 'request:error'
  ) {
    return isRequestEvent(value);
  }

  switch (ev['type']) {
    case 'livewire:detected':
      return ev['version'] === 3 || ev['version'] === 4 || ev['version'] === 'legacy';
    case 'page:navigated':
      return true;
    case 'component:init':
      return isComponentSnapshot(ev['component']);
    case 'component:destroy':
      return isId(ev['componentId']);
    case 'commit:start':
      return (
        isId(ev['commitId']) &&
        isId(ev['componentId']) &&
        typeof ev['componentName'] === 'string'
      );
    case 'commit:success':
      return (
        isId(ev['commitId']) &&
        isId(ev['componentId']) &&
        isDuration(ev['durationMs']) &&
        (ev['component'] === undefined || isComponentSnapshot(ev['component']))
      );
    case 'commit:error':
      return (
        isId(ev['commitId']) &&
        isId(ev['componentId']) &&
        isDuration(ev['durationMs']) &&
        typeof ev['error'] === 'string'
      );
    case 'morph:done':
      return isId(ev['componentId']) && isDuration(ev['durationMs']);
    case 'event:dispatched':
      return (
        isId(ev['commitId']) &&
        isId(ev['componentId']) &&
        isId(ev['name']) &&
        isJsonValue(ev['params'])
      );
    default:
      return false;
  }
}
