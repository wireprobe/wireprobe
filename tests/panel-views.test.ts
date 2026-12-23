// @vitest-environment happy-dom

/** M5 panel rendering: tree search, the Events view's provenance separation
 * and replay affordance, and the Requests view's new sections. */

import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick, type Component } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MASK_GLYPH } from '../src/entrypoints/panel/viewmodel/mask';
import ComponentsView from '../src/entrypoints/panel/views/ComponentsView.vue';
import DiagnosticsView from '../src/entrypoints/panel/views/DiagnosticsView.vue';
import EventsView from '../src/entrypoints/panel/views/EventsView.vue';
import RequestsView from '../src/entrypoints/panel/views/RequestsView.vue';
import TimelineView from '../src/entrypoints/panel/views/TimelineView.vue';
import { PrefsStore } from '../src/entrypoints/panel/prefs';
import { useConnectionStore } from '../src/entrypoints/panel/stores/connection';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import { useUiStore, __setPrefsStoreForTests } from '../src/entrypoints/panel/stores/ui';
import { filterTree, flattenTree } from '../src/entrypoints/panel/viewmodel/tree';
import {
  actionStart,
  commitStart,
  commitSuccess,
  companionState,
  domEvent,
  eventDispatched,
  lifecycleEvent,
  morphDone,
  pageNavigated,
  requestStart,
  requestSuccess,
  type ComponentSnapshot,
  type NormalizedEvent,
} from '../src/protocol';

const snapshot = (id: string, name: string, order: number, parentId: string | null = null): ComponentSnapshot => ({
  id,
  name,
  parentId,
  order,
  state: {},
  badges: {},
});

async function render(
  component: Component,
  setup: () => void,
  props: Record<string, unknown> = {},
) {
  const pinia = createPinia();
  setActivePinia(pinia);
  __setPrefsStoreForTests(new PrefsStore(null));
  useUiStore().loadPrefs();
  setup();
  const target = document.createElement('div');
  const app = createApp(component, props);
  app.use(pinia);
  app.mount(target);
  await nextTick();
  return { target, text: () => target.textContent ?? '', unmount: () => app.unmount() };
}

/**
 * happy-dom ships no ResizeObserver, so `useContainerWidth` never measures and
 * every pane keeps its Infinity default (the roomy first paint). Installing a
 * controllable one lets a test drive a real pane width.
 */
function withPaneWidth(width: number): () => void {
  const callbacks: ResizeObserverCallback[] = [];
  const original = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
  class FakeResizeObserver {
    constructor(callback: ResizeObserverCallback) {
      callbacks.push(callback);
    }
    observe(): void {
      for (const callback of callbacks) {
        callback([{ contentRect: { width } } as ResizeObserverEntry], this as never);
      }
    }
    disconnect(): void {}
    unobserve(): void {}
  }
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver;
  return () => {
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = original;
  };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

// ---------------------------------------------------------------------------

describe('component tree search', () => {
  const rows = flattenTree([
    snapshot('c1', 'Counter', 0),
    snapshot('p1', 'ParentPanel', 1),
    snapshot('b1', 'ChildBadge', 2, 'p1'),
    snapshot('e1', 'EventBeacon', 3),
  ]);

  it('keeps an ancestor as context when only its child matches', () => {
    const filtered = filterTree(rows, 'ChildBadge');
    expect(filtered.map((row) => row.component.name)).toEqual(['ParentPanel', 'ChildBadge']);
    expect(filtered[1]!.depth).toBe(1); // depth is preserved: still a tree
  });

  it('matches on id as well as name', () => {
    expect(filterTree(rows, 'e1').map((row) => row.component.name)).toEqual(['EventBeacon']);
  });

  it('is case-insensitive and treats blank as no filter', () => {
    expect(filterTree(rows, 'counter')).toHaveLength(1);
    expect(filterTree(rows, '   ')).toHaveLength(rows.length);
  });

  it('renders the no-match message rather than an empty pane', async () => {
    const view = await render(
      ComponentsView,
      () => {
        useMirrorStore().components = [snapshot('c1', 'Counter', 0)];
        useUiStore().componentFilter = 'nothing-matches';
      },
      { toggleAutoRefresh: () => {} },
    );
    expect(view.text()).toContain('No component matches');
    view.unmount();
  });

  it('shows the guidance empty state when the registry is genuinely empty', async () => {
    const view = await render(ComponentsView, () => {}, { toggleAutoRefresh: () => {} });
    expect(view.text()).toContain('No Livewire components found');
    expect(view.text()).toContain('Reload the page');
    view.unmount();
  });
});

// ---------------------------------------------------------------------------

const eventHistory: NormalizedEvent[] = [
  eventDispatched(1_000, 'commit-1', 'e1', 'beacon-pinged', { pings: 4 }),
  domEvent(2_000, 'e1', 'beacon-pinged', 'window', { pings: 4 }),
  lifecycleEvent(3_000, 'livewire:navigated'),
];

describe('Events view', () => {
  const setup = () => {
    useMirrorStore().components = [snapshot('e1', 'EventBeacon', 0)];
    useMirrorStore().appendEvents(eventHistory);
    useConnectionStore().setStatus('connected');
  };

  it('lists server and DOM rows with distinct provenance badges, and hides lifecycle by default', async () => {
    const view = await render(EventsView, setup);
    const badges = [...view.target.querySelectorAll('span[title]')]
      .map((node) => node.getAttribute('title'))
      .filter((title) => title === 'server-driven' || title === 'DOM CustomEvent');
    expect(badges).toContain('server-driven');
    expect(badges).toContain('DOM CustomEvent');
    expect(view.text()).not.toContain('livewire:navigated');
    view.unmount();
  });

  it('gives every event the event colour and its source only a glyph and a word (decision B)', async () => {
    const view = await render(EventsView, setup);
    expect(view.target.querySelector('[data-wp-events-caption]')!.textContent).toContain('Latest events');
    const rows = [...view.target.querySelectorAll('[data-wp-row]')];
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.querySelector('span.text-kind-event')!.textContent).toBe('beacon-pinged');
      expect(row.querySelector('svg.text-kind-event')).not.toBeNull();
      const source = row.querySelector('[data-wp-source]')!;
      expect(source.className).not.toContain('border');
      expect(source.className).toContain('text-text-muted');
    }
    expect(rows.map((r) => r.querySelector('[data-wp-source]')!.getAttribute('data-wp-source')).sort()).toEqual(['dom', 'server']);
    view.unmount();
  });

  it('says a filter matched nothing, rather than that nothing was captured', async () => {
    const view = await render(EventsView, () => {
      setup();
      useUiStore().eventSearch = 'no-such-event';
    });
    expect(view.target.querySelector('[data-wp-events-no-match]')).not.toBeNull();
    expect(view.text()).not.toContain('No events captured');
    view.unmount();
  });

  it('keeps Dispatch again after the payload', async () => {
    const view = await render(EventsView, () => {
      setup();
      useUiStore().selectEvent('server|beacon-pinged|1000|1');
    });
    const column = view.target.querySelector('[data-wp-dispatch-column]')!;
    expect(column.textContent).toContain('Dispatch again');
    expect(view.target.querySelector('[data-wp-event-payload]')!.nextElementSibling).toBe(column);
    expect(view.target.querySelector('[data-wp-event-summary]')!.textContent).toContain('server-driven');
    // The payload is a label over a value box.
    expect(view.target.querySelector('[data-wp-event-payload] .bg-surface-inset')!.textContent).toContain('pings');
    view.unmount();
  });

  it('opens the origin component on the shared heading, with a link to it in Components', async () => {
    const view = await render(EventsView, () => {
      setup();
      useUiStore().selectEvent('server|beacon-pinged|1000|1');
    });
    const heading = view.target.querySelector('[data-wp-event-origin] [data-wp-component-heading]')!;
    expect(heading.textContent).toContain('EventBeacon');
    expect(heading.textContent).toContain('dispatched this event');
    expect(heading.textContent).toContain('commit');
    // Where the event leads is in its content, not on the heading band.
    expect(heading.querySelector('button')).toBeNull();
    const links = view.target.querySelector('[data-wp-event-payload] [data-wp-event-links]')!;
    expect(links.querySelector('[data-wp-event-open-component]')).not.toBeNull();
    view.target.querySelector<HTMLButtonElement>('[data-wp-event-open-component]')!.click();
    await nextTick();
    expect(useUiStore().activeTab).toBe('components');
    expect(useUiStore().selectedComponentId).toBe('e1');
    view.unmount();
  });

  it('never says a component dispatched a DOM event, and gives a lifecycle event no heading', async () => {
    const dom = await render(EventsView, () => {
      setup();
      useUiStore().selectEvent('dom|beacon-pinged|2000|1');
    });
    const heading = dom.target.querySelector('[data-wp-event-origin] [data-wp-component-heading]')!;
    expect(heading.textContent).not.toContain('dispatched this event');
    expect(heading.textContent).toContain('target: window');
    expect(dom.target.querySelector('[data-wp-event-show-in-timeline]')).toBeNull();
    dom.unmount();
    const lifecycle = await render(EventsView, () => {
      setup();
      useUiStore().setShowLifecycleEvents(true);
      useUiStore().selectEvent('lifecycle|livewire:navigated|3000|1');
    });
    expect(lifecycle.target.querySelector('[data-wp-event-origin]')).toBeNull();
    expect(lifecycle.text()).toContain('This event carried no payload.');
    lifecycle.unmount();
  });

  it('in a narrow detail moves Dispatch again under the payload and the origin facts to a digest line', async () => {
    const restore = withPaneWidth(420);
    try {
      const view = await render(EventsView, () => {
        setup();
        useUiStore().selectEvent('server|beacon-pinged|1000|1');
      });
      expect(view.target.querySelector('[data-wp-event-payload]')!.nextElementSibling).toBe(view.target.querySelector('[data-wp-dispatch-column]'));
      const heading = view.target.querySelector('[data-wp-event-origin] [data-wp-component-heading]')!;
      expect(heading.textContent).not.toContain('commit');
      const digest = view.target.querySelector('[data-wp-event-digest]')!;
      expect(digest.textContent).toContain('Dispatched by');
      expect(digest.textContent).toContain('commit');
      // The links stay in the event's content at every width.
      expect(digest.querySelector('button')).toBeNull();
      const links = view.target.querySelector('[data-wp-event-payload] [data-wp-event-links]')!;
      expect(links.querySelector('[data-wp-event-show-in-timeline]')).not.toBeNull();
      expect(links.textContent).toContain('Open in Components');
      view.unmount();
    } finally {
      restore();
    }
  });

  it('labels a DOM event\'s target once in a narrow detail', async () => {
    const restore = withPaneWidth(420);
    try {
      const view = await render(EventsView, () => {
        setup();
        useUiStore().selectEvent('dom|beacon-pinged|2000|1');
      });
      const digest = view.target.querySelector('[data-wp-event-digest]')!;
      expect(digest.textContent).toContain('Target');
      expect(digest.textContent).toContain('window');
      expect(digest.textContent).not.toContain('target:');
      view.unmount();
    } finally {
      restore();
    }
  });

  it('keeps each event\'s origin on the row\'s second line at every width', async () => {
    const wide = await render(EventsView, setup);
    expect(wide.target.querySelector('[data-wp-row-origin]')).not.toBeNull();
    wide.unmount();
    const restore = withPaneWidth(320);
    try {
      const narrow = await render(EventsView, setup);
      expect(narrow.target.querySelector('[data-wp-row-origin]')).not.toBeNull();
      narrow.unmount();
    } finally {
      restore();
    }
  });


  it('reveals lifecycle rows once the toggle is on', async () => {
    const view = await render(EventsView, () => {
      setup();
      useUiStore().setShowLifecycleEvents(true);
    });
    expect(view.text()).toContain('livewire:navigated');
    view.unmount();
  });

  it('offers Dispatch again for a fully captured row', async () => {
    const view = await render(EventsView, () => {
      setup();
      useUiStore().selectEvent('server|beacon-pinged|1000|1');
    });
    const button = [...view.target.querySelectorAll('button')].find(
      (node) => node.textContent?.trim() === 'Dispatch again',
    );
    expect(button).toBeDefined();
    expect(button?.disabled).toBe(false);
    view.unmount();
  });

  it('disables Dispatch again for a truncated payload AND states the reason', async () => {
    const view = await render(EventsView, () => {
      useMirrorStore().appendEvents([
        eventDispatched(1_000, 'commit-1', 'e1', 'fat-event', {
          note: {
            __lw_stub: true,
            type: 'string',
            size: 24_576,
            path: 'note',
            reason: 'size',
          },
        }),
      ]);
      useConnectionStore().setStatus('connected');
      useUiStore().selectEvent('server|fat-event|1000|1');
    });
    const button = [...view.target.querySelectorAll('button')].find(
      (node) => node.textContent?.trim() === 'Dispatch again',
    );
    expect(button?.disabled).toBe(true);
    expect(view.text()).toContain('truncated when captured');
    view.unmount();
  });

  it('clears with a watermark rather than deleting anything from the mirror', async () => {
    const view = await render(EventsView, setup);
    const clear = [...view.target.querySelectorAll('button')].find(
      (node) => node.textContent?.trim() === 'Clear',
    )!;
    clear.click();
    await nextTick();
    expect(view.text()).toContain('No events captured');
    // The agent-mirrored history is untouched — Clear hides, it never deletes.
    expect(useMirrorStore().events).toHaveLength(eventHistory.length);
    view.unmount();
  });
});

