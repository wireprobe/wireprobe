// @vitest-environment happy-dom

/** The Server tab (M6.3 §1, outcome A): waiting, then a master-detail over
 * the document's payloads; every block renders what the payload says. */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPinia, setActivePinia } from 'pinia';
import { createApp, h, nextTick, type Component } from 'vue';
import { afterEach, describe, expect, it } from 'vitest';
import { panelFrame } from '../src/entrypoints/panel/components/ui/panel-frame';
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

describe('Server tab — waiting for data', () => {
  it('says not observed, lists causes as possibilities, names the command, and sells nothing', async () => {
    const view = await render(ServerView, [], false);
    const text = view.text();
    expect(text).toContain('No companion response observed on this page');
    expect(text).toContain('Possible causes');
    expect(text).toContain('viewWireprobe');
    expect(text).toContain('php artisan wireprobe:status');
    expect(text).toContain("illustration · not this page's data");
    for (const banned of ['not installed', 'not detected', 'Pro', 'paid', 'license', 'buy', 'locked', 'unlock']) {
      expect(text).not.toContain(banned);
    }
    view.unmount();
  });

  it('says where the companion comes from, with a link to its repository and one to the site', async () => {
    const view = await render(ServerView, [], false);
    const proposal = view.target.querySelector('[data-wp-companion-links]')!;
    expect(proposal.textContent).toContain('free, open-source Laravel package');
    const links = [...proposal.querySelectorAll('a')];
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['GitHub', 'https://github.com/wireprobe/companion'],
      ['wireprobe.dev', 'https://wireprobe.dev'],
    ]);
    for (const link of links) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noreferrer');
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
    const rows = [...view.target.querySelectorAll('[data-wp-server-list] [data-wp-row]')];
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
  it('renders queries, performance and effects each on its own tab', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    const tabs = view.target.querySelector('[data-wp-detail-tabs]')!;
    expect(tabs.textContent).toContain('Queries');
    expect(tabs.textContent).toContain('Performance');
    let text = view.text();
    expect(text).toContain('Across components');
    expect(text).toContain('N+1 suspected across 7 components');
    expect(text).toContain('Repeated across 7 components');
    expect(view.target.querySelector('[data-wp-performance]')).toBeNull();
    expect(view.target.querySelector('[data-wp-query-details]')).toBeNull();

    (view.target.querySelector('[data-wp-detail-tab="performance"]') as HTMLButtonElement).click();
    await nextTick();
    text = view.text();
    expect(view.target.querySelector('[data-wp-queries]')).toBeNull();
    expect(text).toContain('Phases are measured boundary to boundary and add up to the total');
    expect(text).toContain('incl. children');
    expect(text).toContain('Net memory change');
    // Effects are a tab of their own, not a section under Performance.
    expect(view.target.querySelector('[data-wp-effects]')).toBeNull();
    expect(tabs.querySelector('[data-wp-detail-tab="effects"]')!.textContent).toContain('0');

    (view.target.querySelector('[data-wp-detail-tab="effects"]') as HTMLButtonElement).click();
    await nextTick();
    expect(view.target.querySelector('[data-wp-performance]')).toBeNull();
    expect(view.text()).toContain('No jobs, mail or notifications reported for this request.');
    view.unmount();
  });

  it('a selected query shows its Details and the Performance of its component', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    const row = [...view.target.querySelectorAll<HTMLButtonElement>('[data-wp-query-row]')].find((r) =>
      r.textContent?.includes('"ships"."id" = ?') && r.closest('[data-wp-by-component]'),
    )!;
    row.click();
    await nextTick();
    expect(row.getAttribute('aria-current')).toBe('true');
    const details = view.target.querySelector('[data-wp-query-details]')!;
    expect(details.querySelector('[data-wp-details-sql]')!.textContent).toContain('"ships"."id" = ?');
    // Under its row, which opens like a disclosure and already names the query:
    // no heading, and the row's label is not said twice.
    expect(details.closest('[data-wp-queries]')).not.toBeNull();
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect(details.textContent).not.toContain('query · in');
    expect(details.querySelector('[data-wp-rule-line]')).toBeNull();
    // A labelled row opens with its bindings — they are what the label is about.
    expect(row.nextElementSibling!.querySelector('[data-wp-label]')).not.toBeNull();
    expect(details.querySelector('[data-wp-query-bindings] [data-wp-disclosure-toggle]')!.getAttribute('aria-expanded')).toBe('true');
    expect(details.querySelector('[data-wp-variants]')).not.toBeNull();
    // Where it came from and its component's timing are one click away.
    expect(details.querySelector('[data-wp-details-facts]')).toBeNull();
    expect(details.querySelector('[data-wp-performance-focus]')).toBeNull();
    details.querySelector<HTMLButtonElement>('[data-wp-query-timing] [data-wp-disclosure-toggle]')!.click();
    await nextTick();
    const focus = details.querySelector('[data-wp-performance-focus]')!;
    expect(focus.querySelectorAll('[data-wp-perf-row]')).toHaveLength(1);
    expect(focus.textContent).toContain('ran this query');
    expect(focus.querySelector('[data-wp-focus-note]')!.textContent).toMatch(/counted inside .+ total/);
    row.click();
    await nextTick();
    expect(row.getAttribute('aria-expanded')).toBe('false');
    expect(view.target.querySelector('[data-wp-query-details]')).toBeNull();
    view.unmount();
  });

  it('an unlabelled row opens with its bindings closed, and a disclosure opened by hand stays open from row to row', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    const rows = [...view.target.querySelectorAll<HTMLButtonElement>('[data-wp-by-component] [data-wp-query-row]')];
    const plain = rows.filter((row) => row.nextElementSibling?.matches('[data-wp-rule-line]') !== true);
    expect(plain.length).toBeGreaterThan(1);
    plain[0]!.click();
    await nextTick();
    const toggle = (name: string) =>
      view.target.querySelector<HTMLButtonElement>(`[data-wp-query-details] [data-wp-query-${name}] [data-wp-disclosure-toggle]`)!;
    expect(toggle('bindings').getAttribute('aria-expanded')).toBe('false');
    expect(view.target.querySelector('[data-wp-query-details] [data-wp-variants]')).toBeNull();
    toggle('bindings').click();
    toggle('provenance').click();
    await nextTick();
    expect(view.target.querySelector('[data-wp-query-details] [data-wp-variants]')).not.toBeNull();
    expect(view.target.querySelector('[data-wp-details-facts]')!.textContent).toContain('First seen');

    plain[1]!.click();
    await nextTick();
    expect(plain[1]!.getAttribute('aria-expanded')).toBe('true');
    expect(toggle('bindings').getAttribute('aria-expanded')).toBe('true');
    expect(toggle('provenance').getAttribute('aria-expanded')).toBe('true');
    expect(toggle('timing').getAttribute('aria-expanded')).toBe('false');
    view.unmount();
  });

  it('a selected component shows its Details: phases that add up, View inside Render, children, queries', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    (view.target.querySelector('[data-wp-detail-tab="performance"]') as HTMLButtonElement).click();
    await nextTick();
    expect(view.target.querySelector('[data-wp-component-details]')).toBeNull();

    const roster = [...view.target.querySelectorAll<HTMLElement>('[data-wp-perf-row]')].find((r) =>
      r.textContent?.includes('crew-roster'),
    )!;
    roster.click();
    await nextTick();
    expect(roster.querySelector('[data-wp-perf-select]')!.getAttribute('aria-current')).toBe('true');
    expect(roster.querySelector('[data-wp-perf-select]')!.getAttribute('aria-expanded')).toBe('true');
    expect(view.target.querySelector('[data-wp-component-details]')!.closest('[data-wp-performance]')).not.toBeNull();

    const details = view.target.querySelector('[data-wp-component-details]')!;
    expect(details.querySelector('[data-wp-component-facts]')!.textContent).toContain('mounted in this request');
    const phases = details.querySelector('[data-wp-component-phases]')!.textContent!;
    for (const part of ['Mount', '0.20', 'Render', '9.20', 'Dehydrate', '0.40', 'Total', '9.80']) expect(phases).toContain(part);
    expect(details.querySelector('[data-wp-view-line]')!.textContent).toContain('inside Render');
    expect(phases).toContain("Render and the total include the children's lifecycles");
    expect(details.querySelectorAll('[data-wp-component-children] [data-wp-component-jump]')).toHaveLength(6);
    expect(details.querySelectorAll('[data-wp-component-query]')).toHaveLength(1);

    // A child is a jump: it becomes the selection, and its parent is a jump back.
    details.querySelector<HTMLButtonElement>('[data-wp-component-children] [data-wp-component-jump]')!.click();
    await nextTick();
    const facts = view.target.querySelector('[data-wp-component-facts]')!;
    expect(facts.textContent).toContain('crew-badge');
    expect(facts.querySelector('[data-wp-component-jump]')!.textContent).toContain('crew-roster');
    view.unmount();
  });

  it('a query line in component Details selects its row in the Queries tab', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    view.ui.setServerDetailTab('performance');
    view.ui.selectServerComponent(BOOT.id, 'Lg7Qm2Xs9Vt4Kp1Rw8Zc');
    await nextTick();
    view.target.querySelector<HTMLButtonElement>('[data-wp-component-query]')!.click();
    await nextTick();
    expect(view.ui.serverDetailTab).toBe('queries');
    const selected = view.target.querySelector('[data-wp-query-row][aria-current="true"]')!;
    expect(selected.getAttribute('data-wp-row-key')).toBe('c0:0');
    expect(view.target.querySelector('[data-wp-query-details] [data-wp-details-sql]')).not.toBeNull();
    view.unmount();
  });

  it('a link inside the tab is a step of the history: Back returns to the component, Forward to the query', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    view.ui.setTab('server');
    view.ui.setServerDetailTab('performance');
    view.ui.selectServerComponent(BOOT.id, 'Lg7Qm2Xs9Vt4Kp1Rw8Zc');
    await nextTick();
    expect(view.ui.historyTarget(-1)).toBe('components');

    // A query in the component's Details: the Queries sub-tab, that row selected.
    view.target.querySelector<HTMLButtonElement>('[data-wp-component-query]')!.click();
    await nextTick();
    expect(view.ui.serverDetailTab).toBe('queries');
    expect(view.ui.historyTarget(-1)).toBe('server');
    expect(view.ui.historyServerTab(-1)).toBe('performance');

    view.ui.goBack();
    await nextTick();
    expect(view.ui.activeTab).toBe('server');
    expect(view.ui.serverDetailTab).toBe('performance');
    expect(view.target.querySelector('[data-wp-perf-select][aria-current="true"]')!.textContent).toContain('ship-log');
    expect(view.target.querySelector('[data-wp-component-details]')).not.toBeNull();

    view.ui.goForward();
    await nextTick();
    expect(view.ui.serverDetailTab).toBe('queries');
    expect(view.target.querySelector('[data-wp-query-row][aria-current="true"]')!.getAttribute('data-wp-row-key')).toBe('c0:0');

    // And the way back from there: the component in the query's timing is a link too.
    view.ui.setDisclosure('query.timing', true);
    await nextTick();
    view.target.querySelector<HTMLButtonElement>('[data-wp-performance-focus] [data-wp-perf-select]')!.click();
    await nextTick();
    expect(view.ui.serverDetailTab).toBe('performance');
    view.ui.goBack();
    await nextTick();
    expect(view.ui.serverDetailTab).toBe('queries');
    expect(view.target.querySelector('[data-wp-query-row][aria-current="true"]')).not.toBeNull();

    // Picking a row, or a sub-tab, by hand is not a step.
    const before = view.ui.nav.entries.length;
    view.ui.setServerDetailTab('effects');
    view.ui.selectServerQuery(BOOT.id, 'c1:0');
    expect(view.ui.nav.entries.length).toBe(before);
    view.unmount();
  });

  it("a focused component in a query's Details opens it in the Performance tab", async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    view.ui.selectServerQuery(BOOT.id, 'c0:0');
    view.ui.setDisclosure('query.timing', true);
    await nextTick();
    const focus = view.target.querySelector('[data-wp-performance-focus]')!;
    // Focused rows show their numbers without a click, stacked as the
    // Performance Details draw them — a line per phase, never wrapped chips.
    const table = focus.querySelector('[data-wp-phase-table]')!;
    expect(table).not.toBeNull();
    expect(table.querySelectorAll('[data-wp-phase-line]').length).toBeGreaterThan(0);
    expect(table.textContent).toContain('Total');
    expect(focus.querySelector('[data-wp-breakdown]')).toBeNull();
    // The stacked block names every phase itself: no legend repeated above it.
    expect(focus.querySelector('[data-wp-legend]')).toBeNull();
    focus.querySelector<HTMLButtonElement>('[data-wp-perf-select]')!.click();
    await nextTick();
    expect(view.ui.serverDetailTab).toBe('performance');
    expect(view.target.querySelector('[data-wp-component-details] [data-wp-component-facts]')!.textContent).toContain('ship-log');
    view.unmount();
  });

  it("a repeated row's Details list every run's number, or say the companion sent none", async () => {
    const edges = fixture('contract-edges.json');
    const view = await render(ServerView, [companionData(1, edges.id, 100, edges, 'r1')]);
    view.ui.selectServerQuery(edges.id, 'c0:0');
    view.ui.setDisclosure('query.provenance', true);
    await nextTick();
    expect(view.target.querySelector('[data-wp-run-positions]')!.textContent!.trim()).toBe('#11, #516, #517');
    view.unmount();

    // The state captures predate `runs`: a payload from an older companion.
    const state = fixture('state-staging-variants.json');
    const older = await render(ServerView, [companionData(1, state.id, 100, state, 'r1')]);
    older.ui.selectServerQuery(state.id, 'c0:0');
    older.ui.setDisclosure('query.provenance', true);
    await nextTick();
    expect(older.target.querySelector('[data-wp-run-positions]')!.textContent).toContain('the companion did not number the later');
    older.unmount();
  });

  it('under Order, the reading summary keeps the execution number and phase', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    expect(view.target.querySelector('[data-wp-first-seq]')).toBeNull();
    view.ui.setServerQuerySort('order');
    await nextTick();
    const outside = view.target.querySelector('[data-wp-outside] [data-wp-query-row]')!;
    expect(outside.querySelector('[data-wp-first-seq]')!.textContent).toMatch(/^#\d+$/);
    expect(outside.querySelector('[data-wp-phase]')!.textContent).toBe('no phase');
    view.unmount();
  });

  it('arrow keys walk the Queries list across sections, and the Details follow', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    const rows = () => [...view.target.querySelectorAll<HTMLElement>('[data-wp-queries] [data-wp-row]')];
    const press = (row: HTMLElement, key: string) =>
      row.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    // One tab stop.
    expect(rows().filter((row) => row.tabIndex === 0)).toHaveLength(1);

    rows()[0]!.click();
    await nextTick();
    const total = rows().length;
    expect(total).toBeGreaterThan(20);
    // Every step selects the next row as drawn: across, by component, outside.
    for (let index = 1; index < total; index++) {
      press(rows()[index - 1]!, 'ArrowDown');
      await nextTick();
      expect(rows()[index]!.getAttribute('aria-current')).toBe('true');
      expect(document.activeElement === rows()[index] || !rows()[index]!.isConnected).toBe(true);
    }
    expect(rows()[total - 1]!.closest('[data-wp-outside]')).not.toBeNull();
    expect(view.target.querySelector('[data-wp-query-details] [data-wp-details-sql]')!.textContent).toContain('sessions');

    press(rows()[total - 1]!, 'Home');
    await nextTick();
    expect(rows()[0]!.getAttribute('aria-current')).toBe('true');
    expect(rows()[0]!.hasAttribute('data-wp-across-entry')).toBe(true);

    // A folded group's rows are skipped.
    view.target.querySelector<HTMLButtonElement>('[data-wp-query-group]')!.click();
    await nextTick();
    expect(rows().length).toBeLessThan(total);
    view.unmount();
  });

  it('arrow keys walk the Performance list, and the Details follow', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    view.ui.setServerDetailTab('performance');
    await nextTick();
    const rows = () => [...view.target.querySelectorAll<HTMLElement>('[data-wp-performance] [data-wp-row]')];
    const press = (row: HTMLElement, key: string) =>
      row.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    expect(rows()).toHaveLength(BOOT.components!.length);
    rows()[0]!.click();
    await nextTick();
    press(rows()[0]!, 'ArrowDown');
    await nextTick();
    expect(rows()[1]!.getAttribute('aria-current')).toBe('true');
    const id = rows()[1]!.closest('[data-wp-perf-key]')!.getAttribute('data-wp-perf-key')!;
    expect(view.ui.selectedServerComponent?.id).toBe(id);
    expect(view.target.querySelector('[data-wp-component-facts]')!.textContent).toContain(id);
    press(rows()[1]!, 'End');
    await nextTick();
    expect(rows().at(-1)!.getAttribute('aria-current')).toBe('true');
    view.unmount();
  });

  it("shows a variant's sample under its row, unlabelled, and masks it", async () => {
    const data = structuredClone(BOOT);
    const row = data.components![0]!.queries![0]!;
    if (!('variants' in row) || row.variants === undefined) throw new Error('fixture row has no variants');
    row.variants[0]!.sample = "select 'as-ran' from harbor_settings";
    const view = await render(ServerView, [companionData(1, data.id, 100, data)]);
    view.ui.selectServerQuery(data.id, 'c0:0');
    await nextTick();
    const sample = view.target.querySelector('[data-wp-query-details] [data-wp-sample]')!;
    expect(sample.textContent!.trim()).toBe("select 'as-ran' from harbor_settings");
    expect(sample.previousElementSibling!.hasAttribute('data-wp-variant')).toBe(true);
    expect(view.text()).not.toContain('as it ran ·');
    view.ui.setPref('maskValues', true);
    await nextTick();
    expect(view.target.querySelector('[data-wp-sample]')!.textContent).not.toContain('as-ran');
    view.unmount();
  });

  it('a withheld row shows only its lock in the list; the reason is in Details', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    const outside = view.target.querySelector('[data-wp-outside]')!;
    expect(outside.textContent).not.toContain('withheld by the companion');
    expect(outside.querySelector('[data-wp-rule-line]')).toBeNull();
    outside.querySelector<HTMLButtonElement>('[data-wp-query-row]')!.click();
    await nextTick();
    expect(view.target.querySelector('[data-wp-query-details]')!.textContent).toContain(
      'withheld by the companion — framework credential table sessions',
    );
    view.unmount();
  });

  it('a withheld cross-component entry gives its reason in Details', async () => {
    const data = structuredClone(BOOT);
    const entry = data.request!.queries!.across![0]!;
    delete entry.sql;
    Object.assign(entry, { withheld: 'app_rule', table: 'ship_secrets' });
    const view = await render(ServerView, [companionData(1, data.id, 100, data)]);
    expect(view.target.querySelector('[data-wp-across]')!.textContent).not.toContain('withheld by');
    view.target.querySelector<HTMLButtonElement>('[data-wp-across-entry]')!.click();
    await nextTick();
    expect(view.target.querySelector('[data-wp-query-details] [data-wp-withheld-line]')!.textContent).toContain(
      'withheld by application rule — table ship_secrets',
    );
    view.unmount();
  });

  it("names a query's phase as Performance does: actions, not call", async () => {
    const view = await render(ServerView, [companionData(1, UPDATE.id, 100, UPDATE)]);
    const phases = [...view.target.querySelectorAll('[data-wp-phase]')].map((cell) => cell.textContent!.trim());
    expect(phases).toContain('actions');
    expect(phases).not.toContain('call');
    view.unmount();
  });

  it('shows a disclosure chevron and keeps the lock on a withheld row', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    const rows = [...view.target.querySelectorAll('[data-wp-query-row], [data-wp-across-entry]')];
    const plain = rows.filter((row) => !row.textContent?.includes('statement withheld') && !row.closest('[data-wp-outside]'));
    expect(plain.length).toBeGreaterThan(0);
    for (const row of plain) expect(row.querySelector('svg use')?.getAttribute('href')).toBe('#i-cr');
    const withheld = [...view.target.querySelectorAll('[data-wp-outside] [data-wp-query-row]')];
    expect(withheld.length).toBeGreaterThan(0);
    for (const row of withheld) expect(row.querySelector('svg')).not.toBeNull();
    view.unmount();
  });

  it('a cross-component entry shows the components it ran in, each a jump to its row', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    (view.target.querySelector('[data-wp-across-entry]') as HTMLButtonElement).click();
    await nextTick();
    const details = view.target.querySelector('[data-wp-query-details]')!;
    expect(details.querySelector('[data-wp-across-matches]')!.textContent).toContain('Ran in · 7 components');
    details.querySelector<HTMLButtonElement>('[data-wp-query-timing] [data-wp-disclosure-toggle]')!.click();
    await nextTick();
    expect(details.querySelectorAll('[data-wp-performance-focus] [data-wp-perf-row]')).toHaveLength(7);

    (details.querySelector('[data-wp-across-matches] button') as HTMLButtonElement).click();
    await nextTick();
    const selected = view.target.querySelector('[data-wp-query-row][aria-current="true"]')!;
    expect(selected.closest('[data-wp-by-component]')).not.toBeNull();
    view.unmount();
  });

  it('a row outside every component says its time belongs to the request alone', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    (view.target.querySelector('[data-wp-outside] [data-wp-query-row]') as HTMLButtonElement).click();
    await nextTick();
    const details = view.target.querySelector('[data-wp-query-details]')!;
    details.querySelector<HTMLButtonElement>('[data-wp-query-provenance] [data-wp-disclosure-toggle]')!.click();
    await nextTick();
    expect(details.querySelector('[data-wp-details-facts]')!.textContent).toContain('none — outside components');
    expect(details.querySelector('[data-wp-performance-focus]')).toBeNull();
    expect(details.querySelector('[data-wp-performance-outside]')!.textContent).toContain(
      "Ran outside every component, so it is in no component's total",
    );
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
    [...view.target.querySelectorAll<HTMLButtonElement>('[data-wp-query-row]')]
      .find((row) => row.textContent?.includes('"voyages"."ship_id" = ?'))!
      .click();
    await nextTick();
    const variants = [...view.target.querySelectorAll('[data-wp-variant]')];
    expect(variants.length).toBeGreaterThan(0);
    for (const variant of variants) expect(variant.textContent).toContain(MASK_GLYPH);
    expect(view.text()).toContain('"voyages"."ship_id" = ?');
    view.unmount();
  });
});

