/** M5.1 §1 — the panel side of the watch: exactly when it speaks. */

import { describe, expect, it } from 'vitest';
import { WatchDriver } from '../src/entrypoints/panel/watch';

function harness(accepted = true) {
  const sent: (string | null)[] = [];
  return {
    sent,
    driver: new WatchDriver({
      watch: (componentId) => {
        sent.push(componentId);
        return accepted;
      },
    }),
  };
}

describe('watch driver', () => {
  it('asserts on selection and clears on deselection', () => {
    const h = harness();
    h.driver.select('form');
    h.driver.select(null);
    expect(h.sent).toEqual(['form', null]);
    expect(h.driver.target).toBeNull();
  });

  it('replaces rather than accumulating when the selection moves', () => {
    const h = harness();
    h.driver.select('form');
    h.driver.select('other');
    expect(h.sent).toEqual(['form', 'other']);
    expect(h.driver.target).toBe('other');
  });

  it('says nothing when the selection did not actually change', () => {
    const h = harness();
    h.driver.select('form');
    h.driver.select('form');
    expect(h.sent).toEqual(['form']);
  });

  it('re-asserts unconditionally after a re-sync, because the session may be new', () => {
    const h = harness();
    h.driver.select('form');
    h.driver.reassert('form');
    expect(h.sent).toEqual(['form', 'form']);
  });

  it('does not assert nothing over nothing on a re-sync with no selection', () => {
    const h = harness();
    h.driver.reassert(null);
    expect(h.sent).toEqual([]);
  });

  it('clears when the pane goes off screen, and only once', () => {
    const h = harness();
    h.driver.select('form');
    h.driver.clear();
    h.driver.clear();
    expect(h.sent).toEqual(['form', null]);
  });

  it('restores the watch when the pane comes back', () => {
    const h = harness();
    h.driver.select('form');
    h.driver.clear();
    h.driver.reassert('form');
    expect(h.sent).toEqual(['form', null, 'form']);
    expect(h.driver.target).toBe('form');
  });

  it('does not treat a refused send as asserted, so the retry still goes out', () => {
    const refused = harness(false);
    refused.driver.select('form');
    expect(refused.driver.target).toBeNull();
    refused.driver.select('form');
    // Both attempts left the panel — a dedupe on a frame the agent never got
    // would leave the pane silently stale.
    expect(refused.sent).toEqual(['form', 'form']);
  });
});
