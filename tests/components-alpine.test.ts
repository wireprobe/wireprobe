// @vitest-environment happy-dom

import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { describe, expect, it } from 'vitest';
import ComponentsView from '../src/entrypoints/panel/views/ComponentsView.vue';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import { useUiStore } from '../src/entrypoints/panel/stores/ui';
import { useConnectionStore } from '../src/entrypoints/panel/stores/connection';
import type { ComponentSnapshot } from '../src/protocol';
import { panel } from '../src/entrypoints/panel/port';

const snapshot = (alpine = true): ComponentSnapshot => ({
  id: 'c1',
  name: 'counter',
  parentId: null,
  order: 0,
  state: { count: 1 },
  badges: {},
  ...(alpine ? {
    alpine: {
      count: 1,
      degraded: 'none' as const,
      scopes: [{
        componentId: 'c1',
        index: 0,
        key: 's1',
        parentScope: null,
        label: 'div#scope',
        name: 'invoiceDetails',
        size: 20,
        unreadKeys: 2,
        data: { $wire: { __wireprobe_alpine: 'wire', componentId: 'c1' }, doubled: 2 },
      }],
    },
  } : {}),
});

/** happy-dom ships no ResizeObserver: install one that reports a fixed pane width. */
function withPaneWidth(width: number): () => void {
  const original = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
  class FakeResizeObserver {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(): void {
      this.callback([{ contentRect: { width } } as ResizeObserverEntry], this as never);
    }
    disconnect(): void {}
    unobserve(): void {}
  }
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver;
  return () => {
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = original;
  };
}

async function render(component: ComponentSnapshot, tab: 'state' | 'alpine' = 'state'): Promise<{
  target: HTMLElement;
  text: () => string;
  buttons: () => HTMLButtonElement[];
  ui: ReturnType<typeof useUiStore>;
  tick: () => Promise<void>;
  unmount: () => void;
}> {
  const pinia = createPinia();
  setActivePinia(pinia);
  useMirrorStore().components = [component];
  const ui = useUiStore();
  ui.select(component.id);
  // Since M6.6 State and Alpine scopes are sub-tabs: the Alpine tests open theirs.
  ui.setComponentDetailTab(tab);
  const target = document.createElement('div');
  const app = createApp(ComponentsView, { toggleAutoRefresh: () => {} });
  app.use(pinia);
  app.mount(target);
  await nextTick();
  return {
    target,
    text: () => target.textContent ?? '',
    buttons: () => [...target.querySelectorAll('button')],
    ui,
    tick: async () => { await nextTick(); },
    unmount: () => app.unmount(),
  };
}

describe('Components state filter', () => {
  const nested = (): ComponentSnapshot => ({
    id: 'c1',
    name: 'counter',
    parentId: null,
    order: 0,
    badges: {},
    state: {
      form: { status: 'draft', client_uuid: '8f2c' },
      taxTotal: 124.5,
    },
  });

  it('finds a property nested inside a collapsed container and opens the way to it', async () => {
    const rendered = await render(nested());
    // `form` starts collapsed, so its children are not on screen at all.
    expect(rendered.text()).not.toContain('client_uuid');

    rendered.ui.setStateFilter('client_uuid');
    await rendered.tick();
    expect(rendered.text()).toContain('client_uuid');
    expect(rendered.text()).toContain('form'); // the route to it
    expect(rendered.text()).not.toContain('taxTotal');
    expect(rendered.text()).toContain('1 property hidden by the filter');

    // The container's count stays the real one — a filter changes what is on
    // screen, never what the value is.
    expect(rendered.text()).toContain('Object{2}');
    rendered.unmount();
  });

  it('says so when nothing matches, rather than showing an empty pane', async () => {
    const rendered = await render(nested());
    rendered.ui.setStateFilter('nothing-here');
    await rendered.tick();
    expect(rendered.text()).toContain('No property matches');
    rendered.unmount();
  });
});

