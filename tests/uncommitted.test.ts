// @vitest-environment happy-dom

/**
 * M5.1 §2 — uncommitted-value marking: the diff, the mirrored baseline that
 * feeds it, and what the state pane renders.
 */

import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick, type Component } from 'vue';
import { beforeEach, describe, expect, it } from 'vitest';
import ComponentsView from '../src/entrypoints/panel/views/ComponentsView.vue';
import { PrefsStore } from '../src/entrypoints/panel/prefs';
import { useCommandsStore } from '../src/entrypoints/panel/stores/commands';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import { useUiStore, __setPrefsStoreForTests } from '../src/entrypoints/panel/stores/ui';
import { deriveUncommitted } from '../src/entrypoints/panel/viewmodel/uncommitted';
import {
  cmdSet,
  commitSuccess,
  componentDestroy,
  componentInit,
  componentState,
  pageNavigated,
  type ComponentSnapshot,
  type JsonRecord,
} from '../src/protocol';

const snap = (state: JsonRecord, id = 'form'): ComponentSnapshot => ({
  id,
  name: 'contact-form',
  parentId: null,
  order: 0,
  state,
  badges: {},
});

const stub = (size: number) => ({
  __lw_stub: true as const,
  type: 'string',
  size,
  path: 'blob',
  reason: 'size' as const,
});

