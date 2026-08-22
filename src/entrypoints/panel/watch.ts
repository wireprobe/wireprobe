/**
 * Watch driver (M5.1 §1) — the panel side of the live-state re-read.
 *
 * Tiny by design, and deliberately timer-free: unlike the highlight, a watch
 * needs no heartbeat, because a stale watch draws nothing on the user's page
 * and costs at most one debounced local read on a component nobody is
 * looking at. What it does need is to be exact about WHEN it speaks —
 * selection changes dedupe, a re-sync always re-asserts (a replaced session
 * has no memory of the watch), and anything that takes the pane off screen
 * clears it.
 *
 * Only a frame the port ACCEPTED counts as asserted. A refused send (no
 * Port, a re-sync in flight, the wake latch) never reached the agent, and
 * recording it would let the dedupe swallow the retry that follows.
 */

export interface WatchPort {
  watch: (componentId: string | null) => boolean;
}

export class WatchDriver {
  private asserted: string | null = null;

  constructor(private readonly port: WatchPort) {}

  /** What the agent was last told to watch. */
  get target(): string | null {
    return this.asserted;
  }

  /** Selection changed, including the null that deselection produces. */
  select(componentId: string | null): void {
    if (componentId === this.asserted) return;
    if (this.port.watch(componentId)) this.asserted = componentId;
  }

  /**
   * Re-assert unconditionally — after a `sync:full`, or when the panel
   * becomes visible again. The one case worth skipping is the one that would
   * assert nothing over nothing.
   */
  reassert(componentId: string | null): void {
    if (componentId === null && this.asserted === null) return;
    if (this.port.watch(componentId)) this.asserted = componentId;
  }

  /** Panel hidden or torn down: nothing is on screen, so nothing is watched. */
  clear(): void {
    if (this.asserted === null) return;
    if (this.port.watch(null)) this.asserted = null;
  }
}