describe('Components Alpine-in-context section', () => {
  it('renders the scope with its name, selector, binding and budget markers', async () => {
    const rendered = await render(snapshot(), 'alpine');
    expect(rendered.target.querySelector('[data-wp-component-tab="alpine"]')!.textContent).toContain('Alpine');
    expect(rendered.text()).toContain('invoiceDetails'); // the x-data name
    expect(rendered.text()).toContain('div#scope'); // the element selector
    // The binding is stated ONCE for the section, not repeated per scope.
    expect(rendered.text()).toContain('bound to Livewire #c1');
    expect(rendered.text()).toContain('2 properties not captured (time budget)');
    rendered.unmount();
  });

  it('keeps the capture disclosures behind the info toggle — right, and read once', async () => {
    const rendered = await render(snapshot(), 'alpine');
    expect(rendered.text()).not.toContain('getters run during capture');

    rendered.ui.toggleAlpineExplainer();
    await rendered.tick();
    expect(rendered.text()).toContain('getters run during capture');
    expect(rendered.text()).toContain('programmatic change appears at the next trigger');
    rendered.unmount();
  });

  it('offers the inherited reveal only when there is something to reveal', async () => {
    // Field-reported: a child of a bare `x-data` showed "Show 1 inherited"
    // that revealed nothing, because the one key was the `$wire` marker the
    // panel never renders. The agent no longer counts it; the panel also
    // refuses to offer a control it cannot honour.
    const parent = {
      componentId: 'c1', index: 0, key: 's1', parentScope: null,
      label: 'div', size: 40,
      data: { $wire: { __wireprobe_alpine: 'wire', componentId: 'c1' } },
    };
    const child = {
      componentId: 'c1', index: 1, key: 's2', parentScope: 0,
      label: 'div.card', name: 'invoiceClient', size: 60,
      inheritedKeys: 1, data: { busy: false },
    };
    const rendered = await render({
      ...snapshot(false),
      alpine: { count: 2, degraded: 'none' as const, scopes: [parent, child] },
    } as ComponentSnapshot, 'alpine');
    expect(rendered.text()).toContain('invoiceClient');
    expect(rendered.text()).not.toContain('inherited from');
    rendered.unmount();
  });

  it('says why when an ancestor gave its values up and cannot supply them', async () => {
    const parent = {
      componentId: 'c1', index: 0, key: 's1', parentScope: null,
      label: 'div.card.invoice-details', name: 'invoiceDetails', size: 20_000,
    };
    const child = {
      componentId: 'c1', index: 1, key: 's2', parentScope: 0,
      label: 'fieldset', name: 'invoiceTaxes', size: 900,
      inheritedKeys: 15, data: { vat: 24 },
    };
    const rendered = await render({
      ...snapshot(false),
      alpine: { count: 2, degraded: 'partial' as const, scopes: [parent, child] },
    } as ComponentSnapshot, 'alpine');
    expect(rendered.text()).toContain('15 inherited from invoiceDetails');
    expect(rendered.text()).toContain('values were omitted');
    expect(rendered.text()).not.toContain('Show 15 inherited');
    rendered.unmount();
  });

  it('sends the scope key when a scope is located, not just the component id', async () => {
    // The seam the field defect lived in: every layer accepted an optional
    // scope, and one call site in between quietly dropped it. This asserts the
    // panel end of that chain reaches the port with the key attached.
    const sent: { target: string; scroll?: boolean; scope?: string }[] = [];
    const original = panel.highlight;
    panel.highlight = (target, scroll, scope) => {
      sent.push({ target, scroll, scope });
      return true;
    };
    try {
      const rendered = await render(snapshot(), 'alpine');
      // Locate is a command, so it is gated on a live connection like the rest.
      useConnectionStore().status = 'connected';
      await rendered.tick();
      const locate = rendered.buttons().find(
        (button) => button.getAttribute('aria-label') === 'Outline this scope on the page',
      )!;
      expect(locate).toBeDefined();
      locate.click();
      await rendered.tick();
      expect(sent).toEqual([{ target: 'c1', scroll: true, scope: 's1' }]);
      rendered.unmount();
    } finally {
      panel.highlight = original;
    }
  });

  it('keeps the Alpine tab, dimmed and without a count, when the component has no scopes', async () => {
    const rendered = await render(snapshot(false), 'alpine');
    const tab = rendered.target.querySelector('[data-wp-component-tab="alpine"]')!;
    expect(tab.textContent?.trim()).toBe('Alpine');
    // Opened, it says so in one line.
    expect(rendered.target.querySelector('[data-wp-no-alpine]')!.textContent).toContain(
      'No x-data scopes inside this component.',
    );
    rendered.unmount();

    const onState = await render(snapshot(false));
    expect(onState.target.querySelector('[data-wp-component-tab="alpine"]')!.className).toContain('text-text-muted');
    expect(onState.target.querySelector('[data-wp-no-alpine]')).toBeNull();
    onState.unmount();
  });
});

