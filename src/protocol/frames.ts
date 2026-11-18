/**
 * Application frames (spec §6).
 *
 * Envelope: `{ pv, kind, data }`. No tabId in ANY frame (including `hello`) —
 * tab routing is transport metadata (port.sender.tab.id / the panel Port name).
 * `hello` is panel-originated and carries no session data; the agent owns
 * sequencing (`sessionId`, per-batch `seq`, `throughSeq` watermark).
 */

import type { CompanionState } from './companion';
import type { ComponentSnapshot, RegistryScan } from './component';
import type { LivewireVersion, NormalizedEvent, RuntimeCoverageKey } from './events';
import type { JsonValue } from './json';

export const PV = 1 as const;

/** A semver string plus room for a pre-release tag; longer is noise. */
export const RUNTIME_VERSION_MAX_CHARS = 32;

export interface HelloFrame {
  pv: typeof PV;
  kind: 'hello';
  data: Record<string, never>;
}

/**
 * Upper bound on a reported bundle size (ADR-0010). The largest published
 * Livewire bundle is ~700 KB; 8 MB is far above any plausible growth and far
 * below anything worth carrying, so it bounds the field without ever being
 * reachable by a real runtime.
 */
export const BUNDLE_BYTES_MAX = 8 * 1024 * 1024;

/** Livewire's asset hashes are 8 hex characters today; 64 bounds the field
 * without constraining a scheme we do not control (ADR-0010 amendment 1). */
export const BUNDLE_ASSET_ID_MAX_CHARS = 64;

/** The longest `page.origin` an announce may carry (scheme, host and port). */
export const PAGE_ORIGIN_MAX_CHARS = 300;

export interface AgentAnnounceFrame {
  pv: typeof PV;
  kind: 'agent:announce';
  data: {
    sessionId: string;
    livewireVersion: LivewireVersion;
    /**
     * Alpine's exact version, from its documented `Alpine.version` global
     * (M5). Optional and additive: absent before Alpine loads, absent on
     * pages that have none, and absent on every pre-M5 announce — all of
     * which render as "not detected".
     *
     * Livewire has no equivalent. It publishes no version to the browser, so
     * there is deliberately no `livewireVersionExact` beside this.
     */
    alpineVersion?: string;
    /**
     * Byte length of the Livewire bundle this page loaded (ADR-0010), read
     * passively from `PerformanceResourceTiming.decodedBodySize`.
     *
     * The panel resolves it against a shipped size dictionary to name the
     * release — which is why this carries the SIZE and not a version: the
     * agent observes a fact, the panel does the lookup, and a dictionary that
     * has no entry yields "not identified" rather than a guess.
     *
     * Absent whenever the read was not sound: an app-bundled Livewire, a
     * cross-origin asset, an evicted timing entry.
     */
    bundleBytes?: number;
    /**
     * The `?id=` asset hash on the bundle's URL (ADR-0010 amendment 1) — a
     * second key into the same release dictionary, and the one that survives a
     * cached response, where the byte length does not.
     *
     * Carried as the raw token, never as a version: the agent observes, the
     * panel looks up, and an id the dictionary has never seen means "not
     * identified" rather than a guess.
     */
    bundleAssetId?: string;
    /**
     * The document the agent runs in: its origin, and its path with the query
     * string (no fragment). The panel reads the origin to tell another SITE
     * loaded in the same tab from a reload of the same one, and the path to
     * say where a reload landed. Optional and additive: absent from an older
     * agent, and where the address has no origin to speak of (`about:blank`,
     * a sandboxed document).
     */
    page?: { origin: string; path: string };
  };
}

export interface SyncRequestFrame {
  pv: typeof PV;
  kind: 'sync:request';
  data: Record<string, never>;
}

/**
 * Replaces the panel's agent-mirrored state. The snapshot reflects every
 * event up to and including batch `throughSeq` — the agent force-flushes its
 * pending batch before snapshotting, so no event can appear in both the
 * snapshot and a later batch (spec §6).
 *
 * `components` is the AUTHORITATIVE current registry, serialized after the
 * force-flush (M2 §1). `events` is the replayable history the panel derives
 * timeline rows from — the panel must NOT reduce it into the registry; only
 * batches with `seq > throughSeq` mutate the mirrored registry.
 */