describe('Server tab — a short, wide panel keeps the Details beside the list', () => {
  afterEach(() => {
    panelFrame.short = false;
  });

  it('a click selects, nothing opens under the row, and the Details column starts open', async () => {
    panelFrame.short = true;
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    expect(view.target.querySelector('[data-wp-details-beside]')).not.toBeNull();
    // Nothing selected: the column says what it is for.
    expect(view.target.querySelector('[data-wp-query-details] [data-wp-details-empty]')).not.toBeNull();

    const row = [...view.target.querySelectorAll<HTMLButtonElement>('[data-wp-query-row]')].find((r) =>
      r.textContent?.includes('"ships"."id" = ?') && r.closest('[data-wp-by-component]'),
    )!;
    // A row that only selects is no disclosure: no chevron, no expanded state.
    expect(row.querySelector('svg')).toBeNull();
    row.click();
    await nextTick();
    expect(row.getAttribute('aria-current')).toBe('true');
    expect(row.hasAttribute('aria-expanded')).toBe(false);
    const details = view.target.querySelector('[data-wp-query-details]')!;
    expect(details.closest('[data-wp-queries]')).toBeNull();
    // A column of its own: a heading, the label's reason, and everything open.
    expect(details.textContent).toContain('query · in');
    expect(details.querySelector('[data-wp-rule-line] [data-wp-label]')).not.toBeNull();
    expect(details.querySelector('[data-wp-details-facts]')).not.toBeNull();
    expect(details.querySelector('[data-wp-variants]')).not.toBeNull();
    expect(details.querySelector('[data-wp-performance-focus]')).not.toBeNull();
    // A second click keeps the selection: there is nothing to close.
    row.click();
    await nextTick();
    expect(row.getAttribute('aria-current')).toBe('true');

    (view.target.querySelector('[data-wp-detail-tab="performance"]') as HTMLButtonElement).click();
    await nextTick();
    expect(view.target.querySelector('[data-wp-component-details] [data-wp-details-empty]')).not.toBeNull();
    const roster = [...view.target.querySelectorAll<HTMLElement>('[data-wp-perf-row]')].find((r) =>
      r.textContent?.includes('crew-roster'),
    )!;
    roster.click();
    await nextTick();
    expect(roster.querySelector('[data-wp-perf-select]')!.hasAttribute('aria-expanded')).toBe(false);
    const component = view.target.querySelector('[data-wp-component-details]')!;
    expect(component.closest('[data-wp-performance]')).toBeNull();
    expect(component.textContent).toContain('component · crew-roster');
    view.unmount();
  });

  it('a roomy panel opens the Details under the row instead', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    expect(view.target.querySelector('[data-wp-details-beside]')).toBeNull();
    expect(view.target.querySelector('[data-wp-query-details]')).toBeNull();
    view.unmount();
  });
});