// ---------------------------------------------------------------------------

describe('Requests view', () => {
  const withEffects = (extra: Record<string, unknown>) => () => {
    useMirrorStore().appendEvents([
      requestStart(1, 'r1', '/livewire/update', 'POST', 4_300, [], [
        {
          componentId: 'c1',
          name: 'CargoHold',
          bytes: 18_432,
          updates: { manifest: { 0: { qty: 14 } } },
          calls: [{ method: 'jettison', params: [3] }],
        },
      ]),
      requestSuccess(2, 'r1', 200, 486, 245_760, [
        {
          componentId: 'c1',
          bytes: 18_000,
          effects: { htmlBytes: 245_760, dispatches: [{ name: 'beacon-pinged', params: { pings: 4 } }] },
          ...extra,
        },
      ]),
    ]);
  };

  /** One component whose HTML effect fitted inside the capture cap whole. */
  const wholeHtml = () => {
    useMirrorStore().appendEvents([
      requestStart(1, 'r2', '/livewire/update', 'POST', 100, [], [
        { componentId: 'c1', name: 'Counter', bytes: 40 },
      ]),
      requestSuccess(2, 'r2', 200, 12, 200, [
        { componentId: 'c1', bytes: 40, effects: { htmlBytes: 24 }, htmlExcerpt: '<div wire:id="c1"></div>' },
      ]),
    ]);
  };

  const tab = async (target: HTMLElement, id: string): Promise<void> => {
    target.querySelector<HTMLButtonElement>(`[data-wp-request-tab="${id}"]`)!.click();
    await nextTick();
  };

  it('says what the request did in its list row: the component and its call', async () => {
    const view = await render(RequestsView, withEffects({}));
    const row = view.target.querySelector('[data-wp-row]')!;
    expect(row.querySelector('[data-wp-row-component]')!.textContent).toContain('CargoHold');
    expect(row.querySelector('[data-wp-row-call]')!.textContent).toContain('jettison(3)');
    expect(row.querySelector('[aria-label="Method call"]')).not.toBeNull();
    // The URI is the same on every row: it moved to the detail summary.
    expect(row.textContent).not.toContain('/livewire/update');
    view.unmount();
  });

  it('reads an update-only request as the property it synced', async () => {
    const view = await render(RequestsView, () => {
      useMirrorStore().appendEvents([
        requestStart(1, 'r1', '/livewire/update', 'POST', 100, [], [
          { componentId: 'c1', name: 'Search', bytes: 40, updates: { query: 'ab' }, calls: [{ method: '$commit', params: [] }] },
        ]),
      ]);
    });
    const row = view.target.querySelector('[data-wp-row]')!;
    expect(row.querySelector('[data-wp-row-call]')!.textContent).toContain('update query');
    expect(row.querySelector('[aria-label="Update"]')).not.toBeNull();
    expect(row.textContent).toContain('pending');
    view.unmount();
  });

  it('shows what a lazy component is mounted with, read out of its __lazyLoad call', async () => {
    const encode = (forMount: unknown): string =>
      Buffer.from(JSON.stringify({ data: { forMount, forComponent: 'App\\Livewire\\Orders\\Stats' }, memo: {}, checksum: 'x' }), 'utf8').toString('base64');
    const lazy = (forMount: unknown) => () => {
      useMirrorStore().appendEvents([
        requestStart(1, 'r1', '/livewire/update', 'POST', 100, [], [
          { componentId: 'c1', name: 'App\\Livewire\\Orders\\Stats', bytes: 40, calls: [{ method: '__lazyLoad', params: [encode(forMount)] }] },
        ]),
      ]);
    };
    const view = await render(
      RequestsView,
      lazy([{ ownerRecord: [null, { class: 'App\\Models\\Customer', key: 712, s: 'mdl' }], perPage: 10, search: '' }, { s: 'arr' }]),
    );
    // The row and the call's line name the call without its encoded argument.
    expect(view.target.querySelector('[data-wp-row] [data-wp-row-call]')!.textContent).toContain('__lazyLoad(…)');
    const sent = view.target.querySelector('[data-wp-sent]')!;
    expect(sent.textContent).toContain('__lazyLoad(…)');
    expect(sent.textContent).not.toContain('eyJ');
    // The parameters are values in the state tree, with the type the snapshot carries.
    expect(sent.querySelector('[data-wp-mount-head]')!.textContent).toContain('Mount parameters');
    const params = sent.querySelector('[data-wp-mount-params]')!;
    expect(params.textContent).toContain('ownerRecord');
    expect(params.textContent).toContain('Customer');
    expect(params.textContent).toContain('perPage');
    expect(params.textContent).toContain('10');
    expect(params.textContent).toContain('""');
    view.unmount();

    const none = await render(RequestsView, lazy([[], { s: 'arr' }]));
    expect(none.target.querySelector('[data-wp-mount-params]')!.textContent).toContain('Mounted with no parameters.');
    none.unmount();

    // A call whose argument is not that snapshot reads as any other call does.
    const other = await render(RequestsView, () => {
      useMirrorStore().appendEvents([
        requestStart(1, 'r1', '/livewire/update', 'POST', 100, [], [
          { componentId: 'c1', name: 'Stats', bytes: 40, calls: [{ method: '__lazyLoad', params: ['abc'] }] },
        ]),
      ]);
    });
    expect(other.target.querySelector('[data-wp-sent]')!.textContent).toContain('__lazyLoad("abc")');
    expect(other.target.querySelector('[data-wp-mount-head]')).toBeNull();
    other.unmount();
  });

  it('opens on Overview: the request payload under the client glyph, the response payload under the server glyph', async () => {
    const view = await render(RequestsView, withEffects({}));
    const sent = view.target.querySelector('[data-wp-sent]')!;
    const returned = view.target.querySelector('[data-wp-returned]')!;
    expect(sent.textContent).toContain('Sent');
    expect(sent.textContent).toContain('manifest.0.qty = 14');
    expect(sent.textContent).toContain('jettison(3)');
    expect(returned.textContent).toContain('Returned');
    expect(returned.textContent).toContain('beacon-pinged {"pings":4}');
    // The payload heads are words under a glyph in the kind's tint, never a fill:
    // a band is a component heading and nothing else (fresh look: the words stay ink).
    const heads = [...view.target.querySelectorAll('[data-wp-payload-head]')];
    expect(heads.map((head) => head.querySelector('svg')!.getAttribute('class')!.includes('text-kind-'))).toEqual([true, true]);
    expect(heads.some((head) => /\bbg-/.test(head.className))).toBe(false);
    // An update reads in the state tree's colours; a dispatched event's name in the event tint.
    const update = sent.querySelector('[data-wp-update-line]')!;
    expect(update.querySelector('.text-value-prop')!.textContent).toBe('manifest.0.qty');
    expect(update.querySelector('.text-value-number')!.textContent).toBe('14');
    expect(returned.querySelector('[data-wp-dispatched-line] .text-kind-event')!.textContent).toBe('beacon-pinged');
    // The HTML is counted here and shown once, in Response — never twice.
    expect(returned.querySelector('[data-wp-html-effect]')!.textContent).toContain('240 KB');
    expect(view.text()).not.toContain('morph fragment capped');
    expect(view.text()).not.toContain('<div wire:id');
    view.unmount();
  });

  it('makes a returned effect expandable instead of summarising it away', async () => {
    const view = await render(
      RequestsView,
      withEffects({ effects: { htmlBytes: 245_760, returns: [{ ok: true, rows: [1, 2] }] } }),
    );
    expect(view.text()).toContain('Array(1)');
    expect(view.text()).not.toContain('ok');
    const caret = [...view.target.querySelectorAll('button')].find(
      (node) => node.getAttribute('aria-label') === 'Expand returns',
    );
    expect(caret).toBeDefined();
    caret!.click();
    await nextTick();
    expect(view.text()).toContain('Object{2}');
    view.unmount();
  });

  it('leads Overview with a digest of what changed, linking to Changes', async () => {
    const view = await render(RequestsView, () => {
      useMirrorStore().appendEvents([
        requestStart(1, 'r1', '/livewire/update', 'POST', 100, [], [{ componentId: 'c1', name: 'Hold', bytes: 40, data: { crates: 1, note: 'a' } }]),
        requestSuccess(2, 'r1', 200, 12, 200, [{ componentId: 'c1', bytes: 40, data: { crates: 2, note: 'a' } }]),
      ]);
    });
    const digest = view.target.querySelector('[data-wp-digest-changed]')!;
    expect(digest.textContent).toContain('crates');
    expect(digest.textContent).not.toContain('note');
    [...digest.querySelectorAll('button')].find((b) => b.textContent?.includes('Changes'))!.click();
    await nextTick();
    expect(view.target.querySelector('[data-wp-changes]')).not.toBeNull();
    view.unmount();
  });

  it('says when a changed value is shortened, and how long it is whole; masked, it copies what is shown', async () => {
    const before = `<p>${'a'.repeat(200)}</p>`;
    const after = `<p>${'a'.repeat(199)}b</p>`;
    const view = await render(RequestsView, () => {
      useMirrorStore().appendEvents([
        requestStart(1, 'r1', '/livewire/update', 'POST', 100, [], [{ componentId: 'c1', name: 'Mailer', bytes: 40, data: { body: before } }]),
        requestSuccess(2, 'r1', 200, 12, 200, [{ componentId: 'c1', bytes: 40, data: { body: after } }]),
      ]);
      useUiStore().selectRequest('r1');
    });
    await tab(view.target, 'changes');
    const details = view.target.querySelector('[data-wp-change-details]')!;
    // The two values differ only past the cut: shown, they look the same.
    const shown = [...details.querySelectorAll('[data-wp-change-side]')].map((side) => side.querySelector('span')!.textContent);
    expect(shown[0]).toBe(shown[1]);
    expect([...details.querySelectorAll('[data-wp-change-shortened]')].map((note) => note.textContent)).toEqual([
      `shortened here · ${before.length} characters in all`,
      `shortened here · ${after.length} characters in all`,
    ]);
    expect(details.querySelectorAll('[data-wp-change-copy]')).toHaveLength(2);

    useUiStore().setMaskValues(true);
    await nextTick();
    const masked = [...details.querySelectorAll('[data-wp-change-copy]')];
    expect(masked.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Copy the sent value of body as shown, masked',
      'Copy the returned value of body as shown, masked',
    ]);
    // Masked, the length is not said either.
    expect(details.querySelector('[data-wp-change-shortened]')).toBeNull();
    view.unmount();
  });

  it('shows Changes by property, with before and after, and keeps the sub-tab for the next request', async () => {
    const view = await render(RequestsView, () => {
      useMirrorStore().appendEvents([
        requestStart(1, 'r1', '/livewire/update', 'POST', 100, [], [{ componentId: 'c1', name: 'Hold', bytes: 40, data: { crates: 1 } }]),
        requestSuccess(2, 'r1', 200, 12, 200, [{ componentId: 'c1', bytes: 40, data: { crates: 2 } }]),
        requestStart(3, 'r2', '/livewire/update', 'POST', 100, [], [{ componentId: 'c1', name: 'Hold', bytes: 40, data: { crates: 2 } }]),
        requestSuccess(4, 'r2', 200, 12, 200, [{ componentId: 'c1', bytes: 40, data: { crates: 2 } }]),
      ]);
      useUiStore().selectRequest('r1');
    });
    expect(view.target.querySelector('[data-wp-change-count]')!.textContent).toContain('~1');
    await tab(view.target, 'changes');
    const rowEl = view.target.querySelector('[data-wp-change-row]')!;
    expect(rowEl.textContent).toContain('~');
    expect(rowEl.textContent).toContain('changed');
    expect(rowEl.textContent).toContain('crates');
    expect(rowEl.textContent).toContain('1');
    expect(rowEl.textContent).toContain('2');
    expect(view.target.querySelector('[data-wp-change-details]')!.textContent).toContain('crates');
    // Each side of the selected change copies whole, for a diff viewer.
    const copies = [...view.target.querySelectorAll('[data-wp-change-details] [data-wp-change-copy]')];
    expect(copies.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Copy the whole sent value of crates',
      'Copy the whole returned value of crates',
    ]);
    expect(view.target.querySelector('[data-wp-change-shortened]')).toBeNull();
    // The last sub-tab used is kept for the next request selected.
    useUiStore().selectRequest('r2');
    await nextTick();
    expect(view.target.querySelector('[data-wp-changes]')!.textContent).toContain('Nothing changed');
    view.unmount();
  });

  it('opens one record of a filled collection to start, and each of the others on click', async () => {
    const view = await render(RequestsView, () => {
      const records = [1, 2, 3].map((id) => [{ id, name: `v${id}` }, { s: 'arr' }]);
      useMirrorStore().appendEvents([
        requestStart(1, 'r1', '/livewire/update', 'POST', 100, [], [{ componentId: 'c1', name: 'Board', bytes: 40, data: { found: [[], { s: 'arr' }] } as never }]),
        requestSuccess(2, 'r1', 200, 12, 200, [{ componentId: 'c1', bytes: 40, data: { found: [records, { s: 'arr' }] } as never }]),
      ]);
    });
    await tab(view.target, 'changes');
    // No Properties | Values switch: Details is the one way to read a change.
    expect([...view.target.querySelectorAll('button')].some((b) => /^(Properties|Values) \d+/.test(b.textContent?.trim() ?? ''))).toBe(false);
    const toggles = view.target.querySelectorAll<HTMLButtonElement>('[data-wp-record-toggle]');
    expect([...toggles].map((t) => t.getAttribute('aria-expanded'))).toEqual(['true', 'false', 'false']);
    expect(view.target.querySelectorAll('[data-wp-record-value]')).toHaveLength(2);
    toggles[2]!.click();
    await nextTick();
    expect(view.target.querySelectorAll('[data-wp-record-value]')).toHaveLength(4);
    toggles[0]!.click();
    await nextTick();
    expect(view.target.querySelectorAll('[data-wp-record-value]')).toHaveLength(2);
    view.unmount();
  });

  it('opens every sub-tab with the same component heading: icon, name, short id', async () => {
    const view = await render(RequestsView, () => {
      useMirrorStore().appendEvents([
        requestStart(1, 'r1', '/livewire/update', 'POST', 100, [], [{ componentId: 'c1abcdefg', name: 'Hold', bytes: 40, data: { crates: 1 } }]),
        requestSuccess(2, 'r1', 200, 12, 200, [{ componentId: 'c1abcdefg', bytes: 40, data: { crates: 2 }, effects: { htmlBytes: 24 }, htmlExcerpt: '<div></div>' }]),
      ]);
    });
    for (const id of ['overview', 'changes', 'response']) {
      await tab(view.target, id);
      const heading = view.target.querySelector('[data-wp-component-heading]')!;
      expect(heading.textContent, id).toContain('Hold');
      expect(heading.textContent, id).toContain('c1abcd');
      // Every heading sits on the same band, apart from the value boxes below it.
      expect(heading.className, id).toContain('bg-surface-band');
    }
    view.unmount();
  });

  it('stacks a pooled request\'s components in Overview and Response, and reads an event answered as "on <event>"', async () => {
    const answer = (id: string, name: string) => ({
      componentId: id, name, bytes: 40, calls: [{ method: '__dispatch', params: ['beacon-pinged', { at: 'now' }] }],
    });
    const view = await render(RequestsView, () => {
      useMirrorStore().appendEvents([
        requestStart(1, 'r1', '/livewire/update', 'POST', 100, [], [answer('c1aaaaaa', 'beacon-relay'), answer('c2bbbbbb', 'event-beacon')] as never),
        requestSuccess(2, 'r1', 200, 12, 200, [
          { componentId: 'c1aaaaaa', bytes: 40, effects: { htmlBytes: 10 }, htmlExcerpt: '<div>relay</div>' },
          { componentId: 'c2bbbbbb', bytes: 40, effects: { htmlBytes: 11 }, htmlExcerpt: '<div>beacon</div>' },
        ]),
      ]);
    });
    const row = view.target.querySelector('[data-wp-row]')!;
    expect(row.querySelector('[data-wp-row-call]')!.textContent).toContain('on beacon-pinged');
    expect(row.querySelector('[aria-label="Event answered"]')).not.toBeNull();
    const headings = () => [...view.target.querySelectorAll('[data-wp-component-heading]')].map((h) => h.textContent ?? '');
    expect(headings()).toHaveLength(2);
    expect(headings()[0]).toContain('beacon-relay');
    expect(headings()[1]).toContain('event-beacon');
    expect([...view.target.querySelectorAll('[data-wp-call-line]')].map((l) => l.textContent?.trim())).toEqual([
      'on beacon-pinged {"at":"now"}',
      'on beacon-pinged {"at":"now"}',
    ]);
    await tab(view.target, 'response');
    expect(view.target.querySelectorAll('[data-wp-response-component]')).toHaveLength(2);
    expect(view.text()).toContain('<div>relay</div>');
    expect(view.text()).toContain('<div>beacon</div>');
    view.unmount();
  });

  it('shows the HTML once, in Response, with an honest size line', async () => {
    const withExcerpt = await render(RequestsView, withEffects({ htmlExcerpt: '<div wire:id="c1"></div>' }));
    await tab(withExcerpt.target, 'response');
    expect(withExcerpt.text()).toContain('showing the first 24 B of 240 KB');
    expect(withExcerpt.text()).toContain('<div wire:id="c1"></div>');
    withExcerpt.unmount();

    const whole = await render(RequestsView, wholeHtml);
    await tab(whole.target, 'response');
    expect(whole.text()).toContain('complete response HTML · 24 B');
    expect(whole.text()).not.toContain('showing the first');
    whole.unmount();
  });

  it('gives the URI the summary line, with the full string in its tooltip and a copy button', async () => {
    const view = await render(RequestsView, withEffects({}));
    const line = [...view.target.querySelectorAll('span[title]')].find(
      (node) => node.getAttribute('title') === 'POST /livewire/update',
    );
    expect(line?.textContent?.trim()).toBe('POST /livewire/update');
    expect(view.target.querySelector('[data-wp-request-summary] button[aria-label="Copy request URI"]')).not.toBeNull();
    view.unmount();
  });

  it('warns about a large payload under the summary only when one direction met the threshold', async () => {
    const quiet = await render(RequestsView, wholeHtml);
    expect(quiet.text()).not.toContain('Large payload');
    quiet.unmount();

    const loud = await render(RequestsView, () => {
      useMirrorStore().appendEvents([
        requestStart(1, 'r9', '/livewire/update', 'POST', 200_000, [], [{ componentId: 'c1', name: 'CargoHold', bytes: 200_000 }]),
        requestSuccess(2, 'r9', 200, 12, 200, [{ componentId: 'c1', bytes: 40, effects: {} }]),
      ]);
    });
    expect(loud.text()).toContain('large payload');
    expect(loud.text()).toContain('Large payload — one direction met the 100 KB threshold');
    // One full-bleed strip, in the warning tone.
    expect(loud.target.querySelector('[data-wp-banner]')!.className).toContain('bg-status-warning-bg');
    expect(loud.target.querySelector('[data-wp-row] [aria-label="Large payload"]')).not.toBeNull();
    loud.unmount();
  });

  it('offers a copy button whose label names the excerpt when bounded', async () => {
    const bounded = await render(RequestsView, withEffects({ htmlExcerpt: '<div wire:id="c1"></div>' }));
    await tab(bounded.target, 'response');
    expect(bounded.target.querySelector('button[aria-label="Copy the captured HTML excerpt"]')).not.toBeNull();
    bounded.unmount();

    const whole = await render(RequestsView, wholeHtml);
    await tab(whole.target, 'response');
    expect(whole.target.querySelector('button[aria-label="Copy the response HTML"]')).not.toBeNull();
    expect(whole.target.querySelector('button[aria-label="Copy the captured HTML excerpt"]')).toBeNull();
    whole.unmount();
  });

  it('opens Response with redirect and download only when the runtime provided them', async () => {
    const plain = await render(RequestsView, withEffects({}));
    await tab(plain.target, 'response');
    expect(plain.text()).not.toContain('A redirect was returned');
    expect(plain.text()).not.toContain('A file download was returned');
    plain.unmount();

    const view = await render(
      RequestsView,
      withEffects({ redirect: '/inventory', redirectUsingNavigate: true, download: { name: 'manifest.csv', contentType: 'text/csv' } }),
    );
    await tab(view.target, 'response');
    expect(view.text()).toContain('A redirect was returned');
    expect(view.text()).toContain('/inventory');
    expect(view.text()).toContain('via navigate');
    expect(view.text()).toContain('manifest.csv');
    expect(view.text()).toContain('text/csv');
    view.unmount();
  });

  it('soft-wraps the response excerpt rather than scrolling it sideways', async () => {
    const view = await render(RequestsView, withEffects({ htmlExcerpt: '<div wire:id="c1"></div>' }));
    await tab(view.target, 'response');
    const pre = view.target.querySelector('pre')!;
    expect(pre.className).toContain('whitespace-pre-wrap');
    expect(pre.className).toContain('[overflow-wrap:anywhere]');
    view.unmount();
  });

  it('has no Server sub-tab on a page that never carried companion data', async () => {
    const view = await render(RequestsView, withEffects({}));
    expect(view.target.querySelector('[data-wp-request-tab="server"]')).toBeNull();
    expect(view.target.querySelectorAll('[data-wp-request-tab]')).toHaveLength(3);
    view.unmount();
  });

  it('becomes one select below 400 px of pane, keeping every sub-tab', async () => {
    const restore = withPaneWidth(380);
    const view = await render(RequestsView, withEffects({}));
    await nextTick();
    const select = view.target.querySelector<HTMLSelectElement>('[data-wp-request-tab-select]')!;
    expect([...select.options].map((o) => o.value)).toEqual(['overview', 'changes', 'response']);
    view.unmount();
    restore();
  });

  it('flags a slow request at the threshold pref, and not below it', async () => {
    const slow = await render(RequestsView, () => {
      withEffects({})();
      useUiStore().setSlowRequestMs(400);
    });
    expect(slow.target.querySelector('[aria-label="Slower than 400 ms"]')).not.toBeNull();
    slow.unmount();

    const fast = await render(RequestsView, () => {
      withEffects({})();
      useUiStore().setSlowRequestMs(1000);
    });
    expect(fast.target.querySelector('[aria-label="Slower than 1000 ms"]')).toBeNull();
    fast.unmount();
  });
});

