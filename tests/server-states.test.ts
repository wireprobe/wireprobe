// @vitest-environment happy-dom

/**
 * The Server tab over the state fixtures (M6.3 unit 6): payloads derived from
 * real emissions of the states the demos never reach — capped lists, an
 * application rule, credential columns, a non-local environment, a disabled
 * collector. Every absence or cut says so, in the companion's own words.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { describe, expect, it } from 'vitest';
import ServerView from '../src/entrypoints/panel/views/ServerView.vue';
import { PrefsStore } from '../src/entrypoints/panel/prefs';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import { useUiStore, __setPrefsStoreForTests } from '../src/entrypoints/panel/stores/ui';
import { companionData, companionState, type CompanionPayload } from '../src/protocol';

const fixture = (name: string) =>
  JSON.parse(readFileSync(resolve(__dirname, 'fixtures/companion/valid', name), 'utf8')) as CompanionPayload;

async function render(name: string) {
  const data = fixture(name);
  const pinia = createPinia();
  setActivePinia(pinia);
  __setPrefsStoreForTests(new PrefsStore(null));
  useUiStore().loadPrefs();
  useMirrorStore().appendEvents([companionState(0, { observed: true, v: 1 }), companionData(1, data.id, 100, data)]);
  const target = document.createElement('div');
  const app = createApp(ServerView);
  app.use(pinia);
  app.mount(target);
  await nextTick();
  const notes = () => [...target.querySelectorAll('[data-wp-companion-note]')].map((n) => n.textContent ?? '');
  return { data, target, notes, text: () => target.textContent ?? '', unmount: () => app.unmount() };
}

const reason = (data: CompanionPayload, code: string): string => data.notes!.find((n) => n.code === code)!.reason;

describe('Server tab — state fixtures', () => {
  it('withheld: names the application rule and each credential column, and quotes the ignored entry', async () => {
    const view = await render('state-withheld.json');
    const text = view.text();
    expect(text).toContain('withheld by application rule — table state_secrets');
    expect(text).toContain('withheld by the companion — framework credential column users.password');
    expect(text).toContain('withheld by the companion — framework credential column users.remember_token');
    expect(view.notes().join('\n')).toContain(reason(view.data, 'withheld_table_invalid'));
    view.unmount();
  });

  it('a non-local environment: the banner names it', async () => {
    const view = await render('state-staging-variants.json');
    expect(view.target.querySelector('[data-wp-env-banner]')!.textContent).toContain(
      'staging — the server reports a non-local environment',
    );
    expect(view.notes().join('\n')).toContain(reason(view.data, 'variants_capped'));
    view.unmount();
  });

  it('the N+1 label appears past its threshold and nowhere below it', async () => {
    const past = await render('state-staging-variants.json');
    expect([...past.target.querySelectorAll('[data-wp-label]')].map((l) => l.textContent?.trim())).toContain('N+1 suspected');
    expect(past.text()).toContain('N+1 suspected');
    past.unmount();

    // Eighty rows in the component (and the session's two outside it), none
    // with five different values.
    const below = await render('state-rows.json');
    expect(below.data.components![0]!.queries).toHaveLength(80);
    expect(below.target.querySelectorAll('[data-wp-query-row]')).toHaveLength(80 + below.data.queries!.length);
    expect(below.text()).not.toContain('N+1 suspected');
    expect(below.target.querySelectorAll('[data-wp-label]')).toHaveLength(0);
    below.unmount();
  });

  it('a capped query list says it was cut and quotes the cap', async () => {
    const view = await render('state-rows.json');
    expect(view.text()).toContain('80 rows listed');
    expect(view.target.querySelector('[data-wp-query-group]')!.textContent).toContain('truncated');
    expect(view.notes().join('\n')).toContain(reason(view.data, 'queries_capped'));
    view.unmount();
  });

  it('a capped cross-component list says so', async () => {
    const view = await render('state-across-capped.json');
    expect(view.target.querySelector('[data-wp-across]')!.textContent).toContain('List capped at 20');
    expect(view.notes().join('\n')).toContain(reason(view.data, 'across_capped'));
    view.unmount();
  });

  it('a capped component list says "listed" and quotes the cap in Performance', async () => {
    const view = await render('state-many.json');
    const performance = view.target.querySelector('[data-wp-performance]')!;
    expect(performance.textContent).toContain('80 components listed');
    expect(performance.textContent).toContain(reason(view.data, 'components_capped'));
    view.unmount();
  });

  it('clipped values: the note is quoted where the values are', async () => {
    const view = await render('state-clipped.json');
    expect(view.notes().join('\n')).toContain(reason(view.data, 'values_clipped'));
    view.unmount();
  });

  it('a disabled queries collector: the section says so and lists no row', async () => {
    const view = await render('state-fault.json');
    expect(view.target.querySelector('[data-wp-queries]')!.textContent).toContain(
      'Timings and effects are still reported. The companion says: the queries collector disabled itself after an error',
    );
    expect(view.target.querySelectorAll('[data-wp-query-row]')).toHaveLength(0);
    view.unmount();
  });
});
