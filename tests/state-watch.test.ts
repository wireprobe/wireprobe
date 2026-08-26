// @vitest-environment happy-dom

/**
 * ADR-0007 — the reactive watch on the selected component's Livewire state.
 *
 * The contract under test is the one Alpine's own `watch` fails: the effect
 * body subscribes to everything the pane can show, and **nothing escapes it**.
 * `flushJobs` has no try/catch, so a throw from inside an effect wedges the
 * page's reactivity permanently — measured on Livewire 3.8.2, 4.3.3 and
 * standalone Alpine 3.16.3, where `$wire.$watch` does exactly that to a cyclic
 * value. Every "does not throw" assertion here is that failure, held down.
 */

import { describe, expect, it, vi } from 'vitest';
import { LiveStateWatcher, type StateReader } from '../src/shared/alpine/state-watch';

/** Models Alpine's engine: runs the body at once, hands back a re-runner. */
function fakeAlpine() {
  const bodies: (() => void)[] = [];
  return {
    bodies,
    runtime: {
      effect: (body: () => void) => {
        bodies.push(body);
        body();
        return body;
      },
    },
  };
}

const reader = (values: Record<string, unknown>): StateReader => ({
  names: Object.keys(values),
  read: (name) => values[name],
});

/** Records what the subscription walk touched — the dependency it would
 * register against a real reactive proxy. */
function recorded(target: Record<string, unknown>) {
  const gets: string[] = [];
  const ownKeys: number[] = [];
  const proxy = new Proxy(target, {
    get: (object, key) => {
      if (typeof key === 'string') gets.push(key);
      return Reflect.get(object, key);
    },
    ownKeys: (object) => {
      ownKeys.push(1);
      return Reflect.ownKeys(object);
    },
  });
  return { proxy, gets, ownKeys };
}

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

