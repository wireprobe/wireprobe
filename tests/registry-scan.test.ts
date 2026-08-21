// @vitest-environment happy-dom

/**
 * "What was scanned" — the census that makes a SHORT component list
 * unambiguous (M5 follow-up).
 *
 * The point of every test here is that the two numbers come from different
 * places: `domRoots` is counted in the document, `registered` in the
 * registry. A census that quietly derived one from the other would agree
 * with itself forever and could never surface a missed component.
 */

import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { beforeEach, describe, expect, it } from 'vitest';
import { ComponentRegistry, type LiveComponent } from '../src/adapters/livewire/registry';
import ComponentsView from '../src/entrypoints/panel/views/ComponentsView.vue';
import { useConnectionStore } from '../src/entrypoints/panel/stores/connection';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import {
  isFrame,
  isNormalizedEvent,
  registryScan,
  syncFull,
  type ComponentSnapshot,
  type RegistryScan,
} from '../src/protocol';

const live = (id: string): LiveComponent => ({
  id,
  el: document.querySelector(`[wire\\:id="${id}"]`),
  $wire: {},
});

const snapshot = (id: string, name: string, order: number): ComponentSnapshot => ({
  id,
  name,
  parentId: null,
  order,
  state: {},
  badges: {},
});

// ---------------------------------------------------------------------------

describe('registry census', () => {
  let seen: RegistryScan[];
  let registry: ComponentRegistry;

  beforeEach(() => {
    document.body.innerHTML = `
      <div wire:id="p1"><div wire:id="c1"></div></div>
      <div wire:id="r2"></div>
    `;
    seen = [];
    registry = new ComponentRegistry({ onScan: (scan) => seen.push(scan) });
  });

  it('counts wire:id roots from the DOM, not from the registry', () => {
    registry.observe(live('p1'));

    // One component registered, three roots standing in the document: the
    // whole value of the census is that these disagree.
    expect(registry.scanCensus()).toEqual({ domRoots: 3, registered: 1 });
  });

  it('reaches agreement once every root registers', () => {
    registry.observe(live('p1'));
    registry.observe(live('c1'));
    registry.observe(live('r2'));

    expect(registry.scanCensus()).toEqual({ domRoots: 3, registered: 3 });
    expect(seen.at(-1)).toEqual({ domRoots: 3, registered: 3 });
  });

  it('notifies only when a number actually moves', () => {
    registry.observe(live('p1'));
    const afterFirst = seen.length;

    // Re-observation is what every commit does; it must stay silent.
    registry.observe(live('p1'));
    registry.observe(live('p1'));

    expect(seen.length).toBe(afterFirst);
  });

  it('counts distinct ids, so a mid-morph duplicate is not a phantom root', () => {
    const twin = document.createElement('div');
    twin.setAttribute('wire:id', 'r2');
    document.body.appendChild(twin);

    registry.observe(live('r2'));

    expect(registry.scanCensus().domRoots).toBe(3);
  });

  it('re-censuses on clear, so a navigation to a Livewire-free page reports zero', () => {
    registry.observe(live('p1'));
    document.body.innerHTML = '<main>no livewire here</main>';

    registry.clear();

    expect(registry.scanCensus()).toEqual({ domRoots: 0, registered: 0 });
    expect(seen.at(-1)).toEqual({ domRoots: 0, registered: 0 });
  });

  it('reports roots on a page where nothing ever registered', () => {
    // The pathological case: no observation, so no rescan ever runs. A
    // cached census would say "no wire:id roots" and hide the gap.
    expect(registry.scanCensus()).toEqual({ domRoots: 3, registered: 0 });
  });

  it('reports components that outlived their DOM roots', () => {
    registry.observe(live('p1'));
    registry.observe(live('c1'));
    registry.observe(live('r2'));
    document.querySelector('[wire\\:id="r2"]')!.remove();

    // A rescan is what any later observation triggers.
    registry.observe(live('p1'));

    expect(registry.scanCensus()).toEqual({ domRoots: 2, registered: 3 });
  });
});

// ---------------------------------------------------------------------------

