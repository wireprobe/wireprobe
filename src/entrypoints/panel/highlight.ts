/**
 * Highlight driver (M5 §2) — the panel side of the on-page overlay.
 *
 * The agent expires a single-component highlight after ~2s unless the panel
 * re-asserts it. That is a safety property, not an optimisation: if this
 * panel dies mid-hover, the outline disappears on its own instead of being
 * left on the user's page forever. So the driver re-sends while a target is
 * asserted, at half the agent's TTL.
 *
 * Highlight-all is the one persistent mode (per the brief) and needs no
 * heartbeat; it is cleared explicitly, by navigation, or at session end.
 */

export const REASSERT_INTERVAL_MS = 1000;

export interface HighlightPort {
  highlight: (target: string, scroll?: boolean) => boolean;
}

export interface HighlightDriverHost {
  setTimer: (callback: () => void, delay: number) => number;
  clearTimer: (timer: number) => void;
}

export class HighlightDriver {
  private timer: number | null = null;
  private target: string | null = null;

  constructor(
    private readonly port: HighlightPort,
    private readonly host: HighlightDriverHost,
  ) {}

  get asserted(): string | null {
    return this.target;
  }

  /**
   * Assert a target, or null to clear. Sending is idempotent for the panel's
   * purposes: a repeat of the same target only restarts the agent's TTL.
   */
  set(target: string | null): void {
    if (target === this.target) return;
    this.stopHeartbeat();
    this.target = target;
    if (target === null) {
      this.port.highlight('none');
      return;
    }
    this.port.highlight(target);
    // 'all' persists agent-side; only transient targets need re-assertion.
    if (target !== 'all') this.startHeartbeat();
  }

  /** Locate: assert and scroll in one command, then keep it alive. */
  locate(componentId: string): void {
    this.stopHeartbeat();
    this.target = componentId;
    this.port.highlight(componentId, true);
    this.startHeartbeat();
  }

  /** Panel teardown / tab hidden — leave nothing drawn on the user's page. */
  stop(): void {
    this.stopHeartbeat();
    if (this.target !== null) {
      this.target = null;
      this.port.highlight('none');
    }
  }

  private startHeartbeat(): void {
    this.timer = this.host.setTimer(() => {
      this.timer = null;
      if (this.target === null) return;
      this.port.highlight(this.target);
      this.startHeartbeat();
    }, REASSERT_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.timer === null) return;
    this.host.clearTimer(this.timer);
    this.timer = null;
  }
}
