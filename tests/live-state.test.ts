// @vitest-environment happy-dom

/**
 * M5.1 §1 — watched-component live state re-read.
 *
 * The fixture is the case that had NO observation at all before this
 * milestone: a Livewire form with `wire:model` inputs and no Alpine on it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ComponentRegistry } from '../src/adapters/livewire/registry';
import type { AlpineScopeForest, NormalizedEvent } from '../src/protocol';
import { AlpineInteractionObserver, deriveObservedNames } from '../src/shared/alpine';

let active: AlpineInteractionObserver | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = `
    <div wire:id="form">
      <input id="name" wire:model.live="name">
      <input id="email" wire:model="email">
      <button id="send" wire:click="submit"></button>
    </div>
    <div wire:id="other"><input id="other-email" wire:model="email"></div>
  `;
});

afterEach(() => {
  active?.dispose();
  active = null;
  vi.useRealTimers();
});

const forest = (value: string): AlpineScopeForest => ({
  count: 1,
  degraded: 'none',
  scopes: [{
    componentId: 'form', index: 0, key: 's1', parentScope: null, label: 'div#form', size: 10,
    data: { value },
  }],
});

function harness(options: { alpine?: boolean } = {}) {
  const registry = new ComponentRegistry();
  const values: Record<string, Record<string, unknown>> = {
    form: { name: 'ada', email: '' },
    other: { email: '' },
  };
  if (options.alpine === true) registry.setAlpineCapture(() => forest('scope'));
  for (const id of ['form', 'other']) {
    registry.observe({
      id,
      el: document.querySelector(`[wire\\:id="${id}"]`),
      $wire: { $get: (name: string) => values[id]![name] },
      ephemeral: values[id],
    });
  }
  const events: NormalizedEvent[] = [];
  active = new AlpineInteractionObserver(registry, (event) => events.push(event));
  active.install();
  return {
    registry,
    events,
    observer: active,
    /** Move page state with no DOM event at all — the shape the whole
     * milestone is about. */
    write: (componentId: string, property: string, value: unknown) => {
      values[componentId]![property] = value;
    },
    /** Select a component and start counting from clean. Selection now READS
     * the component (ADR-0007 field gap), so a test measuring what a later
     * interaction produces has to discount the read that selecting caused. */
    watch: (componentId: string | null) => {
      active!.setWatched(componentId);
      events.length = 0;
    },
    type: (selector: string, value: string, componentId = 'form', property = 'email') => {
      values[componentId]![property] = value;
      document.querySelector(selector)!.dispatchEvent(new Event('input', { bubbles: true }));
    },
    states: () => events.filter((event) => event.type === 'component:state'),
  };
}

describe('wire:model as an observed trigger', () => {
  it('contributes input/change to the refresh names and to no timeline name', () => {
    const root = document.querySelector('[wire\\:id="form"]')!;
    expect(deriveObservedNames([root])).toEqual({
      // `click` comes from wire:click; typing is deliberately not a timeline
      // fact, so neither `input`, `change` nor `model` appears here.
      timeline: ['click'],
      refresh: ['input', 'change', 'click'],
    });
  });

  it('reads every modifier form the same way', () => {
    document.body.innerHTML = `
      <div wire:id="f">
        <input wire:model.live.debounce.500ms="a">
        <input wire:model.blur="b">
      </div>
    `;
    const names = deriveObservedNames([document.querySelector('[wire\\:id="f"]')!]);
    expect(names.timeline).toEqual([]);
    expect(names.refresh).toEqual(['input', 'change']);
  });
});

