/**
 * Bounded ctl:wake retry controller (spec §6), used by the background.
 *
 * Panel-driven: `start()` is triggered only by a panel frame arriving for a
 * tab with no content Port. The bridge's Port connection is the
 * acknowledgement (`ack()`). Exhaustion reports once via `onExhausted` — the
 * PANEL owns the latch from there (the stateless background cannot).
 * `sendWake` rejections ("no receiving end") are EXPECTED and swallowed here.
 */

export interface WakeControllerOptions {
  /** tabs.sendMessage wrapper. May reject — that is an expected outcome. */
  sendWake: () => Promise<unknown>;
  /** Report ctl:wake-exhausted toward the panel. */
  onExhausted: () => void;
  /** Injectable timer for tests. Returns a cancel function. */
  schedule?: (fn: () => void, ms: number) => () => void;
  delaysMs?: readonly number[];
  /** Grace period after the FINAL wake before declaring exhaustion — the
   * Port a successful last wake produces arrives asynchronously. */
  finalAckWindowMs?: number;
}

/** Immediate, then doubling to a 2 s cap — max 5 attempts (spec §6). */
export const DEFAULT_WAKE_DELAYS_MS = [0, 250, 500, 1000, 2000] as const;

const defaultSchedule = (fn: () => void, ms: number): (() => void) => {
  const id = setTimeout(fn, ms);
  return () => clearTimeout(id);
};

export class WakeController {
  private active = false;
  private attempt = 0;
  private cancelTimer: (() => void) | null = null;

  private readonly sendWake: () => Promise<unknown>;
  private readonly onExhausted: () => void;
  private readonly schedule: (fn: () => void, ms: number) => () => void;
  private readonly delaysMs: readonly number[];
  private readonly finalAckWindowMs: number;

  constructor(opts: WakeControllerOptions) {
    this.sendWake = opts.sendWake;
    this.onExhausted = opts.onExhausted;
    this.schedule = opts.schedule ?? defaultSchedule;
    this.delaysMs = opts.delaysMs ?? DEFAULT_WAKE_DELAYS_MS;
    this.finalAckWindowMs = opts.finalAckWindowMs ?? 2000;
  }

  get isActive(): boolean {
    return this.active;
  }

  /** Begin a wake sequence. No-op while one is already running. */
  start(): void {
    if (this.active) return;
    this.active = true;
    this.attempt = 0;
    this.step();
  }

  /** Content Port arrived — the acknowledgement. Stops retrying. */
  ack(): void {
    this.halt();
  }

  /** Panel went away — wake is panel-driven, so stop without exhaustion. */
  stop(): void {
    this.halt();
  }

  private halt(): void {
    this.active = false;
    this.cancelTimer?.();
    this.cancelTimer = null;
  }

  private step(): void {
    if (!this.active) return;
    if (this.attempt >= this.delaysMs.length) {
      // The final wake was just sent — give the Port it may produce time to
      // arrive (it lands asynchronously; ack()/stop() cancel this timer)
      // before declaring exhaustion and latching the panel.
      this.cancelTimer = this.schedule(() => {
        this.cancelTimer = null;
        if (!this.active) return;
        this.halt();
        this.onExhausted();
      }, this.finalAckWindowMs);
      return;
    }
    const delay = this.delaysMs[this.attempt]!;
    this.attempt += 1;
    this.cancelTimer = this.schedule(() => {
      this.cancelTimer = null;
      if (!this.active) return;
      void this.sendWake().catch(() => {
        // expected: no receiver (restricted page, mid-navigation) — silent
      });
      this.step();
    }, delay);
  }
}