describe('Components detail — the panel-wide frame (M6.6)', () => {
  it('opens on the detail head, with its actions beside the name', async () => {
    const rendered = await render(snapshot());
    const actions = rendered.buttons().find((b) => b.textContent?.trim() === 'Locate')!;
    expect(actions.closest('[data-wp-component-detail-heading]')).not.toBeNull();
    expect(actions.closest('[data-wp-detail-head]')).not.toBeNull();
    expect(rendered.text()).toContain('Refresh');
    expect(rendered.text()).toContain('Auto-refresh');
    rendered.unmount();
  });

  it('offers State and Alpine as sub-tabs, with or without scopes', async () => {
    const withScopes = await render(snapshot());
    const tabsWith = withScopes.buttons().filter((b) => b.hasAttribute('data-wp-component-tab'));
    expect(tabsWith.map((b) => b.getAttribute('data-wp-component-tab'))).toEqual(['state', 'alpine']);
    withScopes.unmount();

    const without = await render(snapshot(false));
    const tabsWithout = without.buttons().filter((b) => b.hasAttribute('data-wp-component-tab'));
    expect(tabsWithout.map((b) => b.getAttribute('data-wp-component-tab'))).toEqual(['state', 'alpine']);
    without.unmount();
  });

  it('keeps Call a method collapsed below whichever view is open', async () => {
    for (const tab of ['state', 'alpine'] as const) {
      const rendered = await render(snapshot(), tab);
      const column = rendered.target.querySelector('[data-wp-call-column]')!;
      expect(column.textContent).toContain('Call a method');
      // The panel's own disclosure, closed until asked for: no form, no Call.
      const toggle = column.querySelector<HTMLButtonElement>('[data-wp-disclosure-toggle]')!;
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(rendered.buttons().some((b) => b.textContent?.trim() === 'Call')).toBe(false);
      toggle.click();
      await nextTick();
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(rendered.buttons().some((b) => b.textContent?.trim() === 'Call')).toBe(true);
      rendered.unmount();
    }
  });

  it('shows the full id in the heading and the root element as a glyph and plain text', async () => {
    const rendered = await render({ ...snapshot(), id: 'c1-a-long-component-id', descriptor: 'div.counter' });
    expect(rendered.target.querySelector('[data-wp-component-id]')!.textContent).toBe('c1-a-long-component-id');
    const root = rendered.target.querySelector('[data-wp-component-root]')!;
    expect(root.textContent).toBe('div.counter');
    expect(root.className).not.toContain('bg-');
    expect(rendered.text()).toContain('live on this page');
    rendered.unmount();
  });

  it('gives the actions a row of their own, words kept, and moves Call a method under the state when narrow', async () => {
    const restore = withPaneWidth(480);
    try {
      const rendered = await render({ ...snapshot(), descriptor: 'div.counter' });
      const row = rendered.target.querySelector('[data-wp-component-actions-row]')!;
      expect(rendered.target.querySelector('[data-wp-component-detail-heading] [data-wp-component-actions]')).toBeNull();
      expect([...row.querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual(['Refresh', 'Locate', 'Highlight', 'Auto-refresh']);
      expect(row.querySelector('[data-wp-component-root]')!.textContent).toBe('div.counter');
      expect(rendered.target.querySelector('[data-wp-call-column]')!.className).toContain('border-t');
      rendered.unmount();
    } finally {
      restore();
    }
  });
});
