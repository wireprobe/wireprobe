/**
 * Panel-owned wake-exhaustion latch (spec §6).
 *
 * Once latched — per navigation epoch — the panel stops sending frames that
 * would re-trigger wake, so no background restart or panel Port reconnect can
 * re-arm the loop. Cleared ONLY by navigation or an explicit user retry.
 */

export class PanelHandshakePolicy {
  private latched = false;

  get canSendFrames(): boolean {
    return !this.latched;
  }

  get isLatched(): boolean {
    return this.latched;
  }

  onWakeExhausted(): void {
    this.latched = true;
  }

  /**
   * Deliberately a no-op: a reconnected Port (panel OR background restart)
   * must NEVER clear the latch — that is exactly the loop the latch prevents.
   */
  onReconnected(): void {}

  /** Navigation opens a new epoch. */
  onNavigated(): void {
    this.latched = false;
  }

  /** Explicit, deliberate user action. */
  onRetry(): void {
    this.latched = false;
  }
}
