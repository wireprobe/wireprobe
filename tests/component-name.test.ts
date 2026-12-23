// @vitest-environment happy-dom

import { createApp, h } from 'vue';
import { describe, expect, it } from 'vitest';
import ComponentName from '../src/entrypoints/panel/components/ui/ComponentName.vue';
import { splitName } from '../src/entrypoints/panel/viewmodel/format';

describe('splitName', () => {
  it('keeps the last segment of a class name, with the separator before it', () => {
    expect(splitName('App\\Filament\\Resources\\Shop\\Orders\\Pages\\ListOrders')).toEqual({
      head: 'App\\Filament\\Resources\\Shop\\Orders\\Pages',
      tail: '\\ListOrders',
    });
  });

  it('keeps the last segment of a dotted name', () => {
    expect(splitName('shop.orders.list-orders')).toEqual({ head: 'shop.orders', tail: '.list-orders' });
  });

  it('splits at whichever separator comes last', () => {
    expect(splitName('App\\Livewire\\orders.index')).toEqual({ head: 'App\\Livewire\\orders', tail: '.index' });
  });

  it('gives a name with no separator inside it no head', () => {
    for (const name of ['counter', '\\Counter', '.counter', 'counter.', 'Counter\\', '']) {
      expect(splitName(name)).toEqual({ head: '', tail: name });
    }
  });

  it('always gives back the whole name', () => {
    for (const name of ['a.b', 'a\\b', 'pages::orders.index', 'App\\Models\\Order', 'x']) {
      const { head, tail } = splitName(name);
      expect(head + tail).toBe(name);
    }
  });
});

describe('ComponentName', () => {
  const mount = (name: string) => {
    const target = document.createElement('div');
    const app = createApp({ render: () => h(ComponentName, { name }) });
    app.mount(target);
    return { target, root: target.querySelector<HTMLElement>('[data-wp-name]')!, unmount: () => app.unmount() };
  };

  it('holds the whole name as unbroken text, and as the tooltip', () => {
    const name = 'App\\Filament\\Resources\\Shop\\Orders\\Pages\\ListOrders';
    const view = mount(name);
    expect(view.root.textContent).toBe(name);
    expect(view.root.getAttribute('title')).toBe(name);
    // Two boxes would be announced as two words: the label keeps the name whole.
    expect(view.root.getAttribute('aria-label')).toBe(name);
    view.unmount();
  });

  it('puts the last segment in the part that stays, and tells the style how wide it is', () => {
    const view = mount('shop.orders.list-orders');
    expect(view.root.querySelector('.wp-name-head')!.textContent).toBe('shop.orders');
    expect(view.root.querySelector('.wp-name-tail')!.textContent).toBe('.list-orders');
    expect(view.root.style.getPropertyValue('--wp-name-tail')).toBe('12');
    view.unmount();
  });

  it('renders a name with no separator as one part', () => {
    const view = mount('counter');
    expect(view.root.querySelector('.wp-name-head')).toBeNull();
    expect(view.root.hasAttribute('aria-label')).toBe(false);
    expect(view.root.querySelector('.wp-name-tail')!.textContent).toBe('counter');
    view.unmount();
  });
});
