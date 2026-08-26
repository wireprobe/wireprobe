/**
 * M5.1 e2e: live client state for the watched component, driven through a
 * real panel-origin Port against the real demo. Runs on both lanes — the v3
 * lane stays the regression oracle.
 *
 * The crux is the zero-request assertion: typing into a DEFERRED
 * `wire:model` input must move the state the panel would show without any
 * Livewire traffic at all. That is the whole milestone in one test.
 */

import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { openPanelPeer, send } from './peer';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const DEMO_PORT = process.env['DEMO_PORT'] ?? '8080';
const DEMO_URL = `http://localhost:${DEMO_PORT}`;

interface StateEvent {
  type: string;
  componentId?: string;
  component?: { id: string; name: string; state?: Record<string, unknown> };
}

interface PeerFrame {
  kind: string;
  data?: {
    events?: StateEvent[];
    components?: { id: string; name: string; state?: Record<string, unknown> }[];
    ok?: boolean;
    error?: string;
    id?: string;
  };
}

interface Harness {
  context: BrowserContext;
  page: Page;
  peer: Page;
  errors: string[];
  livewirePosts: () => number;
}

async function launch(): Promise<Harness> {
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });
  const errors: string[] = [];
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  // Counted from the browser, not from the extension's own capture: an
  // independent oracle is the only kind worth having for "zero requests".
  let posts = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('livewire')) posts += 1;
  });

  for (const other of context.pages()) if (other !== page) await other.close();
  await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
  const peer = await openPanelPeer(context);
  return { context, page, peer, errors, livewirePosts: () => posts };
}

/** A real panel-origin Port: `cmd:*` is accepted from here and nowhere else. */
const peerFrames = (peer: Page): Promise<PeerFrame[]> =>
  peer.evaluate(() => (window as typeof window & { __wpPeerFrames?: unknown[] }).__wpPeerFrames as never);

const clearPeer = (peer: Page): Promise<void> =>
  peer.evaluate(() => {
    (window as typeof window & { __wpPeerFrames?: unknown[] }).__wpPeerFrames = [];
  });

const peerEvents = async (peer: Page): Promise<StateEvent[]> =>
  (await peerFrames(peer)).filter((frame) => frame.kind === 'evt').flatMap((frame) => frame.data?.events ?? []);

const stateEvents = async (peer: Page): Promise<StateEvent[]> =>
  (await peerEvents(peer)).filter((event) => event.type === 'component:state');

async function sync(peer: Page): Promise<PeerFrame> {
  await send(peer, { pv: 1, kind: 'sync:request', data: {} });
  await expect
    .poll(async () => (await peerFrames(peer)).some((frame) => frame.kind === 'sync:full'))
    .toBe(true);
  return [...(await peerFrames(peer))].reverse().find((frame) => frame.kind === 'sync:full')!;
}

async function componentNamed(peer: Page, name: string): Promise<{ id: string; name: string }> {
  const snapshot = await sync(peer);
  const found = (snapshot.data?.components ?? []).find((component) =>
    component.name.includes(name),
  );
  if (!found) throw new Error(`${name} is missing from the registry`);
  return found;
}

async function contactForm(peer: Page): Promise<{ id: string; name: string }> {
  const snapshot = await sync(peer);
  const found = (snapshot.data?.components ?? []).find((component) =>
    component.name.includes('contact-form'),
  );
  if (!found) throw new Error('contact-form is missing from the registry');
  return found;
}

const watch = (peer: Page, componentId: string | null, id = `w-${componentId ?? 'clear'}`) =>
  send(peer, { pv: 1, kind: 'cmd:watch', data: { id, componentId } });

/**
 * Select a component, wait for the read that selection performs, then clear.
 * Selection reads the component now, so a test measuring what an interaction
 * produced has to let that read land first — otherwise it races the batcher
 * and the assertion depends on timing rather than on behaviour.
 */
