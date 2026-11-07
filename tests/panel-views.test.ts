// @vitest-environment happy-dom

/** M5 panel rendering: tree search, the Events view's provenance separation
 * and replay affordance, and the Requests view's new sections. */

import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick, type Component } from 'vue';
import { beforeEach, describe, expect, it } from 'vitest';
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
  commitStart,
  commitSuccess,
  domEvent,
  eventDispatched,
  lifecycleEvent,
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

  it('renders the four labelled per-component reads, grouped by direction', async () => {
    const view = await render(RequestsView, withEffects({}));
    const text = view.text();
    expect(text).toContain('Sent · client → server');
    expect(text).toContain('Updates');
    expect(text).toContain('manifest.0.qty = 14');
    expect(text).toContain('Calls · method + params');
    expect(text).toContain('jettison(3)');
    expect(text).toContain('Returned · server → client');
    expect(text).toContain('Effects');
    // The morph fragment is genuinely size-only and says so as a stub.
    expect(text).toContain('[morph fragment capped — 245760 bytes]');
    expect(text).toContain('Dispatched events');
    expect(text).toContain('beacon-pinged {"pings":4}');
    view.unmount();
  });

  it('puts every read on the side of the exchange it belongs to', async () => {
    const view = await render(RequestsView, () => {
      useMirrorStore().appendEvents([
        requestStart(1, 'r1', '/livewire/update', 'POST', 4_300, [], [
          {
            componentId: 'c1',
            name: 'CargoHold',
            bytes: 18_432,
            updates: { manifest: { 0: { qty: 14 } } },
            calls: [{ method: 'jettison', params: [3] }],
            data: { crates: 1 },
          },
        ]),
        requestSuccess(2, 'r1', 200, 486, 245_760, [
          {
            componentId: 'c1',
            bytes: 18_000,
            effects: {
              htmlBytes: 245_760,
              dispatches: [{ name: 'beacon-pinged', params: { pings: 4 } }],
            },
            redirect: 'https://example.test/next',
            data: { crates: 2 },
            htmlExcerpt: '<div wire:id="c1"></div>',
          },
        ]),
      ]);
    });
    const text = view.text();
    const sent = text.indexOf('Sent · client → server');
    const returned = text.indexOf('Returned · server → client');
    const diff = text.indexOf('Diff · sent vs returned');
    expect(sent).toBeGreaterThanOrEqual(0);

    // Request-side reads sit between the sent label and the returned label…
    for (const label of ['Updates', 'Calls · method + params']) {
      expect(text.indexOf(label)).toBeGreaterThan(sent);
      expect(text.indexOf(label)).toBeLessThan(returned);
    }
    // …and response-side reads sit after the returned label.
    for (const label of ['Dispatched events', 'Effects']) {
      expect(text.indexOf(label)).toBeGreaterThan(returned);
    }
    // The diff belongs to neither side: it compares the two, and says so.
    expect(diff).toBeGreaterThan(returned);
    expect(text).toContain('changed');

    // Every rail section names its own side, so none of them is ambiguous.
    expect(text).toContain('Request headers');
    expect(text).toContain('Response effects');
    expect(text).toContain('Response HTML');
    view.unmount();
  });

  it('makes a returned effect expandable instead of summarising it away', async () => {
    const view = await render(
      RequestsView,
      withEffects({ effects: { htmlBytes: 245_760, returns: [{ ok: true, rows: [1, 2] }] } }),
    );
    // Collapsed: the container reads as a container, not as a dead end.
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

  it('renders the HTML excerpt with its truncation banner only when one exists', async () => {
    const without = await render(RequestsView, withEffects({}));
    expect(without.text()).not.toContain('Response HTML');
    without.unmount();

    const withExcerpt = await render(
      RequestsView,
      withEffects({ htmlExcerpt: '<div wire:id="c1"></div>' }),
    );
    expect(withExcerpt.text()).toContain('Response HTML');
    // The banner reports the REAL excerpt size, not the cap.
    expect(withExcerpt.text()).toContain('showing the first 24 B of 240 KB');
    expect(withExcerpt.text()).toContain('<div wire:id="c1"></div>');
    withExcerpt.unmount();

    // A fragment that fitted whole must NOT claim to be truncated.
    const whole = await render(RequestsView, wholeHtml);
    expect(whole.text()).toContain('complete response HTML · 24 B');
    expect(whole.text()).not.toContain('showing the first');
    whole.unmount();
  });

  it('gives the URI the whole line, with the full string in its tooltip', async () => {
    const view = await render(RequestsView, withEffects({}));
    const line = [...view.target.querySelectorAll('span[title]')].find(
      (node) => node.getAttribute('title') === 'POST /livewire/update',
    );
    expect(line).toBeDefined();
    // The tooltip is what the ellipsis gives back, so it must match the text.
    expect(line?.textContent?.trim()).toBe('POST /livewire/update');
    // The status moved to the line below; the copy button stayed on this one.
    expect(line?.parentElement?.textContent).not.toContain('200');
    expect(
      line?.parentElement?.querySelector('button[aria-label="Copy request URI"]'),
    ).not.toBeNull();
    view.unmount();
  });

  it('drops the notice rail when there is no notice, rather than reserving it', async () => {
    // classList, not a CSS selector: the class is an arbitrary-value utility
    // and escaping it into a selector is more fragile than reading it back.
    const hasRail = (root: HTMLElement): boolean =>
      [...root.querySelectorAll('div')].some((node) => node.classList.contains('w-[320px]'));

    // A small, plain, successful request — nothing to warn about.
    const quiet = await render(RequestsView, wholeHtml);
    expect(hasRail(quiet.target)).toBe(false);
    quiet.unmount();

    const loud = await render(RequestsView, () => {
      useMirrorStore().appendEvents([
        requestStart(1, 'r9', '/livewire/update', 'POST', 200_000, [], [
          { componentId: 'c1', name: 'CargoHold', bytes: 200_000 },
        ]),
        requestSuccess(2, 'r9', 200, 12, 200, [{ componentId: 'c1', bytes: 40, effects: {} }]),
      ]);
    });
    expect(hasRail(loud.target)).toBe(true);
    expect(loud.text()).toContain('Large payload');
    loud.unmount();
  });

  it('offers a copy button, and its label names the excerpt when bounded', async () => {
    const bounded = await render(
      RequestsView,
      withEffects({ htmlExcerpt: '<div wire:id="c1"></div>' }),
    );
    // Copying a fragment that ends mid-tag must not be offered as the response.
    expect(
      bounded.target.querySelector('button[aria-label="Copy the captured HTML excerpt"]'),
    ).not.toBeNull();
    bounded.unmount();

    const whole = await render(RequestsView, wholeHtml);
    expect(whole.target.querySelector('button[aria-label="Copy the response HTML"]')).not.toBeNull();
    expect(
      whole.target.querySelector('button[aria-label="Copy the captured HTML excerpt"]'),
    ).toBeNull();
    whole.unmount();
  });

  it('renders redirect and download rows only when the runtime provided them', async () => {
    const plain = await render(RequestsView, withEffects({}));
    expect(plain.text()).not.toContain('A redirect was returned');
    expect(plain.text()).not.toContain('A file download was returned');
    plain.unmount();

    const view = await render(
      RequestsView,
      withEffects({
        redirect: '/inventory',
        redirectUsingNavigate: true,
        download: { name: 'manifest.csv', contentType: 'text/csv' },
      }),
    );
    expect(view.text()).toContain('A redirect was returned');
    expect(view.text()).toContain('/inventory');
    expect(view.text()).toContain('via navigate');
    expect(view.text()).toContain('manifest.csv');
    expect(view.text()).toContain('text/csv');
    view.unmount();
  });

  it('keeps the rail beside the components when the pane can afford it', async () => {
    const restore = withPaneWidth(1200);
    const view = await render(RequestsView, withEffects({}));
    await nextTick();
    const rail = view.target.querySelector('aside')!;
    expect(rail.className).toContain('w-[340px]');
    expect(rail.className).toContain('border-l');
    view.unmount();
    restore();
  });

  it('reflows the rail below the components once the pane cannot', async () => {
    const restore = withPaneWidth(718); // the reported crush width
    const view = await render(RequestsView, withEffects({}));
    await nextTick();
    const rail = view.target.querySelector('aside')!;
    expect(rail.className).toContain('w-full');
    expect(rail.className).toContain('border-t');
    expect(rail.className).not.toContain('border-l');
    view.unmount();
    restore();
  });

  it('gives the bounded blocks a floor width, so a ~190px cell cannot recur', async () => {
    const view = await render(RequestsView, withEffects({}));
    const row = [...view.target.querySelectorAll('div')].find((node) =>
      node.className.includes('grid-cols-[repeat(auto-fit,minmax(240px,1fr))]'),
    );
    expect(row).toBeDefined();
    // The sent group: updates and calls. Everything server-side is elsewhere.
    expect(row!.children).toHaveLength(2);
    expect(row!.textContent).toContain('Updates');
    expect(row!.textContent).toContain('Calls · method + params');
    expect(row!.textContent).not.toContain('Dispatched events');
    expect(row!.textContent).not.toContain('Effects');
    view.unmount();
  });

  it('soft-wraps the response excerpt rather than scrolling it sideways', async () => {
    const view = await render(
      RequestsView,
      withEffects({ htmlExcerpt: '<div wire:id="c1"></div>' }),
    );
    const pre = view.target.querySelector('pre')!;
    expect(pre.className).toContain('whitespace-pre-wrap');
    expect(pre.className).toContain('[overflow-wrap:anywhere]');
    expect(pre.className).not.toContain('overflow-auto');
    view.unmount();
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

// ---------------------------------------------------------------------------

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
    expect(view.text()).not.toContain('open request');
    view.unmount();
  });

  it('links instead when the runtime reported it, and says nothing before any request completed', async () => {
    const linked = await mount([...commit, ...request(['k1'])]);
    expect(linked.text()).toContain('open request');
    expect(linked.target.querySelector('[data-wp-no-request-link]')).toBeNull();
    linked.unmount();
    const early = await mount(commit);
    expect(early.target.querySelector('[data-wp-no-request-link]')).toBeNull();
    early.unmount();
  });
});
