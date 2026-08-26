/**
 * M5.2 e2e: Alpine scope identity and the reads it unlocks — driven through a
 * real panel-origin Port, against the real demo, on both Livewire majors.
 *
 * The load-bearing assertion is the SECOND one: a scope key survives a real
 * commit and its morph. ADR-0005's whole design rests on Livewire's morph
 * preserving the elements it patches, and this is where that measurement is
 * held to account by CI rather than by a note in a document.
 */

import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const DEMO_PORT = process.env['DEMO_PORT'] ?? '8080';
const DEMO_URL = `http://localhost:${DEMO_PORT}`;
const OVERLAY_MARKER = 'data-wireprobe-overlay';

interface Scope {
  key: string;
  index: number;
  label: string;
  name?: string;
  parentScope: number | null;
  data?: Record<string, unknown>;
}

interface Component {
  id: string;
  name: string;
  alpine?: { count: number; scopes: Scope[] };
}

interface PeerFrame {
  kind: string;
  data?: Record<string, unknown>;
}

async function launch(): Promise<{ context: BrowserContext; page: Page; errors: string[] }> {
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });
  const errors: string[] = [];
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  for (const other of context.pages()) if (other !== page) await other.close();
  return { context, page, errors };
}

/** A real panel-origin Port: `cmd:*` is accepted from here and nowhere else. */
async function openPanelPeer(context: BrowserContext): Promise<Page> {
  let worker = context.serviceWorkers()[0];
  worker ??= await context.waitForEvent('serviceworker');
  const tabId = await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab!.id!;
  });
  const extensionId = new URL(worker.url()).host;
  const peer = await context.newPage();
  await peer.goto(`chrome-extension://${extensionId}/devtools.html`);
  await peer.evaluate((id) => {
    const scope = window as typeof window & {
      __wpPeerFrames?: unknown[];
      __wpPeerPort?: chrome.runtime.Port;
    };
    scope.__wpPeerFrames = [];
    scope.__wpPeerPort = chrome.runtime.connect({ name: `wireprobe-panel:${id}` });
    scope.__wpPeerPort.onMessage.addListener((message) => scope.__wpPeerFrames!.push(message));
    scope.__wpPeerPort.postMessage({ pv: 1, kind: 'hello', data: {} });
  }, tabId);
  return peer;
}

const send = (peer: Page, frame: unknown): Promise<void> =>
  peer.evaluate((f) => {
    (window as typeof window & { __wpPeerPort?: chrome.runtime.Port }).__wpPeerPort!.postMessage(f);
  }, frame);

const peerFrames = (peer: Page): Promise<PeerFrame[]> =>
  peer.evaluate(
    () => (window as typeof window & { __wpPeerFrames?: unknown[] }).__wpPeerFrames as never,
  );

/** The registry, straight from a real `sync:full`. */
async function components(peer: Page): Promise<Component[]> {
  const before = (await peerFrames(peer)).filter((frame) => frame.kind === 'sync:full').length;
  await send(peer, { pv: 1, kind: 'sync:request', data: {} });
  await expect
    .poll(async () =>
      (await peerFrames(peer)).filter((frame) => frame.kind === 'sync:full').length > before,
    )
    .toBe(true);
  const frames = await peerFrames(peer);
  const sync = [...frames].reverse().find((frame) => frame.kind === 'sync:full')!;
  return (sync.data as { components: Component[] }).components;
}

const withAlpine = (registry: Component[]): Component =>
  registry.find((component) => (component.alpine?.count ?? 0) > 0)!;

async function result(peer: Page, id: string): Promise<PeerFrame> {
  await expect
    .poll(async () =>
      (await peerFrames(peer)).some(
        (frame) => frame.kind === 'cmd:result' && (frame.data as { id?: string })?.id === id,
      ),
    )
    .toBe(true);
  return (await peerFrames(peer)).find(
    (frame) => frame.kind === 'cmd:result' && (frame.data as { id?: string })?.id === id,
  )!;
}

const overlayNodes = (page: Page): Promise<number> =>
  page.evaluate((marker) => document.querySelectorAll(`[${marker}]`).length, OVERLAY_MARKER);

// ---------------------------------------------------------------------------