describe('Diagnostics version row', () => {
  // The major is detected by capability. The RELEASE is a separate row,
  // resolved from the bundle's byte length (ADR-0010) — and with no size
  // reported it must say so rather than implying the major is the whole answer.
  it('shows the major, and reports the release unidentified without a size', async () => {
    const view = await render(DiagnosticsView, () => {
      useMirrorStore().livewireVersion = 4;
    });
    expect(view.text()).toContain('v4');
    expect(view.text()).toContain('Livewire release');
    expect(view.text()).toContain('not identified');
    // The cause it actually observed, not the one that sounds similar.
    expect(view.text()).toContain('this page reported no bundle size');
    expect(view.text()).not.toContain('matches none of the');
    view.unmount();
  });

  // Firefox 140 ESR reports the gzipped length; the panel must not present
  // that as a gap in its own dictionary.
  it('reports an impossibly small size as an unusable reading, not a missing release', async () => {
    const view = await render(DiagnosticsView, () => {
      useMirrorStore().setAnnounce({ sessionId: 's', livewireVersion: 3, bundleBytes: 78_665 });
    });
    expect(view.text()).toContain('not identified');
    expect(view.text()).toContain('78,665');
    expect(view.text()).toContain('below the smallest known bundle');
    // The remedy travels with the finding — a dead end is not a diagnosis.
    expect(view.text()).toContain('reload with the cache disabled');
    expect(view.text()).not.toContain('matches none of the');
    view.unmount();
  });

  it('says a size matched nothing, and shows the size, when one did arrive', async () => {
    const view = await render(DiagnosticsView, () => {
      useMirrorStore().setAnnounce({
        sessionId: 's',
        livewireVersion: 4,
        bundleBytes: 1_234_567,
      });
    });
    expect(view.text()).toContain('not identified');
    expect(view.text()).toContain('1,234,567 bytes matches none of the');
    expect(view.text()).not.toContain('reported no bundle size');
    view.unmount();
  });

  it('names the release when the bundle size resolves to exactly one', async () => {
    const view = await render(DiagnosticsView, () => {
      const mirror = useMirrorStore();
      // Livewire 4.4.2's unminified bundle, from the shipped dictionary.
      mirror.setAnnounce({
        sessionId: 's',
        livewireVersion: 4,
        alpineVersion: '3.16.3',
        bundleBytes: 590_308,
      });
    });
    expect(view.text()).toContain('4.4.2');
    expect(view.text()).toContain('identified from the bundle it loaded');
    view.unmount();
  });

  // Byte-identical releases are one runtime under several numbers; naming a
  // member would be the guess ADR-0010 exists to prevent.
  it('renders byte-identical releases as a range', async () => {
    const view = await render(DiagnosticsView, () => {
      useMirrorStore().setAnnounce({
        sessionId: 's',
        livewireVersion: 3,
        alpineVersion: '3.15.4',
        // 3.7.5-3.7.9 ship one file.
        bundleBytes: 358_252,
      });
    });
    expect(view.text()).toContain('3.7.5–3.7.9');
    expect(view.text()).toContain('identical bundle');
    view.unmount();
  });

  it('shows no release row at all for a runtime with no adapter', async () => {
    const view = await render(DiagnosticsView, () => {
      useMirrorStore().livewireVersion = 'legacy';
    });
    expect(view.text()).not.toContain('Livewire release');
    view.unmount();
  });

  it('marks a legacy runtime as detection-only', async () => {
    const view = await render(DiagnosticsView, () => {
      useMirrorStore().livewireVersion = 'legacy';
    });
    expect(view.text()).toContain('v2 or older');
    expect(view.text()).toContain('detection only');
    view.unmount();
  });

  it('says nothing about a version it never detected', async () => {
    const view = await render(DiagnosticsView, () => {});
    expect(view.text()).toContain('not detected');
    expect(view.text()).not.toContain('Livewire release');
    view.unmount();
  });

  it('shows Alpine EXACTLY, because Alpine actually publishes it', async () => {
    const view = await render(DiagnosticsView, () => {
      useMirrorStore().setAnnounce({
        sessionId: 's',
        livewireVersion: 4,
        alpineVersion: '3.15.12',
      });
    });
    expect(view.text()).toContain('Alpine version');
    expect(view.text()).toContain('3.15.12');
    view.unmount();
  });

  it('keeps an Alpine version an earlier announce established', async () => {
    const view = await render(DiagnosticsView, () => {
      const mirror = useMirrorStore();
      mirror.setAnnounce({ sessionId: 's', livewireVersion: 4, alpineVersion: '3.15.12' });
      // A re-announce before Alpine reloads carries no version; it must not
      // erase the one we already know.
      mirror.setAnnounce({ sessionId: 's', livewireVersion: 4 });
    });
    expect(view.text()).toContain('3.15.12');
    view.unmount();
  });
});

