// @vitest-environment happy-dom

import { createPinia, setActivePinia } from 'pinia';
import { createApp, h, nextTick } from 'vue';
import { describe, expect, it } from 'vitest';
import StateNode from '../src/entrypoints/panel/components/StateNode.vue';
import { useCommandsStore } from '../src/entrypoints/panel/stores/commands';
import { useConnectionStore } from '../src/entrypoints/panel/stores/connection';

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

describe('StateNode editing', () => {
  it('clears the validation error when the edit is cancelled with Esc', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    useConnectionStore().setStatus('connected');

    const target = document.createElement('div');
    const app = createApp({
      render: () =>
        h(StateNode, {
          componentId: 'counter',
          name: 'count',
          path: 'count',
          value: 5,
          badges: {},
          depth: 0,
        }),
    });
    app.use(pinia);
    app.mount(target);
    await nextTick();

    const editButton = [...target.querySelectorAll('button')].find(
      (b) => b.textContent === 'edit',
    )!;
    editButton.click();
    await nextTick();

    const input = target.querySelector('input')!;
    input.value = 'abc';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' }));
    await nextTick();
    expect(target.textContent).toContain('enter a finite number');

    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape' }));
    await nextTick();
    expect(target.querySelector('input')).toBeNull();
    expect(target.textContent).not.toContain('enter a finite number');

    app.unmount();
  });
});
