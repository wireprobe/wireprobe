// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick, type Component } from 'vue';
import { describe, expect, it } from 'vitest';
import DiagnosticsView from '../src/entrypoints/panel/views/DiagnosticsView.vue';
import RequestsView from '../src/entrypoints/panel/views/RequestsView.vue';
import { PrefsStore } from '../src/entrypoints/panel/prefs';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import { useUiStore, __setPrefsStoreForTests } from '../src/entrypoints/panel/stores/ui';
import {
  companionDiagnostics,
  queryGroups,
  withheldView,
} from '../src/entrypoints/panel/viewmodel/companion';
import {
  companionData,
  companionState,
  requestStart,
  requestSuccess,
  type CompanionPayload,
  type CompanionState,
  type NormalizedEvent,
} from '../src/protocol';

const fixture = (name: string) =>
  JSON.parse(readFileSync(resolve(__dirname, 'fixtures/companion/valid', name), 'utf8')) as CompanionPayload;

async function render(component: Component, setup: () => void) {
  const pinia = createPinia();
  setActivePinia(pinia);
  __setPrefsStoreForTests(new PrefsStore(null));
  useUiStore().loadPrefs();
  setup();
  const target = document.createElement('div');
  const app = createApp(component);
  app.use(pinia);
  app.mount(target);
  await nextTick();
  return { target, text: () => target.textContent ?? '', unmount: () => app.unmount() };
}

const request = (requestId: string, responseBytes = 800, approximate = false): NormalizedEvent[] => [
  requestStart(1, requestId, '/livewire/update', 'POST', 100, [], [{ componentId: 'c1', name: 'ship-log', bytes: 50 }]),
  requestSuccess(3, requestId, 200, 12, responseBytes, [{ componentId: 'c1', bytes: 40 }], false, approximate),
];

const observed: CompanionState = {
  observed: true,
  lastSeenTs: new Date(2026, 8, 28, 12, 34, 56).getTime(),
  v: 1,
  companion: '1.0.0',
  app: { livewire: '3.8.13', laravel: '13.45.0', php: '8.3.32', env: 'local', debug: true },
  phases: ['boot', 'update'],
  lastBytes: 2048,
  truncated: false,
  notes: [{ code: 'a_code_from_a_newer_companion', reason: 'text the panel falls back to' }],
};

describe('Diagnostics — Extension and Companion groups', () => {
  it('with no companion anywhere: "not observed on this page", and no other claim', async () => {
    const view = await render(DiagnosticsView, () => {
      useMirrorStore().setAnnounce({ sessionId: 's', livewireVersion: 3 });
    });
    const text = view.text();
    expect(text).toContain('not observed on this page');
    for (const word of ['installed', 'detected on', 'not detected on']) {
      expect(text.toLowerCase().includes(`companion ${word}`), word).toBe(false);
    }
    expect(text).not.toContain('package version');
    view.unmount();
  });

  it('lists the possible causes and the status command while nothing is observed', async () => {
    const view = await render(DiagnosticsView, () => {
      useMirrorStore().setAnnounce({ sessionId: 's', livewireVersion: 3 });
    });
    const causes = view.target.querySelector('[data-wp-not-observed-causes]')!;
    expect(causes.textContent).toContain('viewWireprobe');
    expect(causes.textContent).toContain('php artisan wireprobe:status');
    expect(causes.textContent).not.toContain('not installed');
    view.unmount();
  });

  it('names the caps hit and warns about a non-local environment', async () => {
    const view = await render(DiagnosticsView, () => {
      useMirrorStore().appendEvents([
        companionState(1, {
          observed: true,
          v: 1,
          app: { env: 'production' },
          notes: [{ code: 'queries_capped', reason: 'query rows past 80 per component are cut, the largest kept' }],
        }),
      ]);
    });
    expect(view.text()).toContain('caps hit');
    expect(view.text()).toContain('queries_capped');
    expect(view.target.querySelector('[data-wp-env-banner]')!.textContent).toContain('production');
    expect(view.target.querySelector('[data-wp-not-observed-causes]')).toBeNull();
    view.unmount();
  });

  it('shows the extension group: version, build target, accepted contracts', async () => {
    const view = await render(DiagnosticsView, () => {});
    const text = view.text();
    expect(text).toContain('Extension');
    expect(text).toContain('build target');
    expect(text).toContain('companion contract');
    // A row states its fact and does not restate its section's heading.
    for (const gone of ['this extension build', 'payload versions this build reads', 'no companion payload has arrived']) {
      expect(text).not.toContain(gone);
    }
    view.unmount();
  });

  it('renders an observed companion: versions, environment, phases, size, and every note', async () => {
    const view = await render(DiagnosticsView, () => {
      const mirror = useMirrorStore();
      mirror.setAnnounce({ sessionId: 's', livewireVersion: 3 });
      mirror.appendEvents([companionState(1, observed)]);
    });
    const text = view.text();
    expect(text).toContain('observed on this page');
    expect(text).toContain('12:34:56');
    expect(text).toContain('1.0.0');
    // The package version stands alone: under "Companion" its source needs no note.
    expect(text).not.toContain('as the companion reported it');
    expect(text).toContain('accepted');
    expect(text).toContain('v1');
    expect(text).toContain('local');
    expect(text).toContain('app.debug on');
    expect(text).toContain('13.45.0');
    expect(text).toContain('8.3.32');
    expect(text).toContain('boot, update');
    expect(text).toContain('2.0 KB');
    // A note code this build does not know still shows its text.
    expect(text).toContain('a_code_from_a_newer_companion');
    expect(text).toContain('text the panel falls back to');
    view.unmount();
  });

  it('names an unsupported contract version with its one remedy, and is not "observed"', async () => {
    const view = await render(DiagnosticsView, () => {
      const mirror = useMirrorStore();
      mirror.setAnnounce({ sessionId: 's', livewireVersion: 4 });
      mirror.appendEvents([companionState(1, { observed: false, unsupported: [2] })]);
    });
    expect(view.text()).toContain('payload version 2 is not supported by this extension — update the extension');
    expect(view.text()).toContain('not observed on this page');
    view.unmount();
  });

  it('the companion\'s exact Livewire release wins over the bundle-size range, and says so', async () => {
    const view = await render(DiagnosticsView, () => {
      const mirror = useMirrorStore();
      // 3.7.5–3.7.9 ship one bundle: the dictionary alone can only say a range.
      mirror.setAnnounce({ sessionId: 's', livewireVersion: 3, alpineVersion: '3.15.4', bundleBytes: 358_252 });
      mirror.appendEvents([companionState(1, { observed: true, v: 1, app: { livewire: '3.7.7' } })]);
    });
    expect(view.text()).toContain('3.7.7');
    expect(view.text()).toContain('reported by the companion');
    expect(view.text()).not.toContain('3.7.5–3.7.9');
    view.unmount();
  });

  it('reports payloads refused for size', () => {
    const rows = companionDiagnostics({ observed: false, dropped: 2 }, { time: String, bytes: (b) => `${b}B` });
    expect(rows.find((row) => row.label === 'not read')).toMatchObject({ value: '2', note: 'payloads over 131072B are not read' });
  });
});

