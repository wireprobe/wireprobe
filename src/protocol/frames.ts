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

export type Frame =
  | HelloFrame
  | AgentAnnounceFrame
  | SyncRequestFrame
  | SyncFullFrame
  | EvtFrame;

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