describe('Server tab — the link back to the request (M6.5 R4)', () => {
  const rid = 'r1';
  const req = (id: string): NormalizedEvent[] => [
    requestStart(1, id, '/livewire/update', 'POST', 100, [], [{ componentId: UPDATE.components![0]!.id, name: 'ship-log', bytes: 50 }]),
    requestSuccess(3, id, 200, 12, 800, [{ componentId: UPDATE.components![0]!.id, bytes: 40 }]),
  ];

  it('opens the update\'s request from its list row and its summary; a page load has none', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT), ...req(rid), companionData(2, UPDATE.id, 100, UPDATE, rid)]);
    const links = view.target.querySelectorAll('[data-wp-open-request]');
    expect(links).toHaveLength(1);
    expect(view.target.querySelector('[data-wp-server-summary] [data-wp-summary-open-request]')).not.toBeNull();
    (links[0] as HTMLButtonElement).click();
    await nextTick();
    expect(view.ui.activeTab).toBe('requests');
    expect(view.ui.selectedRequestId).toBe(rid);
    view.unmount();
  });

  it('says the request left the list instead of linking nowhere', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT), companionData(2, UPDATE.id, 100, UPDATE, rid)]);
    expect(view.target.querySelector('[data-wp-open-request]')).toBeNull();
    expect(view.target.querySelector('[data-wp-request-gone]')!.textContent).toContain('request no longer in the list');
    view.unmount();
  });
});