describe('Diagnostics connection log', () => {
  it('lists the newest entry first, like every other list in the panel', async () => {
    const view = await render(DiagnosticsView, () => {
      const connection = useConnectionStore();
      connection.log('oldest');
      connection.log('middle');
      connection.log('newest');
    });
    const text = view.text();
    expect(text.indexOf('newest')).toBeLessThan(text.indexOf('middle'));
    expect(text.indexOf('middle')).toBeLessThan(text.indexOf('oldest'));
    // Presentation only — the store itself stays append-only.
    expect(useConnectionStore().lifecycle.map((entry) => entry.text)).toEqual([
      'oldest',
      'middle',
      'newest',
    ]);
    view.unmount();
  });

  it('logs a wire:navigate visit once, from the agent\'s event, with its path — masked, without the query string', async () => {
    const view = await render(DiagnosticsView, () => {
      const connection = useConnectionStore();
      connection.logNavigations([pageNavigated(1_000, '/dashboard?tab=dues'), pageNavigated(2_000)]);
      // A re-sync replays the buffer: nothing is logged twice.
      expect(connection.logNavigations([pageNavigated(1_000, '/dashboard?tab=dues'), pageNavigated(2_000)])).toBe(0);
      expect(connection.logNavigations([pageNavigated(3_000, '/members')])).toBe(1);
    });
    const connection = useConnectionStore();
    // Each line carries the time the visit happened, not the time it was logged.
    expect(connection.lifecycle.map((entry) => [entry.ts, entry.path ?? null])).toEqual([
      [1_000, '/dashboard?tab=dues'],
      [2_000, null],
      [3_000, '/members'],
    ]);
    const entries = () => [...view.target.querySelectorAll('[data-wp-log-entry]')].map((row) => row.textContent!.replace(/\s+/g, ' ').trim());
    // Newest first.
    expect(entries()[0]).toMatch(/page navigated · \/members$/);
    expect(entries()[1]).toMatch(/page navigated$/);
    expect(entries()[2]).toMatch(/page navigated · \/dashboard\?tab=dues$/);
    useUiStore().setMaskValues(true);
    await nextTick();
    expect(entries()[2]).toMatch(/page navigated · \/dashboard\?•••$/);

    connection.logSessionReplaced('/login');
    await nextTick();
    expect(entries()[0]).toMatch(/session replaced — page fully reloaded · \/login$/);
    view.unmount();
  });

  it('starts over when the tab moves to another site, and says which', async () => {
    const view = await render(DiagnosticsView, () => {
      const connection = useConnectionStore();
      connection.logSync(1, 'batches');
      connection.logNavigations([pageNavigated(1_000, '/login'), pageNavigated(2_000, '/dashboard')]);
      connection.logSync(4, 'batches');
      connection.startOver('https://other.test', '/?ref=mail');
      connection.logSync(1, 'batches');
    });
    const lines = () => [...view.target.querySelectorAll('[data-wp-log-entry]')].map((row) => row.textContent!.replace(/\s+/g, ' ').trim());
    // Nothing of the previous site is left: its paths would read as this one's.
    expect(lines()).toHaveLength(2);
    expect(lines()[1]).toMatch(/site changed — the log starts over · https:\/\/other\.test\/\?ref=mail$/);
    expect(lines()[0]).toMatch(/synced \(throughSeq 1\)$/);
    expect(view.text()).not.toContain('/dashboard');
    useUiStore().setMaskValues(true);
    await nextTick();
    expect(lines()[1]).toMatch(/https:\/\/other\.test\/\?•••$/);
    view.unmount();
  });

  it('counts a run of syncs on one line, whatever their batch numbers, and ends the run at anything else', async () => {
    const view = await render(DiagnosticsView, () => {
      const connection = useConnectionStore();
      connection.logSync(1, 'batches');
      // The panel's own re-read after each sync is a batch: the number moves
      // on an idle page, and the run is still one line.
      connection.logSync(5, 'batches');
      connection.logSync(6, 'batches');
      connection.log('manual retry');
      connection.logSync(6, 'batches');
    });
    const connection = useConnectionStore();
    expect(connection.lifecycle.map((entry) => [entry.text, entry.sync?.times ?? null])).toEqual([
      ['synced (throughSeq 6)', 3],
      ['manual retry', null],
      ['synced (throughSeq 6)', 1],
    ]);
    const run = connection.lifecycle[0]!;
    expect(run.ts).toBeGreaterThanOrEqual(run.sync!.since);

    const lines = () => [...view.target.querySelectorAll('[data-wp-log-entry]')].map((row) => row.textContent!.replace(/\s+/g, ' ').trim());
    expect(lines()).toHaveLength(3);
    // Only the repeated line says how often and since when.
    expect(lines().filter((line) => /synced \(throughSeq 6\) · 3 times since \d\d:\d\d:\d\d$/.test(line))).toHaveLength(1);
    expect(view.target.querySelectorAll('[data-wp-log-repeats]')).toHaveLength(1);

    connection.logSync(7, 'batches');
    await nextTick();
    expect(lines()).toHaveLength(3);
    expect(lines()[0]).toMatch(/synced \(throughSeq 7\) · 2 times since/);
    view.unmount();
  });

  it('carries a hint as the row tooltip, and leaves plain lines untouched', async () => {
    const view = await render(DiagnosticsView, () => {
      const connection = useConnectionStore();
      connection.log('synced (throughSeq 5)', 'batches, not events');
      connection.log('page navigated');
    });
    const rows = [...view.target.querySelectorAll('span[title]')].map((node) =>
      node.getAttribute('title'),
    );
    expect(rows).toContain('batches, not events');
    // A line with nothing to explain must not render an empty tooltip.
    const plain = [...view.target.querySelectorAll('span')].find(
      (node) => node.textContent === 'page navigated',
    );
    expect(plain?.hasAttribute('title')).toBe(false);
    view.unmount();
  });
});

