// @vitest-environment happy-dom

/**
 * Keyboard navigation for the four main lists (Components, Events, Timeline,
 * Requests).
 *
 * Two behaviours are load-bearing and are asserted per view rather than once
 * over the composable: the roving tabindex (exactly ONE row is ever a tab
 * stop, and it is the row the pane is showing) and selection-follows-focus
 * (an arrow key moves the DOM focus and the selection together, so the detail
 * pane never disagrees with the ring).
 */

import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick, type Component } from 'vue';
import { beforeEach, describe, expect, it } from 'vitest';
import ComponentsView from '../src/entrypoints/panel/views/ComponentsView.vue';
import EventsView from '../src/entrypoints/panel/views/EventsView.vue';
import RequestsView from '../src/entrypoints/panel/views/RequestsView.vue';
import TimelineView from '../src/entrypoints/panel/views/TimelineView.vue';
import { ROW_ATTR } from '../src/entrypoints/panel/components/ui/use-list-nav';
import { PrefsStore } from '../src/entrypoints/panel/prefs';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import { useUiStore, __setPrefsStoreForTests } from '../src/entrypoints/panel/stores/ui';
import {
  commitStart,
  commitSuccess,
  domEvent,
  eventDispatched,
  morphDone,
  pageNavigated,
  requestStart,
  requestSuccess,
  type ComponentSnapshot,
} from '../src/protocol';

const snapshot = (
  id: string,
  name: string,
  order: number,
  parentId: string | null = null,
): ComponentSnapshot => ({ id, name, parentId, order, state: {}, badges: {} });

/**
 * The target is attached to the document on purpose: focus() only moves
 * `document.activeElement` for an element that is actually in a document, and
 * where focus landed is half of what these tests assert.
 */
async function render(component: Component, setup: () => void, props: Record<string, unknown> = {}) {
  const pinia = createPinia();
  setActivePinia(pinia);
  __setPrefsStoreForTests(new PrefsStore(null));
  useUiStore().loadPrefs();
  setup();
  const target = document.createElement('div');
  document.body.append(target);
  const app = createApp(component, props);
  app.use(pinia);
  app.mount(target);
  await nextTick();
  return {
    rows: (): HTMLElement[] => [...target.querySelectorAll<HTMLElement>(`[${ROW_ATTR}]`)],
    tabIndexes: (): string[] =>
      [...target.querySelectorAll<HTMLElement>(`[${ROW_ATTR}]`)].map(
        (row) => row.getAttribute('tabindex') ?? '',
      ),
    unmount: () => {
      app.unmount();
      target.remove();
    },
  };
}

/** Returns true when the view claimed the keystroke (preventDefault). */
function press(row: HTMLElement, key: string, init: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  return !row.dispatchEvent(event);
}

beforeEach(() => {
  document.body.innerHTML = '';
});

// ---------------------------------------------------------------------------

const tree = [
  snapshot('c1', 'Counter', 0),
  snapshot('p1', 'ParentPanel', 1),
  snapshot('b1', 'ChildBadge', 2, 'p1'),
];

const components = (setup: () => void = () => {}) =>
  render(
    ComponentsView,
    () => {
      useMirrorStore().components = tree;
      setup();
    },
    { toggleAutoRefresh: () => {} },
  );

describe('Components list', () => {
  it('gives exactly one row a tab stop, and it is the selected row', async () => {
    const view = await components(() => useUiStore().select('p1'));
    expect(view.tabIndexes()).toEqual(['-1', '0', '-1']);
    view.unmount();
  });

  it('falls back to the first row when nothing is selected', async () => {
    const view = await components();
    expect(view.tabIndexes()).toEqual(['0', '-1', '-1']);
    view.unmount();
  });

  it('moves selection AND focus together on ArrowDown', async () => {
    const view = await components(() => useUiStore().select('c1'));
    expect(press(view.rows()[0]!, 'ArrowDown')).toBe(true);
    await nextTick();
    expect(useUiStore().selectedComponentId).toBe('p1');
    expect(document.activeElement).toBe(view.rows()[1]);
    expect(view.tabIndexes()).toEqual(['-1', '0', '-1']);
    view.unmount();
  });

  it('clamps at both ends rather than wrapping', async () => {
    const view = await components(() => useUiStore().select('c1'));
    expect(press(view.rows()[0]!, 'ArrowUp')).toBe(true);
    await nextTick();
    expect(useUiStore().selectedComponentId).toBe('c1');

    useUiStore().select('b1');
    await nextTick();
    press(view.rows()[2]!, 'ArrowDown');
    await nextTick();
    expect(useUiStore().selectedComponentId).toBe('b1');
    view.unmount();
  });

  it('jumps to the ends on Home and End', async () => {
    const view = await components(() => useUiStore().select('p1'));
    press(view.rows()[1]!, 'End');
    await nextTick();
    expect(useUiStore().selectedComponentId).toBe('b1');

    press(view.rows()[2]!, 'Home');
    await nextTick();
    expect(useUiStore().selectedComponentId).toBe('c1');
    view.unmount();
  });

  it('walks only the visible rows — a collapsed subtree is not on the way down', async () => {
    const view = await components(() => {
      const ui = useUiStore();
      ui.select('p1');
      ui.toggleComponentCollapsed('p1');
    });
    expect(view.rows()).toHaveLength(2); // ChildBadge is collapsed away
    press(view.rows()[1]!, 'ArrowDown');
    await nextTick();
    expect(useUiStore().selectedComponentId).toBe('p1');
    view.unmount();
  });

  it('leaves a modified arrow to the browser', async () => {
    const view = await components(() => useUiStore().select('c1'));
    expect(press(view.rows()[0]!, 'ArrowDown', { ctrlKey: true })).toBe(false);
    expect(press(view.rows()[0]!, 'ArrowDown', { shiftKey: true })).toBe(false);
    await nextTick();
    expect(useUiStore().selectedComponentId).toBe('c1');
    view.unmount();
  });

  it('ignores keys it does not own', async () => {
    const view = await components(() => useUiStore().select('c1'));
    expect(press(view.rows()[0]!, 'ArrowLeft')).toBe(false);
    expect(press(view.rows()[0]!, 'PageDown')).toBe(false);
    await nextTick();
    expect(useUiStore().selectedComponentId).toBe('c1');
    view.unmount();
  });
});

