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

    const editButton = target.querySelector<HTMLButtonElement>('[aria-label="Edit count"]')!;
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

describe('StateNode stub labels', () => {
  const renderStub = async (stub: Record<string, unknown>) => {
    setActivePinia(createPinia());
    const target = document.createElement('div');
    const app = createApp({
      render: () =>
        h(StateNode, {
          componentId: 'c1',
          name: 'quantity',
          path: 'quantity',
          value: stub as never,
          badges: {},
          depth: 0,
        }),
    });
    app.use(createPinia());
    app.mount(target);
    await nextTick();
    return {
      text: target.textContent ?? '',
      title: target.querySelector('[title]')?.getAttribute('title') ?? '',
      unmount: () => app.unmount(),
    };
  };

  it('names a class instance instead of printing a bare minified letter', async () => {
    // What a production bundle actually produces: an IMask instance whose
    // class the bundler renamed to `W`. `[W]` on its own said nothing.
    const rendered = await renderStub({
      __lw_stub: true, type: 'W', size: 0, path: 'quantity', reason: 'unsupported',
    });
    expect(rendered.text).toContain('[W — class instance]');
    expect(rendered.title).toContain('class “W”');
    expect(rendered.title).toContain('Minified builds shorten');
    rendered.unmount();
  });

  it('leaves the previews that already said something alone', async () => {
    const fn = await renderStub({
      __lw_stub: true, type: 'function', size: 0, path: 'quantity',
      reason: 'unsupported', preview: 'ƒ recalc()',
    });
    expect(fn.text).toContain('ƒ recalc()');
    expect(fn.text).not.toContain('class instance');
    fn.unmount();

    const capped = await renderStub({
      __lw_stub: true, type: 'array', size: 14_800, path: 'quantity', reason: 'size',
    });
    expect(capped.text).toContain('[array capped — 14800 bytes]');
    expect(capped.title).toBe('quantity');
    capped.unmount();
  });
});

describe('StateNode string values', () => {
  const renderValue = async (name: string, value: string) => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const target = document.createElement('div');
    const app = createApp({
      render: () => h(StateNode, { componentId: 'c1', name, path: name, value, badges: {}, depth: 0 }),
    });
    app.use(pinia);
    app.mount(target);
    await nextTick();
    const text = target.textContent ?? '';
    app.unmount();
    return text;
  };

  // Vue casts '' (and a string equal to the prop's own name) to `true` for a
  // prop whose runtime types list Boolean before String. An empty search box
  // then read `true` and offered a Toggle that would have written a boolean.
  it('shows an empty string as an empty string, not as true', async () => {
    const text = await renderValue('tableSearch', '');
    expect(text).toContain('""');
    expect(text).not.toContain('true');
    expect(text).not.toContain('Toggle');
  });

  it('shows the string "value" as that string', async () => {
    const text = await renderValue('label', 'value');
    expect(text).toContain('"value"');
    expect(text).not.toContain('Toggle');
  });
});
