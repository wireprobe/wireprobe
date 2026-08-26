// @vitest-environment happy-dom

import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { describe, expect, it } from 'vitest';
import ComponentsView from '../src/entrypoints/panel/views/ComponentsView.vue';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import { useUiStore } from '../src/entrypoints/panel/stores/ui';
import type { ComponentSnapshot } from '../src/protocol';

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
        size: 20,
        unreadKeys: 2,
        data: { $wire: { __wireprobe_alpine: 'wire', componentId: 'c1' }, doubled: 2 },
      }],
    },
  } : {}),
});

async function render(component: ComponentSnapshot): Promise<{ text: string; unmount: () => void }> {
  const pinia = createPinia();
  setActivePinia(pinia);
  useMirrorStore().components = [component];
  useUiStore().select(component.id);
  const target = document.createElement('div');
  const app = createApp(ComponentsView, { toggleAutoRefresh: () => {} });
  app.use(pinia);
  app.mount(target);
  await nextTick();
  return { text: target.textContent ?? '', unmount: () => app.unmount() };
}

describe('Components Alpine-in-context section', () => {
  it('renders read-only scopes, binding marker, budget marker, and disclosures', async () => {
    const rendered = await render(snapshot());
    expect(rendered.text).toContain('Alpine scopes');
    expect(rendered.text).toContain('div#scope');
    expect(rendered.text).toContain('bound to Livewire #c1');
    expect(rendered.text).toContain('2 properties not captured (time budget)');
    expect(rendered.text).toContain('x-data getters run during capture');
    expect(rendered.text).toContain('purely programmatic changes appear at the next trigger');
    expect(rendered.text).not.toContain('toggle');
    rendered.unmount();
  });

  it('renders no Alpine section at all when the optional field is absent', async () => {
    const rendered = await render(snapshot(false));
    expect(rendered.text).not.toContain('Alpine scopes');
    rendered.unmount();
  });
});