describe('Timeline — a commit with no request link (M6.5 R6)', () => {
  const commit = [commitStart(1, 'k1', 'c1', 'invoice-form'), commitSuccess(3, 'k1', 'c1', 2)];
  const request = (commitIds?: string[]) => [
    requestStart(2, 'r1', '/update', 'POST', 1, [], [{ componentId: 'c1', bytes: 1, ...(commitIds ? { commitIds } : {}) }], false),
    requestSuccess(3, 'r1', 200, 1, 1, [{ componentId: 'c1', bytes: 1 }], false),
  ];
  const mount = (events: NormalizedEvent[]) => render(TimelineView, () => useMirrorStore().appendEvents(events));

  it('says why where the link would be when the page reports no linkage', async () => {
    const view = await mount([...commit, ...request()]);
    const marker = view.target.querySelector('[data-wp-no-request-link]')!;
    expect(marker.textContent).toBe('no request link');
    expect(marker.getAttribute('title')).toContain('does not report which request carried a commit');
    expect(view.text()).not.toContain('Open request');
    view.unmount();
  });

  it('links instead when the runtime reported it, and says nothing before any request completed', async () => {
    const linked = await mount([...commit, ...request(['k1'])]);
    expect(linked.text()).toContain('Open request');
    expect(linked.target.querySelector('[data-wp-no-request-link]')).toBeNull();
    linked.unmount();
    const early = await mount(commit);
    expect(early.target.querySelector('[data-wp-no-request-link]')).toBeNull();
    early.unmount();
  });
});

