// @vitest-environment happy-dom

/**
 * The Server tab over the state fixtures (M6.3 unit 6): payloads derived from
 * real emissions of the states the demos never reach — capped lists, an
 * application rule, credential columns, a non-local environment, a disabled
 * collector. Every absence or cut says so, in the companion's own words.
 */

import { readdirSync, readFileSync } from 'node:fs';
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

async function render(source: string | CompanionPayload) {
  const data = typeof source === 'string' ? fixture(source) : source;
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
    // The list shows the lock only; selecting a row gives the reason in Details.
    expect(view.target.querySelector('[data-wp-queries]')!.textContent).not.toContain('withheld by');
    const reasons: string[] = [];
    for (const row of view.target.querySelectorAll<HTMLButtonElement>('[data-wp-queries] [data-wp-row]')) {
      row.click();
      await nextTick();
      reasons.push(view.target.querySelector('[data-wp-query-details]')!.textContent ?? '');
    }
    const text = reasons.join('\n');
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

    // Eighty rows in the component, none with five different values.
    const below = await render('state-rows.json');
    expect(below.target.querySelectorAll('[data-wp-by-component] [data-wp-query-row]')).toHaveLength(80);
    expect(below.text()).not.toContain('N+1 suspected');
    expect(below.target.querySelectorAll('[data-wp-label]')).toHaveLength(0);
    below.unmount();
  });

  it('queries sit in three sections: across, by component, and outside components', async () => {
    const view = await render('state-rows.json');
    const byComponent = view.target.querySelector('[data-wp-by-component]')!;
    expect(byComponent.textContent).toContain('By component');
    expect(byComponent.textContent).toContain('1 component · 80 rows');
    expect(byComponent.querySelectorAll('[data-wp-query-group]')).toHaveLength(1);

    // The session's read and write ran while no component was running.
    const outside = view.target.querySelector('[data-wp-outside]')!;
    expect(outside.textContent).toContain('Outside components');
    expect(outside.textContent).toContain(`${view.data.queries!.length} rows`);
    expect(outside.textContent).toContain('not attributed to a component — ran while no component was running');
    expect(outside.querySelectorAll('[data-wp-query-row]')).toHaveLength(view.data.queries!.length);
    // A section, never a group that looks like a component.
    expect(outside.querySelector('[data-wp-query-group]')).toBeNull();
    // Order: across, then by component, then outside.
    const order = [...view.target.querySelectorAll('[data-wp-across], [data-wp-by-component], [data-wp-outside]')];
    expect(order.map((node) => [...node.attributes].find((a) => a.name.startsWith('data-wp-'))!.name)).toEqual([
      'data-wp-across',
      'data-wp-by-component',
      'data-wp-outside',
    ]);
    view.unmount();
  });

  it('has no outside section when every query ran in a component', async () => {
    const { queries: _unattributed, ...boot } = fixture('v3-boot.json');
    const view = await render(boot);
    expect(view.target.querySelector('[data-wp-outside]')).toBeNull();
    expect(view.target.querySelector('[data-wp-by-component]')).not.toBeNull();
    view.unmount();
  });

  it('each section hides and shows from its header, and keeps its header and counts', async () => {
    const view = await render('v3-boot.json');
    const toggle = (key: string) => view.target.querySelector<HTMLButtonElement>(`[data-wp-section-toggle="${key}"]`)!;
    const rowsIn = (selector: string) => view.target.querySelectorAll(`${selector} [data-wp-query-row]`).length;

    for (const [key, selector] of [
      ['components', '[data-wp-by-component]'],
      ['outside', '[data-wp-outside]'],
    ] as const) {
      expect(rowsIn(selector)).toBeGreaterThan(0);
      expect(toggle(key).getAttribute('aria-expanded')).toBe('true');
      toggle(key).click();
      await nextTick();
      expect(rowsIn(selector)).toBe(0);
      expect(toggle(key).getAttribute('aria-expanded')).toBe('false');
      expect(view.target.querySelector(selector)!.textContent).toMatch(/\d+ rows/);
      toggle(key).click();
      await nextTick();
      expect(rowsIn(selector)).toBeGreaterThan(0);
    }

    const entries = () => view.target.querySelectorAll('[data-wp-across-entry]').length;
    expect(entries()).toBeGreaterThan(0);
    toggle('across').click();
    await nextTick();
    expect(entries()).toBe(0);
    expect(view.target.querySelector('[data-wp-across]')!.textContent).toContain('statements that ran in more than one component');
    view.unmount();
  });

  it('a jump from a cross-component entry shows the By component section again', async () => {
    const view = await render('v3-boot.json');
    view.target.querySelector<HTMLButtonElement>('[data-wp-section-toggle="components"]')!.click();
    await nextTick();
    view.target.querySelector<HTMLButtonElement>('[data-wp-across-entry]')!.click();
    await nextTick();
    view.target.querySelector<HTMLButtonElement>('[data-wp-across-matches] button')!.click();
    await nextTick();
    await nextTick();
    expect(view.target.querySelectorAll('[data-wp-by-component] [data-wp-query-row]').length).toBeGreaterThan(0);
    view.unmount();
  });

  it('has no handle on an empty cross-component section', async () => {
    const view = await render('state-rows.json');
    const across = view.target.querySelector('[data-wp-section-toggle="across"]')!;
    expect(across.tagName).toBe('DIV');
    expect(across.hasAttribute('aria-expanded')).toBe(false);
    view.unmount();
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
    (view.target.querySelector('[data-wp-detail-tab="performance"]') as HTMLButtonElement).click();
    await nextTick();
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

describe('fixture timings', () => {
  const PHASES = ['mount_ms', 'hydrate_ms', 'update_ms', 'call_ms', 'render_ms', 'dehydrate_ms'] as const;
  const files = readdirSync(resolve(__dirname, 'fixtures/companion/valid')).filter((f) => f.endsWith('.json'));

  // The Performance legend says the phases add up to the total; the
  // fixtures, like the companion, have to agree.
  it.each(files)('%s: each component\'s phases add up to its total', (file) => {
    for (const component of fixture(file).components ?? []) {
      const t = component.timings;
      if (t?.total_ms === undefined) continue;
      const sum = PHASES.reduce((total, key) => total + (t[key] ?? 0), 0);
      expect(Math.abs(t.total_ms - sum), `${file} ${component.name ?? component.id}`).toBeLessThan(0.005);
    }
  });
});