describe('Requests detail — server blocks', () => {
  const exchange = (id: string): NormalizedEvent[] => [
    requestStart(1, id, '/livewire/update', 'POST', 100, [], [{ componentId: UPDATE.components![0]!.id, name: 'ship-log', bytes: 50 }]),
    requestSuccess(3, id, 200, 12, 800, [{ componentId: UPDATE.components![0]!.id, bytes: 40 }]),
  ];

  it('shows the stacked phases and the server effects in the Server sub-tab', async () => {
    const view = await render(RequestsView, [...exchange('r1'), companionData(2, UPDATE.id, 100, UPDATE, 'r1')]);
    view.target.querySelector<HTMLButtonElement>('[data-wp-request-tab="server"]')!.click();
    await nextTick();
    const block = view.target.querySelector('[data-wp-request-server]')!;
    const timings = UPDATE.components![0]!.timings!;
    const phases = [...block.querySelectorAll('[data-wp-phase-name]')].map((line) => line.textContent!.trim());
    expect(phases).toEqual(['Hydrate', 'Updates', 'Actions', 'Render', 'Dehydrate'].filter((label) =>
      ({ Hydrate: timings.hydrate_ms, Updates: timings.update_ms, Actions: timings.call_ms, Render: timings.render_ms, Dehydrate: timings.dehydrate_ms })[label] !== undefined,
    ));
    expect(block.querySelector('[data-wp-view-line]')!.textContent).toContain('inside Render');
    expect(block.textContent).toContain(`Total${timings.total_ms!.toFixed(2)}`);
    expect(block.textContent).toContain('Net memory change');
    expect(block.querySelector('[data-wp-server-effects]')).not.toBeNull();
    view.unmount();
  });

  it('warns on a non-local environment in the request detail too', async () => {
    const staging = withEnv(UPDATE, 'staging');
    const view = await render(RequestsView, [...exchange('r1'), companionData(2, staging.id, 100, staging, 'r1')]);
    expect(view.target.querySelector('[data-wp-env-banner]')!.textContent).toContain('staging');
    view.unmount();
  });

  it('says "no companion data for this request" once the document has carried some', async () => {
    const view = await render(RequestsView, exchange('r1'));
    view.target.querySelector<HTMLButtonElement>('[data-wp-request-tab="server"]')!.click();
    await nextTick();
    expect(view.target.querySelector('[data-wp-no-companion-data]')).not.toBeNull();
    view.unmount();
    const never = await render(RequestsView, exchange('r1'), false);
    expect(never.target.querySelector('[data-wp-no-companion-data]')).toBeNull();
    never.unmount();
  });
});

