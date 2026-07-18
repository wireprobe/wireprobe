// @vitest-environment happy-dom

import { createPinia, setActivePinia } from 'pinia';
import { createApp, h, nextTick } from 'vue';
import { describe, expect, it } from 'vitest';
import StateNode from '../src/entrypoints/panel/components/StateNode.vue';
import { useCommandsStore } from '../src/entrypoints/panel/stores/commands';

describe('StateNode inspected values', () => {
  it('renders a cached result once without recursively reading the same cache key', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    useCommandsStore().cacheInspection('cargo', 'ballast', 'inspected ballast');

    const target = document.createElement('div');
    const app = createApp({
      render: () =>
        h(StateNode, {
          componentId: 'cargo',
          name: 'ballast',
          path: 'ballast',
          value: {
            __lw_stub: true,
            type: 'string',
            size: 16_384,
            path: 'ballast',
            reason: 'size',
          },
          badges: {},
          depth: 0,
        }),
    });
    app.use(pinia);

    app.mount(target);
    await nextTick();

    expect(target.textContent).toContain('inspected');
    expect(target.textContent).toContain('"inspected ballast"');
    expect(target.textContent?.match(/inspected ballast/g)).toHaveLength(1);

    app.unmount();
  });
});
