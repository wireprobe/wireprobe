/**
 * Normalized event types (spec §2, §6; M2 §1).
 *
 * ALL replayable data travels as events inside `evt` batches — never as
 * standalone frames — so it inherits ring-buffer replay and seq dedup.
 * Every event carries `ts` as epoch milliseconds. Events that form a span
 * correlate by an opaque, page-agent-generated ID — the panel must never
 * derive identity from timestamps or array position (M2 §1).
 */

import type { AlpineScopeForest } from './alpine';
import { isAlpineScopeForest } from './alpine';
import type { CompanionPayload, CompanionPhase, CompanionState } from './companion';
import {
  COMPANION_NAME_MAX_CHARS,
  COMPANION_PAYLOAD_MAX_BYTES,
  isCompanionPayload,
  isCompanionPhase,
  isCompanionState,
} from './companion';
import type { ComponentSnapshot, RegistryScan } from './component';
import { isComponentSnapshot, isRegistryScan } from './component';
import type { JsonValue } from './json';
import { isJsonValue } from './json';
import type { RequestEvent } from './requests';
import { isRequestEvent } from './requests';

export type LivewireVersion = 3 | 4 | 'legacy' | null;

/**
 * Bound shared by every event NAME and target-identity string, and by
 * `cmd:dispatch`. Identity strings are page-controlled, so they are capped
 * before they can inflate a replayed batch.
 */
export const DISPATCH_NAME_MAX_CHARS = 160;

/** Emitted once when the page agent detects Livewire at `livewire:init`. */
export interface LivewireDetectedEvent {
  type: 'livewire:detected';
  version: Exclude<LivewireVersion, null>;
  ts: number;
}

/** The longest `path` a `page:navigated` event may carry. */
export const NAV_PATH_MAX = 2048;

/** `wire:navigate` soft reset within the same agent session (M2 §3). */
export interface PageNavigatedEvent {
  type: 'page:navigated';
  ts: number;
  /**
   * Where the visit landed: the document's path and query string, without
   * the origin or the fragment (`/members?page=2`). Optional — a recording
   * made before this field has none, and neither does a visit whose address
   * did not parse.
   */
  path?: string;
}

/** A component entered the registry; carries its complete snapshot. */
export interface ComponentInitEvent {
  type: 'component:init';
  ts: number;
  component: ComponentSnapshot;
}

/**
 * The registry's DOM census changed (M5 follow-up) — what the components
 * tree reports as "scanned".
 *
 * Emitted ONLY when a number actually moves, so a boot that registers N
 * components costs at most N of these, riding batches they already share
 * with their `component:init`s. A re-render that leaves the census alone —
 * the overwhelmingly common rescan — emits nothing.
 *
 * Not a timeline fact: the Events and Timeline views build rows from
 * explicit type switches, so this type is invisible there by construction.
 */
export interface RegistryScanEvent {
  type: 'registry:scan';
  ts: number;
  scan: RegistryScan;
}

/**
 * A local re-read of the WATCHED component's live client state (M5.1 §1).
 *
 * Carries the same `ComponentSnapshot` as `component:init`/`commit:success`
 * so the panel reduces it through the existing upsert with no new mirror
 * path. It is a DISTINCT type because the panel must be able to tell that
 * the values it is showing came from a local `$wire.$get` read rather than
 * from a commit — that difference is the whole point of the uncommitted
 * marking in M5.1 §2.
 *
 * Emitted only for the one component the panel currently watches, only after
 * a debounced interaction, and NEVER retained for replay (see
 * `projectEventForReplay`): `sync:full` re-serializes current state
 * authoritatively, so a buffered local read is at best redundant and at
 * worst an older value replayed after a fresher sync.
 *
 * Not a timeline fact: a keystroke is not a timeline event, and the Events
 * and Timeline views build rows from explicit type switches, so this type is
 * invisible there by construction.
 */