test('every scope carries a key and its x-data name', async () => {
  const { context, page, errors } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    const peer = await openPanelPeer(context);
    const component = withAlpine(await components(peer));
    const scopes = component.alpine!.scopes;

    expect(scopes.length).toBeGreaterThanOrEqual(4);
    for (const scope of scopes) expect(scope.key.length).toBeGreaterThan(0);
    expect(new Set(scopes.map((scope) => scope.key)).size).toBe(scopes.length);

    // All three shapes an `x-data` takes, straight off a real page.
    const named = scopes.find((scope) => scope.label.includes('alpine-named-scope'))!;
    expect(named.name).toBe('wireprobeManifest'); // Alpine.data(): a NAME

    const literal = scopes.find((scope) => scope.label.includes('alpine-livewire-scope'))!;
    expect(literal.name!.startsWith('{')).toBe(true); // an expression, not a name
    expect(literal.name).not.toContain('\n'); // whitespace collapsed

    const bare = scopes.find((scope) => scope.label.includes('alpine-bare-wrapper'))!;
    expect(bare.name).toBeUndefined(); // a bare x-data names nothing
    // …and owns nothing but its binding marker, which is what makes it
    // structure in the panel rather than an empty card.
    expect(Object.keys(bare.data ?? {}).filter((key) => key !== '$wire')).toEqual([]);

    // The selector is no longer clipped to three classes.
    expect(named.label).toContain('#alpine-named-scope');
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('a scope key survives a real commit and its morph', async () => {
  const { context, page, errors } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    const peer = await openPanelPeer(context);
    const before = withAlpine(await components(peer)).alpine!.scopes;

    // A real Livewire round trip: wire:click → commit → morph.
    await page.getByRole('button', { name: 'dispatch beacon-pinged' }).click();
    await page.waitForTimeout(1200);

    const after = withAlpine(await components(peer)).alpine!.scopes;
    expect(after.map((scope) => scope.key)).toEqual(before.map((scope) => scope.key));
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('a capped Alpine value can be fetched in full, and a dead scope says so', async () => {
  const { context, page, errors } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    const peer = await openPanelPeer(context);
    const component = withAlpine(await components(peer));
    const outer = component.alpine!.scopes.find((scope) => 'large' in (scope.data ?? {}))!;

    // Captured over the 10 KB per-property cap, so it arrives as a stub.
    expect((outer.data!['large'] as { reason?: string }).reason).toBe('size');

    await send(peer, {
      pv: 1,
      kind: 'cmd:inspect',
      data: { id: 'i1', componentId: component.id, path: 'large', scope: outer.key },
    });
    const fetched = await result(peer, 'i1');
    expect(fetched.data!['ok']).toBe(true);
    expect(fetched.data!['value']).toBe('x'.repeat(12288));

    // An unresolvable key is a scope that has left the page. It must fail,
    // never quietly answer with whatever now sits where it used to.
    await send(peer, {
      pv: 1,
      kind: 'cmd:inspect',
      data: { id: 'i2', componentId: component.id, path: 'large', scope: 'sNope' },
    });
    const gone = await result(peer, 'i2');
    expect(gone.data!['ok']).toBe(false);
    expect(String(gone.data!['error'])).toContain('no longer on the page');
    expect(gone.data!['value']).toBeUndefined();
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('a scope can be outlined on the page, and re-read on demand', async () => {
  const { context, page, errors } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    const peer = await openPanelPeer(context);
    const component = withAlpine(await components(peer));
    const nested = component.alpine!.scopes.find(
      (scope) => scope.label.includes('alpine-nested-scope'),
    )!;

    expect(await overlayNodes(page)).toBe(0);
    await send(peer, {
      pv: 1,
      kind: 'cmd:highlight',
      data: { id: 'h1', target: component.id, scope: nested.key },
    });
    expect((await result(peer, 'h1')).data!['ok']).toBe(true);
    await expect.poll(() => overlayNodes(page)).toBeGreaterThan(0);

    // THE OUTLINE IS THE SCOPE'S, NOT THE COMPONENT'S. Counting nodes was not
    // enough: the first field report was an outline drawn around the whole
    // component, and a node count cannot tell the two apart.
    const geometry = await page.evaluate((marker) => {
      const box = document.querySelector<HTMLElement>(`[${marker}="outline"]`)!;
      const round = (rect: DOMRect) => ({
        top: Math.round(rect.top), left: Math.round(rect.left),
        width: Math.round(rect.width), height: Math.round(rect.height),
      });
      return {
        outline: round(box.getBoundingClientRect()),
        scope: round(document.getElementById('alpine-nested-scope')!.getBoundingClientRect()),
        component: round(
          document.getElementById('alpine-nested-scope')!
            .closest('[wire\\:id]')!.getBoundingClientRect(),
        ),
      };
    }, OVERLAY_MARKER);
    expect(geometry.outline).toEqual(geometry.scope);
    expect(geometry.outline).not.toEqual(geometry.component);

    await send(peer, { pv: 1, kind: 'cmd:highlight', data: { id: 'h2', target: 'none' } });
    await expect.poll(() => overlayNodes(page)).toBe(0);

    // Re-read: the same capture the observer performs on interaction, asked
    // for directly. It answers with an `alpine:scopes` event.
    await send(peer, {
      pv: 1,
      kind: 'cmd:recapture',
      data: { id: 'r1', componentId: component.id },
    });
    expect((await result(peer, 'r1')).data!['ok']).toBe(true);
    await expect
      .poll(async () =>
        (await peerFrames(peer))
          .filter((frame) => frame.kind === 'evt')
          .flatMap((frame) => (frame.data as { events?: { type: string }[] }).events ?? [])
          .some((event) => event.type === 'alpine:scopes'),
      )
      .toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