describe('Query variants — bindings', () => {
  const longRow = () => {
    const row = structuredClone(
      [...(BOOT.components ?? []).flatMap((c) => c.queries ?? []), ...(BOOT.queries ?? [])].find(
        (r) => r.withheld === undefined && r.variants.length > 0,
      )!,
    );
    if (row.withheld !== undefined) throw new Error('fixture row is withheld');
    row.variants = [
      { ...row.variants[0]!, bindings: ['a'.repeat(120), 'second-binding-value', 42, null, '2026-11-06 10:00:00'] },
    ];
    return row;
  };

  async function mountVariants(masked: boolean) {
    const { default: QueryVariants } = await import('../src/entrypoints/panel/components/server/QueryVariants.vue');
    const target = document.createElement('div');
    const app = createApp({ render: () => h(QueryVariants, { row: longRow(), masked }) });
    app.mount(target);
    await nextTick();
    return { target, unmount: () => app.unmount() };
  }

  it('shows every binding in full, wrapping instead of truncating', async () => {
    const view = await mountVariants(false);
    const bindings = view.target.querySelector('[data-wp-bindings]')!;
    expect(bindings.textContent).toContain('a'.repeat(120));
    expect(bindings.textContent).toContain('"second-binding-value"');
    expect(bindings.textContent).toContain('"2026-11-06 10:00:00"');
    expect(bindings.classList.contains('wp-truncate')).toBe(false);
    expect(bindings.className).toContain('[overflow-wrap:anywhere]');
    view.unmount();
  });

  it('still hides them all behind the mask', async () => {
    const view = await mountVariants(true);
    expect(view.target.querySelector('[data-wp-bindings]')).toBeNull();
    expect(view.target.textContent).not.toContain('second-binding-value');
    view.unmount();
  });
});

