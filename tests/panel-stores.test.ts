import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import { useUiStore } from '../src/entrypoints/panel/stores/ui';
import { flattenTree } from '../src/entrypoints/panel/viewmodel/tree';
import { EVENT_BUFFER_CAPACITY } from '../src/shared/buffer/ring-buffer';
import {
  alpineScopes,
  commitSuccess,
  componentDestroy,
  componentInit,
  pageNavigated,
  type ComponentSnapshot,
  type NormalizedEvent,
} from '../src/protocol';

const snap = (id: string, over: Partial<ComponentSnapshot> = {}): ComponentSnapshot => ({
  id,
  name: `name-${id}`,
  parentId: null,
  order: 0,
  state: { count: 0 },
  badges: {},
  ...over,
});

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('mirror store — sync:full replacement semantics (spec §6, M2 §5)', () => {
  it('replaces registry and history wholesale', () => {
    const mirror = useMirrorStore();
    mirror.replaceFromSync({
      sessionId: 'a',
      throughSeq: 3,
      events: [componentInit(1, snap('old'))],
      components: [snap('old')],
    });
    mirror.replaceFromSync({
      sessionId: 'b',
      throughSeq: 0,
      events: [],
      components: [snap('new')],
    });
    expect(mirror.components.map((c) => c.id)).toEqual(['new']);
    expect(mirror.events).toEqual([]);
    expect(mirror.sessionId).toBe('b');
  });

  it('does NOT reduce replayed sync events into the registry — the components array is authoritative', () => {
    const mirror = useMirrorStore();
    // History contains an init for c9 (later destroyed — reflected in the
    // snapshot); reducing the replay would resurrect it.
    mirror.replaceFromSync({
      sessionId: 'a',
      throughSeq: 5,
      events: [componentInit(1, snap('c9')), componentInit(2, snap('c1'))],
      components: [snap('c1')],
    });
    expect(mirror.components.map((c) => c.id)).toEqual(['c1']);
  });

  it('bounds replayed history defensively', () => {
    const mirror = useMirrorStore();
    const events: NormalizedEvent[] = Array.from({ length: EVENT_BUFFER_CAPACITY + 50 }, (_, i) =>
      pageNavigated(i),
    );
    mirror.replaceFromSync({ sessionId: 'a', throughSeq: 1, events, components: [] });
    expect(mirror.events).toHaveLength(EVENT_BUFFER_CAPACITY);
    expect(mirror.events[0]!.ts).toBe(50); // oldest dropped
  });
});

describe('mirror store — incremental reduction (M2 §5)', () => {
  it('upserts on component:init — duplicate ids update in place, never duplicate', () => {
    const mirror = useMirrorStore();
    mirror.appendEvents([componentInit(1, snap('a')), componentInit(2, snap('b'))]);
    mirror.appendEvents([componentInit(3, snap('a', { state: { count: 9 } }))]);
    expect(mirror.components.map((c) => c.id)).toEqual(['a', 'b']); // position kept
    expect(mirror.components[0]!.state).toEqual({ count: 9 });
  });

  it('removes on component:destroy and re-adds on a later init', () => {
    const mirror = useMirrorStore();
    mirror.appendEvents([componentInit(1, snap('a')), componentDestroy(2, 'a')]);
    expect(mirror.components).toHaveLength(0);
    mirror.appendEvents([componentInit(3, snap('a'))]);
    expect(mirror.components).toHaveLength(1);
  });

  it('updates the registry from commit:success refreshed snapshots', () => {
    const mirror = useMirrorStore();
    mirror.appendEvents([componentInit(1, snap('a'))]);
    mirror.appendEvents([commitSuccess(2, 'k1', 'a', 5, snap('a', { state: { count: 7 } }))]);
    expect(mirror.components[0]!.state).toEqual({ count: 7 });
    // A success without a snapshot (component vanished) changes nothing.
    mirror.appendEvents([commitSuccess(3, 'k2', 'a', 5)]);
    expect(mirror.components[0]!.state).toEqual({ count: 7 });
  });

  it('replaces Alpine scopes independently and removes the optional field on count zero', () => {
    const mirror = useMirrorStore();
    mirror.appendEvents([componentInit(1, snap('a'))]);
    mirror.appendEvents([alpineScopes(2, 'a', {
      count: 1,
      degraded: 'none',
      scopes: [{ componentId: 'a', index: 0, key: 's1', parentScope: null, label: 'div', size: 5, data: { value: 'new' } }],
    })]);
    expect(mirror.components[0]!.alpine?.scopes[0]!.data).toEqual({ value: 'new' });
    mirror.appendEvents([alpineScopes(3, 'a', { count: 0, scopes: [], degraded: 'none' })]);
    expect(mirror.components[0]).not.toHaveProperty('alpine');
  });

  it('renders an incrementally upserted component in DOM order, not append order', () => {
    const mirror = useMirrorStore();
    // Sibling at index 4 arrives first; a component earlier in the DOM
    // (order 2) initializes later — the tree must not trail it at the end.
    mirror.appendEvents([componentInit(1, snap('late-dom', { order: 4 }))]);
    mirror.appendEvents([componentInit(2, snap('early-dom', { order: 2 }))]);
    expect(flattenTree(mirror.components).map((r) => r.component.id)).toEqual([
      'early-dom',
      'late-dom',
    ]);

    // A reparent upsert with a fresh order re-sorts within its new siblings.
    mirror.appendEvents([componentInit(3, snap('late-dom', { order: 1 }))]);
    expect(flattenTree(mirror.components).map((r) => r.component.id)).toEqual([
      'late-dom',
      'early-dom',
    ]);
  });

  it('clears the registry on page:navigated but keeps timeline history', () => {
    const mirror = useMirrorStore();
    mirror.appendEvents([componentInit(1, snap('a')), pageNavigated(2)]);
    expect(mirror.components).toHaveLength(0);
    expect(mirror.events).toHaveLength(2); // history untouched
    mirror.appendEvents([componentInit(3, snap('n'))]); // replacement DOM re-inits
    expect(mirror.components.map((c) => c.id)).toEqual(['n']);
  });

  it('bounds appended history to the agent buffer capacity', () => {
    const mirror = useMirrorStore();
    for (let i = 0; i < EVENT_BUFFER_CAPACITY + 25; i += 1) {
      mirror.appendEvents([pageNavigated(i)]);
    }
    expect(mirror.events).toHaveLength(EVENT_BUFFER_CAPACITY);
    expect(mirror.events[0]!.ts).toBe(25);
  });
});

