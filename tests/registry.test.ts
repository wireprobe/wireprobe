// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { ComponentRegistry, type LiveComponent } from '../src/adapters/livewire/registry';
import { resetScopeKeys, scopeKeyFor } from '../src/shared/alpine';

const attr = (data: Record<string, unknown>, name?: string): string =>
  JSON.stringify({ data, memo: { name } }).replace(/"/g, '&quot;');

/** Three-component fixture page: parent > child, plus a following root. */
function mountFixturePage(): void {
  document.body.innerHTML = `
    <div wire:id="p1" wire:snapshot="${attr({ threshold: [5, { s: 'int' }] }, 'parent-panel')}">
      <p>threshold</p>
      <div wire:id="c1" wire:snapshot="${attr({ label: 'x', status: ['a', { s: 'enm', class: 'App\\\\Enums\\\\Status' }] }, 'child-badge')}"></div>
    </div>
    <div wire:id="r2" wire:snapshot="${attr({ count: [0, { s: 'int' }] }, 'counter')}"></div>
  `;
}

const live = (id: string, state: Record<string, unknown>, name?: string): LiveComponent => ({
  id,
  name,
  el: document.querySelector(`[wire\\:id="${id}"]`),
  $wire: state,
});

describe('component registry (spec §2.1, M2 §3)', () => {
  let registry: ComponentRegistry;

  beforeEach(() => {
    mountFixturePage();
    registry = new ComponentRegistry();
  });

  it('enumerates in document order and derives nesting from DOM containment', () => {
    expect(registry.observe(live('p1', { threshold: 5 }))).toBe(true);
    expect(registry.observe(live('c1', { label: 'x', status: 'a' }))).toBe(true);
    expect(registry.observe(live('r2', { count: 0 }))).toBe(true);

    const snaps = registry.snapshots();
    expect(snaps.map((s) => s.id)).toEqual(['p1', 'c1', 'r2']);
    expect(snaps.map((s) => s.parentId)).toEqual([null, 'p1', null]);
    expect(snaps[0]!.name).toBe('parent-panel');
  });

  it('resolves a child observed before its parent on the next rescan', () => {
    registry.observe(live('c1', { label: 'x' }));
    expect(registry.snapshotOf('c1')!.parentId).toBeNull(); // parent not registered yet
    registry.observe(live('p1', { threshold: 5 }));
    expect(registry.snapshotOf('c1')!.parentId).toBe('p1');
  });

  it('updates on duplicate observation without creating a duplicate node', () => {
    expect(registry.observe(live('r2', { count: 0 }))).toBe(true);
    expect(registry.observe(live('r2', { count: 3 }))).toBe(false);
    expect(registry.snapshots()).toHaveLength(1);
    expect(registry.snapshotOf('r2')!.state).toEqual({ count: 3 });
  });

  it('reads live values from $wire, never from the wire:snapshot attribute', () => {
    // The attribute says count=0; the live object says 42. Live wins.
    registry.observe(live('r2', { count: 42 }));
    expect(registry.snapshotOf('r2')!.state).toEqual({ count: 42 });
  });

  it('prefers $wire.$get so alias-shadowed property names capture values, not helpers', () => {
    // Public properties named after $wire aliases: direct $wire.id / $wire.get
    // would resolve Livewire's helpers before reactive state.
    const state: Record<string, unknown> = { count: 3, id: 'user-7', get: 'shadowed-value' };
    const wire = {
      id: 'HELPER-NOT-STATE',
      get: () => 'HELPER-NOT-STATE',
      $get: function (name: string) {
        return state[name];
      },
    };
    document.body.innerHTML = `<div wire:id="w1" wire:snapshot="${attr(
      { count: [3, { s: 'int' }], id: ['user-7', { s: 'str' }], get: ['shadowed-value', { s: 'str' }] },
      'aliased',
    )}"></div>`;
    registry.observe(live('w1', wire as never));
    expect(registry.snapshotOf('w1')!.state).toEqual({
      count: 3,
      id: 'user-7',
      get: 'shadowed-value',
    });
  });

  it('captures a property literally named __proto__ as an own key', () => {
    const state = JSON.parse('{"__proto__": {"polluted": true}, "ok": 1}') as Record<string, unknown>;
    const wire = { $get: (name: string) => state[name] };
    document.body.innerHTML = `<div wire:id="w2" wire:snapshot="${attr(
      JSON.parse('{"__proto__": [1, {"s": "arr"}], "ok": [1, {"s": "int"}]}') as Record<string, unknown>,
      'proto-prop',
    )}"></div>`;
    registry.observe(live('w2', wire as never));
    const encoded = JSON.stringify(registry.snapshotOf('w2')!.state);
    expect(encoded).toContain('"__proto__"');
    expect(encoded).toContain('"polluted"');
  });

  it('falls back to ephemeral KEYS when the metadata parse fails — state capture is never blocked', () => {
    document.body.innerHTML = `<div wire:id="m2" wire:snapshot="not json {"></div>`;
    const component = {
      ...live('m2', { count: 5, label: 'x' }),
      ephemeral: { count: 0, label: '' }, // names only; values still come from $wire
    };
    registry.observe(component);
    const snap = registry.snapshotOf('m2')!;
    expect(snap.state).toEqual({ count: 5, label: 'x' });
    expect(snap.badges).toEqual({}); // badges still degrade to none
  });

  it('overlays attribute-derived badges onto $wire-derived values', () => {
    registry.observe(live('c1', { label: 'live-label', status: 'a' }));
    const snap = registry.snapshotOf('c1')!;
    expect(snap.badges).toEqual({ status: 'Status' }); // int is structural noise
    expect(snap.state).toEqual({ label: 'live-label', status: 'a' });
  });

  it('refreshes state after a commit and reports a vanished component as null', () => {
    const wire: Record<string, unknown> = { count: 0 };
    registry.observe(live('r2', wire));
    wire['count'] = 7;
    expect(registry.refreshState('r2')!.state).toEqual({ count: 7 });
    expect(registry.refreshState('ghost')).toBeNull();
  });

  it('applies response metadata (names + badges) per commit', () => {
    registry.observe(live('r2', { count: 1, extra: 'new' }));
    registry.applyResponseMetadata('r2', {
      name: null,
      propertyNames: ['count', 'extra'],
      badges: { extra: 'Stringable' },
    });
    const snap = registry.refreshState('r2')!;
    expect(snap.state).toEqual({ count: 1, extra: 'new' });
    expect(snap.badges).toEqual({ extra: 'Stringable' });
  });

  it('removes on cleanup and re-registers as new afterwards', () => {
    registry.observe(live('c1', { label: 'x' }));
    expect(registry.remove('c1')).toBe(true);
    expect(registry.remove('c1')).toBe(false);
    expect(registry.snapshots()).toHaveLength(0);
    expect(registry.observe(live('c1', { label: 'x' }))).toBe(true); // conditional re-add is a fresh init
  });

  it('clears wholesale and re-enumerates the replacement DOM on navigation', () => {
    registry.observe(live('p1', { threshold: 5 }));
    registry.observe(live('c1', { label: 'x' }));
    registry.clear();
    expect(registry.snapshots()).toHaveLength(0);

    document.body.innerHTML = `<div wire:id="n9" wire:snapshot="${attr({ v: [1, { s: 'int' }] }, 'nav-page')}"></div>`;
    expect(registry.observe(live('n9', { v: 1 }))).toBe(true);
    expect(registry.snapshots().map((s) => s.id)).toEqual(['n9']);
  });

  it('degrades silently on a malformed wire:snapshot attribute', () => {
    document.body.innerHTML = `<div wire:id="m1" wire:snapshot="not json {"></div>`;
    expect(registry.observe(live('m1', { hidden: 1 }, 'named-live'))).toBe(true);
    const snap = registry.snapshotOf('m1')!;
    expect(snap.name).toBe('named-live'); // live name still wins
    expect(snap.badges).toEqual({});
    expect(snap.state).toEqual({}); // no property names until the first commit response
  });

  it('keeps order and parentage correct across removals and re-renders', () => {
    registry.observe(live('p1', { threshold: 5 }));
    registry.observe(live('c1', { label: 'x' }));
    registry.observe(live('r2', { count: 0 }));

    // Keyed re-render: c1 is replaced by c2 inside p1.
    const p1 = document.querySelector('[wire\\:id="p1"]')!;
    document.querySelector('[wire\\:id="c1"]')!.remove();
    const c2 = document.createElement('div');
    c2.setAttribute('wire:id', 'c2');
    p1.appendChild(c2);

    registry.remove('c1');
    registry.observe(live('c2', { label: 'y' }));

    const snaps = registry.snapshots();
    expect(snaps.map((s) => s.id)).toEqual(['p1', 'c2', 'r2']);
    expect(registry.snapshotOf('c2')!.parentId).toBe('p1');
  });
});

describe('scope addressing (M5.2 §3)', () => {
  let registry: ComponentRegistry;

  beforeEach(() => {
    resetScopeKeys();
    mountFixturePage();
    registry = new ComponentRegistry();
    registry.observe(live('p1', { threshold: 5 }));
    registry.observe(live('c1', { label: 'x', status: 'a' }));
  });

  it('hands back the live root element, and null for an id it never saw', () => {
    expect(registry.rootOf('p1')).toBe(document.querySelector('[wire\\:id="p1"]'));
    expect(registry.rootOf('nope')).toBeNull();
  });

  it('outlines the one x-data element a scope key names, labelled by its x-data', () => {
    const root = document.querySelector('[wire\\:id="p1"]')!;
    const scope = document.createElement('div');
    scope.setAttribute('x-data', 'invoiceTaxes');
    root.appendChild(scope);
    const key = scopeKeyFor(scope);

    const targets = registry.overlayTargets('p1', key);
    expect(targets).toHaveLength(1);
    expect(targets[0]!.element).toBe(scope);
    expect(targets[0]!.name).toBe('invoiceTaxes');
    expect(targets[0]!.componentId).toBe('p1');
    expect(targets[0]!.isContainer).toBe(false);
  });

  it('falls back to the element selector when the x-data names nothing', () => {
    const root = document.querySelector('[wire\\:id="p1"]')!;
    const scope = document.createElement('div');
    scope.setAttribute('x-data', '');
    scope.className = 'card invoice-details';
    root.appendChild(scope);

    expect(registry.overlayTargets('p1', scopeKeyFor(scope))[0]!.name)
      .toBe('div.card.invoice-details');
  });

  it('returns nothing for an unknown scope, an unknown component, or a scope in another component', () => {
    const root = document.querySelector('[wire\\:id="p1"]')!;
    const scope = document.createElement('div');
    scope.setAttribute('x-data', 'a');
    root.appendChild(scope);
    const key = scopeKeyFor(scope);

    expect(registry.overlayTargets('p1', 'sNope')).toEqual([]);
    expect(registry.overlayTargets('nope', key)).toEqual([]);
    // The scope belongs to p1; asking c1 for it must not resolve.
    expect(registry.overlayTargets('c1', key)).toEqual([]);
  });

  it('leaves the component-wide targets untouched when no scope is given', () => {
    expect(registry.overlayTargets('p1').map((t) => t.componentId)).toEqual(['p1']);
    expect(registry.overlayTargets('all').map((t) => t.componentId)).toEqual(['p1', 'c1']);
  });
});