describe('Phase table — query time per phase', () => {
  const rowsOf = (p: CompanionPayload) => (p.components ?? []).flatMap((c) => c.queries ?? []);

  it('sums each phase\'s rows by the phase they first ran in, all runs counted', async () => {
    const { queriesByPhase } = await import('../src/entrypoints/panel/viewmodel/server');
    const rows = rowsOf(BOOT);
    const byPhase = queriesByPhase(rows);
    const placed = rows.filter((r) => r.phase !== undefined);
    const sum = Object.values(byPhase).reduce((s, e) => s + e!.runs, 0);
    expect(sum).toBe(placed.reduce((s, r) => s + r.count, 0));
    for (const [phase, entry] of Object.entries(byPhase)) {
      const mine = placed.filter((r) => r.phase === phase);
      expect(entry!.rows).toBe(mine.length);
      expect(entry!.ms).toBeCloseTo(mine.reduce((s, r) => s + r.time_ms, 0), 6);
    }
    expect(queriesByPhase(undefined)).toEqual({});
  });

  it('shows the query time on its phase\'s line and says how it is placed', async () => {
    const { default: PhaseTable } = await import('../src/entrypoints/panel/components/server/PhaseTable.vue');
    const component = (BOOT.components ?? []).find((c) => c.timings !== undefined && (c.queries ?? []).some((q) => q.phase !== undefined))!;
    const target = document.createElement('div');
    const app = createApp({ render: () => h(PhaseTable, { timings: component.timings, queries: component.queries }) });
    app.mount(target);
    await nextTick();
    const lines = [...target.querySelectorAll('[data-wp-phase-line]')];
    const withQueries = lines.filter((l) => l.querySelector('[data-wp-phase-queries]'));
    expect(withQueries.length).toBeGreaterThan(0);
    expect(withQueries[0]!.textContent).toMatch(/· \d+ quer(y|ies) [\d.]+ ms/);
    expect(target.textContent).toContain('Query time sits under the phase each query first ran in');
    app.unmount();

    const bare = document.createElement('div');
    const app2 = createApp({ render: () => h(PhaseTable, { timings: component.timings }) });
    app2.mount(bare);
    await nextTick();
    expect(bare.querySelector('[data-wp-phase-queries]')).toBeNull();
    expect(bare.textContent).not.toContain('Query time sits under');
    app2.unmount();
  });
});