async function render(setup: () => void) {
  const pinia = createPinia();
  setActivePinia(pinia);
  __setPrefsStoreForTests(new PrefsStore(null));
  useUiStore().loadPrefs();
  setup();
  const target = document.createElement('div');
  const app = createApp(ComponentsView as Component, { toggleAutoRefresh: () => {} });
  app.use(pinia);
  app.mount(target);
  await nextTick();
  return { target, text: () => target.textContent ?? '', unmount: () => app.unmount() };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

// ---------------------------------------------------------------------------

describe('deriveUncommitted', () => {
  it('marks a changed scalar and counts it as one value', () => {
    const marks = deriveUncommitted({ name: 'ada', email: 'new' }, { name: 'ada', email: '' });
    expect([...marks.counts]).toEqual([['email', 1]]);
    expect(marks.values).toBe(1);
  });

  it('reports nothing when the two sides agree', () => {
    const marks = deriveUncommitted({ name: 'ada' }, { name: 'ada' });
    expect(marks.counts.size).toBe(0);
    expect(marks.values).toBe(0);
  });

  it('rolls a nested change up into every ancestor so a collapsed row still shows it', () => {
    const marks = deriveUncommitted(
      { form: { contact: { email: 'new', phone: '1' } }, other: 1 },
      { form: { contact: { email: 'old', phone: '1' } }, other: 1 },
    );
    expect(marks.counts.get('form.contact.email')).toBe(1);
    expect(marks.counts.get('form.contact')).toBe(1);
    expect(marks.counts.get('form')).toBe(1);
    expect(marks.counts.has('form.contact.phone')).toBe(false);
    expect(marks.values).toBe(1);
  });

  it('counts every changed value inside one property, not the property', () => {
    // The field case: three fields of one form object, three marks in the
    // tree. A header saying "1" beside them reads as a bug, and was one.
    const marks = deriveUncommitted(
      {
        form: { client_uuid: 'u', payment_type: 'receipt', payment_date: '2026-08-06', amount: '200' },
        payment_received_uuid: null,
      },
      {
        form: { client_uuid: 'u', payment_type: null, payment_date: null, amount: null },
        payment_received_uuid: null,
      },
    );
    expect(marks.values).toBe(3);
    expect(marks.counts.get('form')).toBe(3);
    expect(marks.counts.has('form.client_uuid')).toBe(false);
  });

  it('sums sibling changes into the ancestor count', () => {
    const marks = deriveUncommitted(
      { rows: [{ qty: 2 }, { qty: 9 }] },
      { rows: [{ qty: 1 }, { qty: 8 }] },
    );
    expect(marks.counts.get('rows')).toBe(2);
    expect(marks.counts.get('rows.0.qty')).toBe(1);
    expect(marks.values).toBe(2);
  });

  it('treats a key the baseline never had as uncommitted', () => {
    const marks = deriveUncommitted({ a: 1, b: 2 }, { a: 1 });
    expect(marks.counts.get('b')).toBe(1);
    expect(marks.values).toBe(1);
  });

  it('counts a key that vanished but never lets it outrun the visible marks', () => {
    const marks = deriveUncommitted({ a: 1 }, { a: 1, gone: 2 });
    expect(marks.counts.get('gone')).toBe(1);
    // No row renders for `gone` and no ancestor rolls it up, so the header
    // stays at what is on screen — a count claiming more than the pane shows
    // would be a lie.
    expect(marks.values).toBe(0);
  });

  it('rolls a vanished nested key into the container that does have a row', () => {
    const marks = deriveUncommitted({ bag: { a: 1 } }, { bag: { a: 1, b: 2 } });
    expect(marks.counts.get('bag')).toBe(1);
    expect(marks.counts.get('bag.b')).toBe(1);
    expect(marks.values).toBe(1);
  });

  it('compares capped values by size, the only honest discriminator', () => {
    expect(deriveUncommitted({ blob: stub(1_000) }, { blob: stub(1_000) }).values).toBe(0);
    expect(deriveUncommitted({ blob: stub(1_001) }, { blob: stub(1_000) }).values).toBe(1);
    expect(deriveUncommitted({ blob: stub(1_000) }, { blob: 'plain' }).values).toBe(1);
  });

  it('marks a container whose kind changed without descending into it', () => {
    const marks = deriveUncommitted({ v: { 0: 'a' } }, { v: ['a'] });
    expect(marks.counts.get('v')).toBe(1);
    expect(marks.counts.has('v.0')).toBe(false);
  });

  it('reports no marks at all when there is no committed baseline', () => {
    expect(deriveUncommitted({ a: 1 }, null)).toEqual({ counts: new Map(), values: 0 });
  });

  it('does not report a phantom change between -0 and 0', () => {
    expect(deriveUncommitted({ n: -0 }, { n: 0 }).values).toBe(0);
  });
});

// ---------------------------------------------------------------------------

describe('mirror store — the committed baseline', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('is written by component:init and commit:success', () => {
    const mirror = useMirrorStore();
    mirror.reduce(componentInit(1, snap({ email: '' })));
    expect(mirror.committedFor('form')).toEqual({ email: '' });
    mirror.reduce(commitSuccess(2, 'k1', 'form', 5, snap({ email: 'sent' })));
    expect(mirror.committedFor('form')).toEqual({ email: 'sent' });
  });

  it('falls back to current state for a component never seen committed', () => {
    const mirror = useMirrorStore();
    mirror.replaceFromSync({
      sessionId: 's',
      throughSeq: 1,
      events: [],
      components: [snap({ email: 'typed-but-unsent' })],
    });
    // No commit is known, so nothing may be claimed uncommitted — the marks
    // then mean "changed since this sync", which under-claims rather than
    // inventing a baseline.
    expect(mirror.committedFor('form')).toEqual({ email: 'typed-but-unsent' });
    expect(deriveUncommitted(mirror.components[0]!.state, mirror.committedFor('form')).values)
      .toBe(0);
  });

  it('SURVIVES a same-session re-sync — the routine MV3 reconnect', () => {
    const mirror = useMirrorStore();
    // The real sequence: announce, sync, then live events.
    mirror.replaceFromSync({
      sessionId: 's',
      throughSeq: 1,
      events: [componentInit(1, snap({ email: '' }))],
      components: [snap({ email: '' })],
    });
    mirror.reduce(componentState(2, snap({ email: 'typed' })));
    expect(deriveUncommitted(mirror.components[0]!.state, mirror.committedFor('form')).values)
      .toBe(1);

    // Chrome idle-kills the service worker; the panel reconnects and re-syncs
    // although nothing happened on the page. The typed value is still unsent.
    mirror.replaceFromSync({
      sessionId: 's',
      throughSeq: 9,
      events: [],
      components: [snap({ email: 'typed' })],
    });
    expect(mirror.committedFor('form')).toEqual({ email: '' });
    expect(deriveUncommitted(mirror.components[0]!.state, mirror.committedFor('form')).values)
      .toBe(1);
  });

  it('takes a newer baseline from the replayed history over the carried one', () => {
    const mirror = useMirrorStore();
    mirror.reduce(componentInit(1, snap({ email: '' })));
    // A commit landed while the panel was disconnected; the sync replays it.
    mirror.replaceFromSync({
      sessionId: 's',
      throughSeq: 9,
      events: [commitSuccess(5, 'k1', 'form', 3, snap({ email: 'sent@example.com' }))],
      components: [snap({ email: 'sent@example.com' })],
    });
    expect(mirror.committedFor('form')).toEqual({ email: 'sent@example.com' });
    expect(deriveUncommitted(mirror.components[0]!.state, mirror.committedFor('form')).values)
      .toBe(0);
  });

  it('drops the baseline when the session is replaced — it belonged to a dead page', () => {
    const mirror = useMirrorStore();
    mirror.replaceFromSync({
      sessionId: 'first',
      throughSeq: 1,
      events: [componentInit(1, snap({ email: '' }))],
      components: [snap({ email: 'typed' })],
    });
    expect(mirror.committedFor('form')).toEqual({ email: '' });

    mirror.replaceFromSync({
      sessionId: 'second',
      throughSeq: 1,
      events: [],
      components: [snap({ email: 'fresh' })],
    });
    expect(mirror.committedFor('form')).toEqual({ email: 'fresh' });
  });

  it('is NOT written by component:state — the displayed value moves alone', () => {
    const mirror = useMirrorStore();
    mirror.reduce(componentInit(1, snap({ email: '' })));
    mirror.reduce(componentState(2, snap({ email: 'deferred@example.com' })));
    expect(mirror.components[0]!.state).toEqual({ email: 'deferred@example.com' });
    expect(mirror.committedFor('form')).toEqual({ email: '' });
    expect(
      deriveUncommitted(mirror.components[0]!.state, mirror.committedFor('form')).values,
    ).toBe(1);
  });

  it('clears the baseline the marks are gone with', () => {
    const mirror = useMirrorStore();
    mirror.reduce(componentInit(1, snap({ email: '' })));
    mirror.reduce(componentDestroy(2, 'form'));
    expect(mirror.committedFor('form')).toBeNull();

    mirror.reduce(componentInit(3, snap({ email: '' })));
    mirror.reduce(pageNavigated(4));
    expect(mirror.committedFor('form')).toBeNull();
  });

  it('survives an id that would otherwise reach Object.prototype', () => {
    const mirror = useMirrorStore();
    mirror.reduce(componentInit(1, snap({ a: 1 }, '__proto__')));
    expect(mirror.committedFor('__proto__')).toEqual({ a: 1 });
    expect(mirror.committedFor('unrelated')).toBeNull();
  });
});

