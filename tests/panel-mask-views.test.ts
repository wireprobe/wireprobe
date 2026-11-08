// @vitest-environment happy-dom

/**
 * Mask values across the rendered views (M6.3 §2, decisions B and C): on,
 * every captured leaf shows the glyph and no value; structure stays; off
 * again, the same values come back with nothing captured anew.
 */

import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick, type Component } from 'vue';
import { describe, expect, it } from 'vitest';
import ComponentsView from '../src/entrypoints/panel/views/ComponentsView.vue';
import EventsView from '../src/entrypoints/panel/views/EventsView.vue';
import RequestsView from '../src/entrypoints/panel/views/RequestsView.vue';
import TimelineView from '../src/entrypoints/panel/views/TimelineView.vue';
import { PrefsStore } from '../src/entrypoints/panel/prefs';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import { useUiStore, __setPrefsStoreForTests } from '../src/entrypoints/panel/stores/ui';
import { MASK_GLYPH } from '../src/entrypoints/panel/viewmodel/mask';
import {
  componentInit,
  domEvent,
  eventDispatched,
  requestStart,
  requestSuccess,
  type NormalizedEvent,
} from '../src/protocol';

async function render(component: Component, events: NormalizedEvent[], props: Record<string, unknown> = {}) {
  const pinia = createPinia();
  setActivePinia(pinia);
  __setPrefsStoreForTests(new PrefsStore(null));
  const ui = useUiStore();
  ui.loadPrefs();
  ui.setMaskValues(true);
  useMirrorStore().appendEvents(events);
  const target = document.createElement('div');
  const app = createApp(component, props);
  app.use(pinia);
  app.mount(target);
  await nextTick();
  return {
    target,
    ui,
    text: () => target.textContent ?? '',
    unmount: () => app.unmount(),
  };
}

const exchange: NormalizedEvent[] = [
  requestStart(1, 'r1', '/livewire/update', 'POST', 4_300, [
    { name: 'X-Ship-Token', value: 'ahoy-4471' },
    { name: 'X-CSRF-TOKEN', value: '[redacted]' },
  ], [
    {
      componentId: 'c1',
      name: 'CargoHold',
      bytes: 18_432,
      updates: { manifest: { 0: { qty: 1414 } } },
      calls: [{ method: 'jettison', params: [3131] }],
    },
  ]),
  requestSuccess(2, 'r1', 200, 486, 245_760, [
    {
      componentId: 'c1',
      bytes: 18_000,
      effects: { htmlBytes: 245_760, status: 'docked-77', dispatches: [{ name: 'beacon-pinged', params: { pings: 4242 } }] },
      htmlExcerpt: '<div>cargo-secret-9</div>',
      redirect: '/inventory/harbor-9',
      download: { name: 'manifest-9.csv', contentType: 'text/csv' },
    },
  ]),
];

const SECRETS = ['ahoy-4471', '1414', '3131', '4242', 'docked-77', 'cargo-secret-9', 'harbor-9', 'manifest-9'];

describe('Mask values — Requests', () => {
  it('shows no captured value, keeps the structure, and reveals again when off', async () => {
    const view = await render(RequestsView, exchange);
    for (const secret of SECRETS) expect(view.text()).not.toContain(secret);
    expect(view.text()).toContain(`manifest.0.qty = ${MASK_GLYPH}`);
    expect(view.text()).toContain('jettison(');
    expect(view.text()).toContain('beacon-pinged');
    // Masking is said once, above the sub-tabs.
    expect(view.target.querySelector('[data-wp-mask-strip]')!.textContent).toContain('Values masked');
    view.target.querySelector<HTMLButtonElement>('[data-wp-request-tab="response"]')!.click();
    await nextTick();
    for (const secret of SECRETS) expect(view.text()).not.toContain(secret);
    expect(view.text()).toContain('X-Ship-Token:');
    expect(view.text()).toContain('[redacted]');
    expect(view.text()).toContain('text/csv');
    expect(view.target.querySelector('[data-wp-html-masked]')).not.toBeNull();

    view.ui.setMaskValues(false);
    await nextTick();
    expect(view.target.querySelector('[data-wp-mask-strip]')).toBeNull();
    const responseText = view.text();
    view.ui.setRequestDetailTab('overview');
    await nextTick();
    const shown = responseText + view.text();
    for (const secret of SECRETS) expect(shown).toContain(secret);
    view.unmount();
  });
});

describe('Mask values — Components', () => {
  const init = componentInit(1, {
    id: 'c1',
    name: 'CargoHold',
    parentId: null,
    order: 0,
    state: { captain: 'Ada-7', crew: 12, aboard: true, cargo: [1, 2, 3] },
    badges: {},
  });

  it('masks every leaf, keeps names and container sizes, and turns editing off', async () => {
    const view = await render(ComponentsView, [init], { toggleAutoRefresh: () => {} });
    view.ui.select('c1');
    await nextTick();
    expect(view.text()).toContain('captain');
    expect(view.text()).toContain('Array(3)');
    expect(view.text()).not.toContain('Ada-7');
    expect(view.text()).not.toContain('12');
    expect(view.text()).toContain('editing is off while values are masked');
    const edit = view.target.querySelector('button[aria-label="Edit (off while values are masked)"]');
    expect(edit?.hasAttribute('disabled')).toBe(true);
    expect(view.target.querySelector('[aria-label="Copy state JSON as shown, values masked"]')).not.toBeNull();
    view.unmount();
  });
});

describe('Mask values — Events and Timeline', () => {
  it('masks an event payload but keeps its keys', async () => {
    const view = await render(EventsView, [
      eventDispatched(1000, 'k1', 'c1', 'beacon-pinged', { pings: 4242, from: 'Tower-5' }),
    ]);
    view.ui.selectEvent('server|beacon-pinged|1000|1');
    await nextTick();
    expect(view.text()).toContain('pings');
    expect(view.text()).not.toContain('4242');
    expect(view.text()).not.toContain('Tower-5');
    view.unmount();
  });

  it('masks DOM-event details on the Timeline', async () => {
    const view = await render(TimelineView, [
      domEvent(1, 'c1', 'cargo-weighed', 'div#hold', { kg: 9191 }),
    ]);
    expect(view.text()).toContain('cargo-weighed');
    expect(view.text()).not.toContain('9191');
    expect(view.text()).toContain(MASK_GLYPH);
    view.unmount();
  });
});
