/** M5 §5 — every auto-refresh bound and stop condition, on fake timers. */

import { describe, expect, it, vi } from 'vitest';
import {
  AutoRefreshScheduler,
  DEFAULT_INTERVAL_MS,
  MAX_CONCURRENT,
  MIN_INTERVAL_MS,
} from '../src/entrypoints/panel/auto-refresh';

function harness(tick: (componentId: string) => boolean = () => true) {
  const timers = new Map<number, { callback: () => void; delay: number }>();
  let next = 1;
  const changes: string[][] = [];
  const scheduler = new AutoRefreshScheduler({
    setTimer: (callback, delay) => {
      const id = next++;
      timers.set(id, { callback, delay });
      return id;
    },
    clearTimer: (id) => void timers.delete(id),
    onChange: (active) => void changes.push([...active]),
    tick,
  });
  return {
    scheduler,
    timers,
    changes,
    /** Fire every currently-armed timer once, as one interval elapsing. */
    advance: () => {
      for (const [id, timer] of [...timers.entries()]) {
        timers.delete(id);
        timer.callback();
      }
    },
  };
}

describe('auto-refresh bounds', () => {
  it('defaults to 2s and refuses anything below the 1s floor', () => {
    const h = harness();
    expect(h.scheduler.interval).toBe(DEFAULT_INTERVAL_MS);
    h.scheduler.setInterval(200);
    expect(h.scheduler.interval).toBe(MIN_INTERVAL_MS);
    h.scheduler.setInterval(5000);
    expect(h.scheduler.interval).toBe(5000);
  });

  it('caps concurrency at three and REFUSES the fourth rather than evicting', () => {
    const h = harness();
    expect(h.scheduler.start('a')).toBe('started');
    expect(h.scheduler.start('b')).toBe('started');
    expect(h.scheduler.start('c')).toBe('started');
    expect(h.scheduler.count).toBe(MAX_CONCURRENT);

    expect(h.scheduler.start('d')).toBe('at-cap');
    expect(h.scheduler.isActive('d')).toBe(false);
    expect(h.scheduler.count).toBe(MAX_CONCURRENT);
    // The three that were running are untouched.
    expect(h.scheduler.active.sort()).toEqual(['a', 'b', 'c']);
  });

  it('frees a slot when one is turned off', () => {
    const h = harness();
    h.scheduler.start('a');
    h.scheduler.start('b');
    h.scheduler.start('c');
    h.scheduler.stop('b');
    expect(h.scheduler.start('d')).toBe('started');
  });

  it('reports an already-running component instead of double-scheduling', () => {
    const h = harness();
    h.scheduler.start('a');
    expect(h.scheduler.start('a')).toBe('already-running');
    expect(h.timers.size).toBe(1);
  });
});

describe('auto-refresh ticking', () => {
  it('refreshes on the interval and keeps re-scheduling', () => {
    const tick = vi.fn(() => true);
    const h = harness(tick);
    h.scheduler.start('a');
    expect(tick).not.toHaveBeenCalled(); // the first tick is one interval away

    h.advance();
    expect(tick).toHaveBeenCalledWith('a');
    h.advance();
    expect(tick).toHaveBeenCalledTimes(2);
    expect(h.scheduler.isActive('a')).toBe(true);
  });

  it('arms every timer at the configured interval', () => {
    const h = harness();
    h.scheduler.setInterval(1500);
    h.scheduler.start('a');
    expect([...h.timers.values()][0]?.delay).toBe(1500);
  });

  it('STOPS the component when a tick is refused — a refusal is not a retry', () => {
    const tick = vi.fn(() => false);
    const h = harness(tick);
    h.scheduler.start('a');
    h.advance();
    expect(h.scheduler.isActive('a')).toBe(false);
    h.advance();
    expect(tick).toHaveBeenCalledTimes(1);
  });

  it('stops only the refused component, not its neighbours', () => {
    const h = harness((componentId) => componentId !== 'b');
    h.scheduler.start('a');
    h.scheduler.start('b');
    h.advance();
    expect(h.scheduler.active).toEqual(['a']);
  });

  it('does not fire for a component stopped between scheduling and firing', () => {
    const tick = vi.fn(() => true);
    const h = harness(tick);
    h.scheduler.start('a');
    const armed = [...h.timers.values()][0]!;
    h.scheduler.stop('a');
    armed.callback();
    expect(tick).not.toHaveBeenCalled();
  });
});

describe('auto-refresh stop conditions', () => {
  it('stopAll clears every schedule and its timers', () => {
    const h = harness();
    h.scheduler.start('a');
    h.scheduler.start('b');
    h.scheduler.stopAll();
    expect(h.scheduler.count).toBe(0);
    expect(h.timers.size).toBe(0);
  });

  it('stopAll on an empty scheduler emits no spurious change', () => {
    const h = harness();
    h.scheduler.stopAll();
    expect(h.changes).toHaveLength(0);
  });

  it('prunes components that have left the registry', () => {
    const h = harness();
    h.scheduler.start('a');
    h.scheduler.start('b');
    h.scheduler.pruneAgainst(['a']);
    expect(h.scheduler.active).toEqual(['a']);
  });

  it('notifies the UI on every membership change', () => {
    const h = harness();
    h.scheduler.start('a');
    h.scheduler.start('b');
    h.scheduler.stop('a');
    expect(h.changes).toEqual([['a'], ['a', 'b'], ['b']]);
  });

  it('holds no persistence: a fresh scheduler starts empty', () => {
    const first = harness();
    first.scheduler.start('a');
    expect(harness().scheduler.count).toBe(0);
  });
});