describe('the mirror keeps companion state per document', () => {
  it('takes it from sync:full and companion:state, and clears it with a new session', () => {
    setActivePinia(createPinia());
    const mirror = useMirrorStore();
    mirror.setAnnounce({ sessionId: 's1', livewireVersion: 3 });
    mirror.replaceFromSync({ sessionId: 's1', throughSeq: 0, events: [], components: [], companion: observed });
    expect(mirror.companion).toStrictEqual(observed);
    mirror.appendEvents([companionState(2, { observed: true, v: 1 })]);
    expect(mirror.companion).toStrictEqual({ observed: true, v: 1 });
    // Same session re-announce (a reconnect) keeps it; a new document does not.
    mirror.setAnnounce({ sessionId: 's1', livewireVersion: 3 });
    expect(mirror.companion).not.toBeNull();
    mirror.setAnnounce({ sessionId: 's2', livewireVersion: 3 });
    expect(mirror.companion).toBeNull();
    // A sync without the field (an older agent) reads as not observed.
    mirror.replaceFromSync({ sessionId: 's2', throughSeq: 0, events: [], components: [] });
    expect(mirror.companion).toBeNull();
  });
});

describe('Requests detail — the Server sub-tab', () => {
  const update = fixture('v3-update.json');
  const serverTab = async (target: HTMLElement): Promise<void> => {
    target.querySelector<HTMLButtonElement>('[data-wp-request-tab="server"]')!.click();
    await nextTick();
  };

  it('puts the payload on the request it rode, with its own cost beside the response size', async () => {
    const view = await render(RequestsView, () => {
      useMirrorStore().appendEvents([
        ...request('r1').slice(0, 1),
        companionData(2, update.id, 3_300, update, 'r1'),
        ...request('r1').slice(1),
      ]);
    });
    expect(view.text()).toContain('+3.2 KB companion data');
    expect(view.text()).not.toContain('Wireprobe companion');
    expect(view.target.querySelector('[data-wp-request-tab="server"]')!.textContent).toContain(`${update.request!.queries!.count} q`);
    view.unmount();
  });

  it('summarizes the queries — count, time, the labels that fired — and leaves the full list to the Server tab', async () => {
    const view = await render(RequestsView, () => {
      useMirrorStore().appendEvents([...request('r1'), companionData(2, update.id, 3_300, update, 'r1')]);
    });
    await serverTab(view.target);
    const summary = view.target.querySelector('[data-wp-query-summary]')!;
    expect(summary.textContent).toContain(`${update.request!.queries!.count} queries`);
    expect(summary.textContent).toContain('N+1 suspected');
    expect(summary.textContent).toContain('withheld');
    // The full list is the Server tab's: no query rows in the Requests detail.
    expect(view.target.querySelectorAll('[data-wp-query-row]')).toHaveLength(0);
    view.unmount();
  });

  it('joins only the facts the payload has on the Overview server line', async () => {
    const view = await render(RequestsView, () => {
      // A payload for a different component: queries, but no timings for this one.
      useMirrorStore().appendEvents([...request('r1'), companionData(2, update.id, 3_300, update, 'r1')]);
    });
    const line = view.target.querySelector('[data-wp-digest-server]')!.textContent!.replace(/\s+/g, ' ');
    expect(line).not.toMatch(/Server\s*·/);
    expect(line).toContain('queries');
    view.unmount();
  });

  it('counts the server effects on the Overview server line, and names the response\'s own effects Livewire effects', async () => {
    const provision = fixture('v3-update-provision.json');
    const view = await render(RequestsView, () => {
      useMirrorStore().appendEvents([...request('r1'), companionData(2, provision.id, 3_300, provision, 'r1')]);
    });
    const line = view.target.querySelector('[data-wp-digest-server]')!.textContent!.replace(/\s+/g, ' ');
    expect(line).toContain('1 job');
    expect(view.target.querySelector('[data-wp-returned]')!.textContent).toContain('Livewire effects');
    view.unmount();
  });

  it('opens this request\'s payload in the Server tab, selected', async () => {
    const view = await render(RequestsView, () => {
      useMirrorStore().appendEvents([...request('r1'), companionData(2, update.id, 3_300, update, 'r1')]);
    });
    await serverTab(view.target);
    view.target.querySelector<HTMLButtonElement>('[data-wp-open-in-server]')!.click();
    await nextTick();
    const ui = useUiStore();
    expect(ui.activeTab).toBe('server');
    expect(ui.selectedServerKey).toBe(`${update.id}:2`);
    view.unmount();
  });

  it('shows no Server sub-tab, no cost line and an exact size on a page without a payload', async () => {
    const view = await render(RequestsView, () => {
      useMirrorStore().appendEvents(request('r1'));
    });
    expect(view.target.querySelector('[data-wp-request-tab="server"]')).toBeNull();
    expect(view.target.querySelector('[data-wp-companion-cost]')).toBeNull();
    expect(view.text()).not.toContain('≈');
    view.unmount();
  });

  it('marks an approximate response size', async () => {
    const view = await render(RequestsView, () => {
      useMirrorStore().appendEvents([...request('r1', 800, true), companionData(2, update.id, 3_300, update, 'r1')]);
    });
    expect(view.text()).toContain('≈800 B');
    view.unmount();
  });

  it('says when the companion data was refused for size', async () => {
    const refused: CompanionPayload = { v: 1, id: 'x', phase: 'update', notes: [{ code: 'payload_oversized', reason: 'companion payload of 200 KB exceeds this extension\'s 128 KB limit and was not read' }] };
    const view = await render(RequestsView, () => {
      useMirrorStore().appendEvents([...request('r1'), companionData(2, 'x', 204_800, refused, 'r1')]);
    });
    await serverTab(view.target);
    expect(view.text()).toContain("exceeds this extension's 128 KB limit and was not read");
    view.unmount();
  });

  it('says a request had no queries, and never presents a cut list as complete', async () => {
    const empty: CompanionPayload = { v: 1, id: 'e', phase: 'update', request: { queries: { count: 0, time_ms: 0, duplicates: 0 } } };
    const view = await render(RequestsView, () => {
      useMirrorStore().appendEvents([...request('r1'), companionData(2, 'e', 100, empty, 'r1')]);
    });
    await serverTab(view.target);
    expect(view.text()).toContain('0 queries');
    view.unmount();

    const edges = fixture('contract-edges.json');
    const groups = queryGroups(edges);
    expect(groups[0]!.truncated).toBe(true);
    expect(groups[0]!.rows.find((row) => row.count === 500)!.variantsTruncated).toBe(true);
  });
});

describe('withheld wording names who withheld it', () => {
  const edges = fixture('contract-edges.json');
  const rows = edges.components![0]!.queries!;
  it('framework credential column, application rule, unknown reason', () => {
    expect(withheldView(rows[2]!)!.text).toBe('withheld by the companion — framework credential column users.remember_token');
    expect(withheldView(rows[3]!)!.text).toBe('withheld by application rule — table api_credentials');
    expect(withheldView(rows[4]!)!.text).toBe('withheld — table secrets');
    expect(withheldView(rows[0]!)).toBeNull();
  });
});
