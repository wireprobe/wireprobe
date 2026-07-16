/**
 * Panel-side replay dedup + throughSeq watermark (spec §6).
 *
 * `sync:full` REPLACES agent-mirrored state; its `throughSeq` already covers
 * every event in the snapshot. The gate decides, per incoming `evt` batch:
 * - 'apply'   same session, seq > watermark → apply and advance;
 * - 'drop'    same session, seq ≤ watermark → duplicate of snapshot/replay;
 * - 'queue'   unknown/other session → a sync is (or should be) in flight;
 *             hold until the matching `sync:full` lands.
 */

export type BatchDecision = 'apply' | 'drop' | 'queue';

export class ReplayGate {
  private sessionId: string | null = null;
  private appliedThrough = 0;

  /**
   * Register a `sync:full`. Returns true when this snapshot replaced a
   * DIFFERENT session (full page reload) — the caller synthesizes the
   * session-replaced log entry.
   */
  acceptSyncFull(sessionId: string, throughSeq: number): { sessionChanged: boolean } {
    const sessionChanged = this.sessionId !== null && this.sessionId !== sessionId;
    this.sessionId = sessionId;
    this.appliedThrough = throughSeq;
    return { sessionChanged };
  }

  decideBatch(sessionId: string, seq: number): BatchDecision {
    if (this.sessionId === null || this.sessionId !== sessionId) return 'queue';
    if (seq <= this.appliedThrough) return 'drop';
    this.appliedThrough = seq;
    return 'apply';
  }

  get currentSessionId(): string | null {
    return this.sessionId;
  }
}
