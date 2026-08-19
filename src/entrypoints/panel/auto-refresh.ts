/**
 * Auto-refresh scheduler (M5 §5) — entirely panel-side, no protocol change.
 *
 * This is deliberate, user-initiated traffic: each tick issues the same
 * `cmd:call $refresh` the Refresh button sends. It is therefore bounded hard,
 * and every bound is testable:
 *
 * - interval: MIN_INTERVAL_MS floor, DEFAULT_INTERVAL_MS default;
 * - concurrency: MAX_CONCURRENT components; a further toggle is REFUSED —
 *   the switch stays off and the caller renders the inline explanation;
 * - it stops on: a refused/failed tick, port disconnect, session change,
 *   `page:navigated`, the panel tab becoming hidden, and panel close (it
 *   holds no persistence of any kind, so closing the panel ends it).
 *
 * `tick` returns false to mean "this component may not refresh right now" —
 * a disconnected port, a syncing session, or a previous refresh that failed
 * or went indeterminate. One predicate, one stop path.
 */

export const MIN_INTERVAL_MS = 1000;
export const DEFAULT_INTERVAL_MS = 2000;
export const MAX_CONCURRENT = 3;

export type StartOutcome = 'started' | 'already-running' | 'at-cap';

export interface AutoRefreshHost {
  setTimer: (callback: () => void, delay: number) => number;
  clearTimer: (timer: number) => void;
  /** Issue one refresh. False stops this component's schedule immediately. */
  tick: (componentId: string) => boolean;
  /** Notified whenever the active set changes, so the UI can re-render. */
  onChange?: (active: string[]) => void;
}

export class AutoRefreshScheduler {
  private readonly timers = new Map<string, number>();
  private intervalMs = DEFAULT_INTERVAL_MS;

  constructor(private readonly host: AutoRefreshHost) {}

  get active(): string[] {
    return [...this.timers.keys()];
  }

  get count(): number {
    return this.timers.size;
  }

  isActive(componentId: string): boolean {
    return this.timers.has(componentId);
  }

  get interval(): number {
    return this.intervalMs;
  }

  /** Below the floor is refused rather than clamped silently at call sites. */
  setInterval(ms: number): void {
    this.intervalMs = Math.max(MIN_INTERVAL_MS, Math.round(ms));
  }

  start(componentId: string): StartOutcome {
    if (this.timers.has(componentId)) return 'already-running';
    if (this.timers.size >= MAX_CONCURRENT) return 'at-cap';
    this.schedule(componentId);
    this.notify();
    return 'started';
  }

  stop(componentId: string): void {
    const timer = this.timers.get(componentId);
    if (timer === undefined) return;
    this.host.clearTimer(timer);
    this.timers.delete(componentId);
    this.notify();
  }

  /** Every global stop condition funnels here. */
  stopAll(): void {
    if (this.timers.size === 0) return;
    for (const timer of this.timers.values()) this.host.clearTimer(timer);
    this.timers.clear();
    this.notify();
  }

  /** Drops any component that is no longer in the registry. */
  pruneAgainst(componentIds: readonly string[]): void {
    const live = new Set(componentIds);
    for (const componentId of [...this.timers.keys()]) {
      if (!live.has(componentId)) this.stop(componentId);
    }
  }

  private schedule(componentId: string): void {
    const timer = this.host.setTimer(() => {
      // Re-schedule only while this component is still ours AND the tick was
      // accepted; a refusal is a stop, not a retry.
      if (!this.timers.has(componentId)) return;
      if (!this.host.tick(componentId)) {
        this.timers.delete(componentId);
        this.notify();
        return;
      }
      this.schedule(componentId);
    }, this.intervalMs);
    this.timers.set(componentId, timer);
  }

  private notify(): void {
    this.host.onChange?.(this.active);
  }
}
