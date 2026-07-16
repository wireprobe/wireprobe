/**
 * Agent-side event batching and sequencing (spec §6).
 *
 * The page agent is the SINGLE OWNER of batching and sequencing — the bridge
 * only validates and relays. Events flush as `evt` batches every `flushMs`
 * (100 ms) or when the pending batch exceeds `maxBytes` (64 KB), each batch
 * stamped `(sessionId, seq)` with `seq` incremented per batch, monotonic per
 * session.
 *
 * `forceFlush()` closes the throughSeq race: on `sync:request` the agent
 * force-flushes the pending batch FIRST — assigning its seq before the
 * snapshot is built — so `throughSeq` covers every event the snapshot
 * reflects and no event can appear in both the snapshot and a later batch.
 */

import type { EvtFrame, NormalizedEvent } from '../../protocol';
import { evt } from '../../protocol';

export interface AgentBatcherOptions {
  sessionId: string;
  send: (frame: EvtFrame) => void;
  flushMs?: number;
  maxBytes?: number;
  /** Injectable timer for tests. Returns a cancel function. */
  schedule?: (fn: () => void, ms: number) => () => void;
}

const defaultSchedule = (fn: () => void, ms: number): (() => void) => {
  const id = setTimeout(fn, ms);
  return () => clearTimeout(id);
};

export class AgentBatcher {
  private pending: NormalizedEvent[] = [];
  private pendingBytes = 0;
  private seq = 0;
  private cancelTimer: (() => void) | null = null;

  private readonly sessionId: string;
  private readonly send: (frame: EvtFrame) => void;
  private readonly flushMs: number;
  private readonly maxBytes: number;
  private readonly schedule: (fn: () => void, ms: number) => () => void;

  constructor(opts: AgentBatcherOptions) {
    this.sessionId = opts.sessionId;
    this.send = opts.send;
    this.flushMs = opts.flushMs ?? 100;
    this.maxBytes = opts.maxBytes ?? 64 * 1024;
    this.schedule = opts.schedule ?? defaultSchedule;
  }

  /** Last assigned batch seq (0 before the first flush). */
  get lastSeq(): number {
    return this.seq;
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  push(event: NormalizedEvent): void {
    this.pending.push(event);
    this.pendingBytes += JSON.stringify(event).length;
    if (this.pendingBytes >= this.maxBytes) {
      this.flush();
      return;
    }
    this.cancelTimer ??= this.schedule(() => this.flush(), this.flushMs);
  }

  /**
   * Flush pending events immediately and return the last assigned seq — the
   * `throughSeq` watermark for a snapshot built right after this call.
   * A no-op (returns current seq) when nothing is pending.
   */
  forceFlush(): number {
    this.flush();
    return this.seq;
  }

  private flush(): void {
    if (this.cancelTimer) {
      this.cancelTimer();
      this.cancelTimer = null;
    }
    if (this.pending.length === 0) return;
    const events = this.pending;
    this.pending = [];
    this.pendingBytes = 0;
    this.seq += 1;
    this.send(evt(this.sessionId, this.seq, events));
  }
}