async function watchSettled(h: Harness, componentId: string, id?: string): Promise<void> {
  await watch(h.peer, componentId, id);
  await expect
    .poll(async () =>
      (await stateEvents(h.peer)).some((event) => event.component?.id === componentId),
    )
    .toBe(true);
  await clearPeer(h.peer);
}

// ---------------------------------------------------------------------------

test('a deferred wire:model input moves live state with zero Livewire requests', async () => {
  const h = await launch();
  try {
    const form = await contactForm(h.peer);
    await watchSettled(h, form.id);

    const postsBefore = h.livewirePosts();
    await h.page.getByLabel('email').fill('deferred@example.com');

    await expect
      .poll(async () =>
        (await stateEvents(h.peer)).some(
          (event) => event.component?.state?.['email'] === 'deferred@example.com',
        ),
      )
      .toBe(true);

    // THE assertion: the value the panel would show moved, and the server
    // was never told. A re-read that costs a round trip is not an
    // observation — it is the write this milestone exists to avoid.
    expect(h.livewirePosts()).toBe(postsBefore);

    // Only the watched component was re-read.
    const events = await stateEvents(h.peer);
    expect(new Set(events.map((event) => event.component?.id))).toEqual(new Set([form.id]));
    expect(h.errors).toEqual([]);
  } finally {
    await h.context.close();
  }
});

test('a live wire:model input commits, and the commit carries the typed value', async () => {
  const h = await launch();
  try {
    const form = await contactForm(h.peer);
    await watchSettled(h, form.id);
    const postsBefore = h.livewirePosts();

    await h.page.getByLabel('name').fill('Ada Lovelace');

    // The committed baseline catches up with what was typed, which is what
    // clears the panel's uncommitted marks for that property.
    await expect
      .poll(async () =>
        (await peerEvents(h.peer)).some(
          (event) =>
            event.type === 'commit:success' &&
            event.componentId === form.id &&
            event.component?.state?.['name'] === 'Ada Lovelace',
        ),
      )
      .toBe(true);
    expect(h.livewirePosts()).toBeGreaterThan(postsBefore);
    expect(h.errors).toEqual([]);
  } finally {
    await h.context.close();
  }
});

test('the watch is replaceable, clearable, and never retained for replay', async () => {
  const h = await launch();
  try {
    const form = await contactForm(h.peer);
    const snapshot = await sync(h.peer);
    const other = (snapshot.data?.components ?? []).find((component) => component.id !== form.id);
    if (!other) throw new Error('the demo needs a second component');

    // Watching something else stops the re-reads for the first component.
    await watchSettled(h, other.id);
    await h.page.getByLabel('email').fill('replaced@example.com');
    await h.page.waitForTimeout(500);
    expect(await stateEvents(h.peer)).toEqual([]);

    // Watching it again resumes them.
    await watchSettled(h, form.id, 'w-again');
    await h.page.getByLabel('email').fill('watched@example.com');
    await expect.poll(async () => (await stateEvents(h.peer)).length).toBeGreaterThan(0);

    // A local re-read is never replayed: the next sync re-serializes current
    // state authoritatively, so a buffered one could only be stale.
    const afterTyping = await sync(h.peer);
    expect((afterTyping.data?.events ?? []).map((event) => event.type)).not.toContain(
      'component:state',
    );
    // …while that same sync does carry the typed value as current state.
    const current = (afterTyping.data?.components ?? []).find((c) => c.id === form.id);
    expect(current?.state?.['email']).toBe('watched@example.com');

    // Clearing stops them again.
    await watch(h.peer, null);
    await clearPeer(h.peer);
    await h.page.getByLabel('email').fill('cleared@example.com');
    await h.page.waitForTimeout(500);
    expect(await stateEvents(h.peer)).toEqual([]);
    expect(h.errors).toEqual([]);
  } finally {
    await h.context.close();
  }
});

/**
 * ADR-0007 decision 2 — the manual re-read.
 *
 * This is the reported field case in miniature: page JS writes state with a
 * DEFERRED `$wire.set`, so there is no commit to refresh the pane and no DOM
 * event for the observer to see. The assertion is on the TRIGGER, not the
 * value: nothing arrives until the command is sent, and the command is what
 * makes it arrive.
 */
