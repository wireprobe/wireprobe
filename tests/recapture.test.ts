// @vitest-environment happy-dom

/**
 * ADR-0007 decision 2 — the manual re-read.
 *
 * The defect this fixes is in the failure semantics, not the reads: pressing
 * Re-read on an ordinary Livewire component with no `x-data` used to answer
 * `ok: false, "no Alpine scopes on this component"`.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { ComponentRegistry, type LiveComponent } from '../src/adapters/livewire/registry';
import { recaptureComponent } from '../src/adapters/livewire/recapture';
import { resetScopeKeys } from '../src/shared/alpine';

const attr = (data: Record<string, unknown>): string =>
  JSON.stringify({ data, memo: { name: 'contact-form' } }).replace(/"/g, '&quot;');

const live = (id: string, state: Record<string, unknown>): LiveComponent => ({
  id,
  name: 'contact-form',
  el: document.querySelector(`[wire\\:id="${id}"]`),
  $wire: state,
});

describe('cmd:recapture (ADR-0007 §2)', () => {
  let registry: ComponentRegistry;

  beforeEach(() => {
    resetScopeKeys();
    document.body.innerHTML = `
      <div wire:id="plain" wire:snapshot="${attr({ email: ['', { s: 'str' }] })}">
        <input wire:model="email">
      </div>
    `;
    registry = new ComponentRegistry();
  });

  it('re-reads Livewire state for a component that has no Alpine at all', () => {
    const wire = { email: '' };
    registry.observe(live('plain', wire));

    // The write no observed interaction and no commit would have revealed.
    wire.email = 'written-by-page-js';

    const outcome = recaptureComponent(registry, 'plain', 1_000);
    expect(outcome.ok).toBe(true);
    expect(outcome.error).toBeUndefined();
    expect(outcome.events).toHaveLength(1);
    const [event] = outcome.events;
    expect(event!.type).toBe('component:state');
    expect((event as { component: { state: Record<string, unknown> } }).component.state).toEqual({
      email: 'written-by-page-js',
    });
  });

  it('emits state before scopes when the component has both', () => {
    document.body.innerHTML = `
      <div wire:id="both" wire:snapshot="${attr({ email: ['', { s: 'str' }] })}">
        <div x-data="{ open: true }"></div>
      </div>
    `;
    registry.setAlpineCapture((_root, componentId) => ({
      count: 1,
      degraded: 'none',
      scopes: [{
        componentId, index: 0, key: 's1', parentScope: null,
        label: 'div', size: 12, data: { open: true },
      }],
    }));
    registry.observe(live('both', { email: 'a' }));

    const outcome = recaptureComponent(registry, 'both', 2_000);
    expect(outcome.ok).toBe(true);
    expect(outcome.events.map((event) => event.type)).toEqual([
      'component:state',
      'alpine:scopes',
    ]);
  });

  it('fails only when the component is gone', () => {
    const outcome = recaptureComponent(registry, 'never-registered', 3_000);
    expect(outcome).toEqual({ ok: false, events: [], error: 'component not found' });
  });

  it('stamps both events with the caller-supplied timestamp', () => {
    registry.observe(live('plain', { email: 'a' }));
    const outcome = recaptureComponent(registry, 'plain', 4_242);
    expect(outcome.events.every((event) => event.ts === 4_242)).toBe(true);
  });
});
