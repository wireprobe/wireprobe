/**
 * M5 e2e: the on-page overlay, event replay, and the new capture fields —
 * all driven through a real panel-origin Port, against the real demo.
 */

import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const DEMO_PORT = process.env['DEMO_PORT'] ?? '8080';
const DEMO_URL = `http://localhost:${DEMO_PORT}`;
const OVERLAY_MARKER = 'data-wireprobe-overlay';

interface CapturedEvent {
  type: string;
  name?: string;
  requestId?: string;
  componentId?: string;
  durationMs?: number;
  params?: unknown;
  entries?: {
    componentId?: string;
    redirect?: string;
    redirectUsingNavigate?: boolean;
    download?: { name?: string; contentType?: string };
    htmlExcerpt?: string;
    effects?: Record<string, unknown>;
  }[];
  component?: { id: string; name: string };
}

interface CapturedFrame {
  kind: string;
  data?: { events?: CapturedEvent[]; components?: { id: string; name: string }[] };
}

declare global {
  interface Window {
    __wpM5Frames: CapturedFrame[];
  }
}

async function launch(): Promise<{ context: BrowserContext; page: Page }> {
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });
  await context.addInitScript(() => {
    window.__wpM5Frames = [];
    window.addEventListener('message', (event: MessageEvent) => {
      const message = event.data as { source?: string; dir?: string; frame?: CapturedFrame } | null;
      if (message?.source === '__wireprobe' && message.dir === 'to-panel' && message.frame) {
        window.__wpM5Frames.push(message.frame);
      }
    });
  });
  const page = await context.newPage();
  for (const other of context.pages()) if (other !== page) await other.close();
  return { context, page };
}

const events = (page: Page): Promise<CapturedEvent[]> =>
  page.evaluate(() =>
    window.__wpM5Frames
      .filter((frame) => frame.kind === 'evt')
      .flatMap((frame) => frame.data?.events ?? []),
  );

const clearFrames = (page: Page): Promise<void> =>
  page.evaluate(() => {
    window.__wpM5Frames = [];
  });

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

const peerFrames = (peer: Page): Promise<{ kind: string; data?: Record<string, unknown> }[]> =>
  peer.evaluate(
    () => (window as typeof window & { __wpPeerFrames?: unknown[] }).__wpPeerFrames as never,
  );

/** Registry ids, straight from a real `sync:full`. */
async function components(peer: Page): Promise<{ id: string; name: string }[]> {
  await send(peer, { pv: 1, kind: 'sync:request', data: {} });
  await expect
    .poll(async () => (await peerFrames(peer)).some((frame) => frame.kind === 'sync:full'))
    .toBe(true);
  const frames = await peerFrames(peer);
  const sync = [...frames].reverse().find((frame) => frame.kind === 'sync:full')!;
  return (sync.data as { components: { id: string; name: string }[] }).components;
}

const overlayNodes = (page: Page): Promise<number> =>
  page.evaluate(
    (marker) => document.querySelectorAll(`[${marker}]`).length,
    OVERLAY_MARKER,
  );

// ---------------------------------------------------------------------------

test('highlight draws extension-owned overlay nodes and clears to zero', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    const peer = await openPanelPeer(context);
    const registry = await components(peer);
    const cargo = registry.find((component) => component.name.includes('cargo-hold'))!;

    expect(await overlayNodes(page)).toBe(0);

    await send(peer, { pv: 1, kind: 'cmd:highlight', data: { id: 'h1', target: cargo.id } });
    await expect.poll(() => overlayNodes(page)).toBeGreaterThan(0);

    // The outline must never take a click, and must never touch the page.
    const inert = await page.evaluate((marker) =>
      [...document.querySelectorAll<HTMLElement>(`[${marker}]`)].every(
        (node) => node.style.pointerEvents === 'none' && node.style.position === 'fixed',
      ),
      OVERLAY_MARKER,
    );
    expect(inert).toBe(true);

    // Nothing was inserted inside a component subtree.
    const insideComponent = await page.evaluate(
      (marker) =>
        [...document.querySelectorAll('[wire\\:id]')].some(
          (root) => root.querySelector(`[${marker}]`) !== null,
        ),
      OVERLAY_MARKER,
    );
    expect(insideComponent).toBe(false);

    await send(peer, { pv: 1, kind: 'cmd:highlight', data: { id: 'h2', target: 'all' } });
    await expect.poll(() => overlayNodes(page)).toBeGreaterThan(2);

    await send(peer, { pv: 1, kind: 'cmd:highlight', data: { id: 'h3', target: 'none' } });
    await expect.poll(() => overlayNodes(page)).toBe(0);

    // Every highlight is acked.
    const results = (await peerFrames(peer)).filter((frame) => frame.kind === 'cmd:result');
    expect(results.length).toBeGreaterThanOrEqual(3);
  } finally {
    await context.close();
  }
});