describe('re-reading the watched component', () => {
  /**
   * The field gap (2026-08-27): a value that moved before the watch settled
   * never reached the pane, because selection established the subscription
   * without establishing a baseline — the reactive watch's first run
   * subscribes and deliberately reports nothing.
   */
  it('reads the component on selection, so a write that predates the watch still lands', () => {
    const h = harness();
    // Page JS moved it while the panel was looking at something else.
    h.write('form', 'email', 'written-before-the-watch');
    h.observer.setWatched('form');

    expect(h.states()).toHaveLength(1);
    const event = h.states()[0]!;
    if (event.type !== 'component:state') throw new Error('wrong event');
    expect(event.component.state).toMatchObject({ email: 'written-before-the-watch' });
  });

  it('reads on re-assertion too, so a re-sync leaves the pane current', () => {
    const h = harness();
    h.watch('form');
    h.write('form', 'email', 'moved-while-disconnected');
    // WatchDriver.reassert sends the same id again after a sync:full.
    h.observer.setWatched('form');
    expect(h.states()).toHaveLength(1);
  });

  it('reads nothing when the selection is cleared', () => {
    const h = harness();
    h.watch('form');
    h.observer.setWatched(null);
    expect(h.states()).toHaveLength(0);
  });

  it('emits component:state for the watched component after the debounce', async () => {
    const h = harness();
    h.watch('form');
    h.type('#email', 'deferred@example.com');
    expect(h.states()).toHaveLength(0); // nothing before the debounce elapses
    await vi.advanceTimersByTimeAsync(50);

    expect(h.states()).toHaveLength(1);
    const event = h.states()[0]!;
    if (event.type !== 'component:state') throw new Error('wrong event');
    expect(event.component.id).toBe('form');
    expect(event.component.state).toEqual({ name: 'ada', email: 'deferred@example.com' });
    // The component has no Alpine, so the Alpine path stays silent.
    expect(h.events.filter((item) => item.type === 'alpine:scopes')).toHaveLength(0);
  });

  it('coalesces a keystroke burst into one re-read', async () => {
    const h = harness();
    h.watch('form');
    for (const value of ['d', 'de', 'def', 'defe']) {
      h.type('#email', value);
      await vi.advanceTimersByTimeAsync(10);
    }
    expect(h.states()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(50);
    expect(h.states()).toHaveLength(1);
    const event = h.states()[0]!;
    if (event.type !== 'component:state') throw new Error('wrong event');
    expect(event.component.state).toMatchObject({ email: 'defe' });
  });

  it('re-reads only the watched component', async () => {
    const h = harness();
    h.watch('form');
    h.type('#other-email', 'x', 'other');
    await vi.advanceTimersByTimeAsync(50);
    expect(h.states()).toHaveLength(0);
  });

  it('replaces the previous watch rather than accumulating watches', async () => {
    const h = harness();
    h.watch('form');
    h.watch('other');
    h.type('#email', 'ignored');
    h.type('#other-email', 'kept', 'other');
    await vi.advanceTimersByTimeAsync(50);

    expect(h.states()).toHaveLength(1);
    const event = h.states()[0]!;
    if (event.type !== 'component:state') throw new Error('wrong event');
    expect(event.component.id).toBe('other');
  });

  it('drops a re-read still pending for a watch that has been replaced', async () => {
    const h = harness();
    h.watch('form');
    h.type('#email', 'typed');
    await vi.advanceTimersByTimeAsync(10);
    h.watch(null);
    await vi.advanceTimersByTimeAsync(100);
    expect(h.states()).toHaveLength(0);
  });

  it('emits nothing once the watched component is gone', async () => {
    const h = harness();
    h.watch('form');
    h.type('#email', 'typed');
    h.registry.remove('form');
    await vi.advanceTimersByTimeAsync(50);
    expect(h.states()).toHaveLength(0);
  });

  it('stops re-reading when disposed', async () => {
    const h = harness();
    h.watch('form');
    h.type('#email', 'typed');
    h.observer.dispose();
    await vi.advanceTimersByTimeAsync(100);
    expect(h.states()).toHaveLength(0);
  });
});

describe('both refresh paths follow the selection (ADR-0008)', () => {
  it('refreshes nothing for an unwatched Alpine component', async () => {
    const h = harness({ alpine: true });
    h.type('#email', 'typed');
    await vi.advanceTimersByTimeAsync(50);
    // The scopes belong to a component nobody has open: capturing them would
    // run its getters and emit an event the panel would never render.
    expect(h.events.filter((event) => event.type === 'alpine:scopes')).toHaveLength(0);
    expect(h.states()).toHaveLength(0);
  });

  it('captures on selection, so the pane is right the moment it opens', () => {
    const h = harness({ alpine: true });
    h.observer.setWatched('form');
    // ONE event carries both halves: the snapshot a state re-read returns
    // includes the freshly captured Alpine forest, so selecting a component
    // does not evaluate its `x-data` getters twice.
    expect(h.events.map((event) => event.type)).toEqual(['component:state']);
    const event = h.states()[0]!;
    if (event.type !== 'component:state') throw new Error('wrong event');
    expect(event.component.alpine?.count).toBe(1);
  });

  it('runs both paths for a watched Alpine component', async () => {
    const h = harness({ alpine: true });
    h.watch('form');
    h.events.length = 0;
    h.type('#email', 'typed');
    await vi.advanceTimersByTimeAsync(50);
    expect(h.events.filter((event) => event.type === 'alpine:scopes')).toHaveLength(1);
    expect(h.states()).toHaveLength(1);
  });

  it('stops refreshing a component once the selection moves away', async () => {
    const h = harness({ alpine: true });
    h.watch('form');
    h.watch('other');
    h.events.length = 0;
    h.type('#email', 'typed');
    await vi.advanceTimersByTimeAsync(50);
    expect(h.events.filter((event) => event.type === 'alpine:scopes')).toHaveLength(0);
    expect(h.states()).toHaveLength(0);
  });
});