export interface SyncFullFrame {
  pv: typeof PV;
  kind: 'sync:full';
  data: {
    sessionId: string;
    throughSeq: number;
    events: NormalizedEvent[];
    components: ComponentSnapshot[];
    /**
     * The registry census at snapshot time (M5 follow-up). Authoritative
     * like `components`, and carried here for the same reason: replayed
     * `events` are never reduced into the mirrored registry, so a
     * `registry:scan` riding this frame's history would be ignored and the
     * panel would show no scan line until the next census change.
     *
     * Additive and optional — a frame without it renders exactly as before.
     */
    scan?: RegistryScan;
    /**
     * Capabilities observed to be unavailable on this runtime (M5.4 §7),
     * carried here for the same reason `scan` is: it is current state rather
     * than history, and replayed `events` are never reduced into the mirror,
     * so a `runtime:coverage` riding this frame's history would be ignored.
     *
     * Additive and optional. Absent means "nothing reported", which is not
     * the same as "everything works" — see `RuntimeCoverageEvent`.
     */
    coverage?: RuntimeCoverageKey[];
    /**
     * What the agent knows about the companion in this document (M6
     * decision 12), carried here for the same reason as `scan` and
     * `coverage`: it is current state, and the `pro:data` history that
     * established it is shed from the replay buffer over a long session —
     * the exact Livewire release in Diagnostics must not go with it.
     *
     * Additive and optional. The agent always sends it; a frame without it
     * (an older agent) renders as "not observed", which is also what a page
     * without the companion shows.
     */
    companion?: CompanionState;
  };
}

export interface EvtFrame {
  pv: typeof PV;
  kind: 'evt';
  data: {
    sessionId: string;
    seq: number;
    events: NormalizedEvent[];
  };
}

export interface CmdSetFrame {
  pv: typeof PV;
  kind: 'cmd:set';
  data: { id: string; componentId: string; path: string; value: JsonValue };
}

export interface CmdCallFrame {
  pv: typeof PV;
  kind: 'cmd:call';
  data: { id: string; componentId: string; method: string; params: JsonValue[] };
}

/**
 * Lazy fetch of one capped or depth-limited value (M3; scope-addressed in
 * M5.2 / ADR-0005 §3).
 *
 * Without `scope` this resolves through `$wire.$get` in the version adapter,
 * exactly as it always has. With `scope` — an `AlpineScopeSnapshot.key` — the
 * `path` is relative to that Alpine scope's own data record and the read is
 * answered version-independently in the page agent, which is why one kind
 * carries both: same intent, same result frame, same pending/indeterminate
 * rules, and the same panel-side cache. A separate kind would have duplicated
 * all of that to say "the same fetch, from the other runtime".
 */
export interface CmdInspectFrame {
  pv: typeof PV;
  kind: 'cmd:inspect';
  data: { id: string; componentId: string; path: string; scope?: string };
}

/**
 * On-page component highlight (M5 §2). The agent draws extension-owned
 * overlay nodes; it reads nothing new and writes nothing to Livewire or
 * Alpine state.
 *
 * `target` is a component id, or one of the two reserved sentinels:
 * `'all'` (outline every registry root) and `'none'` (clear everything).
 * Livewire component ids are random ~20-character strings, so a sentinel
 * can never be a real id; the worst case if a page forged one would be a
 * cosmetic mis-highlight, and `cmd:*` is never accepted from the page side
 * regardless.
 *
 * `scroll` additionally scrolls the target into view and flashes it (Locate).
 */
export interface CmdHighlightFrame {
  pv: typeof PV;
  kind: 'cmd:highlight';
  /**
   * `scope` narrows the outline to one Alpine scope inside `target`, which
   * must then be a real component id rather than a sentinel (M5.2 §3). It is
   * the same `AlpineScopeSnapshot.key` `cmd:inspect` takes: one address
   * threaded through both commands, not two conventions.
   */
  data: { id: string; target: string; scroll?: boolean; scope?: string };
}

export const HIGHLIGHT_ALL = 'all' as const;
export const HIGHLIGHT_NONE = 'none' as const;