// ---------------------------------------------------------------------------

describe('Events list', () => {
  // Newest first, so the rendered order is the reverse of the history.
  const setup = () => {
    useMirrorStore().components = [snapshot('e1', 'EventBeacon', 0)];
    useMirrorStore().appendEvents([
      eventDispatched(1_000, 'commit-1', 'e1', 'first-ping', {}),
      eventDispatched(2_000, 'commit-1', 'e1', 'second-ping', {}),
      domEvent(3_000, 'e1', 'third-ping', 'window', {}),
    ]);
  };

  it('starts its tab stop on the newest row and steps down from there', async () => {
    const view = await render(EventsView, setup);
    expect(view.tabIndexes()).toEqual(['0', '-1', '-1']);

    press(view.rows()[0]!, 'ArrowDown');
    await nextTick();
    expect(useUiStore().selectedEventKey).toBe('server|second-ping|2000|1');
    expect(document.activeElement).toBe(view.rows()[1]);
    view.unmount();
  });

  it('reaches the oldest row with End and the newest with Home', async () => {
    const view = await render(EventsView, setup);
    press(view.rows()[0]!, 'End');
    await nextTick();
    expect(useUiStore().selectedEventKey).toBe('server|first-ping|1000|1');

    press(view.rows()[2]!, 'Home');
    await nextTick();
    expect(useUiStore().selectedEventKey).toBe('dom|third-ping|3000|1');
    view.unmount();
  });
});

// ---------------------------------------------------------------------------

describe('Requests list', () => {
  const setup = () => {
    useMirrorStore().appendEvents([
      requestStart(1, 'r1', '/livewire/update', 'POST', 100, [], []),
      requestSuccess(2, 'r1', 200, 12, 200, []),
      requestStart(3, 'r2', '/livewire/update', 'POST', 100, [], []),
      requestSuccess(4, 'r2', 200, 12, 200, []),
    ]);
  };

  it('anchors the tab stop on the row the detail pane is already showing', async () => {
    const view = await render(RequestsView, setup);
    // Nothing is selected, yet the newest request IS open in the detail pane.
    expect(useUiStore().selectedRequestId).toBeNull();
    expect(view.tabIndexes()).toEqual(['0', '-1']);

    press(view.rows()[0]!, 'ArrowDown');
    await nextTick();
    expect(useUiStore().selectedRequestId).toBe('r1');
    expect(document.activeElement).toBe(view.rows()[1]);
    view.unmount();
  });
});

// ---------------------------------------------------------------------------

describe('Timeline list', () => {
  const setup = () => {
    useMirrorStore().components = [snapshot('c1', 'Counter', 0)];
    useMirrorStore().appendEvents([
      commitStart(1_000, 'commit-1', 'c1', 'Counter'),
      commitSuccess(1_010, 'commit-1', 'c1', 10),
      pageNavigated(1_020),
      morphDone(1_030, 'c1', 3),
      domEvent(1_040, 'c1', 'saved', 'button#save', {}),
    ]);
  };

  it('skips the navigation marker — a boundary is not a row of data', async () => {
    const view = await render(TimelineView, setup);
    // Four rows render (commit, marker, morph, dom-event); three are navigable.
    expect(view.rows()).toHaveLength(3);
    expect(view.tabIndexes()).toEqual(['0', '-1', '-1']);
    view.unmount();
  });

  it('moves a cursor and nothing else — the Timeline selects no component', async () => {
    const view = await render(TimelineView, setup);
    press(view.rows()[0]!, 'ArrowDown');
    await nextTick();
    expect(useUiStore().focusedTimelineKey).toBe('morph|c1|1030|1');
    expect(document.activeElement).toBe(view.rows()[1]);
    expect(useUiStore().selectedComponentId).toBeNull();
    expect(useUiStore().selectedRequestId).toBeNull();
    view.unmount();
  });

  it('runs the cursor to either end with End and Home', async () => {
    const view = await render(TimelineView, setup);
    press(view.rows()[0]!, 'End');
    await nextTick();
    expect(useUiStore().focusedTimelineKey).toBe('commit|commit-1');

    press(view.rows()[2]!, 'Home');
    await nextTick();
    expect(useUiStore().focusedTimelineKey).toBe('dom|c1|saved|1040|1');
    view.unmount();
  });

  it('drops the cursor when Clear hides the rows it pointed at', async () => {
    const view = await render(TimelineView, setup);
    press(view.rows()[0]!, 'ArrowDown');
    await nextTick();
    expect(useUiStore().focusedTimelineKey).not.toBeNull();

    useUiStore().clearTimeline(2_000);
    await nextTick();
    expect(useUiStore().focusedTimelineKey).toBeNull();
    expect(view.rows()).toHaveLength(0);
    view.unmount();
  });
});
