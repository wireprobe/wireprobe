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
 *
 * ONE WRITER. Every outline goes through this driver, including an Alpine
 * scope's Locate (M5.2 §3). It did not, and the result was field-reported:
 * the scope outline was drawn directly, the driver's heartbeat re-asserted
 * the ambient component target within a second, and the outline the user
 * asked for was replaced by the whole component. Two writers and one overlay
 * means the one with a heartbeat wins.
 */

export const REASSERT_INTERVAL_MS = 1000;

export interface HighlightPort {
  highlight: (target: string, scroll?: boolean, scope?: string) => boolean;
}

export interface HighlightDriverHost {
  setTimer: (callback: () => void, delay: number) => number;
  clearTimer: (timer: number) => void;
}

export class HighlightDriver {
  private timer: number | null = null;
  private target: string | null = null;
  /** Alpine scope key narrowing `target`, or undefined for the component. */
  private scope: string | undefined;

  constructor(
    private readonly port: HighlightPort,
    private readonly host: HighlightDriverHost,
  ) {}

  get asserted(): string | null {
    return this.target;
  }

  /** The scope currently narrowing the assertion, if any. */
  get assertedScope(): string | undefined {
    return this.scope;
  }

  /**
   * Assert a target, or null to clear. Sending is idempotent for the panel's
   * purposes: a repeat of the same target only restarts the agent's TTL.
   */
  set(target: string | null): void {
    // A component assertion also clears any scope narrowing, so re-asserting
    // the same component after a scope Locate widens the outline back out
    // rather than silently keeping the scope.
    if (target === this.target && this.scope === undefined) return;
    this.stopHeartbeat();
    this.target = target;
    this.scope = undefined;
    if (target === null) {
      this.port.highlight('none');
      return;
    }
    this.port.highlight(target);
    // 'all' persists agent-side; only transient targets need re-assertion.
    if (target !== 'all') this.startHeartbeat();
  }

  /**
   * Locate: assert and scroll in one command, then keep it alive. With a scope
   * key the outline narrows to that `x-data` element inside the component.
   */
  locate(componentId: string, scope?: string): void {
    this.stopHeartbeat();
    this.target = componentId;
    this.scope = scope;
    this.port.highlight(componentId, true, scope);
    this.startHeartbeat();
  }

  /** Panel teardown / tab hidden — leave nothing drawn on the user's page. */
  stop(): void {
    this.stopHeartbeat();
    if (this.target !== null) {
      this.target = null;
      this.scope = undefined;
      this.port.highlight('none');
    }
  }

  private startHeartbeat(): void {
    this.timer = this.host.setTimer(() => {
      this.timer = null;
      if (this.target === null) return;
      this.port.highlight(this.target, undefined, this.scope);
      this.startHeartbeat();
    }, REASSERT_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.timer === null) return;
    this.host.clearTimer(this.timer);
    this.timer = null;
  }
}