/**
 * Event replay (M5 §3) — re-dispatch through the documented dispatch API.
 * Semantics are identical in class to `cmd:call`: a user-initiated ACTIVE
 * operation whose `cmd:result` acknowledges local dispatch only; the server
 * outcome arrives as ordinary commit/request/event traffic, is indeterminate
 * after a re-sync, and is never auto-reissued (M3 rules verbatim).
 *
 * Targeting mirrors the recorded dispatch shape and nothing else:
 * `self` → `$wire.dispatchSelf`, `targetName` → `Livewire.dispatchTo`,
 * a live `componentId` → scoped `$wire.dispatch`, otherwise the global
 * `Livewire.dispatch`. Recorded `ref`/`el` targets are displayed but never
 * replayed — they need a live handle the panel does not own.
 */
export interface CmdDispatchFrame {
  pv: typeof PV;
  kind: 'cmd:dispatch';
  data: {
    id: string;
    name: string;
    params: JsonValue;
    componentId?: string;
    self?: boolean;
    targetName?: string;
  };
}

/**
 * Watch one component's live client state (M5.1 §1) — panel→agent only.
 *
 * `componentId` names the single component the panel currently has selected;
 * `null` clears the watch. A new id REPLACES the previous one: at most one
 * watched component per session, enforced agent-side rather than by panel
 * discipline, which is what bounds the whole feature's cost to what is on
 * screen.
 *
 * Version-independent like `cmd:highlight`: it reaches no version adapter,
 * reads through the same documented `$wire.$get` path `captureState` already
 * uses, and writes nothing.
 */
export interface CmdWatchFrame {
  pv: typeof PV;
  kind: 'cmd:watch';
  data: { id: string; componentId: string | null };
}

/**
 * Read one component again, now (M5.2 §6; widened by ADR-0007) — panel→agent
 * only. Answers with `component:state` and, where the component has them,
 * `alpine:scopes`: one command, both halves of what the panel shows.
 *
 * M4 §6b's freshness is trigger-bounded and honest about it: a timer mutating
 * `x-data` with no interaction and no Livewire traffic surfaces at the next
 * trigger, which may be never. M5.1 refused an explicit re-read for Livewire
 * state because `$refresh` already existed and two adjacent buttons whose
 * difference needs a paragraph is worse than one. Two things changed that:
 * Alpine shipped this button, so the pane now has a Re-read for one half of
 * its state and none for the other; and `$refresh` turned out not to be the
 * equivalent affordance at all, because it COMMITS — it sends the very
 * uncommitted values the reader was trying to look at (M5.1 finding 3).
 *
 * This is the same read the interaction observer already performs, on the
 * user's schedule instead of the page's. It is NOT a polling surface: there
 * is no interval form, and there never will be one.
 */
export interface CmdRecaptureFrame {
  pv: typeof PV;
  kind: 'cmd:recapture';
  data: { id: string; componentId: string };
}

export interface CmdResultFrame {
  pv: typeof PV;
  kind: 'cmd:result';
  data: { id: string; ok: boolean; value?: JsonValue; error?: string };
}

export type CommandFrame =
  | CmdSetFrame
  | CmdCallFrame
  | CmdInspectFrame
  | CmdHighlightFrame
  | CmdDispatchFrame
  | CmdWatchFrame
  | CmdRecaptureFrame;

/** Every `cmd:*` kind, in one place — the direction check and the bridge's
 * "never from the page side" rule both read this. */
export const COMMAND_KINDS = [
  'cmd:set',
  'cmd:call',
  'cmd:inspect',
  'cmd:highlight',
  'cmd:dispatch',
  'cmd:watch',
  'cmd:recapture',
] as const;

export type Frame =
  | HelloFrame
  | AgentAnnounceFrame
  | SyncRequestFrame
  | SyncFullFrame
  | EvtFrame
  | CommandFrame
  | CmdResultFrame;

export type FrameKind = Frame['kind'];

export const hello = (): HelloFrame => ({ pv: PV, kind: 'hello', data: {} });

export const agentAnnounce = (
  sessionId: string,
  livewireVersion: LivewireVersion,
  alpineVersion?: string,
  bundleBytes?: number,
  bundleAssetId?: string,
  page?: { origin: string; path: string },
): AgentAnnounceFrame => ({
  pv: PV,
  kind: 'agent:announce',
  data: {
    sessionId,
    livewireVersion,
    ...(alpineVersion !== undefined ? { alpineVersion } : {}),
    ...(bundleBytes !== undefined ? { bundleBytes } : {}),
    ...(bundleAssetId !== undefined ? { bundleAssetId } : {}),
    ...(page !== undefined ? { page } : {}),
  },
});

