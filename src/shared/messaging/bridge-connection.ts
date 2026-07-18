/**
 * Bridge connection state machine (spec §6 — "on-demand: reconnect loops are
 * a bug"). Port factory and timers are injected so the policy is unit-testable.
 *
 * Policy:
 * - LAZY: no Port until there is a frame to deliver. Non-Livewire pages never
 *   connect at all.
 * - Panel-attachment is PORT-SCOPED: `ctl:panel-attached`/`ctl:panel-detached`
 *   are valid only for the Port that delivered them; `onDisconnect` resets to
 *   detached.
 * - A reconnect BURST (immediate, then doubling, max `maxBurstAttempts`) runs
 *   only if the dying Port was attached or outbound frames are pending. The
 *   budget is granted by that condition — never replenished by merely
 *   connecting. A burst that exhausts goes dormant (queue retained) until the
 *   next outbound frame or a `ctl:wake`.
 * - `evt` frames are queued only while a panel is attached — the ring buffer
 *   replays them on sync, and pending `evt` data must never keep an idle tab
 *   waking the background. `agent:announce` (badge/handshake) and `sync:full`
 *   always queue.
 * - `ctl:wake` connects a portless bridge; the Port connection itself is the
 *   acknowledgement the background waits for.
 * - PORT CREATION IS NOT LIVENESS: a wedged background (e.g. stuck STARTING
 *   after a manual Stop) yields connectable-but-dead Ports. The queue drains
 *   only after the background's `ctl:ack`; an unacked Port is recycled after
 *   `ackTimeoutMs` with the queue retained — frames are never lost to a dead
 *   Port. `onConnected` (the bridge-ready signal to the page) fires on ack.
 */

import type { CtlMessage, Frame } from '../../protocol';
import {
  isAgentToPanelFrame,
  isCtlMessage,
  isFrame,
  isPanelToAgentFrame,
} from '../../protocol';

export interface PortLike {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage(cb: (message: unknown) => void): void;
  onDisconnect(cb: () => void): void;
}

export interface BridgeConnectionOptions {
  /** chrome.runtime.connect wrapper; throws when the background is unreachable. */
  connectPort: () => PortLike;
  /** Relay a validated panel-originated frame to the page (postMessage). */
  deliverToPage: (frame: Frame) => void;
  /** Fired when the background ACKS a fresh Port — the bridge repeats its
   * ready/token handshake toward the page (transport-ready signal, spec §6). */
  onConnected: () => void;
  /** Injectable timer for tests. Returns a cancel function. */
  schedule?: (fn: () => void, ms: number) => () => void;
  maxBurstAttempts?: number;
  /** Backoff base for burst attempt N≥2 (doubles per attempt). */
  burstBaseMs?: number;
  /** How long to wait for ctl:ack before recycling a dead Port. */
  ackTimeoutMs?: number;
}

const defaultSchedule = (fn: () => void, ms: number): (() => void) => {
  const id = setTimeout(fn, ms);
  return () => clearTimeout(id);
};

export type BridgeState = 'dormant' | 'connecting' | 'connected' | 'bursting';

export class BridgeConnection {
  private port: PortLike | null = null;
  private attached = false; // Port-scoped — never survives its Port
  private acked = false; // Port-scoped — set by the background's ctl:ack
  private queue: Frame[] = [];
  private burstAttemptsLeft = 0;
  private cancelBurstTimer: (() => void) | null = null;
  private cancelAckTimer: (() => void) | null = null;

  private readonly connectPort: () => PortLike;
  private readonly deliverToPage: (frame: Frame) => void;
  private readonly onConnected: () => void;
  private readonly schedule: (fn: () => void, ms: number) => () => void;
  private readonly maxBurstAttempts: number;
  private readonly burstBaseMs: number;
  private readonly ackTimeoutMs: number;

  constructor(opts: BridgeConnectionOptions) {
    this.connectPort = opts.connectPort;
    this.deliverToPage = opts.deliverToPage;
    this.onConnected = opts.onConnected;
    this.schedule = opts.schedule ?? defaultSchedule;
    this.maxBurstAttempts = opts.maxBurstAttempts ?? 3;
    this.burstBaseMs = opts.burstBaseMs ?? 250;
    this.ackTimeoutMs = opts.ackTimeoutMs ?? 2000;
  }

  get state(): BridgeState {
    if (this.port) return this.acked ? 'connected' : 'connecting';
    return this.burstAttemptsLeft > 0 || this.cancelBurstTimer ? 'bursting' : 'dormant';
  }

  get panelAttached(): boolean {
    return this.attached;
  }

  get queuedCount(): number {
    return this.queue.length;
  }

  /** Frame from the page agent. Opens the Port on demand. */
  send(frame: Frame): void {
    if (!isAgentToPanelFrame(frame)) return;
    // Undelivered `evt` data lives in the agent's ring buffer and is replayed
    // by sync — it must not wake the background of an idle, unwatched tab.
    if (frame.kind === 'evt' && !this.attached) return;
    this.queue.push(frame);
    if (this.port) {
      this.flushQueue();
    } else {
      this.abortBurst(); // a fresh trigger supersedes any burst in progress
      this.tryConnect();
    }
  }