test('locate scrolls the component into view', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    // Make the page tall enough that a scroll is observable.
    await page.evaluate(() => {
      const spacer = document.createElement('div');
      spacer.style.height = '3000px';
      document.body.insertBefore(spacer, document.body.firstChild);
    });
    const peer = await openPanelPeer(context);
    const registry = await components(peer);
    const cargo = registry.find((component) => component.name.includes('cargo-hold'))!;

    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await send(peer, {
      pv: 1,
      kind: 'cmd:highlight',
      data: { id: 'l1', target: cargo.id, scroll: true },
    });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  } finally {
    await context.close();
  }
});

test('replaying an event produces a real commit that fans out to both listeners', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    const peer = await openPanelPeer(context);

    // One real dispatch first, so the panel has a row to replay.
    await clearFrames(page);
    await page.click('button:has-text("dispatch beacon-pinged")');
    await expect
      .poll(async () => (await events(page)).some((event) => event.type === 'event:dispatched'))
      .toBe(true);
    const dispatched = (await events(page)).find((event) => event.type === 'event:dispatched')!;
    expect(dispatched.name).toBe('beacon-pinged');

    const before = await page.textContent('[data-relayed]');

    await send(peer, {
      pv: 1,
      kind: 'cmd:dispatch',
      data: { id: 'd1', name: 'beacon-pinged', params: dispatched.params },
    });

    // Both #[On] listeners commit, so both counters move.
    await expect.poll(() => page.textContent('[data-relayed]')).not.toBe(before);
    await expect
      .poll(async () => (await events(page)).filter((event) => event.type === 'commit:success').length)
      .toBeGreaterThan(0);

    const result = (await peerFrames(peer)).find(
      (frame) => frame.kind === 'cmd:result' && (frame.data as { id: string }).id === 'd1',
    );
    expect((result?.data as { ok: boolean }).ok).toBe(true);
  } finally {
    await context.close();
  }
});

test('the download fixture captures identity only — never the file body', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    await clearFrames(page);
    await page.click('button:has-text("offload manifest")');
    await expect
      .poll(async () =>
        (await events(page)).some((event) =>
          (event.entries ?? []).some((entry) => entry.download !== undefined),
        ),
      )
      .toBe(true);

    const captured = await events(page);
    const entry = captured
      .flatMap((event) => event.entries ?? [])
      .find((candidate) => candidate.download !== undefined)!;
    expect(entry.download).toMatchObject({ name: 'manifest.csv', contentType: 'text/csv' });

    // The base64 body is dropped at the agent; nothing resembling it crosses.
    const serialized = JSON.stringify(captured);
    expect(serialized).not.toContain('c2t1LHF0eQ'); // base64 of "sku,qty"
    expect(serialized).not.toContain('"content"');
  } finally {
    await context.close();
  }
});

test('the redirect fixture captures the documented redirect fields', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    await clearFrames(page);
    await page.click('button:has-text("divert cargo")');
    await expect
      .poll(async () =>
        (await events(page)).some((event) =>
          (event.entries ?? []).some((entry) => entry.redirect !== undefined),
        ),
      )
      .toBe(true);

    const entry = (await events(page))
      .flatMap((event) => event.entries ?? [])
      .find((candidate) => candidate.redirect !== undefined)!;
    expect(entry.redirect).toContain('/second');
    expect(entry.redirectUsingNavigate).toBe(true);
  } finally {
    await context.close();
  }
});