describe('LiveStateWatcher (ADR-0007)', () => {
  it('subscribes to every property, at depth, and enumerates for key additions', () => {
    const nested = recorded({ client_uuid: null, lines: [{ qty: 1 }] });
    const alpine = fakeAlpine();
    const changes: string[] = [];
    const watcher = new LiveStateWatcher(
      () => alpine.runtime,
      () => reader({ form: nested.proxy, total: 4 }),
      (id) => changes.push(id),
    );

    watcher.watch('c1');

    expect(alpine.bodies).toHaveLength(1);
    expect(nested.gets).toContain('client_uuid');
    expect(nested.gets).toContain('lines');
    // Enumeration is what registers the key-set dependency: without it an
    // ADDED property would never trigger the effect.
    expect(nested.ownKeys.length).toBeGreaterThan(0);
    // The first run only subscribes.
    expect(changes).toEqual([]);
  });

  it('reports a change on every run after the first, off the flush', async () => {
    const alpine = fakeAlpine();
    const changes: string[] = [];
    const watcher = new LiveStateWatcher(
      () => alpine.runtime,
      () => reader({ email: '' }),
      (id) => changes.push(id),
    );
    watcher.watch('c1');
    expect(changes).toEqual([]);

    alpine.bodies[0]!();
    // Nothing is reported synchronously: the callback re-reads and emits, and
    // none of that belongs inside Alpine's scheduler.
    expect(changes).toEqual([]);
    await flush();
    expect(changes).toEqual(['c1']);
  });

  it('stops reporting once the watch moves away, and reads nothing when dormant', async () => {
    const alpine = fakeAlpine();
    const changes: string[] = [];
    const values = recorded({ email: 'a' });
    const watcher = new LiveStateWatcher(
      () => alpine.runtime,
      () => reader({ form: values.proxy }),
      (id) => changes.push(id),
    );
    watcher.watch('c1');
    alpine.bodies[0]!();
    await flush();
    expect(changes).toEqual(['c1']);

    watcher.watch(null);
    const readsBefore = values.gets.length;
    alpine.bodies[0]!();
    await flush();
    expect(changes).toEqual(['c1']);
    // A dormant run reads nothing — which is precisely why it is never
    // scheduled again, and why this works as an unwatch on Livewire 3.
    expect(values.gets.length).toBe(readsBefore);
  });

  it('reuses one effect per component instead of leaking one per selection', async () => {
    const alpine = fakeAlpine();
    const changes: string[] = [];
    const watcher = new LiveStateWatcher(
      () => alpine.runtime,
      () => reader({ email: '' }),
      (id) => changes.push(id),
    );
    watcher.watch('c1');
    watcher.watch('c2');
    watcher.watch('c1');
    watcher.watch('c2');
    expect(alpine.bodies).toHaveLength(2);

    // And the re-activated one is subscribed again, not merely flagged live.
    alpine.bodies[1]!();
    await flush();
    expect(changes).toEqual(['c2']);
  });

  it('never lets a cyclic value escape the effect body', async () => {
    const cyclic: Record<string, unknown> = { a: 1 };
    cyclic['self'] = cyclic;
    const alpine = fakeAlpine();
    const changes: string[] = [];
    const watcher = new LiveStateWatcher(
      () => alpine.runtime,
      () => reader({ widget: cyclic }),
      (id) => changes.push(id),
    );

    expect(() => watcher.watch('c1')).not.toThrow();
    expect(() => alpine.bodies[0]!()).not.toThrow();
    await flush();
    expect(changes).toEqual(['c1']);
  });

  it('charges a throwing getter its own key and keeps subscribing', () => {
    const hostile = recorded({ safe: 1 });
    Object.defineProperty(hostile.proxy, 'boom', {
      enumerable: true,
      get: () => {
        throw new Error('hostile getter');
      },
    });
    const alpine = fakeAlpine();
    const watcher = new LiveStateWatcher(
      () => alpine.runtime,
      () => reader({ a: hostile.proxy, b: { deep: 1 } }),
      () => {},
    );
    expect(() => watcher.watch('c1')).not.toThrow();
    // The walk continued past the throwing key to the next property.
    expect(hostile.gets).toContain('safe');
  });

  it('survives a reader that throws outright', () => {
    const alpine = fakeAlpine();
    const watcher = new LiveStateWatcher(
      () => alpine.runtime,
      () => {
        throw new Error('registry exploded');
      },
      () => {},
    );
    expect(() => watcher.watch('c1')).not.toThrow();
    expect(() => alpine.bodies[0]!()).not.toThrow();
  });

  it('stops descending at the depth limit, and subscribes to what it reached', () => {
    // Every level records its own reads, so "how deep did it go" is a fact
    // about the fixture rather than an inference.
    const levels = [0, 1, 2, 3, 4, 5].map(() => [] as string[]);
    const build = (depth: number): unknown =>
      depth === levels.length
        ? 'leaf'
        : new Proxy({ next: build(depth + 1), tag: depth } as Record<string, unknown>, {
            get(object, key) {
              if (typeof key === 'string') levels[depth]!.push(key);
              return Reflect.get(object, key);
            },
          });

    const alpine = fakeAlpine();
    const watcher = new LiveStateWatcher(
      () => alpine.runtime,
      () => reader({ chain: build(0) }),
      () => {},
      { maxDepth: 2 },
    );
    watcher.watch('c1');

    // depth 0 is the value of `chain`; the limit is inclusive, and one level
    // past it is never entered.
    expect(levels[0]).toContain('next');
    expect(levels[1]).toContain('next');
    expect(levels[2]).toContain('next');
    expect(levels[3]).toEqual([]);
  });

  it('stops descending when the node budget runs out, without losing the level it reached', () => {
    const inner = recorded({ deep: 1 });
    const outer = recorded({ a: inner.proxy, e: 2 });
    const alpine = fakeAlpine();
    const watcher = new LiveStateWatcher(
      () => alpine.runtime,
      () => reader({ root: outer.proxy }),
      () => {},
      { maxNodes: 1 },
    );
    watcher.watch('c1');

    // The budget bounds descent, not the current node: the level it reached
    // stays subscribed, and the walk simply does not go under it.
    expect(outer.gets).toEqual(['a', 'e']);
    expect(inner.gets).toEqual([]);
  });

  it('reports itself unavailable, and does nothing, when Alpine is absent', () => {
    const changes: string[] = [];
    const watcher = new LiveStateWatcher(
      () => undefined,
      () => reader({ email: '' }),
      (id) => changes.push(id),
    );
    expect(watcher.available).toBe(false);
    expect(() => watcher.watch('c1')).not.toThrow();
    expect(changes).toEqual([]);
  });

  it('drops a destroyed component and reports nothing for it afterwards', async () => {
    const alpine = fakeAlpine();
    const changes: string[] = [];
    const watcher = new LiveStateWatcher(
      () => alpine.runtime,
      () => reader({ email: '' }),
      (id) => changes.push(id),
    );
    watcher.watch('c1');
    watcher.forget('c1');
    alpine.bodies[0]!();
    await flush();
    expect(changes).toEqual([]);
    // A later watch on the same id registers afresh rather than reviving it.
    watcher.watch('c1');
    expect(alpine.bodies).toHaveLength(2);
  });

  it('survives an Alpine whose effect throws at registration', () => {
    const watcher = new LiveStateWatcher(
      () => ({
        effect: () => {
          throw new Error('alpine refused');
        },
      }),
      () => reader({ email: '' }),
      () => {},
    );
    expect(() => watcher.watch('c1')).not.toThrow();
    expect(watcher.available).toBe(true);
  });

  it('is inert after dispose', async () => {
    const alpine = fakeAlpine();
    const changes: string[] = [];
    const watcher = new LiveStateWatcher(
      () => alpine.runtime,
      () => reader({ email: '' }),
      (id) => changes.push(id),
    );
    watcher.watch('c1');
    watcher.dispose();
    alpine.bodies[0]!();
    await flush();
    expect(changes).toEqual([]);
  });
});

describe('the observer wires it to the same debounce', () => {
  it('does not double-emit when interaction and the write both fire', async () => {
    vi.useFakeTimers();
    try {
      const { ComponentRegistry } = await import('../src/adapters/livewire/registry');
      const { AlpineInteractionObserver } = await import('../src/shared/alpine/observer');
      document.body.innerHTML = `<div wire:id="form"><input id="e" wire:model="email"></div>`;
      const alpine = fakeAlpine();
      const registry = new ComponentRegistry();
      const wire = { email: '' };
      registry.observe({ id: 'form', name: 'contact-form', el: document.querySelector('[wire\\:id]'), $wire: wire });

      const events: string[] = [];
      const observer = new AlpineInteractionObserver(
        registry,
        (event) => events.push(event.type),
        { alpine: () => alpine.runtime },
      );
      observer.install();
      observer.setWatched('form');
      expect(observer.reactiveWatchAvailable).toBe(true);
      // Selecting reads the component (ADR-0007 field gap); what this test
      // measures is what the two TRIGGERS produce after that.
      events.length = 0;

      // The write, and an observed interaction, inside one debounce window.
      wire.email = 'written';
      alpine.bodies[0]!();
      document.getElementById('e')!.dispatchEvent(new Event('input', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(200);

      expect(events.filter((type) => type === 'component:state')).toHaveLength(1);
      observer.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
