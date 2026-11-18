// @vitest-environment happy-dom

/**
 * The shared sub-tab strip (M6.6 unit 1): each detail keeps its own selectors
 * through `name`, a tab carries its count or diff counts, a waiting tab is
 * dimmed, and a click reports the tab's id.
 */

import { createApp, h, nextTick } from 'vue';
import { describe, expect, it } from 'vitest';
import SubTabs, { type SubTab } from '../src/entrypoints/panel/components/ui/SubTabs.vue';

type Id = 'one' | 'two' | 'three';

const TABS: SubTab<Id>[] = [
  { id: 'one', label: 'One', icon: 'update', count: '3' },
  { id: 'two', label: 'Two', icon: 'diff', diff: { changed: 2, added: 1, removed: 0 } },
  { id: 'three', label: 'Three', icon: 'html', waiting: true },
];

async function mount(name: string, picked: Id[] = []) {
  const target = document.createElement('div');
  const app = createApp({
    render: () =>
      h(SubTabs<Id>, {
        tabs: TABS,
        modelValue: 'one',
        label: 'Some detail',
        name,
        'onUpdate:modelValue': (id: Id) => picked.push(id),
      }),
  });
  app.mount(target);
  await nextTick();
  return target;
}

describe('SubTabs', () => {
  it('names its selectors after the detail it belongs to', async () => {
    const el = await mount('request');
    expect(el.querySelector('[data-wp-request-tabs]')).not.toBeNull();
    expect(el.querySelectorAll('[data-wp-request-tab]')).toHaveLength(3);
    expect(el.querySelector('[data-wp-request-tab="two"]')?.textContent).toContain('Two');

    const other = await mount('detail');
    expect(other.querySelector('[data-wp-detail-tab="one"]')).not.toBeNull();
    expect(other.querySelector('[data-wp-request-tab]')).toBeNull();
  });

  it('shows a count, diff counts in their tones, and dims a waiting tab', async () => {
    const el = await mount('request');
    expect(el.querySelector('[data-wp-request-tab="one"]')?.textContent).toContain('3');
    const diff = el.querySelector('[data-wp-request-tab="two"] [data-wp-change-count]');
    expect(diff?.textContent?.replace(/\s+/g, '')).toBe('~2+1');
    expect(diff?.querySelector('.text-status-warning-text')?.textContent).toBe('~2');
    const waiting = el.querySelector('[data-wp-request-tab="three"]');
    expect(waiting?.className).toContain('text-text-muted');
    expect(el.querySelector('[data-wp-request-tab="one"]')?.getAttribute('aria-selected')).toBe('true');
    // The side rail's language: the current tab is a filled pill, never an underline.
    const current = el.querySelector('[data-wp-request-tab="one"]')!;
    expect(current.className).toContain('bg-surface-selected');
    expect(current.className).toContain('text-accent-text');
    expect(current.className).not.toContain('shadow-');
    expect(el.querySelector('[data-wp-request-tab="two"]')!.className).not.toContain('bg-surface-selected');
    expect(el.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe('Some detail');
  });

  it('reports the clicked tab', async () => {
    const picked: Id[] = [];
    const el = await mount('request', picked);
    el.querySelector<HTMLButtonElement>('[data-wp-request-tab="two"]')?.click();
    expect(picked).toEqual(['two']);
  });
});