  /** `ctl:wake` received via tabs.sendMessage — connect if portless. */
  wake(): void {
    if (this.port) return;
    this.abortBurst();
    this.tryConnect();
  }

  private tryConnect(): void {
    let port: PortLike;
    try {
      port = this.connectPort();
    } catch {
      this.onConnectFailed();
      return;
    }
    this.adoptPort(port, false);
  }

  /** Wire up a fresh Port. It is NOT trusted until the background acks it. */
  private adoptPort(port: PortLike, fromBurst: boolean): void {
    this.port = port;
    this.attached = false; // fresh Port starts detached
    this.acked = false;
    port.onMessage((message) => this.onPortMessage(message));
    port.onDisconnect(() => this.onPortDisconnect());
    this.cancelAckTimer = this.schedule(() => {
      this.cancelAckTimer = null;
      if (this.port !== port || this.acked) return;
      // Connectable-but-dead Port (background wedged, e.g. stuck STARTING):
      // recycle it. The queue is retained — nothing was flushed unacked.
      try {
        port.disconnect();
      } catch {
        // already gone
      }
      this.port = null;
      this.attached = false;
      if (this.burstAttemptsLeft > 0) {
        this.scheduleNextBurstAttempt();
      } else if (!fromBurst && this.queue.length > 0) {
        // The FIRST (lazy/wake) Port died unacked while frames are still
        // queued. Some of those are one-shot (agent:announce) and unattached
        // evt frames are discarded, so dormancy here would leave detection
        // and the badge dead even after the background recovers. Grant the
        // finite burst exactly once for this Port — "outbound frames are
        // pending" eligibility, same as a real disconnect (spec §6).
        this.burstAttemptsLeft = this.maxBurstAttempts;
        this.burstAttempt();
      }
      // else: dormant until the next outbound frame or ctl:wake.
    }, this.ackTimeoutMs);
  }

  private onPortMessage(message: unknown): void {
    if (isCtlMessage(message)) {
      this.onCtl(message);
      return;
    }
    // Schema-validate every inbound frame; drop nonconforming ones (§1.2).
    if (isFrame(message) && isPanelToAgentFrame(message)) this.deliverToPage(message);
  }

  private onCtl(message: CtlMessage): void {
    if (message.ctl === 'ack' && !this.acked) {
      this.acked = true;
      this.cancelAckTimer?.();
      this.cancelAckTimer = null;
      this.burstAttemptsLeft = 0; // the ACK is the real success; budget ends here
      this.onConnected(); // bridge-ready toward the page — transport truly up
      this.flushQueue();
      return;
    }
    if (message.ctl === 'panel-attached') this.attached = true;
    if (message.ctl === 'panel-detached') this.attached = false;
  }

  private onPortDisconnect(): void {
    const wasAttached = this.attached;
    this.port = null;
    this.attached = false; // attachment never survives its Port
    this.acked = false;
    this.cancelAckTimer?.();
    this.cancelAckTimer = null;
    // Burst eligibility comes from the dying Port's state — a successful
    // connection alone never replenishes the budget.
    if (wasAttached || this.queue.length > 0) {
      this.burstAttemptsLeft = this.maxBurstAttempts;
      this.burstAttempt();
    } else {
      this.abortBurst(); // dormant until the next outbound frame or ctl:wake
    }
  }

  private burstAttempt(): void {
    if (this.burstAttemptsLeft <= 0) return; // burst exhausted → dormant
    this.burstAttemptsLeft -= 1;
    let port: PortLike;
    try {
      port = this.connectPort();
    } catch {
      this.scheduleNextBurstAttempt();
      return;
    }
    // Remaining budget is kept until the ACK lands — a connectable-but-dead
    // Port must not end the burst.
    this.adoptPort(port, true);
  }

  private scheduleNextBurstAttempt(): void {
    if (this.burstAttemptsLeft <= 0) return;
    const attemptIndex = this.maxBurstAttempts - this.burstAttemptsLeft; // 1-based for delay
    const delay = this.burstBaseMs * 2 ** (attemptIndex - 1);
    this.cancelBurstTimer = this.schedule(() => {
      this.cancelBurstTimer = null;
      this.burstAttempt();
    }, delay);
  }

  private onConnectFailed(): void {
    // On-demand connect failed (background unreachable). Stay dormant; the
    // queue is retained and the next trigger (frame or wake) retries.
  }

  private abortBurst(): void {
    if (this.cancelBurstTimer) {
      this.cancelBurstTimer();
      this.cancelBurstTimer = null;
    }
    this.burstAttemptsLeft = 0;
  }

  private flushQueue(): void {
    if (!this.port || !this.acked) return; // never flush into an unacked Port
    while (this.queue.length > 0) {
      const frame = this.queue.shift()!;
      try {
        this.port.postMessage(frame);
      } catch {
        // Port died mid-flush; requeue and let onDisconnect drive policy.
        this.queue.unshift(frame);
        return;
      }
    }
  }
}
