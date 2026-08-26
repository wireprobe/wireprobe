// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ComponentRegistry } from '../src/adapters/livewire/registry';
import type { AlpineScopeForest, NormalizedEvent } from '../src/protocol';
import {
  AlpineInteractionObserver,
  deriveObservedNames,
} from '../src/shared/alpine';

const forest = (value: string): AlpineScopeForest => ({
  count: 1,
  degraded: 'none',
  scopes: [{
    componentId: 'c1', index: 0, key: 's1', parentScope: null, label: 'div#scope', size: 10,
    data: { value, $wire: { __wireprobe_alpine: 'wire', componentId: 'c1' } },
  }],
});

let active: AlpineInteractionObserver | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = `
    <button id="outside" x-on:outside></button>
    <div wire:id="c1">
      <div id="scope" x-data x-on:saved.window @opened wire:click x-model="value">
        <button id="inside"></button>
      </div>
      <div wire:id="child"><button x-on:child-event></button></div>
    </div>
  `;
});

afterEach(() => {
  active?.dispose();
  active = null;
  vi.useRealTimers();
});

function harness(options: ConstructorParameters<typeof AlpineInteractionObserver>[2] = {}) {
  const registry = new ComponentRegistry();
  let value = 'before';
  registry.setAlpineCapture(() => forest(value));
  registry.observe({
    id: 'c1',
    el: document.querySelector('[wire\\:id="c1"]'),
    $wire: {},
    ephemeral: {},
  });
  const events: NormalizedEvent[] = [];
  active = new AlpineInteractionObserver(registry, (event) => events.push(event), options);
  active.install();
  return { registry, events, observer: active, setValue: (next: string) => { value = next; } };
}

describe('DOM-declared observation and Alpine refresh', () => {
  it('derives bounded timeline/refresh sets only from owned component subtrees', () => {
    const root = document.querySelector('[wire\\:id="c1"]')!;
    expect(deriveObservedNames([root])).toEqual({
      timeline: ['saved', 'opened', 'click'],
      refresh: ['saved', 'opened', 'click', 'input', 'change'],
    });
  });

  it('uses native events for debounced refresh but never emits them as dom:event', async () => {
    const h = harness();
    // Refreshes follow the selection now (ADR-0008); the timeline does not.
    h.observer.setWatched('c1');
    h.events.length = 0;
    h.setValue('after');
    document.querySelector('#inside')!.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(50);
    expect(h.events.filter((event) => event.type === 'dom:event')).toHaveLength(0);
    expect(h.events.filter((event) => event.type === 'alpine:scopes')).toEqual([
      expect.objectContaining({ componentId: 'c1', scopes: expect.objectContaining({
        scopes: [expect.objectContaining({ data: expect.objectContaining({ value: 'after' }) })],
      }) }),
    ]);
  });

  it('emits CustomEvents only, attributes the nearest root, and bounds detail', async () => {
    const dispatchBefore = EventTarget.prototype.dispatchEvent;
    const preventBefore = Event.prototype.preventDefault;
    const h = harness();
    const event = new CustomEvent('saved', {
      bubbles: true,
      cancelable: true,
      detail: { blob: 'x'.repeat(8 * 1024) },
    });
    expect(document.querySelector('#inside')!.dispatchEvent(event)).toBe(true);
    const row = h.events.find((item) => item.type === 'dom:event');
    expect(row).toMatchObject({ type: 'dom:event', componentId: 'c1', name: 'saved', target: 'button#inside' });
    if (row?.type !== 'dom:event') throw new Error('missing row');
    expect(row.detail).toMatchObject({ reason: 'size' });
    expect(event.defaultPrevented).toBe(false);
    expect(EventTarget.prototype.dispatchEvent).toBe(dispatchBefore);
    expect(Event.prototype.preventDefault).toBe(preventBefore);
    // The row landed with nothing selected: a timeline entry is history, and
    // history does not depend on what the reader had open (ADR-0008).
    await vi.advanceTimersByTimeAsync(50);
    expect(h.events.some((item) => item.type === 'alpine:scopes')).toBe(false);
  });

  it('drops excess CustomEvents with a count surfaced on the next window row', () => {
    let now = 0;
    const h = harness({ emissionMaxPerWindow: 1, emissionWindowMs: 10, monotonicNow: () => now });
    const target = document.querySelector('#inside')!;
    target.dispatchEvent(new CustomEvent('saved', { bubbles: true }));
    target.dispatchEvent(new CustomEvent('saved', { bubbles: true }));
    expect(h.events.filter((event) => event.type === 'dom:event')).toHaveLength(1);
    now = 11;
    target.dispatchEvent(new CustomEvent('saved', { bubbles: true }));
    const rows = h.events.filter((event) => event.type === 'dom:event');
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ dropped: 1 });
  });

  it('ignores events outside every registered root', async () => {
    const h = harness();
    document.querySelector('#outside')!.dispatchEvent(new CustomEvent('outside', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(100);
    expect(h.events).toEqual([]);
  });
});
