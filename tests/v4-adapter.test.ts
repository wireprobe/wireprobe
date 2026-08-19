// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from 'vitest';
import { createV4Adapter } from '../src/adapters/livewire/v4';
import type { AdapterServices } from '../src/adapters/livewire/contract';
import { ComponentRegistry } from '../src/adapters/livewire/registry';
import type { NormalizedEvent } from '../src/protocol';
import {
  FakeV4Livewire,
  v4Response,
  type FakeV4Component,
} from './fixtures/v4-interceptors';

const attr = (data: Record<string, unknown>, name: string): string =>
  JSON.stringify({ data, memo: { name } }).replace(/"/g, '&quot;');

const ofType = <T extends NormalizedEvent['type']>(
  events: NormalizedEvent[],
  type: T,
): Extract<NormalizedEvent, { type: T }>[] =>
  events.filter((event) => event.type === type) as Extract<NormalizedEvent, { type: T }>[];

function harness() {
  const events: NormalizedEvent[] = [];
  const clock = { epoch: 1_000, mono: 0 };
  const registry = new ComponentRegistry();
  const lw = new FakeV4Livewire();
  let id = 0;
  const services: AdapterServices = {
    emit: (event) => events.push(event),
    registry,
    livewire: lw,
    newCorrelationId: () => `corr-${++id}`,
    epochNow: () => clock.epoch,
    monotonicNow: () => clock.mono,
    getHref: () => 'http://demo.test/',
  };
  const adapter = createV4Adapter();
  const component = (
    id: string,
    wire: Record<string, unknown> = {},
  ): FakeV4Component => ({
    id,
    el: document.querySelector(`[wire\\:id="${id}"]`),
    $wire: wire,
    ephemeral: wire,
  });
  return { events, clock, registry, lw, services, adapter, component };
}

beforeEach(() => {
  document.body.innerHTML = `
    <div wire:id="c1" wire:snapshot="${attr({ count: [0, { s: 'int' }] }, 'counter')}"></div>
    <div wire:id="c2" wire:snapshot="${attr({ label: 'x' }, 'beacon')}"></div>
  `;
});

describe('v4 adapter installation and lifecycle', () => {
  it('installs each documented interceptor exactly once and enumerates all() proxies', () => {
    const h = harness();
    h.lw.components = [h.component('c1', { count: 0 }), h.component('c2', { label: 'x' })];
    h.adapter.install(h.services);
    h.adapter.install(h.services);
    expect(h.lw.interceptorCount('action')).toBe(1);
    expect(h.lw.interceptorCount('message')).toBe(1);
    expect(h.lw.interceptorCount('request')).toBe(1);
    expect(h.lw.hookCount('component.init')).toBe(1);
    expect(ofType(h.events, 'component:init').map((event) => event.component.id)).toEqual(['c1', 'c2']);
    expect(ofType(h.events, 'component:init')[0]!.component.state).toEqual({ count: 0 });
  });

  it('uses component.init cleanup as the destroy signal', () => {
    const h = harness();
    h.adapter.install(h.services);
    const { cleanup } = h.lw.triggerComponentInit(h.component('c1', { count: 0 }));
    cleanup();
    expect(ofType(h.events, 'component:destroy')).toEqual([
      { type: 'component:destroy', ts: 1_000, componentId: 'c1' },
    ]);
  });
});
describe('v4 messages and actions', () => {
  it('correlates actions by object identity, refreshes onSync, and times onSync-to-onMorph', async () => {
    const h = harness();
    h.adapter.install(h.services);
    const wire: Record<string, unknown> = { count: 0 };
    const component = h.component('c1', wire);
    h.lw.triggerComponentInit(component);

    h.clock.epoch = 1_010;
    h.clock.mono = 2;
    const action = h.lw.triggerAction(component, 'increment', [2]);
    expect(ofType(h.events, 'action:start')).toHaveLength(0); // held until association

    const message = h.lw.triggerMessage(component, [action.action]);
    expect(ofType(h.events, 'action:start')[0]).toMatchObject({
      ts: 1_010,
      actionId: 'corr-1',
      commitId: 'corr-2',
      componentId: 'c1',
      method: 'increment',
      params: [2],
    });
    h.clock.mono = 5;
    message.send();

    wire['count'] = 2;
    const success = message.success(v4Response('c1', { count: [2, { s: 'int' }] }, {
      dispatches: [
        { name: 'incremented', params: { count: 2 } },
        { name: 'to-beacon', params: {}, component: 'EventBeacon' },
        { name: 'to-ref', params: {}, ref: 'beacon' },
      ],
    }));
    h.clock.mono = 9;
    success.sync();
    expect(ofType(h.events, 'commit:success')[0]).toMatchObject({
      commitId: 'corr-2', componentId: 'c1', durationMs: 4,
    });
    expect(ofType(h.events, 'commit:success')[0]!.component!.state).toEqual({ count: 2 });
    const dispatched = ofType(h.events, 'event:dispatched');
    expect(dispatched[0]).toMatchObject({
      commitId: 'corr-2', name: 'incremented', params: { count: 2 },
    });
    // An untargeted entry makes NO target claim (M5 §3).
    expect(dispatched[0]).not.toHaveProperty('targetName');
    // v4 `component` normalizes onto the SAME field v3's `to` does, so the
    // panel never learns which runtime produced the row; `ref` rides through
    // for display and is never replayed.
    expect(dispatched[1]).toMatchObject({ name: 'to-beacon', targetName: 'EventBeacon' });
    expect(dispatched[2]).toMatchObject({ name: 'to-ref', targetRef: 'beacon' });
    h.clock.mono = 12.5;
    await success.morph();
    expect(ofType(h.events, 'morph:done')).toEqual([
      { type: 'morph:done', ts: 1_010, componentId: 'c1', durationMs: 3.5 },
    ]);

    h.clock.mono = 14;
    action.success();
    expect(ofType(h.events, 'action:success')[0]).toMatchObject({
      actionId: 'corr-1', commitId: 'corr-2', method: 'increment', durationMs: 12,
    });
  });

  it('emits an unlinked start+cancel pair for an observable pre-association cancellation', () => {
    const h = harness();
    h.adapter.install(h.services);
    const component = h.component('c1', { count: 0 });
    h.lw.triggerComponentInit(component);
    h.clock.epoch = 2_000;
    h.clock.mono = 20;
    const action = h.lw.triggerAction(component, 'slow');
    h.clock.epoch = 2_001;
    h.clock.mono = 23;
    action.cancel();
    action.success(); // exactly one terminal
    expect(ofType(h.events, 'action:start')[0]).toEqual({
      type: 'action:start', ts: 2_000, actionId: 'corr-1', componentId: 'c1', method: 'slow', params: [],
    });
    expect(ofType(h.events, 'action:cancelled')[0]).toMatchObject({
      ts: 2_001, actionId: 'corr-1', componentId: 'c1', method: 'slow', durationMs: 3,
      reason: 'cancelled',
    });
    expect(ofType(h.events, 'action:success')).toHaveLength(0);
    expect(ofType(h.events, 'action:start')[0]).not.toHaveProperty('commitId');
    expect(ofType(h.events, 'action:cancelled')[0]).not.toHaveProperty('commitId');
  });

  it('maps normal start→skipped and accepts a terminal without a start', () => {
    const h = harness();
    h.adapter.install(h.services);
    const component = h.component('c1', { count: 0 });
    h.lw.triggerComponentInit(component);
    const first = h.lw.triggerMessage(component, []);
    first.send();
    first.skipped();
    first.error(); // exactly one terminal
    const second = h.lw.triggerMessage(component, []);
    second.skipped(); // replay-shaped terminal-only span
    expect(ofType(h.events, 'commit:start')).toHaveLength(1);
    expect(ofType(h.events, 'commit:skipped').map((event) => event.commitId)).toEqual([
      'corr-1', 'corr-2',
    ]);
    expect(ofType(h.events, 'commit:error')).toHaveLength(0);
  });

  it('keeps overlapping messages independent and sanitizes both failure paths', () => {
    const h = harness();
    h.adapter.install(h.services);
    const a = h.component('c1', { count: 0 });
    const b = h.component('c2', { label: 'x' });
    h.lw.triggerComponentInit(a);
    h.lw.triggerComponentInit(b);
    const first = h.lw.triggerMessage(a, []);
    const second = h.lw.triggerMessage(b, []);
    first.send();
    second.send();
    second.failure({ error: new Error('SECRET_STACK') });
    first.error({ body: 'SECRET_BODY' });
    expect(ofType(h.events, 'commit:error').map((event) => [event.commitId, event.error])).toEqual([
      ['corr-2', 'commit transport failed'],
      ['corr-1', 'commit failed'],
    ]);
    expect(JSON.stringify(h.events)).not.toContain('SECRET');
  });

  it('degrades malformed interceptor payloads without throwing', () => {
    const h = harness();
    h.adapter.install(h.services);
    expect(() => h.lw.triggerMalformed('action', { action: null })).not.toThrow();
    expect(() => h.lw.triggerMalformed('message', { message: { actions: { bad: true } } })).not.toThrow();
    expect(ofType(h.events, 'action:start')).toHaveLength(0);
    expect(ofType(h.events, 'commit:start')).toHaveLength(0);
  });
});