test('cmd:recapture re-reads Livewire state on an Alpine-less component, with zero requests', async () => {
  const h = await launch();
  try {
    const form = await contactForm(h.peer);
    // Deliberately NOT watched: the automatic path is off, so nothing but the
    // command can produce a component:state for this component.
    const postsBefore = h.livewirePosts();
    await clearPeer(h.peer);

    await h.page.evaluate((id) => {
      const wire = (window as typeof window & {
        Livewire: { find: (id: string) => { set: (n: string, v: unknown, live: boolean) => void } };
      }).Livewire.find(id);
      wire.set('email', 'written-by-page-js', false);
    }, form.id);

    // The write is real, and invisible: no commit, no observed interaction.
    await h.page.waitForTimeout(300);
    expect(await stateEvents(h.peer)).toEqual([]);

    await send(h.peer, {
      pv: 1,
      kind: 'cmd:recapture',
      data: { id: 'rr-1', componentId: form.id },
    });

    // ok:true is the fix itself — this component has state and no `x-data`,
    // and used to be answered with "no Alpine scopes on this component".
    await expect
      .poll(async () =>
        (await peerFrames(h.peer)).find(
          (frame) => frame.kind === 'cmd:result' && frame.data?.id === 'rr-1',
        )?.data,
      )
      .toMatchObject({ ok: true });

    await expect
      .poll(async () =>
        (await stateEvents(h.peer)).some(
          (event) =>
            event.component?.id === form.id &&
            event.component?.state?.['email'] === 'written-by-page-js',
        ),
      )
      .toBe(true);

    // Reading is not writing: the whole point of a second button.
    expect(h.livewirePosts()).toBe(postsBefore);
    expect(h.errors).toEqual([]);
  } finally {
    await h.context.close();
  }
});

test('cmd:recapture fails only when the component is gone', async () => {
  const h = await launch();
  try {
    await sync(h.peer);
    await clearPeer(h.peer);
    await send(h.peer, {
      pv: 1,
      kind: 'cmd:recapture',
      data: { id: 'rr-2', componentId: 'no-such-component' },
    });
    await expect
      .poll(async () =>
        (await peerFrames(h.peer)).find(
          (frame) => frame.kind === 'cmd:result' && frame.data?.id === 'rr-2',
        )?.data,
      )
      .toMatchObject({ ok: false, error: 'component not found' });
    expect(h.errors).toEqual([]);
  } finally {
    await h.context.close();
  }
});

/**
 * ADR-0007 — the reactive watch.
 *
 * `widget-bay` is the reported shape: a `wire:ignore` subtree owned by page
 * JavaScript, and a component that declares NOTHING observable — no
 * `wire:model`, no `wire:click`, no Alpine — so no listener the interaction
 * observer could derive exists for it at all.
 *
 * This first test isolates the trigger by removing every other candidate:
 * the write happens with no pointer input, no keystroke, and no event of any
 * kind. Nothing but a subscription to the state itself can explain a
 * `component:state` arriving.
 */
test('a deferred $wire.set behind wire:ignore reaches the panel with no event and no request', async () => {
  const h = await launch();
  try {
    const bay = await componentNamed(h.peer, 'widget-bay');
    await watchSettled(h, bay.id);

    const postsBefore = h.livewirePosts();

    await h.page.evaluate((id) => {
      const wire = (window as typeof window & {
        Livewire: { find: (id: string) => { set: (n: string, v: unknown, live: boolean) => void } };
      }).Livewire.find(id);
      wire.set('form.picked', 'gamma', false);
    }, bay.id);

    await expect
      .poll(async () =>
        (await stateEvents(h.peer)).some(
          (event) =>
            event.component?.id === bay.id &&
            (event.component?.state?.['form'] as { picked?: string } | undefined)?.picked ===
              'gamma',
        ),
      )
      .toBe(true);

    // Still nothing was sent — the whole point of watching a deferred write.
    expect(h.livewirePosts()).toBe(postsBefore);
    expect(h.errors).toEqual([]);
  } finally {
    await h.context.close();
  }
});