describe('Query Details — a withheld statement says why', () => {
  it('explains a withheld row without its SQL, and stays silent when the SQL is shown', async () => {
    const { statementWithheldWhy } = await import('../src/entrypoints/panel/viewmodel/companion');
    expect(statementWithheldWhy('credentials', undefined)).toMatch(/^The statement text is withheld too: it contains a literal value, and on a credential table/);
    expect(statementWithheldWhy('app_rule', undefined)).toContain('on a table the application withholds');
    expect(statementWithheldWhy('credentials', 'select * from "sessions" where "id" = ?')).toBeNull();
    expect(statementWithheldWhy(undefined, undefined)).toBeNull();

    const data = structuredClone(BOOT);
    const rows = [...(data.components ?? []).flatMap((c) => c.queries ?? []), ...(data.queries ?? [])];
    const hidden = rows.find((r) => r.withheld !== undefined)!;
    delete (hidden as { sql?: string }).sql;
    const view = await render(ServerView, [companionData(1, data.id, 100, data)]);
    const row = [...view.target.querySelectorAll<HTMLButtonElement>('[data-wp-query-row]')].find((r) =>
      r.textContent?.includes('statement withheld'),
    )!;
    row.click();
    await nextTick();
    const why = view.target.querySelector('[data-wp-query-details] [data-wp-statement-withheld-why]');
    expect(why?.textContent).toContain('it contains a literal value');

    const shown = [...view.target.querySelectorAll<HTMLButtonElement>('[data-wp-query-row]')].find(
      (r) => r.querySelector('svg') !== null && !r.textContent?.includes('statement withheld'),
    );
    if (shown) {
      shown.click();
      await nextTick();
      expect(view.target.querySelector('[data-wp-query-details] [data-wp-statement-withheld-why]')).toBeNull();
    }
    view.unmount();
  });
});