describe('Events — an event\'s origin, linked (M6.5)', () => {
  const ping = (linked: boolean) => [
    commitStart(1, 'k1abcdef', 'c1', 'event-beacon'),
    actionStart(1, 'a1', 'c1', 'ping', 'k1abcdef', []),
    requestStart(2, 'r1', '/livewire/update', 'POST', 10, [], [{ componentId: 'c1', bytes: 10, ...(linked ? { commitIds: ['k1abcdef'] } : {}) }], false),
    requestSuccess(3, 'r1', 200, 5, 10, [{ componentId: 'c1', bytes: 10 }], false),
    commitSuccess(4, 'k1abcdef', 'c1', 5),
    eventDispatched(4, 'k1abcdef', 'c1', 'beacon-pinged', { at: 'now' }),
  ];

  it('names the commit and its call, and opens its request and its Timeline row', async () => {
    const view = await render(EventsView, () => useMirrorStore().appendEvents(ping(true)));
    view.target.querySelector<HTMLButtonElement>('[data-wp-row]')!.click();
    await nextTick();
    const line = view.target.querySelector('[data-wp-event-origin]')!;
    expect(line.textContent).toContain('commit k1abcd');
    expect(line.textContent).toContain('ping()');
    view.target.querySelector<HTMLButtonElement>('[data-wp-event-open-request]')!.click();
    await nextTick();
    expect(useUiStore().activeTab).toBe('requests');
    expect(useUiStore().selectedRequestId).toBe('r1');
    view.target.querySelector<HTMLButtonElement>('[data-wp-event-show-in-timeline]')!.click();
    await nextTick();
    expect(useUiStore().activeTab).toBe('timeline');
    expect(useUiStore().selectedTimelineKey).toBe('commit:k1abcdef');
    view.unmount();
  });

  it('says why there is no request link on a page that reports none (Livewire 3)', async () => {
    const view = await render(EventsView, () => useMirrorStore().appendEvents(ping(false)));
    view.target.querySelector<HTMLButtonElement>('[data-wp-row]')!.click();
    await nextTick();
    expect(view.target.querySelector('[data-wp-event-open-request]')).toBeNull();
    expect(view.target.querySelector('[data-wp-event-no-request-link]')).not.toBeNull();
    expect(view.target.querySelector('[data-wp-event-show-in-timeline]')).not.toBeNull();
    view.unmount();
  });

  it('points the commit out in the Timeline, turning the commits filter on if needed', async () => {
    const view = await render(TimelineView, () => {
      useMirrorStore().appendEvents(ping(true));
      const ui = useUiStore();
      if (ui.isTimelineKindOn('commits')) ui.toggleTimelineKind('commits');
      ui.showInTimeline('k1abcdef');
    });
    await nextTick();
    const row = view.target.querySelector('[data-wp-commit-row="k1abcdef"]')!;
    expect(row).not.toBeNull();
    expect(row.className).toContain('bg-surface-selected');
    view.unmount();
  });
});

