/** M5 §3 — the closed lifecycle name set, registered passively and never
 * grown at runtime. */

import { describe, expect, it, vi } from 'vitest';
import { installLifecycleListeners } from '../src/shared/lifecycle';
import { isNormalizedEvent, LIFECYCLE_EVENT_NAMES, type LifecycleEvent } from '../src/protocol';

function target() {
  const listeners = new Map<string, () => void>();
  const options: Record<string, unknown> = {};
  return {
    listeners,
    options,
    addEventListener: (type: string, listener: () => void, opts?: { passive?: boolean }) => {
      listeners.set(type, listener);
      options[type] = opts;
    },
  };
}

describe('lifecycle listeners', () => {
  it('registers exactly the closed set, minus the event we are already inside', () => {
    const t = target();
    installLifecycleListeners(t, () => {});
    expect([...t.listeners.keys()].sort()).toEqual(
      LIFECYCLE_EVENT_NAMES.filter((name) => name !== 'livewire:init').slice().sort(),
    );
    expect(t.listeners.size).toBe(11);
  });

  it('registers every listener passively', () => {
    const t = target();
    installLifecycleListeners(t, () => {});
    for (const opts of Object.values(t.options)) {
      expect((opts as { passive?: boolean }).passive).toBe(true);
    }
  });

  it('emits livewire:init directly, because installation happens inside it', () => {
    const emit = vi.fn();
    installLifecycleListeners(target(), emit, { epochNow: () => 1_000 });
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0]![0]).toEqual({
      type: 'lifecycle:event',
      ts: 1_000,
      name: 'livewire:init',
    });
  });

  it('emits a validating normalized event for every registered name', () => {
    const t = target();
    const events: LifecycleEvent[] = [];
    installLifecycleListeners(t, (event) => void events.push(event), { epochNow: () => 7 });
    for (const listener of t.listeners.values()) listener();

    expect(events).toHaveLength(LIFECYCLE_EVENT_NAMES.length);
    expect(events.every(isNormalizedEvent)).toBe(true);
    expect(events.map((event) => event.name).sort()).toEqual(
      [...LIFECYCLE_EVENT_NAMES].sort(),
    );
  });

  it('can register the full set when nothing is already in flight', () => {
    const t = target();
    installLifecycleListeners(t, () => {}, { emitImmediately: null });
    expect(t.listeners.size).toBe(LIFECYCLE_EVENT_NAMES.length);
  });

  it('keeps registering after one name throws', () => {
    const t = target();
    let first = true;
    const hostile = {
      addEventListener: (type: string, listener: () => void, opts?: { passive?: boolean }) => {
        if (first) {
          first = false;
          throw new Error('nope');
        }
        t.addEventListener(type, listener, opts);
      },
    };
    installLifecycleListeners(hostile, () => {});
    expect(t.listeners.size).toBe(10);
  });

  it('emits nothing on its own beyond the listeners it registered', () => {
    const emit = vi.fn();
    const t = target();
    installLifecycleListeners(t, emit, { emitImmediately: null });
    expect(emit).not.toHaveBeenCalled();
  });
});