test('the slow fixture crosses the default slow-request threshold', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    await clearFrames(page);
    await page.click('button:has-text("slow cargo scan")');
    await expect
      .poll(
        async () =>
          (await events(page)).find((event) => event.type === 'request:success')?.durationMs ?? 0,
        { timeout: 15_000 },
      )
      .toBeGreaterThanOrEqual(1000);
  } finally {
    await context.close();
  }
});

test('the response HTML excerpt is captured, bounded, and sized honestly', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    await clearFrames(page);
    await page.click('button:has-text("+")');
    await expect
      .poll(async () =>
        (await events(page)).some((event) =>
          (event.entries ?? []).some((entry) => entry.htmlExcerpt !== undefined),
        ),
      )
      .toBe(true);

    const entry = (await events(page))
      .flatMap((event) => event.entries ?? [])
      .find((candidate) => candidate.htmlExcerpt !== undefined)!;
    expect(entry.htmlExcerpt!.length).toBeLessThanOrEqual(16 * 1024);
    expect(entry.htmlExcerpt).toContain('<');
    // The FULL size still rides htmlBytes, whatever the excerpt shows.
    expect(typeof entry.effects?.['htmlBytes']).toBe('number');
  } finally {
    await context.close();
  }
});

test('lifecycle events are recorded from the pinned closed set', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    await clearFrames(page);
    await page.click('a:has-text("second page")');
    await expect
      .poll(async () =>
        (await events(page)).some(
          (event) => event.type === 'lifecycle:event' && event.name === 'livewire:navigated',
        ),
      )
      .toBe(true);

    const names = new Set(
      (await events(page))
        .filter((event) => event.type === 'lifecycle:event')
        .map((event) => event.name),
    );
    const allowed = new Set([
      'livewire:init', 'livewire:initializing', 'livewire:initialized',
      'livewire:navigate', 'livewire:navigating', 'livewire:navigated',
      'alpine:init', 'alpine:initializing', 'alpine:initialized',
      'alpine:navigate', 'alpine:navigating', 'alpine:navigated',
    ]);
    for (const name of names) expect(allowed.has(name!)).toBe(true);
  } finally {
    await context.close();
  }
});

test('a navigation clears every overlay node from the page', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    const peer = await openPanelPeer(context);

    await send(peer, { pv: 1, kind: 'cmd:highlight', data: { id: 'n1', target: 'all' } });
    await expect.poll(() => overlayNodes(page)).toBeGreaterThan(0);

    await page.click('a:has-text("second page")');
    await expect.poll(() => overlayNodes(page)).toBe(0);
  } finally {
    await context.close();
  }
});

test('forged page-side cmd frames never reach the agent', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    // The page can read the token — it is anti-collision namespacing, not a
    // security boundary. The real defense is direction: `cmd:*` is accepted
    // from the panel Port only.
    const drawn = await page.evaluate(async () => {
      const token = await new Promise<string>((resolve) => {
        window.addEventListener('message', (event: MessageEvent) => {
          const message = event.data as { source?: string; dir?: string; token?: string };
          if (message?.source === '__wireprobe' && typeof message.token === 'string') {
            resolve(message.token);
          }
        });
        window.postMessage({ source: '__wireprobe', dir: 'agent-probe' }, '*');
      });
      for (const frame of [
        { pv: 1, kind: 'cmd:highlight', data: { id: 'forged', target: 'all' } },
        { pv: 1, kind: 'cmd:dispatch', data: { id: 'forged', name: 'beacon-pinged', params: {} } },
      ]) {
        window.postMessage({ source: '__wireprobe', dir: 'to-panel', token, frame }, '*');
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
      return document.querySelectorAll('[data-wireprobe-overlay]').length;
    });
    expect(drawn).toBe(0);
  } finally {
    await context.close();
  }
});
