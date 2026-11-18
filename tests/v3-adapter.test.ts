// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createV3Adapter } from '../src/adapters/livewire/v3';
import { ComponentRegistry } from '../src/adapters/livewire/registry';
import type { AdapterServices } from '../src/adapters/livewire/contract';
import type { NormalizedEvent } from '../src/protocol';
import { FakeV3Livewire, v3Response, type FakeV3Component } from './fixtures/v3-hooks';

const attr = (data: Record<string, unknown>, name: string): string =>
  JSON.stringify({ data, memo: { name } }).replace(/"/g, '&quot;');

interface Harness {
  lw: FakeV3Livewire;
  registry: ComponentRegistry;
  events: NormalizedEvent[];
  services: AdapterServices;
  clock: { epoch: number; mono: number };
  href: { value: string };
  install: () => void;
  component: (id: string, wire?: Record<string, unknown>) => FakeV3Component;
}

function harness(): Harness {
  const events: NormalizedEvent[] = [];
  const clock = { epoch: 1_000, mono: 0 };
  const href = { value: 'http://demo.test/' };
  const emit = (event: NormalizedEvent): void => {
    events.push(event);
  };
  const registry = new ComponentRegistry({
    onReparented: (ids) => {
      for (const id of ids) {
        const snap = registry.snapshotOf(id);
        if (snap) emit({ type: 'component:init', ts: clock.epoch, component: snap });
      }
    },
  });
  const lw = new FakeV3Livewire();
  let seq = 0;
  const services: AdapterServices = {
    emit,
    registry,
    livewire: lw,
    newCorrelationId: () => `corr-${(seq += 1)}`,
    epochNow: () => clock.epoch,
    monotonicNow: () => clock.mono,
    getHref: () => href.value,
  };
  const adapter = createV3Adapter();
  return {
    lw,
    registry,
    events,
    services,
    clock,
    href,
    install: () => adapter.install(services),
    component: (id, wire = {}) => ({
      id,
      el: document.querySelector(`[wire\\:id="${id}"]`),
      $wire: wire,
    }),
  };
}

const ofType = <T extends NormalizedEvent['type']>(
  events: NormalizedEvent[],
  type: T,
): Extract<NormalizedEvent, { type: T }>[] =>
  events.filter((e) => e.type === type) as Extract<NormalizedEvent, { type: T }>[];

beforeEach(() => {
  document.body.innerHTML = `
    <div wire:id="p1" wire:snapshot="${attr({ threshold: [5, { s: 'int' }] }, 'parent-panel')}">
      <div wire:id="c1" wire:snapshot="${attr({ label: 'x' }, 'child-badge')}"></div>
    </div>
    <div wire:id="r2" wire:snapshot="${attr({ count: [0, { s: 'int' }] }, 'counter')}"></div>
  `;
});

describe('v3 adapter installation (M2 §4)', () => {
  it('installs hooks exactly once, even when install is called again', () => {
    const h = harness();
    h.install();
    h.install();
    h.install();
    for (const name of ['component.init', 'commit', 'morph', 'morphed']) {
      expect(h.lw.hookCount(name)).toBe(1);
    }
  });

  /**
   * The path a LATE install depends on: an agent injected into a document
   * where Livewire booted long ago never sees `livewire:init`, so the sweep
   * over `all()` is the only thing that makes the tree whole.
   */
  it('enumerates the components already on the page at install time', () => {
    const h = harness();
    h.lw.components = [h.component('c1', { count: 0 }), h.component('c2', { label: 'x' })];
    h.install();
    expect(
      h.events
        .filter((event) => event.type === 'component:init')
        .map((event) => event.component.id),
    ).toEqual(['c1', 'c2']);
  });

  it('does nothing on a global without hook()', () => {
    const h = harness();
    h.services.livewire = {};
    expect(() => h.install()).not.toThrow();
    expect(h.events).toHaveLength(0);
  });

  it('enumerates Livewire.all() at install and emits init snapshots in document order', () => {
    const h = harness();
    h.lw.components = [
      h.component('p1', { threshold: 5 }),
      h.component('c1', { label: 'x' }),
      h.component('r2', { count: 0 }),
    ];
    h.install();
    const inits = ofType(h.events, 'component:init');
    expect(inits.map((e) => e.component.id)).toEqual(['p1', 'c1', 'r2']);
    expect(inits[1]!.component.parentId).toBe('p1');
    expect(inits[0]!.component.name).toBe('parent-panel');
  });
});

describe('component.init + cleanup (M2 §3, §4)', () => {
  it('registers via the hook and destroys via the supplied cleanup callback', () => {
    const h = harness();
    h.install();
    const c = h.component('r2', { count: 0 });
    const { cleanup } = h.lw.triggerComponentInit(c);
    expect(ofType(h.events, 'component:init')).toHaveLength(1);

    cleanup();
    const destroys = ofType(h.events, 'component:destroy');
    expect(destroys).toEqual([{ type: 'component:destroy', ts: 1000, componentId: 'r2' }]);
    expect(h.registry.has('r2')).toBe(false);
  });

  it('does not emit a duplicate node for a duplicate init', () => {
    const h = harness();
    h.install();
    const c = h.component('r2', { count: 0 });
    h.lw.triggerComponentInit(c);
    h.lw.triggerComponentInit(c);
    expect(ofType(h.events, 'component:init')).toHaveLength(1);
  });

  it('re-emits an init snapshot when a later registration reparents an earlier one', () => {
    const h = harness();
    h.install();
    h.lw.triggerComponentInit(h.component('c1', { label: 'x' }));
    h.lw.triggerComponentInit(h.component('p1', { threshold: 5 }));
    const inits = ofType(h.events, 'component:init');
    // c1 (rootless), then c1 upsert with parent, then p1 itself.
    expect(inits.map((e) => [e.component.id, e.component.parentId])).toEqual([
      ['c1', null],
      ['c1', 'p1'],
      ['p1', null],
    ]);
  });
});

describe('commit spans (M2 §4)', () => {
  it('emits a correlated start/success pair with duration and refreshed state', () => {
    const h = harness();
    h.install();
    const wire: Record<string, unknown> = { count: 0 };
    const c = h.component('r2', wire);
    h.lw.triggerComponentInit(c);

    h.clock.mono = 10;
    const handle = h.lw.triggerCommit(c);
    const start = ofType(h.events, 'commit:start')[0]!;
    expect(start).toMatchObject({ commitId: 'corr-1', componentId: 'r2', componentName: 'counter' });

    wire['count'] = 1; // the server applied the update
    h.clock.mono = 22.5;
    handle.succeed(v3Response({ count: [1, { s: 'int' }] }));

    const success = ofType(h.events, 'commit:success')[0]!;
    expect(success).toMatchObject({ commitId: 'corr-1', componentId: 'r2', durationMs: 12.5 });
    expect(success.component!.state).toEqual({ count: 1 });
  });

  it('refreshes type badges from the response tuples', () => {
    const h = harness();
    h.install();
    const c = h.component('r2', { count: 0, when: '2026-07-16' });
    h.lw.triggerComponentInit(c);
    const handle = h.lw.triggerCommit(c);
    handle.succeed(
      v3Response({ count: [1, { s: 'int' }], when: ['2026-07-16', { s: 'cbn' }] }),
    );
    expect(ofType(h.events, 'commit:success')[0]!.component!.badges).toEqual({ when: 'Carbon' });
  });

  it('emits one event:dispatched per effects.dispatches entry, correlated to the commit', () => {
    const h = harness();
    h.install();
    const c = h.component('r2', { count: 0 });
    h.lw.triggerComponentInit(c);
    const handle = h.lw.triggerCommit(c);
    handle.succeed(
      v3Response({ count: [1, { s: 'int' }] }, {
        dispatches: [
          { name: 'beacon-pinged', params: { times: 3 } },
          { name: 'second', params: [1, 'two'] },
          { bogus: true }, // malformed entry: skipped
          // v3's documented targeting fields (M5 §3).
          { name: 'targeted', params: {}, to: 'EventBeacon' },
          { name: 'self-only', params: {}, self: true },
        ],
      }),
    );
    const dispatched = ofType(h.events, 'event:dispatched');
    expect(dispatched).toHaveLength(4);
    expect(dispatched[0]).toMatchObject({
      commitId: 'corr-1',
      componentId: 'r2',
      name: 'beacon-pinged',
      params: { times: 3 },
    });
    // An untargeted entry makes NO target claim.
    expect(dispatched[0]).not.toHaveProperty('targetName');
    expect(dispatched[0]).not.toHaveProperty('self');
    expect(dispatched[1]!.params).toEqual([1, 'two']);
    // v3 `to` normalizes onto targetName; `self` rides through as-is.
    expect(dispatched[2]).toMatchObject({ name: 'targeted', targetName: 'EventBeacon' });
    expect(dispatched[3]).toMatchObject({ name: 'self-only', self: true });
  });

  it('emits a sanitized commit:error on failure — no payload, exactly one terminal event', () => {
    const h = harness();
    h.install();
    const c = h.component('r2', { count: 0 });
    h.lw.triggerComponentInit(c);

    h.clock.mono = 5;
    const handle = h.lw.triggerCommit(c);
    h.clock.mono = 9;
    handle.fail();
    handle.succeed(v3Response({})); // late success after failure: ignored

    const errors = ofType(h.events, 'commit:error');
    expect(errors).toEqual([
      {
        type: 'commit:error',
        ts: 1000,
        commitId: 'corr-1',
        componentId: 'r2',
        durationMs: 4,
        error: 'commit failed',
      },
    ]);
    expect(ofType(h.events, 'commit:success')).toHaveLength(0);
  });

  it('keeps overlapping commits independent', () => {
    const h = harness();
    h.install();
    const a = h.component('p1', { threshold: 5 });
    const b = h.component('r2', { count: 0 });
    h.lw.triggerComponentInit(a);
    h.lw.triggerComponentInit(b);

    h.clock.mono = 0;
    const first = h.lw.triggerCommit(a);
    h.clock.mono = 3;
    const second = h.lw.triggerCommit(b);
    h.clock.mono = 10;
    second.succeed(v3Response({ count: [1, { s: 'int' }] }));
    h.clock.mono = 40;
    first.succeed(v3Response({ threshold: [6, { s: 'int' }] }));

    const successes = ofType(h.events, 'commit:success');
    expect(successes.map((e) => [e.commitId, e.componentId, e.durationMs])).toEqual([
      ['corr-2', 'r2', 7],
      ['corr-1', 'p1', 40],
    ]);
  });

  it('omits the refreshed snapshot when the component vanished mid-commit', () => {
    const h = harness();
    h.install();
    const c = h.component('r2', { count: 0 });
    const { cleanup } = h.lw.triggerComponentInit(c);
    const handle = h.lw.triggerCommit(c);
    cleanup(); // destroyed while in flight
    handle.succeed(v3Response({ count: [1, { s: 'int' }] }));
    const success = ofType(h.events, 'commit:success')[0]!;
    expect(success.component).toBeUndefined();
  });

  it('degrades silently on a malformed response — success still emitted, badges kept', () => {
    const h = harness();
    h.install();
    const c = h.component('r2', { count: 3 });
    h.lw.triggerComponentInit(c);
    const before = h.registry.snapshotOf('r2')!.badges;
    const handle = h.lw.triggerCommit(c);
    expect(() => handle.succeed({ snapshot: 'not json {', effects: 'nope' })).not.toThrow();
    const success = ofType(h.events, 'commit:success')[0]!;
    expect(success.component!.state).toEqual({ count: 3 });
    expect(success.component!.badges).toEqual(before);
    expect(ofType(h.events, 'event:dispatched')).toHaveLength(0);
  });

  it('never retains or forwards the raw request/response payload', () => {
    const h = harness();
    h.install();
    const c = h.component('r2', { count: 0 });
    h.lw.triggerComponentInit(c);
    const handle = h.lw.triggerCommit(c);
    handle.succeed({
      snapshot: JSON.stringify({ data: { count: [1, { s: 'int' }] }, memo: {} }),
      effects: { dispatches: [], html: 'RAW_RESPONSE_HTML_MARKER' },
      rawHeader: 'RAW_HEADER_MARKER',
    });
    const wire = JSON.stringify(h.events);
    expect(wire).not.toContain('RAW_RESPONSE_HTML_MARKER');
    expect(wire).not.toContain('RAW_HEADER_MARKER');
    expect(wire).not.toContain('raw-request-snapshot'); // the outbound commit payload
  });
});

describe('morph spans (M2 §4)', () => {
  it('pairs component-level morph/morphed into a duration', () => {
    const h = harness();
    h.install();
    const c = h.component('r2', { count: 0 });
    h.lw.triggerComponentInit(c);
    h.clock.mono = 100;
    h.lw.triggerMorph(c);
    h.clock.mono = 101.5;
    h.lw.triggerMorphed(c);
    expect(ofType(h.events, 'morph:done')).toEqual([
      { type: 'morph:done', ts: 1000, componentId: 'r2', durationMs: 1.5 },
    ]);
  });

  it('drops an orphaned start on restart and never synthesizes from an unpaired morphed', () => {
    const h = harness();
    h.install();
    const c = h.component('r2', { count: 0 });
    h.lw.triggerComponentInit(c);

    h.lw.triggerMorphed(c); // unpaired: nothing
    expect(ofType(h.events, 'morph:done')).toHaveLength(0);

    h.clock.mono = 10;
    h.lw.triggerMorph(c);
    h.clock.mono = 20;
    h.lw.triggerMorph(c); // restart — the first start is dropped
    h.clock.mono = 21;
    h.lw.triggerMorphed(c);
    expect(ofType(h.events, 'morph:done')).toEqual([
      { type: 'morph:done', ts: 1000, componentId: 'r2', durationMs: 1 },
    ]);
  });

  it('times overlapping morphs of different components independently', () => {
    const h = harness();
    h.install();
    const a = h.component('p1', { threshold: 5 });
    const b = h.component('r2', { count: 0 });
    h.lw.triggerComponentInit(a);
    h.lw.triggerComponentInit(b);
    h.clock.mono = 0;
    h.lw.triggerMorph(a);
    h.clock.mono = 2;
    h.lw.triggerMorph(b);
    h.clock.mono = 5;
    h.lw.triggerMorphed(b);
    h.clock.mono = 9;
    h.lw.triggerMorphed(a);
    expect(ofType(h.events, 'morph:done').map((e) => [e.componentId, e.durationMs])).toEqual([
      ['r2', 3],
      ['p1', 9],
    ]);
  });
});

describe('livewire:navigated (M2 §3)', () => {
  it('ignores the initial-load firing (unchanged URL)', () => {
    const h = harness();
    h.install();
    document.dispatchEvent(new Event('livewire:navigated'));
    expect(ofType(h.events, 'page:navigated')).toHaveLength(0);
  });

  it('treats a later same-URL wire:navigate as a real navigation', () => {
    const h = harness();
    h.lw.components = [h.component('p1', { threshold: 5 })];
    h.install();
    document.dispatchEvent(new Event('livewire:navigated')); // initial-load echo
    expect(ofType(h.events, 'page:navigated')).toHaveLength(0);

    // A wire:navigate link reloading the CURRENT url still replaces the DOM.
    document.body.innerHTML = `<div wire:id="s1" wire:snapshot="${attr({ v: [1, { s: 'int' }] }, 'same-url')}"></div>`;
    h.lw.components = [h.component('s1', { v: 1 })];
    document.dispatchEvent(new Event('livewire:navigated'));

    expect(ofType(h.events, 'page:navigated')).toHaveLength(1);
    expect(h.registry.snapshots().map((s) => s.id)).toEqual(['s1']);
  });

  it('emits page:navigated, clears, and re-enumerates on a real navigation', () => {
    const h = harness();
    h.lw.components = [h.component('p1', { threshold: 5 }), h.component('c1', { label: 'x' })];
    h.install();
    expect(ofType(h.events, 'component:init')).toHaveLength(2);

    // wire:navigate replaced the DOM wholesale.
    document.body.innerHTML = `<div wire:id="n9" wire:snapshot="${attr({ v: [1, { s: 'int' }] }, 'second-page')}"></div>`;
    h.lw.components = [h.component('n9', { v: 1 })];
    h.href.value = 'http://demo.test/second';
    document.dispatchEvent(new Event('livewire:navigated'));

    expect(ofType(h.events, 'page:navigated')).toHaveLength(1);
    // The event says where the visit landed: the path, never the origin.
    expect(ofType(h.events, 'page:navigated')[0]!.path).toBe('/second');
    expect(h.registry.snapshots().map((s) => s.id)).toEqual(['n9']);
    const lastInit = ofType(h.events, 'component:init').at(-1)!;
    expect(lastInit.component.name).toBe('second-page');
    // Hook registrations did not duplicate (M2 acceptance #5).
    expect(h.lw.hookCount('commit')).toBe(1);
  });

  it('survives malformed hook payloads without throwing', () => {
    const h = harness();
    h.install();
    for (const payload of [null, 42, {}, { component: {} }, { component: { id: '' } }]) {
      expect(() => h.lw.triggerMalformed('component.init', payload)).not.toThrow();
      expect(() => h.lw.triggerMalformed('commit', payload)).not.toThrow();
      expect(() => h.lw.triggerMalformed('morph', payload)).not.toThrow();
      expect(() => h.lw.triggerMalformed('morphed', payload)).not.toThrow();
    }
    expect(h.events).toHaveLength(0);
  });
});
