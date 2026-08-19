// @vitest-environment happy-dom

import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { describe, expect, it } from 'vitest';
import RequestsView from '../src/entrypoints/panel/views/RequestsView.vue';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import { requestStart, requestSuccess } from '../src/protocol';

async function render(linked: boolean): Promise<{ text: string; unmount: () => void }> {
  const pinia = createPinia();
  setActivePinia(pinia);
  const commitIds = linked ? { commitIds: ['commit-abcdef123456'] } : {};
  useMirrorStore().appendEvents([
    requestStart(1, 'r1', '/update', 'POST', 10, [], [
      { componentId: 'c1', name: 'counter', bytes: 5, ...commitIds },
    ]),
    requestSuccess(2, 'r1', 200, 1, 8, [
      { componentId: 'c1', bytes: 4, ...commitIds },
    ]),
  ]);
  const target = document.createElement('div');
  const app = createApp(RequestsView);
  app.use(pinia);
  app.mount(target);
  await nextTick();
  return { text: target.textContent ?? '', unmount: () => app.unmount() };
}

async function renderResponseOnly(): Promise<{ text: string; unmount: () => void }> {
  const pinia = createPinia();
  setActivePinia(pinia);
  useMirrorStore().appendEvents([
    requestStart(1, 'r1', '/update', 'POST', 10, [], [
      { componentId: 'c1', name: 'counter', bytes: 5 },
    ]),
    requestSuccess(2, 'r1', 200, 1, 8, [
      { componentId: 'c1', bytes: 4, commitIds: ['commit-abcdef123456'] },
    ]),
  ]);
  const target = document.createElement('div');
  const app = createApp(RequestsView);
  app.use(pinia);
  app.mount(target);
  await nextTick();
  return { text: target.textContent ?? '', unmount: () => app.unmount() };
}

describe('Requests documented commit linkage', () => {
  it('renders the commit reference when the runtime recorded one', async () => {
    const view = await render(true);
    expect(view.text).toContain('commit commit-a');
    view.unmount();
  });

  it('makes no commit claim at all when linkage is absent (the v3 case)', async () => {
    const view = await render(false);
    expect(view.text).not.toContain('commit commit-a');
    expect(view.text).not.toContain('commit ');
    view.unmount();
  });

  it('shows the linkage even when only the response side carried it', async () => {
    const view = await renderResponseOnly();
    expect(view.text).toContain('commit commit-a');
    view.unmount();
  });
});
