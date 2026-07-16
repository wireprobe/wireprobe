// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { ComponentRegistry, type LiveComponent } from '../src/adapters/livewire/registry';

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
