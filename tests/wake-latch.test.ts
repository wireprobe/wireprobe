import { describe, expect, it, vi } from 'vitest';
import { PanelHandshakePolicy } from '../src/shared/messaging/panel-policy';
import { WakeController } from '../src/shared/messaging/wake';

function manualScheduler() {
  const pending: Array<{ fn: () => void; cancelled: boolean }> = [];
  return {
    schedule(fn: () => void, _ms: number) {
      const entry = { fn, cancelled: false };
      pending.push(entry);
      return () => {
        entry.cancelled = true;
      };
    },
    fireNext(): boolean {
      while (pending.length > 0) {
        const entry = pending.shift()!;
        if (entry.cancelled) continue;
        entry.fn();
        return true;
      }
      return false;
    },
    fireAll() {
      while (this.fireNext()) {
        /* drain */
      }
    },
  };
}

describe('WakeController (spec §6 — bounded, Port is the ack, rejections swallowed)', () => {
  it('sends at most 5 wake attempts, then reports exhaustion exactly once', () => {
    const timer = manualScheduler();
    const sendWake = vi.fn(() => Promise.resolve());
    const onExhausted = vi.fn();
    const wake = new WakeController({ sendWake, onExhausted, schedule: timer.schedule });

    wake.start();
    timer.fireAll();

    expect(sendWake).toHaveBeenCalledTimes(5);
    expect(onExhausted).toHaveBeenCalledTimes(1);
    expect(wake.isActive).toBe(false);
  });

  it('"no receiving end" rejections are swallowed — no unhandled rejection, retries continue', async () => {
    const timer = manualScheduler();
    const sendWake = vi.fn(() => Promise.reject(new Error('Could not establish connection. Receiving end does not exist.')));
    const onExhausted = vi.fn();
    const wake = new WakeController({ sendWake, onExhausted, schedule: timer.schedule });

    wake.start();
    timer.fireAll();
    await Promise.resolve(); // let rejections settle

    expect(sendWake).toHaveBeenCalledTimes(5);
    expect(onExhausted).toHaveBeenCalledTimes(1);
  });

  it('the FINAL attempt gets an acknowledgement window — a late ack prevents exhaustion', () => {
    const timer = manualScheduler();
    const sendWake = vi.fn(() => Promise.resolve());
    const onExhausted = vi.fn();
    const wake = new WakeController({ sendWake, onExhausted, schedule: timer.schedule });

    wake.start();
    for (let i = 0; i < 5; i++) timer.fireNext(); // the five send timers
    expect(sendWake).toHaveBeenCalledTimes(5);
    expect(onExhausted).not.toHaveBeenCalled(); // window still open after the last send

    wake.ack(); // the bridge Port produced by the final wake arrived
    timer.fireAll();
    expect(onExhausted).not.toHaveBeenCalled();
    expect(wake.isActive).toBe(false);
  });

  it('ack (content Port arrival) stops retrying without exhaustion', () => {
    const timer = manualScheduler();
    const sendWake = vi.fn(() => Promise.resolve());
    const onExhausted = vi.fn();
    const wake = new WakeController({ sendWake, onExhausted, schedule: timer.schedule });

    wake.start();
    wake.ack();
    timer.fireAll();

    expect(onExhausted).not.toHaveBeenCalled();
    expect(wake.isActive).toBe(false);
  });

  it('stop (panel gone) never reports exhaustion — wake is panel-driven', () => {
    const timer = manualScheduler();
    const onExhausted = vi.fn();
    const wake = new WakeController({ sendWake: () => Promise.resolve(), onExhausted, schedule: timer.schedule });

    wake.start();
    wake.stop();
    timer.fireAll();

    expect(onExhausted).not.toHaveBeenCalled();
  });

  it('start() while active is a no-op (one sequence at a time)', () => {
    const timer = manualScheduler();
    const sendWake = vi.fn(() => Promise.resolve());
    const wake = new WakeController({ sendWake, onExhausted: () => {}, schedule: timer.schedule });

    wake.start();
    wake.start();
    timer.fireAll();

    expect(sendWake).toHaveBeenCalledTimes(5); // not 10
  });
});

describe('panel exhaustion latch (spec §6 — survives background/Port restarts)', () => {
  it('latches on wake-exhausted and blocks further frames', () => {
    const latch = new PanelHandshakePolicy();
    expect(latch.canSendFrames).toBe(true);
    latch.onWakeExhausted();
    expect(latch.canSendFrames).toBe(false);
  });

  it('SURVIVES a background/Port restart: reconnects re-arm nothing', () => {
    const latch = new PanelHandshakePolicy();
    latch.onWakeExhausted();
    latch.onReconnected(); // panel Port reconnect after a background restart
    latch.onReconnected(); // …and again
    expect(latch.canSendFrames).toBe(false); // still latched — no wake re-arm
  });

  it('clears only on navigation or explicit retry', () => {
    const latch = new PanelHandshakePolicy();
    latch.onWakeExhausted();
    latch.onNavigated();
    expect(latch.canSendFrames).toBe(true);

    latch.onWakeExhausted();
    latch.onRetry();
    expect(latch.canSendFrames).toBe(true);
  });
});
