/**
 * Application frames (spec §6).
 *
 * Envelope: `{ pv, kind, data }`. No tabId in ANY frame (including `hello`) —
 * tab routing is transport metadata (port.sender.tab.id / the panel Port name).
 * `hello` is panel-originated and carries no session data; the agent owns
 * sequencing (`sessionId`, per-batch `seq`, `throughSeq` watermark).
 */

import type { ComponentSnapshot } from './component';
import type { LivewireVersion, NormalizedEvent } from './events';
import type { JsonValue } from './json';

export const PV = 1 as const;

export interface HelloFrame {
  pv: typeof PV;
  kind: 'hello';
  data: Record<string, never>;
}

export interface AgentAnnounceFrame {
  pv: typeof PV;
  kind: 'agent:announce';
  data: {
    sessionId: string;
    livewireVersion: LivewireVersion;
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

export interface CmdInspectFrame {
  pv: typeof PV;
  kind: 'cmd:inspect';
  data: { id: string; componentId: string; path: string };
}

export interface CmdResultFrame {
  pv: typeof PV;
  kind: 'cmd:result';
  data: { id: string; ok: boolean; value?: JsonValue; error?: string };
}

export type CommandFrame = CmdSetFrame | CmdCallFrame | CmdInspectFrame;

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
): AgentAnnounceFrame => ({
  pv: PV,
  kind: 'agent:announce',
  data: { sessionId, livewireVersion },
});

export const syncRequest = (): SyncRequestFrame => ({ pv: PV, kind: 'sync:request', data: {} });

export const syncFull = (
  sessionId: string,
  throughSeq: number,
  events: NormalizedEvent[],
  components: ComponentSnapshot[],
): SyncFullFrame => ({
  pv: PV,
  kind: 'sync:full',
  data: { sessionId, throughSeq, events, components },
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

export const cmdInspect = (id: string, componentId: string, path: string): CmdInspectFrame => ({
  pv: PV,
  kind: 'cmd:inspect',
  data: { id, componentId, path },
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
  frame.kind === 'cmd:set' || frame.kind === 'cmd:call' || frame.kind === 'cmd:inspect';

/** Direction predicates are shared by bridge/background boundary checks. */
export const isPanelToAgentFrame = (frame: Frame): boolean =>
  frame.kind === 'hello' || frame.kind === 'sync:request' || isCommandFrame(frame);

export const isAgentToPanelFrame = (frame: Frame): boolean =>
  frame.kind === 'agent:announce' ||
  frame.kind === 'sync:full' ||
  frame.kind === 'evt' ||
  frame.kind === 'cmd:result';