export interface ComponentStateEvent {
  type: 'component:state';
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

/** Third commit terminal exposed by Livewire v4. */
export interface CommitSkippedEvent {
  type: 'commit:skipped';
  ts: number;
  commitId: string;
  componentId: string;
  reason?: string;
}

export interface ActionStartEvent {
  type: 'action:start';
  ts: number;
  actionId: string;
  commitId?: string;
  componentId: string;
  method: string;
  params?: JsonValue;
}

interface ActionTerminalIdentity {
  ts: number;
  actionId: string;
  commitId?: string;
  componentId: string;
  method: string;
}

export interface ActionSuccessEvent extends ActionTerminalIdentity {
  type: 'action:success';
  durationMs: number;
}

export interface ActionErrorEvent extends ActionTerminalIdentity {
  type: 'action:error';
  durationMs: number;
  error: string;
}

export interface ActionCancelledEvent extends ActionTerminalIdentity {
  type: 'action:cancelled';
  durationMs?: number;
  reason: string;
}

/** Component-level morph duration (v3: `morph`/`morphed` pair; M2 §4). */
export interface MorphDoneEvent {
  type: 'morph:done';
  ts: number;
  componentId: string;
  durationMs: number;
}

/**
 * One event per `effects.dispatches` entry, correlated to its commit.
 *
 * The target fields are OPTIONAL and additive (M5 §3), recorded from the
 * pinned runtimes' documented entry shapes and nothing else:
 * 3.8.2 `{ name, params, self, to }` · 4.3.3 `{ name, params, self,
 * component, ref, el }`. `to` and `component` mean the same thing (a
 * component NAME) so they normalize onto one field — the panel never learns
 * which Livewire version produced a row. Absent all of them, the Events view
 * renders name + payload and makes NO target claim.
 */
export interface EventDispatchedEvent {
  type: 'event:dispatched';
  ts: number;
  commitId: string;
  componentId: string;
  name: string;
  /** Serialized dispatch parameters (serializer output, JSON-safe). */
  params: JsonValue;
  /** Documented `self` flag: the dispatch targets its origin component only. */
  self?: boolean;
  /** v3 `to` / v4 `component` — a component name, not an id. */
  targetName?: string;
  /** v4 `ref` — displayed, never replayed. */
  targetRef?: string;
  /** v4 `el` — displayed, never replayed. */
  targetEl?: string;
}

/**
 * Documented Livewire/Alpine lifecycle document events (M5 §3).
 *
 * A CLOSED set, pinned from both runtimes' shipped bundles — 3.8.13 and 4.4.11
 * fire exactly these twelve, unchanged from the 3.8.2/4.3.3 bundles it was
 * first pinned against (re-verified at the 2026-12-06 re-pin). Listener registration iterates this literal, so
 * the agent cannot grow the set at runtime and the volume bound is
 * structural rather than rate-limited. A forged out-of-set name is dropped
 * at the bridge by the validator below.
 */
export const LIFECYCLE_EVENT_NAMES = [
  'livewire:init',
  'livewire:initializing',
  'livewire:initialized',
  'livewire:navigate',
  'livewire:navigating',
  'livewire:navigated',
  'alpine:init',
  'alpine:initializing',
  'alpine:initialized',
  'alpine:navigate',
  'alpine:navigating',
  'alpine:navigated',
] as const;

export type LifecycleEventName = (typeof LIFECYCLE_EVENT_NAMES)[number];

/**
 * Capabilities whose availability depends on the runtime the page happens to
 * be running (M5.4 §7, ADR-0009 §5).
 *
 * Livewire publishes no version to the browser, so we cannot refuse to run on
 * an untested minor and cannot branch on one. What we CAN do is notice when a
 * capability is not there and say so, instead of the feature quietly not
 * working. `morph:done` on Livewire 3 is the case in hand: the `morphed` hook
 * did not exist before 3.5.11, `Livewire.hook()` validates no names, so the
 * listener is accepted and never called and durations simply never appear.
 *
 * A CLOSED set — the agent cannot invent a key at runtime, and a forged
 * out-of-set name is dropped by the validator below.
 */
export const RUNTIME_COVERAGE_KEYS = [
  'morphDurations',
  'reactiveStateWatch',
  'requestCapture',
] as const;

export type RuntimeCoverageKey = (typeof RUNTIME_COVERAGE_KEYS)[number];

const RUNTIME_COVERAGE_SET: ReadonlySet<string> = new Set(RUNTIME_COVERAGE_KEYS);

export const isRuntimeCoverageKey = (value: unknown): value is RuntimeCoverageKey =>
  typeof value === 'string' && RUNTIME_COVERAGE_SET.has(value);

/**
 * The capabilities OBSERVED to be unavailable on this runtime — a full
 * snapshot, replacing whatever was reported before, emitted only when the set
 * changes.
 *
 * It carries unavailability and nothing else, deliberately. A key's absence
 * here is NOT a claim that the capability works: it may equally mean nothing
 * has yet shown that it does not (no morph has happened, so nothing has been
 * learned about `morphed`). Reporting "available" would turn an unknown into
 * a promise, which is the failure this whole record exists to prevent.
 */
export interface RuntimeCoverageEvent {
  type: 'runtime:coverage';
  ts: number;
  unavailable: RuntimeCoverageKey[];
}

const LIFECYCLE_NAME_SET: ReadonlySet<string> = new Set(LIFECYCLE_EVENT_NAMES);

export const isLifecycleEventName = (value: unknown): value is LifecycleEventName =>
  typeof value === 'string' && LIFECYCLE_NAME_SET.has(value);

export interface LifecycleEvent {
  type: 'lifecycle:event';
  ts: number;
  name: LifecycleEventName;
}

/** Replacement snapshot for non-commit Alpine refresh triggers (M4 §6b). */
export interface AlpineScopesEvent {
  type: 'alpine:scopes';
  ts: number;
  componentId: string;
  scopes: AlpineScopeForest;
}

/** Observed subtree CustomEvent; native events never enter this kind. */
export interface DomEvent {
  type: 'dom:event';
  ts: number;
  componentId: string;
  name: string;
  target: string;
  detail: JsonValue;
  /** Excess CustomEvents dropped since the previous emitted row. */
  dropped?: number;
}

/**
 * One companion payload, read passively from the page (`companion.ts`).
 *
 * `data` is the payload AFTER the agent validated, capped and normalized it
 * — never the object the page held, which the agent never modifies.
 * `requestId` is the extension's own id for the Livewire request the payload
 * rode (`phase: 'update'`) and is absent for the document block (`'boot'`):
 * the payload belongs to the response it was read out of, so no identity is
 * shared with the server and none is inferred.
 *
 * `bytes` is the payload's own on-wire cost. The request's reported response
 * size EXCLUDES it, so server data never inflates the sizes the Requests view
 * already shows.
 *
 * A payload over COMPANION_PAYLOAD_MAX_BYTES is not carried: the event's
 * `data` is then a notes-only payload saying so, and `bytes` the size that
 * was refused.
 */
export interface CompanionDataEvent {
  type: 'pro:data';
  ts: number;
  phase: CompanionPhase;
  payloadId: string;
  requestId?: string;
  bytes: number;
  data: CompanionPayload;
}

/**
 * The companion's document-scoped state changed (`CompanionState`) — a full
 * snapshot, like `runtime:coverage`. The same state rides `sync:full`, which
 * is why this event is never retained for replay.
 */
export interface CompanionStateEvent {
  type: 'companion:state';
  ts: number;
  state: CompanionState;
}

export type NormalizedEvent =
  | LivewireDetectedEvent
  | PageNavigatedEvent
  | ComponentInitEvent
  | ComponentStateEvent
  | ComponentDestroyEvent
  | RegistryScanEvent
  | RuntimeCoverageEvent
  | CommitStartEvent
  | CommitSuccessEvent
  | CommitErrorEvent
  | CommitSkippedEvent
  | ActionStartEvent
  | ActionSuccessEvent
  | ActionErrorEvent
  | ActionCancelledEvent
  | MorphDoneEvent
  | EventDispatchedEvent
  | LifecycleEvent
  | AlpineScopesEvent
  | DomEvent
  | CompanionDataEvent
  | CompanionStateEvent
  | RequestEvent;

// ---------------------------------------------------------------------------
// Builders

export const componentInit = (ts: number, component: ComponentSnapshot): ComponentInitEvent => ({
  type: 'component:init',
  ts,
  component,
});

export const componentState = (ts: number, component: ComponentSnapshot): ComponentStateEvent => ({
  type: 'component:state',
  ts,
  component,
});

export const componentDestroy = (ts: number, componentId: string): ComponentDestroyEvent => ({
  type: 'component:destroy',
  ts,
  componentId,
});

export const runtimeCoverage = (
  ts: number,
  unavailable: readonly RuntimeCoverageKey[],
): RuntimeCoverageEvent => ({
  type: 'runtime:coverage',
  ts,
  unavailable: [...unavailable],
});

export const registryScan = (ts: number, scan: RegistryScan): RegistryScanEvent => ({
  type: 'registry:scan',
  ts,
  scan,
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

export const commitSkipped = (
  ts: number,
  commitId: string,
  componentId: string,
  reason?: string,
): CommitSkippedEvent => ({
  type: 'commit:skipped',
  ts,
  commitId,
  componentId,
  ...(reason !== undefined ? { reason } : {}),
});

const optionalCommitId = (commitId: string | undefined) =>
  commitId === undefined ? {} : { commitId };

export const actionStart = (
  ts: number,
  actionId: string,
  componentId: string,
  method: string,
  commitId?: string,
  params?: JsonValue,
): ActionStartEvent => ({
  type: 'action:start',
  ts,
  actionId,
  ...optionalCommitId(commitId),
  componentId,
  method,
  ...(params !== undefined ? { params } : {}),
});

export const actionSuccess = (
  ts: number,
  actionId: string,
  componentId: string,
  method: string,
  durationMs: number,
  commitId?: string,
): ActionSuccessEvent => ({
  type: 'action:success', ts, actionId, ...optionalCommitId(commitId), componentId, method, durationMs,
});

export const actionError = (
  ts: number,
  actionId: string,
  componentId: string,
  method: string,
  durationMs: number,
  error: string,
  commitId?: string,
): ActionErrorEvent => ({
  type: 'action:error', ts, actionId, ...optionalCommitId(commitId), componentId, method, durationMs, error,
});

export const actionCancelled = (
  ts: number,
  actionId: string,
  componentId: string,
  method: string,
  reason: string,
  commitId?: string,
  durationMs?: number,
): ActionCancelledEvent => ({
  type: 'action:cancelled',
  ts,
  actionId,
  ...optionalCommitId(commitId),
  componentId,
  method,
  reason,
  ...(durationMs !== undefined ? { durationMs } : {}),
});

export const morphDone = (
  ts: number,
  componentId: string,
  durationMs: number,
): MorphDoneEvent => ({ type: 'morph:done', ts, componentId, durationMs });

export interface DispatchTarget {
  self?: boolean;
  targetName?: string;
  targetRef?: string;
  targetEl?: string;
}

export const eventDispatched = (
  ts: number,
  commitId: string,
  componentId: string,
  name: string,
  params: JsonValue,
  target: DispatchTarget = {},
): EventDispatchedEvent => ({
  type: 'event:dispatched',
  ts,
  commitId,
  componentId,
  name,
  params,
  ...(target.self !== undefined ? { self: target.self } : {}),
  ...(target.targetName !== undefined ? { targetName: target.targetName } : {}),
  ...(target.targetRef !== undefined ? { targetRef: target.targetRef } : {}),
  ...(target.targetEl !== undefined ? { targetEl: target.targetEl } : {}),
});

export const lifecycleEvent = (ts: number, name: LifecycleEventName): LifecycleEvent => ({
  type: 'lifecycle:event',
  ts,
  name,
});

export const alpineScopes = (
  ts: number,
  componentId: string,
  scopes: AlpineScopeForest,
): AlpineScopesEvent => ({ type: 'alpine:scopes', ts, componentId, scopes });

export const domEvent = (
  ts: number,
  componentId: string,
  name: string,
  target: string,
  detail: JsonValue,
  dropped?: number,
): DomEvent => ({
  type: 'dom:event',
  ts,
  componentId,
  name,
  target,
  detail,
  ...(dropped !== undefined ? { dropped } : {}),
});

export const pageNavigated = (ts: number, path?: string): PageNavigatedEvent => ({
  type: 'page:navigated',
  ts,
  ...(path !== undefined ? { path } : {}),
});

export const companionData = (
  ts: number,
  payloadId: string,
  bytes: number,
  data: CompanionPayload,
  requestId?: string,
): CompanionDataEvent => ({
  type: 'pro:data',
  ts,
  phase: data.phase,
  payloadId,
  ...(requestId !== undefined ? { requestId } : {}),
  bytes,
  data,
});

export const companionState = (ts: number, state: CompanionState): CompanionStateEvent => ({
  type: 'companion:state',
  ts,
  state,
});

// ---------------------------------------------------------------------------
// Validation (structural — unknown event types are rejected, M2 §1)

const isTs = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

const hasOptionalId = (ev: Record<string, unknown>, key: string): boolean =>
  ev[key] === undefined || isId(ev[key]);

/** Optional identity strings are bounded so a hostile page cannot inflate a
 * replayed batch through a target field. */
const isOptionalBoundedString = (ev: Record<string, unknown>, key: string): boolean =>
  ev[key] === undefined ||
  (typeof ev[key] === 'string' &&
    (ev[key] as string).length > 0 &&
    (ev[key] as string).length <= DISPATCH_NAME_MAX_CHARS);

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
      return ev['path'] === undefined || (typeof ev['path'] === 'string' && ev['path'].length <= NAV_PATH_MAX);
    case 'component:init':
    case 'component:state':
      return isComponentSnapshot(ev['component']);
    case 'component:destroy':
      return isId(ev['componentId']);
    case 'registry:scan':
      return isRegistryScan(ev['scan']);
    case 'runtime:coverage':
      return Array.isArray(ev['unavailable']) && ev['unavailable'].every(isRuntimeCoverageKey);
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
    case 'commit:skipped':
      return (
        isId(ev['commitId']) &&
        isId(ev['componentId']) &&
        (ev['reason'] === undefined || typeof ev['reason'] === 'string')
      );
    case 'action:start':
      return (
        isId(ev['actionId']) &&
        hasOptionalId(ev, 'commitId') &&
        isId(ev['componentId']) &&
        typeof ev['method'] === 'string' &&
        (ev['params'] === undefined || isJsonValue(ev['params']))
      );
    case 'action:success':
      return (
        isId(ev['actionId']) &&
        hasOptionalId(ev, 'commitId') &&
        isId(ev['componentId']) &&
        typeof ev['method'] === 'string' &&
        isDuration(ev['durationMs'])
      );
    case 'action:error':
      return (
        isId(ev['actionId']) &&
        hasOptionalId(ev, 'commitId') &&
        isId(ev['componentId']) &&
        typeof ev['method'] === 'string' &&
        isDuration(ev['durationMs']) &&
        typeof ev['error'] === 'string'
      );
    case 'action:cancelled':
      return (
        isId(ev['actionId']) &&
        hasOptionalId(ev, 'commitId') &&
        isId(ev['componentId']) &&
        typeof ev['method'] === 'string' &&
        (ev['durationMs'] === undefined || isDuration(ev['durationMs'])) &&
        typeof ev['reason'] === 'string'
      );
    case 'morph:done':
      return isId(ev['componentId']) && isDuration(ev['durationMs']);
    case 'event:dispatched':
      return (
        isId(ev['commitId']) &&
        isId(ev['componentId']) &&
        isId(ev['name']) &&
        isJsonValue(ev['params']) &&
        (ev['self'] === undefined || typeof ev['self'] === 'boolean') &&
        isOptionalBoundedString(ev, 'targetName') &&
        isOptionalBoundedString(ev, 'targetRef') &&
        isOptionalBoundedString(ev, 'targetEl')
      );
    case 'lifecycle:event':
      return isLifecycleEventName(ev['name']);
    case 'alpine:scopes':
      return isId(ev['componentId']) && isAlpineScopeForest(ev['scopes']);
    case 'pro:data': {
      const data = ev['data'];
      const phase = ev['phase'];
      // `requestId` exists exactly when the payload rode a request.
      const requestIdOk =
        phase === 'update' ? isId(ev['requestId']) : ev['requestId'] === undefined;
      return (
        isCompanionPhase(phase) &&
        requestIdOk &&
        typeof ev['payloadId'] === 'string' &&
        ev['payloadId'].length > 0 &&
        ev['payloadId'].length <= COMPANION_NAME_MAX_CHARS &&
        Number.isSafeInteger(ev['bytes']) &&
        (ev['bytes'] as number) >= 0 &&
        isCompanionPayload(data) &&
        data.phase === phase &&
        data.id === ev['payloadId'] &&
        // A carried payload fits the budget; a refused one says why in notes.
        ((ev['bytes'] as number) <= COMPANION_PAYLOAD_MAX_BYTES || data.notes !== undefined)
      );
    }
    case 'companion:state':
      return isCompanionState(ev['state']);
    case 'dom:event':
      return (
        isId(ev['componentId']) &&
        isId(ev['name']) &&
        typeof ev['target'] === 'string' &&
        isJsonValue(ev['detail']) &&
        (ev['dropped'] === undefined ||
          (Number.isInteger(ev['dropped']) && (ev['dropped'] as number) >= 0))
      );
    default:
      return false;
  }
}