// ---------------------------------------------------------------------------

const MARK_TITLE = 'uncommitted — not sent to the server yet';

describe('state pane rendering', () => {
  const seed = (extra: () => void = () => {}) => () => {
    const mirror = useMirrorStore();
    mirror.reduce(componentInit(1, snap({ name: 'ada', email: '' })));
    useUiStore().select('form');
    extra();
  };

  it('shows no marker and no count while the pane matches the last commit', async () => {
    const view = await render(seed());
    expect(view.target.querySelector('[data-wp-state-toolbar]')!.textContent).not.toContain('uncommitted');
    expect(view.target.querySelectorAll(`[title="${MARK_TITLE}"]`)).toHaveLength(0);
    view.unmount();
  });

  it('marks the changed row and counts it in the header after a local re-read', async () => {
    const view = await render(
      seed(() => {
        useMirrorStore().reduce(componentState(2, snap({ name: 'ada', email: 'typed' })));
      }),
    );
    expect(view.text()).toContain('1 uncommitted value');
    expect(view.text()).toContain('2 properties');
    expect(view.target.querySelectorAll(`[title="${MARK_TITLE}"]`)).toHaveLength(1);
    // The word `pending` is reserved for in-flight work and must not appear.
    expect(view.text()).not.toContain('pending');
    view.unmount();
  });

  it('clears the marks on the next successful commit', async () => {
    const view = await render(
      seed(() => {
        useMirrorStore().reduce(componentState(2, snap({ name: 'ada', email: 'typed' })));
      }),
    );
    expect(view.text()).toContain('1 uncommitted value');

    useMirrorStore().reduce(commitSuccess(3, 'k1', 'form', 4, snap({ name: 'ada', email: 'typed' })));
    await nextTick();
    expect(view.target.querySelector('[data-wp-state-toolbar]')!.textContent).not.toContain('uncommitted');
    expect(view.target.querySelectorAll(`[title="${MARK_TITLE}"]`)).toHaveLength(0);
    view.unmount();
  });

  it('suppresses the marker on a row whose own cmd:set is still in flight', async () => {
    const view = await render(
      seed(() => {
        useMirrorStore().reduce(componentState(2, snap({ name: 'ada', email: 'typed' })));
        useCommandsStore().register(cmdSet('cmd-1', 'form', 'email', 'typed'));
      }),
    );
    expect(view.target.querySelectorAll(`[title="${MARK_TITLE}"]`)).toHaveLength(0);
    expect(view.text()).toContain('applying…');
    view.unmount();
  });

  it('states that Refresh and Auto-refresh send uncommitted changes', async () => {
    const view = await render(seed());
    const titles = [...view.target.querySelectorAll('button')].map(
      (button) => button.getAttribute('title') ?? '',
    );
    expect(titles.some((title) => /Refresh.*SENDS any uncommitted changes/.test(title))).toBe(true);
    expect(titles.some((title) => /timer.*SENDS any uncommitted changes/.test(title))).toBe(true);
    view.unmount();
  });
});