describe('census on the wire', () => {
  it('validates a registry:scan event', () => {
    expect(isNormalizedEvent(registryScan(1, { domRoots: 3, registered: 2 }))).toBe(true);
  });

  it('rejects a census that is not two counts', () => {
    for (const scan of [
      { domRoots: 3 },
      { domRoots: -1, registered: 0 },
      { domRoots: 1.5, registered: 1 },
      { domRoots: '3', registered: 3 },
      null,
    ]) {
      expect(isNormalizedEvent({ type: 'registry:scan', ts: 1, scan })).toBe(false);
    }
  });

  it('carries the census on sync:full and accepts a frame without one', () => {
    expect(isFrame(syncFull('s', 0, [], [], { domRoots: 2, registered: 2 }))).toBe(true);
    expect(syncFull('s', 0, [], []).data.scan).toBeUndefined();
    expect(isFrame(syncFull('s', 0, [], []))).toBe(true);
  });

  it('rejects a sync:full carrying a malformed census', () => {
    const frame = syncFull('s', 0, [], []) as unknown as {
      data: Record<string, unknown>;
    };
    frame.data['scan'] = { domRoots: 2 };
    expect(isFrame(frame)).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe('census in the panel mirror', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('takes the census from a full sync and clears it when one omits it', () => {
    const mirror = useMirrorStore();

    mirror.replaceFromSync(syncFull('s', 0, [], [], { domRoots: 4, registered: 4 }).data);
    expect(mirror.scan).toEqual({ domRoots: 4, registered: 4 });

    mirror.replaceFromSync(syncFull('s', 0, [], []).data);
    expect(mirror.scan).toBeNull();
  });

  it('updates from a batched registry:scan event', () => {
    const mirror = useMirrorStore();

    mirror.appendEvents([registryScan(1, { domRoots: 5, registered: 5 })]);

    expect(mirror.scan).toEqual({ domRoots: 5, registered: 5 });
  });
});

// ---------------------------------------------------------------------------

describe('Components view scan line', () => {
  let pinia: ReturnType<typeof createPinia>;

  beforeEach(() => {
    document.body.innerHTML = '';
    pinia = createPinia();
    setActivePinia(pinia);
  });

  async function render(): Promise<{ text: string; unmount: () => void }> {
    useConnectionStore().setStatus('connected');
    const target = document.createElement('div');
    const app = createApp(ComponentsView, { toggleAutoRefresh: () => {} });
    app.use(pinia);
    app.mount(target);
    await nextTick();
    return { text: target.textContent ?? '', unmount: () => app.unmount() };
  }

  it('says the list is the whole page when every root registered', async () => {
    const mirror = useMirrorStore();
    mirror.components = [snapshot('a', 'dashboard', 0), snapshot('b', 'org-switcher', 1)];
    mirror.scan = { domRoots: 2, registered: 2 };

    const rendered = await render();

    expect(rendered.text).toContain('Page scan: 2 wire:id roots · all registered');
    rendered.unmount();
  });

  it('names the shortfall when a root never registered', async () => {
    const mirror = useMirrorStore();
    mirror.components = [snapshot('a', 'dashboard', 0)];
    mirror.scan = { domRoots: 3, registered: 1 };

    const rendered = await render();

    expect(rendered.text).toContain('Page scan: 3 wire:id roots · 2 not registered');
    rendered.unmount();
  });

  it('renders no scan line at all before an agent reports one', async () => {
    const mirror = useMirrorStore();
    mirror.components = [snapshot('a', 'dashboard', 0)];
    mirror.scan = null;

    const rendered = await render();

    expect(rendered.text).not.toContain('Page scan');
    rendered.unmount();
  });

  it('tells an empty tree that the page simply has no Livewire on it', async () => {
    const mirror = useMirrorStore();
    mirror.components = [];
    mirror.scan = { domRoots: 0, registered: 0 };

    const rendered = await render();

    expect(rendered.text).toContain('found no wire:id roots');
    rendered.unmount();
  });

  it('calls an empty tree over a rooted page a bug', async () => {
    const mirror = useMirrorStore();
    mirror.components = [];
    mirror.scan = { domRoots: 2, registered: 0 };

    const rendered = await render();

    expect(rendered.text).toContain('none of them registered');
    expect(rendered.text).toContain('That is a bug');
    rendered.unmount();
  });
});