describe('Timeline — the panel-wide row grammar (M6.6)', () => {
  const events: NormalizedEvent[] = [
    pageNavigated(1),
    commitStart(2, 'k1', 'c1', 'invoice-form'),
    eventDispatched(3, 'k1', 'c1', 'saved', { id: 1 }),
    commitSuccess(4, 'k1', 'c1', 2),
    morphDone(5, 'c1', 3),
  ];
  const mount = () => render(TimelineView, () => useMirrorStore().appendEvents(events));

  it('says where a navigation landed, with the query string hidden while values are masked', async () => {
    const view = await render(TimelineView, () => useMirrorStore().appendEvents([pageNavigated(1, '/members?page=2')]));
    const path = () => view.target.querySelector('[data-wp-boundary] [data-wp-boundary-path]')!;
    expect(path().textContent).toBe('/members?page=2');
    useUiStore().setMaskValues(true);
    await nextTick();
    expect(path().textContent).toBe('/members?•••');
    view.unmount();
  });

  it('reads a boundary as a navigation, dispatches in the event colour, and draws no pills', async () => {
    const view = await mount();
    expect(view.target.querySelector('[data-wp-boundary]')!.textContent).toContain('navigation');
    // No path said, none shown.
    expect(view.target.querySelector('[data-wp-boundary-path]')).toBeNull();
    expect(view.text()).not.toContain('page navigated');
    const dispatch = view.target.querySelector('[data-wp-dispatch-row]')!;
    expect(dispatch.querySelector('span.text-kind-event')!.textContent).toBe('saved');
    // The old outlined morph / unlinked pills are gone: a muted word in the slot.
    const morph = [...view.target.querySelectorAll('span')].find((n) => n.textContent === 'morph')!;
    expect(morph.className).not.toContain('border');
    view.unmount();
  });

  it('reads a dispatched event as every event: name in the event tint, then its source as a glyph and a word', async () => {
    const view = await mount();
    const dispatch = view.target.querySelector('[data-wp-dispatch-row]')!;
    expect(dispatch.querySelector('[data-wp-source]')!.getAttribute('data-wp-source')).toBe('server');
    expect(dispatch.textContent).not.toContain('dispatched');
    view.unmount();
  });

  it('opens no Details until a row is picked, and closes them again', async () => {
    const view = await mount();
    expect(view.target.querySelector('[data-wp-timeline-details]')).toBeNull();
    const row = view.target.querySelector<HTMLElement>('[data-wp-commit-row="k1"]')!;
    row.click();
    await nextTick();
    expect(row.className).toContain('bg-surface-selected');
    expect(useUiStore().selectedTimelineKey).toBe('commit:k1');
    const details = view.target.querySelector('[data-wp-timeline-details]')!;
    expect(details.querySelector('[data-wp-timeline-details-what]')!.textContent).toBe('commit · invoice-form');
    // A commit lists what it carried; each opens its own details.
    expect(details.querySelector('[data-wp-timeline-commit-events]')!.textContent).toContain('saved');
    details.querySelector<HTMLButtonElement>('[data-wp-timeline-details-close]')!.click();
    await nextTick();
    expect(view.target.querySelector('[data-wp-timeline-details]')).toBeNull();
    expect(useUiStore().selectedTimelineKey).toBeNull();
    view.unmount();
  });

  it('shows a dispatched event whole in the Details: its payload as a tree, its commit, its links', async () => {
    const view = await mount();
    view.target.querySelector<HTMLElement>('[data-wp-dispatch-row]')!.click();
    await nextTick();
    const details = view.target.querySelector('[data-wp-timeline-details]')!;
    expect(details.querySelector('[data-wp-timeline-details-what]')!.textContent).toBe('event · saved');
    const value = details.querySelector('[data-wp-timeline-value]')!;
    expect(value.textContent).toContain('Payload');
    expect(value.querySelector('.bg-surface-inset')!.textContent).toContain('id');
    expect(details.textContent).toContain('dispatched this event');
    // Its commit is one click away, inside the Details.
    details.querySelector<HTMLButtonElement>('[data-wp-timeline-to-commit]')!.click();
    await nextTick();
    expect(useUiStore().selectedTimelineKey).toBe('commit:k1');
    view.unmount();
  });

  it('leads from an event in the Details to the same event in Events', async () => {
    const view = await mount();
    const ui = useUiStore();
    ui.setTab('timeline');
    view.target.querySelector<HTMLElement>('[data-wp-dispatch-row]')!.click();
    await nextTick();
    ui.eventSearch = 'something else';
    view.target.querySelector<HTMLButtonElement>('[data-wp-timeline-open-event]')!.click();
    expect(ui.activeTab).toBe('events');
    expect(ui.selectedEventKey).toBe('server|saved|3|1');
    expect(ui.eventSearch).toBe('');
    // And back again, to the row it was followed from.
    ui.goBack();
    expect(ui.activeTab).toBe('timeline');
    expect(ui.selectedTimelineKey).toBe('dispatch:0:k1');
    view.unmount();
  });

  it('masks the Details as the row is masked, and gives a morph its facts and no value box', async () => {
    const view = await render(TimelineView, () => {
      useMirrorStore().appendEvents(events);
      useUiStore().setMaskValues(true);
    });
    view.target.querySelector<HTMLElement>('[data-wp-dispatch-row]')!.click();
    await nextTick();
    const value = view.target.querySelector('[data-wp-timeline-value] .bg-surface-inset')!;
    expect(value.textContent).toContain(MASK_GLYPH);
    expect(value.textContent).not.toContain('1');
    view.target.querySelector<HTMLElement>('[data-wp-timeline-row="morph"]')!.click();
    await nextTick();
    const details = view.target.querySelector('[data-wp-timeline-details]')!;
    expect(details.querySelector('[data-wp-timeline-details-what]')!.textContent).toBe('morph · c1');
    expect(details.querySelector('[data-wp-timeline-value]')).toBeNull();
    view.unmount();
  });

  it('moves the pick with the arrow keys, nested rows included, and closes on Escape', async () => {
    const view = await mount();
    const list = view.target.querySelector<HTMLElement>('[data-wp-row]')!.parentElement!.parentElement!;
    const rows = [...view.target.querySelectorAll<HTMLElement>('[data-wp-row]')];
    // Newest first: the morph, then the commit, then its dispatched event.
    expect(rows.map((row) => row.getAttribute('data-wp-timeline-row') ?? 'nested')).toEqual(['morph', 'commit', 'nested']);
    rows[0]!.click();
    await nextTick();
    rows[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    rows[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(useUiStore().selectedTimelineKey).toBe('dispatch:0:k1');
    rows[2]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(useUiStore().selectedTimelineKey).toBeNull();
    expect(list).not.toBeNull();
    view.unmount();
  });

  it('makes the filter chips the legend of the stream: each carries its row glyph and keeps the check', async () => {
    const view = await mount();
    const chips = [...view.target.querySelectorAll('[data-wp-timeline-kinds] button')];
    expect(chips.map((chip) => chip.getAttribute('aria-label'))).toEqual(['commits', 'actions', 'morphs', 'events', 'DOM', 'lifecycle']);
    // On: the check and the glyph; off (lifecycle, by default): the glyph alone.
    expect(chips.map((chip) => chip.querySelectorAll('svg').length)).toEqual([2, 2, 2, 2, 2, 1]);
    expect(chips[0]!.textContent).toContain('commits');
    view.unmount();
  });

  it('drops the chips\u2019 words below 560 px and keeps every kind on screen', async () => {
    const restore = withPaneWidth(480);
    try {
      const view = await mount();
      const chips = [...view.target.querySelectorAll('[data-wp-timeline-kinds] button')];
      expect(chips).toHaveLength(6);
      expect(chips.every((chip) => chip.textContent?.trim() === '')).toBe(true);
      expect(chips[0]!.getAttribute('title')).toBe('commits');
      view.unmount();
    } finally {
      restore();
    }
  });
});

describe('Diagnostics — the panel-wide frame (M6.6)', () => {
  it('keeps a normal value plain and turns only a problem into a severity chip', async () => {
    const view = await render(DiagnosticsView, () => {
      useMirrorStore().appendEvents([companionState(1, { observed: true, v: 1, truncated: true, lastSeenTs: 1 })]);
    });
    const companion = view.target.querySelector('[data-wp-companion]')!;
    const rowOf = (label: string) =>
      [...companion.querySelectorAll('[data-wp-diagnostics-row]')].find((r) => r.textContent?.startsWith(label))!;
    expect(rowOf('contract').querySelector('[title]')?.className ?? '').not.toContain('bg-status-');
    const truncation = rowOf('truncation');
    expect(truncation.querySelector('.bg-status-warning-bg')!.textContent).toContain('cut to fit');
    view.unmount();
  });

  it('marks each connection-log entry with a glyph for what happened, in the same order', async () => {
    const view = await render(DiagnosticsView, () => {
      const connection = useConnectionStore();
      connection.log('synced (throughSeq 1)');
      connection.log('page inaccessible or not connected — open or reload a supported page');
    });
    const text = view.text();
    expect(text.indexOf('page inaccessible')).toBeLessThan(text.indexOf('synced'));
    expect(view.target.querySelector('svg.text-status-error-text use')!.getAttribute('href')).toBe('#i-x');
    const glyphs = [...view.target.querySelectorAll('[data-wp-log-entry] svg use')].map((use) => use.getAttribute('href'));
    expect(glyphs).toEqual(['#i-x', '#i-check']);
    // It opens on its sections: no summary line, no list.
    expect(view.target.querySelector('[data-wp-diagnostics-summary]')).toBeNull();
    view.unmount();
  });

  it('shows a missing capability as a warning chip that is the value itself', async () => {
    const view = await render(DiagnosticsView, () => {
      useMirrorStore().coverage = ['morphDurations'];
    });
    const row = [...view.target.querySelectorAll('[data-wp-diagnostics-row]')].find((r) => r.textContent?.startsWith('morph durations'))!;
    expect(row.querySelector('.bg-status-warning-bg')!.textContent).toContain('unavailable');
    expect(row.textContent).toContain('this runtime does not report when a morph completes');
    view.unmount();
  });
});

describe('Diagnostics — the Extension section\'s links', () => {
  // The panel requests nothing. These are addresses the reader opens: they
  // are held here exactly, because a wrong one sends a bug report nowhere.
  it('offers the documentation, the issue tracker and the privacy page, and fetches none of them', async () => {
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    const view = await render(DiagnosticsView, () => {});
    const links = [...view.target.querySelectorAll<HTMLAnchorElement>('[data-wp-extension-links] a')];
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Documentation', 'https://github.com/wireprobe/wireprobe/tree/main/docs'],
      ['Report an issue', 'https://github.com/wireprobe/wireprobe/issues'],
      ['Privacy', 'https://wireprobe.dev/privacy/'],
    ]);
    for (const link of links) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noreferrer');
    }
    expect(fetched).not.toHaveBeenCalled();
    view.unmount();
    vi.unstubAllGlobals();
  });

  it('sits in the Extension section, under the facts a report names', async () => {
    const view = await render(DiagnosticsView, () => {});
    const section = view.target.querySelector('[data-wp-extension-links]')!.closest('section')!;
    expect(section.querySelector('h3')!.textContent).toBe('Extension');
    expect(section.textContent).toContain('build target');
    view.unmount();
  });
});