/**
 * The user-visible claim, and NOT a trigger assertion: a trusted click also
 * produces a `click`, which other fixtures on this page declare, so the
 * interaction path can explain this one on its own. (Measured: with the
 * reactive watch absent, this test still passed and the one above failed.)
 * The test above is the one that pins the trigger.
 */
test('the widget’s own mouseup selection reaches the panel, with zero requests', async () => {
  const h = await launch();
  try {
    const bay = await componentNamed(h.peer, 'widget-bay');
    await watchSettled(h, bay.id);
    const postsBefore = h.livewirePosts();

    await h.page.click('#widget-bay-picker [data-widget-option="alpha"]');

    await expect
      .poll(async () =>
        (await stateEvents(h.peer)).some(
          (event) =>
            (event.component?.state?.['form'] as { picked?: string } | undefined)?.picked ===
            'alpha',
        ),
      )
      .toBe(true);
    // The widget rendered its own DOM, and the server heard nothing.
    expect(await h.page.textContent('#widget-bay-label')).toBe('alpha');
    expect(await h.page.textContent('#widget-bay-committed')).toBe('—');
    expect(h.livewirePosts()).toBe(postsBefore);
    expect(h.errors).toEqual([]);
  } finally {
    await h.context.close();
  }
});

test('an unwatched component’s invisible write stays invisible', async () => {
  const h = await launch();
  try {
    const bay = await componentNamed(h.peer, 'widget-bay');
    // Watch something else: the at-most-one rule has to survive the reactive
    // path, or a page full of widgets would re-read all of them.
    const form = await contactForm(h.peer);
    await watchSettled(h, form.id);

    await h.page.evaluate((id) => {
      const wire = (window as typeof window & {
        Livewire: { find: (id: string) => { set: (n: string, v: unknown, live: boolean) => void } };
      }).Livewire.find(id);
      wire.set('form.picked', 'delta', false);
    }, bay.id);
    await h.page.waitForTimeout(500);

    expect((await stateEvents(h.peer)).filter((event) => event.component?.id === bay.id)).toEqual(
      [],
    );
    expect(h.errors).toEqual([]);
  } finally {
    await h.context.close();
  }
});

/**
 * The gap the 2026-08-27 smoke found: selecting a component established the
 * subscription without establishing a baseline, so a value that moved before
 * the watch settled never reached the pane until a reload. The subscription's
 * first run subscribes and deliberately reports nothing, which is correct —
 * what was missing is the read that selection itself should perform.
 */
test('selecting a component reads it, so a write that predates the watch still lands', async () => {
  const h = await launch();
  try {
    const bay = await componentNamed(h.peer, 'widget-bay');
    const postsBefore = h.livewirePosts();

    // Page JS moves the value while nothing is watched: no commit, no event,
    // and — correctly — nothing reaches the panel.
    await h.page.evaluate((id) => {
      const wire = (window as typeof window & {
        Livewire: { find: (id: string) => { set: (n: string, v: unknown, live: boolean) => void } };
      }).Livewire.find(id);
      wire.set('form.picked', 'set-before-the-watch', false);
    }, bay.id);
    await h.page.waitForTimeout(300);
    await clearPeer(h.peer);

    // Now select it. The read that selection performs is what carries the
    // earlier write; the subscription alone never would.
    await watch(h.peer, bay.id);

    await expect
      .poll(async () =>
        (await stateEvents(h.peer)).some(
          (event) =>
            event.component?.id === bay.id &&
            (event.component?.state?.['form'] as { picked?: string } | undefined)?.picked ===
              'set-before-the-watch',
        ),
      )
      .toBe(true);

    expect(h.livewirePosts()).toBe(postsBefore);
    expect(h.errors).toEqual([]);
  } finally {
    await h.context.close();
  }
});
