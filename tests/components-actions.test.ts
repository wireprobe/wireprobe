// @vitest-environment happy-dom

import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { describe, expect, it } from 'vitest';
import ComponentsView from '../src/entrypoints/panel/views/ComponentsView.vue';
import { useConnectionStore } from '../src/entrypoints/panel/stores/connection';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import { useUiStore } from '../src/entrypoints/panel/stores/ui';
import type { ComponentSnapshot } from '../src/protocol';

const snapshot = (id: string, name: string, order: number): ComponentSnapshot => ({
  id,
  name,
  parentId: null,
  order,
  state: {},
  badges: {},
});

async function render(): Promise<{
  target: HTMLElement;
  ui: ReturnType<typeof useUiStore>;
  unmount: () => void;
}> {
  const pinia = createPinia();
  setActivePinia(pinia);
  useMirrorStore().components = [
    snapshot('counter-1', 'counter', 0),
    snapshot('beacon-2', 'event-beacon', 1),
  ];
  useConnectionStore().setStatus('connected');
  const ui = useUiStore();
  ui.select('counter-1');

  const target = document.createElement('div');
  const app = createApp(ComponentsView, { toggleAutoRefresh: () => {} });
  app.use(pinia);
  app.mount(target);
  await nextTick();
  return { target, ui, unmount: () => app.unmount() };
}

function input(target: HTMLElement, name: string): HTMLInputElement {
  const field = target.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  if (!field) throw new Error(`missing ${name} input`);
  return field;
}

function type(target: HTMLElement, name: string, value: string): void {
  const field = input(target, name);
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Components per-component actions', () => {
  it('keeps method and parameter drafts distinct for each component', async () => {
    const rendered = await render();

    type(rendered.target, 'method', 'increment');
    type(rendered.target, 'params', '[2]');
    await nextTick();

    rendered.ui.select('beacon-2');
    await nextTick();
    expect(input(rendered.target, 'method').value).toBe('');
    expect(input(rendered.target, 'params').value).toBe('[]');

    type(rendered.target, 'method', 'ping');
    type(rendered.target, 'params', '["ready"]');
    await nextTick();

    rendered.ui.select('counter-1');
    await nextTick();
    expect(input(rendered.target, 'method').value).toBe('increment');
    expect(input(rendered.target, 'params').value).toBe('[2]');

    rendered.ui.select('beacon-2');
    await nextTick();
    expect(input(rendered.target, 'method').value).toBe('ping');
    expect(input(rendered.target, 'params').value).toBe('["ready"]');

    rendered.unmount();
  });

  it('keeps Refresh a separate control from the custom method form', async () => {
    const rendered = await render();
    const actions = rendered.target.querySelector<HTMLElement>('[aria-label="Component actions"]');
    const customCall = rendered.target.querySelector<HTMLElement>('[aria-label="Custom method call"]');
    const refreshButton = [...(actions?.querySelectorAll('button') ?? [])].find((button) =>
      button.textContent?.includes('Refresh'),
    );

    expect(actions).not.toBeNull();
    expect(customCall).not.toBeNull();
    expect(refreshButton).toBeDefined();
    // The two must not nest: a click on one can never be a click on the other.
    expect(customCall?.contains(refreshButton ?? null)).toBe(false);
    expect(actions?.contains(customCall)).toBe(false);
    expect(customCall?.querySelector('input[name="method"]')).not.toBeNull();
    expect(customCall?.querySelector('input[name="params"]')).not.toBeNull();

    rendered.unmount();
  });
});
