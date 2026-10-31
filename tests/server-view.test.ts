// @vitest-environment happy-dom

/** The Server tab (M6.3 §1, outcome A): locked, then a master-detail over
 * the document's payloads; every block renders what the payload says. */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick, type Component } from 'vue';
import { describe, expect, it } from 'vitest';
import RequestsView from '../src/entrypoints/panel/views/RequestsView.vue';
import ServerView from '../src/entrypoints/panel/views/ServerView.vue';
import { PrefsStore } from '../src/entrypoints/panel/prefs';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import { useUiStore, __setPrefsStoreForTests } from '../src/entrypoints/panel/stores/ui';
import { MASK_GLYPH } from '../src/entrypoints/panel/viewmodel/mask';
import {
  companionData,
  companionState,
  requestStart,
  requestSuccess,
  type CompanionPayload,
  type NormalizedEvent,
} from '../src/protocol';

const fixture = (name: string) =>
  JSON.parse(readFileSync(resolve(__dirname, 'fixtures/companion/valid', name), 'utf8')) as CompanionPayload;

const BOOT = fixture('v3-boot.json');
const UPDATE = fixture('v3-update.json');

async function render(component: Component, events: NormalizedEvent[], observed = true) {
  const pinia = createPinia();
  setActivePinia(pinia);
  __setPrefsStoreForTests(new PrefsStore(null));
  const ui = useUiStore();
  ui.loadPrefs();
  const mirror = useMirrorStore();
  if (observed) mirror.appendEvents([companionState(0, { observed: true, v: 1 })]);
  mirror.appendEvents(events);
  const target = document.createElement('div');
  const app = createApp(component);
  app.use(pinia);
  app.mount(target);
  await nextTick();
  return { target, ui, mirror, text: () => target.textContent ?? '', unmount: () => app.unmount() };
}

const withEnv = (data: CompanionPayload, env: string): CompanionPayload => ({
  ...data,
  app: { ...data.app, env },
});

describe('Server tab — locked', () => {
  it('says not observed, lists causes as possibilities, names the command, and sells nothing', async () => {
    const view = await render(ServerView, [], false);
    const text = view.text();
    expect(text).toContain('No companion response observed on this page');
    expect(text).toContain('Possible causes');
    expect(text).toContain('viewWireprobe');
    expect(text).toContain('php artisan wireprobe:status');
    expect(text).toContain("illustration · not this page's data");
    for (const banned of ['not installed', 'not detected', 'Pro', 'paid', 'license', 'buy']) {
      expect(text).not.toContain(banned);
    }
    view.unmount();
  });
});

describe('Server tab — the payload list', () => {
  it('lists newest first, labels the page load, and follows the newest until a pick', async () => {
    const view = await render(ServerView, [
      companionData(1, BOOT.id, 100, BOOT),
      companionData(2, UPDATE.id, 100, UPDATE, 'r1'),
    ]);
    const rows = [...view.target.querySelectorAll('[data-wp-row]')];
    expect(rows).toHaveLength(2);
    expect(rows[1]!.textContent).toContain('page load');
    expect(view.target.querySelector('[data-wp-following]')).not.toBeNull();

    (rows[1] as HTMLButtonElement).click();
    await nextTick();
    expect(view.text()).toContain('Pinned');
    expect(view.text()).toContain('Jump to newest');
    view.mirror.appendEvents([companionData(3, 'later', 100, { ...UPDATE, id: 'later' }, 'r2')]);
    await nextTick();
    // Stays on the pick; the summary still describes the page load.
    expect(view.target.querySelector('[data-wp-server-summary]')!.textContent).toContain('11 components');

    (view.target.querySelector('[data-wp-jump-newest]') as HTMLButtonElement).click();
    await nextTick();
    expect(view.target.querySelector('[data-wp-following]')).not.toBeNull();
    view.unmount();
  });
});

describe('Server tab — the detail', () => {
  it('renders queries, the cross-component block, performance and effects', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    const text = view.text();
    expect(text).toContain('Across components');
    expect(text).toContain('N+1 suspected across 7 components');
    expect(text).toContain('Repeated across 7 components');
    expect(text).toContain('grouped by SQL text with quoted strings blanked');
    expect(text).toContain('Performance');
    expect(text).toContain('Phases are measured boundary to boundary and add up to the total');
    expect(text).toContain('incl. children');
    expect(text).toContain('Net memory change');
    expect(text).toContain('No jobs, mail or notifications reported for this request.');
    view.unmount();
  });

  it('labels only past the threshold', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    const labels = [...view.target.querySelectorAll('[data-wp-label]')].map((node) => node.getAttribute('data-wp-label'));
    // voyage-board's 6-distinct select is the only within-component N+1.
    expect(labels.filter((label) => label === 'n+1')).toHaveLength(1);
    view.unmount();
  });

  it('opens a cross-component entry to the components it ran in', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    (view.target.querySelector('[data-wp-across-entry]') as HTMLButtonElement).click();
    await nextTick();
    const matches = view.target.querySelector('[data-wp-across-matches]')!;
    expect(matches.textContent).toContain('Ran in · 7 components');
    expect(matches.textContent).toContain('voyage-board');
    view.unmount();
  });

  it('warns on a non-local environment, naming it', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, withEnv(BOOT, 'staging'))]);
    expect(view.target.querySelector('[data-wp-env-banner]')!.textContent).toContain(
      'staging — the server reports a non-local environment',
    );
    view.unmount();
    const local = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    expect(local.target.querySelector('[data-wp-env-banner]')).toBeNull();
    local.unmount();
  });

  it('masks bindings and keeps the SQL shape and the counts', async () => {
    const view = await render(ServerView, [companionData(1, UPDATE.id, 100, UPDATE, 'r1')]);
    view.ui.setMaskValues(true);
    await nextTick();
    for (const row of view.target.querySelectorAll<HTMLButtonElement>('[data-wp-query-row]')) row.click();
    await nextTick();
    const variants = [...view.target.querySelectorAll('[data-wp-variant]')];
    expect(variants.length).toBeGreaterThan(0);
    for (const variant of variants) expect(variant.textContent).toContain(MASK_GLYPH);
    expect(view.text()).toContain('"voyages"."ship_id" = ?');
    view.unmount();
  });
});

describe('Requests detail — server blocks', () => {
  const exchange = (id: string): NormalizedEvent[] => [
    requestStart(1, id, '/livewire/update', 'POST', 100, [], [{ componentId: UPDATE.components![0]!.id, name: 'ship-log', bytes: 50 }]),
    requestSuccess(3, id, 200, 12, 800, [{ componentId: UPDATE.components![0]!.id, bytes: 40 }]),
  ];

  it('shows the timing strip and the effects inside the entry', async () => {
    const view = await render(RequestsView, [...exchange('r1'), companionData(2, UPDATE.id, 100, UPDATE, 'r1')]);
    expect(view.target.querySelector('[data-wp-timing-strip]')).not.toBeNull();
    expect(view.text()).toContain('Server timing');
    expect(view.text()).toContain('Server effects');
    view.unmount();
  });

  it('says "no companion data for this request" once the document has carried some', async () => {
    const view = await render(RequestsView, exchange('r1'));
    expect(view.target.querySelector('[data-wp-no-companion-data]')).not.toBeNull();
    view.unmount();
    const never = await render(RequestsView, exchange('r1'), false);
    expect(never.target.querySelector('[data-wp-no-companion-data]')).toBeNull();
    never.unmount();
  });
});
