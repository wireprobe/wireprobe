/** M5 §2 — the panel side of the overlay: re-assertion, and the guarantee
 * that nothing is ever left drawn on the user's page. */

import { describe, expect, it, vi } from 'vitest';
import { HighlightDriver, REASSERT_INTERVAL_MS } from '../src/entrypoints/panel/highlight';

function harness() {
  const sent: { target: string; scroll?: boolean; scope?: string }[] = [];
  const timers = new Map<number, () => void>();
  let next = 1;
  const driver = new HighlightDriver(
    {
      highlight: (target, scroll, scope) => {
        sent.push({
          target,
          ...(scroll !== undefined ? { scroll } : {}),
          ...(scope !== undefined ? { scope } : {}),
        });
        return true;
      },
    },
    {
      setTimer: (callback) => {
        const id = next++;
        timers.set(id, callback);
        return id;
      },
      clearTimer: (id) => void timers.delete(id),
    },
  );
  return {
    driver,
    sent,
    timers,
    beat: () => {
      for (const [id, callback] of [...timers.entries()]) {
        timers.delete(id);
        callback();
      }
    },
  };
}

describe('highlight driver', () => {
  it('asserts a target once and then re-asserts on a heartbeat', () => {
    const h = harness();
    h.driver.set('lNqXz7');
    expect(h.sent).toEqual([{ target: 'lNqXz7' }]);

    h.beat();
    h.beat();
    expect(h.sent).toHaveLength(3);
    expect(h.sent.every((entry) => entry.target === 'lNqXz7')).toBe(true);
  });

  it('beats at half the agent TTL, so an expiry can never win the race', () => {
    const h = harness();
    h.driver.set('lNqXz7');
    expect(REASSERT_INTERVAL_MS * 2).toBeLessThanOrEqual(2000);
  });

  it('does not re-send an unchanged target on its own', () => {
    const h = harness();
    h.driver.set('lNqXz7');
    h.driver.set('lNqXz7');
    expect(h.sent).toHaveLength(1);
  });

  it('clears with the none sentinel and stops beating', () => {
    const h = harness();
    h.driver.set('lNqXz7');
    h.driver.set(null);
    expect(h.sent.at(-1)).toEqual({ target: 'none' });
    h.beat();
    expect(h.sent).toHaveLength(2);
  });

  it('does not beat for highlight-all — the agent persists that one itself', () => {
    const h = harness();
    h.driver.set('all');
    expect(h.timers.size).toBe(0);
    h.beat();
    expect(h.sent).toHaveLength(1);
  });

  it('switches targets cleanly, without stacking heartbeats', () => {
    const h = harness();
    h.driver.set('a');
    h.driver.set('b');
    expect(h.timers.size).toBe(1);
    h.beat();
    expect(h.sent.at(-1)).toEqual({ target: 'b' });
  });

  it('locate scrolls once and then keeps the outline alive', () => {
    const h = harness();
    h.driver.locate('lNqXz7');
    expect(h.sent[0]).toEqual({ target: 'lNqXz7', scroll: true });
    h.beat();
    expect(h.sent[1]).toEqual({ target: 'lNqXz7' });
  });

  it('stop() leaves nothing drawn, and is a no-op when nothing was drawn', () => {
    const h = harness();
    h.driver.stop();
    expect(h.sent).toHaveLength(0);

    h.driver.set('lNqXz7');
    h.driver.stop();
    expect(h.sent.at(-1)).toEqual({ target: 'none' });
    expect(h.driver.asserted).toBeNull();
    expect(h.timers.size).toBe(0);
  });

  it('stops beating once the target is cleared mid-heartbeat', () => {
    const h = harness();
    h.driver.set('lNqXz7');
    const beat = [...h.timers.values()][0]!;
    h.driver.set(null);
    beat();
    // Only the initial assert and the clear.
    expect(h.sent).toEqual([{ target: 'lNqXz7' }, { target: 'none' }]);
  });
});

describe('scope-narrowed highlight (M5.2 §3)', () => {
  it('keeps the scope on every heartbeat — the defect was the beat widening it', () => {
    const h = harness();
    h.driver.locate('c1', 's7');
    expect(h.sent).toEqual([{ target: 'c1', scroll: true, scope: 's7' }]);

    // The field report in one assertion: within a second the outline used to
    // become the whole component, because the beat re-sent the bare target.
    h.beat();
    h.beat();
    expect(h.sent.slice(1)).toEqual([
      { target: 'c1', scope: 's7' },
      { target: 'c1', scope: 's7' },
    ]);
    expect(h.driver.assertedScope).toBe('s7');
  });

  it('an ambient component assertion widens the outline back out', () => {
    const h = harness();
    h.driver.locate('c1', 's7');
    h.sent.length = 0;

    // Same component id — the early return must NOT swallow this, or the
    // scope would silently outlive the assertion that replaced it.
    h.driver.set('c1');
    expect(h.sent).toEqual([{ target: 'c1' }]);
    expect(h.driver.assertedScope).toBeUndefined();
    h.beat();
    expect(h.sent[1]).toEqual({ target: 'c1' });
  });

  it('clears the scope with everything else when the panel goes away', () => {
    const h = harness();
    h.driver.locate('c1', 's7');
    h.driver.stop();
    expect(h.sent.at(-1)).toEqual({ target: 'none' });
    expect(h.driver.asserted).toBeNull();
    expect(h.driver.assertedScope).toBeUndefined();
    h.beat();
    expect(h.sent.at(-1)).toEqual({ target: 'none' }); // no beat after stop
  });

  it('a component locate carries no scope', () => {
    const h = harness();
    h.driver.locate('c1');
    expect(h.sent).toEqual([{ target: 'c1', scroll: true }]);
    h.beat();
    expect(h.sent[1]).toEqual({ target: 'c1' });
  });
});