describe('Diagnostics — the theme choice', () => {
  const themeRow = (target: HTMLElement) => target.querySelector<HTMLElement>('[data-wp-theme-row]')!;
  const choices = (target: HTMLElement) => [...themeRow(target).querySelectorAll<HTMLButtonElement>('button')];
  const pressed = (target: HTMLElement) =>
    choices(target)
      .filter((button) => button.getAttribute('aria-pressed') === 'true')
      .map((button) => button.textContent!.trim());

  it('is a row of the Extension section: Auto, Light, Dark, with Auto chosen until the reader chooses', async () => {
    const view = await render(DiagnosticsView, () => {});
    expect(themeRow(view.target).closest('section')!.querySelector('h3')!.textContent).toBe('Extension');
    expect(choices(view.target).map((button) => button.textContent!.trim())).toEqual(['Auto', 'Light', 'Dark']);
    expect(pressed(view.target)).toEqual(['Auto']);
    expect(themeRow(view.target).textContent).toContain('follows DevTools');
    expect(useUiStore().prefs.themeOverride).toBeNull();
    view.unmount();
  });

  it('keeps the reader\'s choice as the preference, and Auto gives it up again', async () => {
    const view = await render(DiagnosticsView, () => {
      useUiStore().prefsPersistent = true;
    });
    const ui = useUiStore();
    choices(view.target)[2]!.click();
    await nextTick();
    expect(ui.prefs.themeOverride).toBe('dark');
    expect(pressed(view.target)).toEqual(['Dark']);
    expect(themeRow(view.target).textContent).toContain('chosen here');
    expect(themeRow(view.target).textContent).not.toContain('session only');

    choices(view.target)[1]!.click();
    await nextTick();
    expect(ui.prefs.themeOverride).toBe('light');

    choices(view.target)[0]!.click();
    await nextTick();
    expect(ui.prefs.themeOverride).toBeNull();
    expect(pressed(view.target)).toEqual(['Auto']);
    expect(themeRow(view.target).textContent).toContain('follows DevTools');
    view.unmount();
  });

  it('says so when the choice cannot be saved, and when DevTools reports no theme', async () => {
    const view = await render(DiagnosticsView, () => {
      useUiStore().setDevtoolsTheme('light', false);
    });
    expect(themeRow(view.target).textContent).toContain('this browser reports no DevTools theme, so light');
    // render() gives the panel no web storage, so a choice lasts for the session.
    choices(view.target)[2]!.click();
    await nextTick();
    expect(themeRow(view.target).textContent).toContain('chosen here, this session only');
    view.unmount();
  });
});

describe('Diagnostics — Copy for a bug report', () => {
  const copyButton = (target: HTMLElement) => target.querySelector<HTMLButtonElement>('[data-wp-copy-report]')!;

  it('sits with the links of the Extension section, beside Report an issue', async () => {
    const view = await render(DiagnosticsView, () => {});
    const button = copyButton(view.target);
    expect(button.textContent).toContain('Copy for a bug report');
    expect(button.closest('[data-wp-extension-links]')).not.toBeNull();
    expect(button.closest('section')!.querySelector('h3')!.textContent).toBe('Extension');
    view.unmount();
  });

  it('copies the tab as text, without the session id, the site or any page path', async () => {
    const written: string[] = [];
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0',
      clipboard: { writeText: (text: string) => (written.push(text), Promise.resolve()) },
    });
    const view = await render(DiagnosticsView, () => {
      useMirrorStore().setAnnounce({ sessionId: 'f00dfacef00dfacef00dfacef00dface', livewireVersion: 4 });
      const connection = useConnectionStore();
      connection.startOver('https://intranet.example', '/members?id=7');
      connection.logSessionReplaced('/invoices/42');
    });
    // The tab itself shows all three.
    expect(view.text()).toContain('f00dfacef00dfacef00dfacef00dface');
    expect(view.text()).toContain('intranet.example');
    expect(view.text()).toContain('/invoices/42');

    copyButton(view.target).click();
    await nextTick();
    await Promise.resolve();
    expect(written).toHaveLength(1);
    const report = written[0]!;
    expect(report).toContain('### Wireprobe diagnostics');
    expect(report).toContain('- browser: Firefox 128.0');
    expect(report).toContain('- Livewire version: v4');
    expect(report).toContain('site changed — the log starts over');
    for (const withheld of ['f00dfacef00dfacef00dfacef00dface', 'session id', 'intranet.example', '/members', '/invoices']) {
      expect(report).not.toContain(withheld);
    }
    view.unmount();
    vi.unstubAllGlobals();
  });
});