export const syncRequest = (): SyncRequestFrame => ({ pv: PV, kind: 'sync:request', data: {} });

export const syncFull = (
  sessionId: string,
  throughSeq: number,
  events: NormalizedEvent[],
  components: ComponentSnapshot[],
  scan?: RegistryScan,
  coverage?: readonly RuntimeCoverageKey[],
  companion?: CompanionState,
): SyncFullFrame => ({
  pv: PV,
  kind: 'sync:full',
  data: {
    sessionId,
    throughSeq,
    events,
    components,
    ...(scan !== undefined ? { scan } : {}),
    // An EMPTY set is meaningful — "nothing observed unavailable" — and is
    // carried, while `undefined` means the agent reported nothing at all.
    ...(coverage !== undefined ? { coverage: [...coverage] } : {}),
    ...(companion !== undefined ? { companion } : {}),
  },
});

export const evt = (sessionId: string, seq: number, events: NormalizedEvent[]): EvtFrame => ({
  pv: PV,
  kind: 'evt',
  data: { sessionId, seq, events },
});

export const cmdSet = (
  id: string,
  componentId: string,
  path: string,
  value: JsonValue,
): CmdSetFrame => ({ pv: PV, kind: 'cmd:set', data: { id, componentId, path, value } });

export const cmdCall = (
  id: string,
  componentId: string,
  method: string,
  params: JsonValue[],
): CmdCallFrame => ({ pv: PV, kind: 'cmd:call', data: { id, componentId, method, params } });

export const cmdInspect = (
  id: string,
  componentId: string,
  path: string,
  scope?: string,
): CmdInspectFrame => ({
  pv: PV,
  kind: 'cmd:inspect',
  data: { id, componentId, path, ...(scope !== undefined ? { scope } : {}) },
});

export const cmdHighlight = (
  id: string,
  target: string,
  scroll?: boolean,
  scope?: string,
): CmdHighlightFrame => ({
  pv: PV,
  kind: 'cmd:highlight',
  data: {
    id,
    target,
    ...(scroll !== undefined ? { scroll } : {}),
    ...(scope !== undefined ? { scope } : {}),
  },
});

export const cmdDispatch = (
  id: string,
  name: string,
  params: JsonValue,
  options: { componentId?: string; self?: boolean; targetName?: string } = {},
): CmdDispatchFrame => ({
  pv: PV,
  kind: 'cmd:dispatch',
  data: {
    id,
    name,
    params,
    ...(options.componentId !== undefined ? { componentId: options.componentId } : {}),
    ...(options.self !== undefined ? { self: options.self } : {}),
    ...(options.targetName !== undefined ? { targetName: options.targetName } : {}),
  },
});

export const cmdWatch = (id: string, componentId: string | null): CmdWatchFrame => ({
  pv: PV,
  kind: 'cmd:watch',
  data: { id, componentId },
});

export const cmdRecapture = (id: string, componentId: string): CmdRecaptureFrame => ({
  pv: PV,
  kind: 'cmd:recapture',
  data: { id, componentId },
});

export const cmdResult = (
  id: string,
  ok: boolean,
  value?: JsonValue,
  error?: string,
): CmdResultFrame => ({
  pv: PV,
  kind: 'cmd:result',
  data: {
    id,
    ok,
    ...(value !== undefined ? { value } : {}),
    ...(error !== undefined ? { error } : {}),
  },
});

export const isCommandFrame = (frame: Frame): frame is CommandFrame =>
  (COMMAND_KINDS as readonly string[]).includes(frame.kind);

/** Direction predicates are shared by bridge/background boundary checks. */
export const isPanelToAgentFrame = (frame: Frame): boolean =>
  frame.kind === 'hello' || frame.kind === 'sync:request' || isCommandFrame(frame);

export const isAgentToPanelFrame = (frame: Frame): boolean =>
  frame.kind === 'agent:announce' ||
  frame.kind === 'sync:full' ||
  frame.kind === 'evt' ||
  frame.kind === 'cmd:result';
