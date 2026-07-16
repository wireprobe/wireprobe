import { describe, expect, it } from 'vitest';
import type { EvtFrame, NormalizedEvent } from '../src/protocol';
import { AgentBatcher } from '../src/shared/messaging/agent-batcher';
import { ReplayGate } from '../src/shared/messaging/replay-gate';

const ev = (n: number): NormalizedEvent => ({ type: 'livewire:detected', version: 3, ts: n });

/** Manual scheduler: collects callbacks, fires only when told. */
function manualScheduler() {
  const pending: Array<{ fn: () => void; ms: number; cancelled: boolean }> = [];
  return {
    schedule(fn: () => void, ms: number) {
      const entry = { fn, ms, cancelled: false };
      pending.push(entry);
      return () => {
        entry.cancelled = true;
      };
    },
    fireAll() {
      for (const entry of pending.splice(0)) {
        if (!entry.cancelled) entry.fn();
      }
    },
    get pendingCount() {
      return pending.filter((e) => !e.cancelled).length;
    },
  };
}

describe('AgentBatcher — the agent owns batching and sequencing (spec §6)', () => {
  it('assigns monotonic per-batch seq starting at 1', () => {
    const sent: EvtFrame[] = [];
    const timer = manualScheduler();
    const batcher = new AgentBatcher({ sessionId: 's', send: (f) => sent.push(f), schedule: timer.schedule });

    batcher.push(ev(1));
    timer.fireAll();
    batcher.push(ev(2));
    batcher.push(ev(3));
    timer.fireAll();

    expect(sent.map((f) => f.data.seq)).toEqual([1, 2]);
    expect(sent[0]!.data.events).toHaveLength(1);
    expect(sent[1]!.data.events).toHaveLength(2);
    expect(sent.every((f) => f.data.sessionId === 's')).toBe(true);
  });

  it('flushes early past the byte cap without waiting for the timer', () => {
    const sent: EvtFrame[] = [];
    const timer = manualScheduler();
    const batcher = new AgentBatcher({
      sessionId: 's',
      send: (f) => sent.push(f),
      schedule: timer.schedule,
      maxBytes: 10, // tiny cap for the test
    });
    batcher.push(ev(1)); // exceeds 10 bytes serialized → immediate flush
    expect(sent).toHaveLength(1);
    expect(timer.pendingCount).toBe(0); // timer cancelled by the flush
  });

  it('forceFlush is a no-op on an empty pending batch (seq unchanged, nothing sent)', () => {
    const sent: EvtFrame[] = [];
    const batcher = new AgentBatcher({ sessionId: 's', send: (f) => sent.push(f), schedule: manualScheduler().schedule });
    expect(batcher.forceFlush()).toBe(0);
    expect(sent).toHaveLength(0);
  });
});

describe('throughSeq watermark — pending-batch race (spec §6)', () => {
  it('events buffered but NOT yet flushed at sync:request get their seq before the snapshot, and the late batch dedups', () => {
    const sent: EvtFrame[] = [];
    const timer = manualScheduler();
    const batcher = new AgentBatcher({ sessionId: 's', send: (f) => sent.push(f), schedule: timer.schedule });

    // Event sits in the 100 ms window — unsequenced.
    batcher.push(ev(1));
    expect(batcher.lastSeq).toBe(0);

    // sync:request arrives: agent force-flushes FIRST, then snapshots.
    const throughSeq = batcher.forceFlush();
    expect(throughSeq).toBe(1); // pending batch got seq 1 — covered by the watermark

    // Panel side: snapshot (throughSeq=1) replaces state; the flushed batch
    // (seq 1) arrives too — it must be dropped, never applied twice.
    const gate = new ReplayGate();
    gate.acceptSyncFull('s', throughSeq);
    expect(gate.decideBatch('s', sent[0]!.data.seq)).toBe('drop');
  });
});

describe('ReplayGate — replay dedup on (sessionId, seq) (spec §6)', () => {
  it('applies batches above the watermark, drops at-or-below', () => {
    const gate = new ReplayGate();
    gate.acceptSyncFull('s', 5);
    expect(gate.decideBatch('s', 5)).toBe('drop');
    expect(gate.decideBatch('s', 6)).toBe('apply');
    expect(gate.decideBatch('s', 6)).toBe('drop'); // replay of an applied batch
    expect(gate.decideBatch('s', 4)).toBe('drop'); // late arrival below watermark
  });

  it('queues batches from an unknown session (sync in flight)', () => {
    const gate = new ReplayGate();
    expect(gate.decideBatch('s', 1)).toBe('queue'); // nothing synced yet
    gate.acceptSyncFull('s', 0);
    expect(gate.decideBatch('other', 1)).toBe('queue'); // reload happened
  });

  it('reports the session change on sync:full after a reload — the session-replaced log entry', () => {
    const gate = new ReplayGate();
    expect(gate.acceptSyncFull('a', 3).sessionChanged).toBe(false); // first sync
    expect(gate.acceptSyncFull('a', 9).sessionChanged).toBe(false); // same session re-sync
    expect(gate.acceptSyncFull('b', 0).sessionChanged).toBe(true); // new agent = reload
    expect(gate.decideBatch('b', 1)).toBe('apply'); // watermark reset with the new session
  });
});