describe('ui store — panel-local state survives re-sync, pruned by reference (M2 §5)', () => {
  it('keeps selection and expanded paths that still resolve, prunes the rest', () => {
    const ui = useUiStore();
    ui.setTab('timeline');
    ui.select('a');
    ui.toggleExpanded('a', 'items');
    ui.toggleExpanded('a', 'gone');
    ui.toggleExpanded('dead', 'x');

    ui.pruneAgainst([snap('a', { state: { items: [1, 2], count: 0 } })]);

    expect(ui.activeTab).toBe('timeline'); // preferences untouched
    expect(ui.selectedComponentId).toBe('a');
    expect(ui.expanded).toEqual({ a: ['items'] }); // 'gone' path and 'dead' id pruned
  });

  it('clears the selection when the component no longer exists', () => {
    const ui = useUiStore();
    ui.select('vanished');
    ui.pruneAgainst([snap('other')]);
    expect(ui.selectedComponentId).toBeNull();
  });

  it('prunes nested paths against the actual serialized shape', () => {
    const ui = useUiStore();
    ui.toggleExpanded('a', 'items');
    ui.toggleExpanded('a', 'items.1');
    ui.toggleExpanded('a', 'items.5'); // out of range now
    ui.pruneAgainst([snap('a', { state: { items: ['x', { y: 1 }] } })]);
    expect(ui.expanded['a']).toEqual(['items', 'items.1']);
  });

  it('toggle flips expansion per component and path', () => {
    const ui = useUiStore();
    ui.toggleExpanded('a', 'p');
    expect(ui.isExpanded('a', 'p')).toBe(true);
    expect(ui.isExpanded('b', 'p')).toBe(false);
    ui.toggleExpanded('a', 'p');
    expect(ui.isExpanded('a', 'p')).toBe(false);
  });
});

/**
 * Runtime identity is per-document (ADR-0010). Field-found 2026-08-28: a panel
 * that had seen one app kept its bundle size across a navigation to another
 * and offered it as the new page's identity — a wrong release was averted only
 * by the Alpine cross-check, which is luck rather than design.
 */
describe('runtime identity does not survive a session replacement', () => {
  it('clears the bundle identity when the session changes', () => {
    setActivePinia(createPinia());
    const mirror = useMirrorStore();
    mirror.setAnnounce({
      sessionId: 'first',
      livewireVersion: 4,
      alpineVersion: '3.15.8',
      bundleBytes: 526_244,
      bundleAssetId: '1c586ae0',
    });
    expect(mirror.bundleBytes).toBe(526_244);

    // A new document that reports no identity yet must not inherit one.
    mirror.setAnnounce({ sessionId: 'second', livewireVersion: 4 });
    expect(mirror.bundleBytes).toBeNull();
    expect(mirror.bundleAssetId).toBeNull();
    expect(mirror.alpineVersion).toBeNull();
  });

  // The opposite rule inside one session: the first announce can precede
  // Alpine's boot and the bundle's timing entry, so a later one fills them in.
  it('keeps what a later announce established within the same session', () => {
    setActivePinia(createPinia());
    const mirror = useMirrorStore();
    mirror.setAnnounce({ sessionId: 's', livewireVersion: 4, bundleBytes: 555_609 });
    mirror.setAnnounce({ sessionId: 's', livewireVersion: 4 });
    expect(mirror.bundleBytes).toBe(555_609);
  });
});

describe('ui store — Queries sections', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('hides and shows a section for the session, without touching the prefs', () => {
    const ui = useUiStore();
    const prefs = JSON.stringify(ui.prefs);
    ui.toggleQuerySection('outside');
    ui.toggleQuerySection('across');
    expect(ui.collapsedQuerySections).toEqual(['outside', 'across']);
    ui.toggleQuerySection('outside');
    expect(ui.collapsedQuerySections).toEqual(['across']);
    ui.showQuerySection('across');
    ui.showQuerySection('components');
    expect(ui.collapsedQuerySections).toEqual([]);
    expect(JSON.stringify(ui.prefs)).toBe(prefs);
  });
});
