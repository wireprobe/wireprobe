// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick, type Component } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrefsStore } from '../src/entrypoints/panel/prefs';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import { useUiStore, __setPrefsStoreForTests } from '../src/entrypoints/panel/stores/ui';
import EventsView from '../src/entrypoints/panel/views/EventsView.vue';
import TimelineView from '../src/entrypoints/panel/views/TimelineView.vue';
import { commitStart, commitSuccess, eventDispatched } from '../src/protocol';

const START = new Date('2026-11-10T12:00:00Z').getTime();

async function render(component: Component, setup: () => void) {
  const pinia = createPinia();
  setActivePinia(pinia);
  __setPrefsStoreForTests(new PrefsStore(null));
  useUiStore().loadPrefs();
  setup();
  const target = document.createElement('div');
  const app = createApp(component);
  app.use(pinia);
  app.mount(target);
  await nextTick();
  return { target, text: () => target.textContent ?? '', unmount: () => app.unmount() };
}

const events = () => [
  commitStart(START - 5_000, 'k1', 'c1', 'invoice-form'),
  eventDispatched(START - 5_000, 'k1', 'c1', 'saved', { id: 1 }),
  commitSuccess(START - 4_000, 'k1', 'c1', 2),
];

describe('Relative times keep ticking while a tab is open', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts on from now in the Timeline, not from when the tab was opened', async () => {
    const view = await render(TimelineView, () => useMirrorStore().appendEvents(events()));
    expect(view.text()).toContain('5s ago');
    vi.advanceTimersByTime(10_000);
    await nextTick();
    expect(view.text()).toContain('15s ago');
    expect(view.text()).not.toContain('5s ago ');
    vi.advanceTimersByTime(60_000);
    await nextTick();
    expect(view.text()).toContain('1m ago');
    view.unmount();
  });

  it('counts on in Events too', async () => {
    const view = await render(EventsView, () => useMirrorStore().appendEvents(events()));
    expect(view.text()).toContain('5s ago');
    vi.advanceTimersByTime(7_000);
    await nextTick();
    expect(view.text()).toContain('12s ago');
    view.unmount();
  });

  it('does not tick in absolute mode with nothing selected, and catches up when relative is chosen', async () => {
    const view = await render(TimelineView, () => {
      useMirrorStore().appendEvents(events());
      useUiStore().setTimestampMode('absolute');
    });
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(30_000);
    useUiStore().setTimestampMode('relative');
    await nextTick();
    expect(view.text()).toContain('35s ago');
    expect(vi.getTimerCount()).toBe(1);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops while the panel is hidden and catches up when it is shown again', async () => {
    const view = await render(TimelineView, () => useMirrorStore().appendEvents(events()));
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(20_000);
    await nextTick();
    expect(view.text()).toContain('5s ago');
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await nextTick();
    expect(view.text()).toContain('25s ago');
    visibility.mockRestore();
    view.unmount();
  });
});