describe('Server tab — the panel-wide language (M6.6)', () => {
  it('reads every payload kind the same way: icon and word, never a pill', async () => {
    const view = await render(ServerView, [
      companionData(1, BOOT.id, 100, BOOT),
      companionData(2, UPDATE.id, 100, UPDATE, 'r1'),
    ]);
    const kinds = [...view.target.querySelectorAll('[data-wp-payload-kind]')];
    expect(kinds.map((k) => k.textContent?.trim())).toEqual(['update', 'page load']);
    for (const kind of kinds) expect(kind.className).not.toContain('border');
    const header = view.target.querySelector('[data-wp-server-list]')!.textContent!;
    // Two-line rows (fresh look): no column header; the caption counts payloads.
    expect(header).toContain('2 payloads');
    expect(header).not.toContain('Component');
    // A component name is mono; the count a page load carries is UI text.
    const titles = [...view.target.querySelectorAll('[data-wp-payload-title]')];
    expect(titles[0]!.className).toContain('font-mono');
    expect(titles[1]!.className).not.toContain('font-mono');
    // An update's name is cut before its last segment; its text is still the whole title.
    expect(titles[0]!.querySelector('[data-wp-name]')).not.toBeNull();
    expect(titles[0]!.textContent).toBe(titles[0]!.getAttribute('title'));
    expect(titles[1]!.querySelector('[data-wp-name]')).toBeNull();
    const following = view.target.querySelector('[data-wp-following]')!;
    expect(following.className).not.toContain('border');
    expect(following.className).not.toContain('accent-text');
    view.unmount();
  });

  it('leads each region with its icon and names the kind selected (outcome FB)', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    const iconOf = (el: Element | null) => el?.querySelector('svg use')?.getAttribute('href');
    expect(iconOf(view.target.querySelector('[data-wp-queries] > div'))).toBe('#i-query');
    const group = view.target.querySelector('[data-wp-query-group]')!;
    expect(group.textContent).toContain('queries it ran');
    expect(group.querySelector('[data-wp-group-rows]')!.textContent).toMatch(/\d+ rows?/);
    view.target.querySelector<HTMLElement>('[data-wp-query-row]')!.click();
    await nextTick();
    expect(iconOf(view.target.querySelector('[data-wp-query-details] section > div'))).toBe('#i-query');
    const statement = view.target.querySelector('[data-wp-details-statement]')!;
    expect(statement.textContent).toContain('Statement');
    expect(statement.querySelector('[data-wp-details-sql]')!.className).toContain('bg-surface-inset');
    view.unmount();
  });

  it('shows an effect as icon and word, and never a withheld or truncated pill', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    useUiStore().setServerDetailTab('effects');
    await nextTick();
    for (const type of view.target.querySelectorAll('[data-wp-effect-type]')) {
      expect(type.className).not.toContain('border');
      expect(type.previousElementSibling?.tagName.toLowerCase()).toBe('svg');
    }
    useUiStore().setServerDetailTab('queries');
    await nextTick();
    for (const mark of view.target.querySelectorAll('[data-wp-withheld], [data-wp-truncated]')) {
      expect(mark.getAttribute('class') ?? '').not.toContain('border');
    }
    view.unmount();
  });

  it('uses the shared strip: icons, counts, an empty tab dimmed', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    const strip = view.target.querySelector('[data-wp-detail-tabs]')!;
    const tabs = [...strip.querySelectorAll('[data-wp-detail-tab]')];
    expect(tabs.map((t) => t.getAttribute('data-wp-detail-tab'))).toEqual(['queries', 'performance', 'effects']);
    for (const tab of tabs) expect(tab.querySelector('svg use')).not.toBeNull();
    const effects = strip.querySelector('[data-wp-detail-tab="effects"]')!;
    expect(effects.textContent).toContain('0');
    expect(effects.className).toContain('text-text-muted');
    view.unmount();
  });

  it('heads each component’s queries with the shared component heading, which toggles the group', async () => {
    const view = await render(ServerView, [companionData(1, BOOT.id, 100, BOOT)]);
    const group = view.target.querySelector<HTMLButtonElement>('[data-wp-query-group]')!;
    expect(group.hasAttribute('data-wp-component-heading')).toBe(true);
    expect(group.className).toContain('bg-surface-band');
    const expanded = group.getAttribute('aria-expanded');
    group.click();
    await nextTick();
    expect(view.target.querySelector('[data-wp-query-group]')!.getAttribute('aria-expanded')).not.toBe(expanded);
    view.unmount();
  });
});
