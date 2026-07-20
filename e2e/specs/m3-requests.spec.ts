/** M3 e2e: passive request capture and the bridge's upward command drop. */

import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const DEMO_PORT = process.env['DEMO_PORT'] ?? '8080';
const DEMO_URL = `http://localhost:${DEMO_PORT}`;

interface CapturedEvent {
  type: string;
  requestId?: string;
  commitId?: string;
  status?: number;
  payloadBytes?: number;
  responseBytes?: number;
  uri?: string;
  method?: string;
  degraded?: boolean;
  component?: { id: string; name: string };
}

interface CapturedFrame {
  kind: string;
  data?: { events?: CapturedEvent[] };
}

declare global {
  interface Window {
    __wpM3Frames: CapturedFrame[];
    __wpTokens: string[];
  }
}

async function launch(): Promise<{ context: BrowserContext; page: Page }> {
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });
  await context.addInitScript(() => {
    window.__wpM3Frames = [];
    window.__wpTokens = [];
    window.addEventListener('message', (event: MessageEvent) => {
      const message = event.data as { source?: string; dir?: string; token?: string; frame?: CapturedFrame } | null;
      if (!message || message.source !== '__wireprobe') return;
      if (message.dir === 'bridge-hello' && typeof message.token === 'string') {
        window.__wpTokens.push(message.token);
      }
      if (message.dir === 'to-panel' && message.frame) window.__wpM3Frames.push(message.frame);
    });
  });
  const page = await context.newPage();
  for (const other of context.pages()) if (other !== page) await other.close();
  return { context, page };
}

const events = (page: Page) =>
  page.evaluate(() =>
    window.__wpM3Frames
      .filter((frame) => frame.kind === 'evt')
      .flatMap((frame) => frame.data?.events ?? []),
  );

const clearFrames = (page: Page) => page.evaluate(() => { window.__wpM3Frames = []; });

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
    const scope = window as typeof window & { __wpPeerFrames?: unknown[]; __wpPeerPort?: chrome.runtime.Port };
    scope.__wpPeerFrames = [];
    scope.__wpPeerPort = chrome.runtime.connect({ name: `wireprobe-panel:${id}` });
    scope.__wpPeerPort.onMessage.addListener((message) => scope.__wpPeerFrames!.push(message));
  }, tabId);
  return peer;
}

test('each real Livewire request produces one correlated request row event pair', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    await clearFrames(page);
    await page.click('button:has-text("+")');
    await expect.poll(async () => (await events(page)).some((event) => event.type === 'request:success')).toBe(true);
    let captured = await events(page);
    const start = captured.find((event) => event.type === 'request:start')!;
    const terminal = captured.find((event) => event.type === 'request:success' && event.requestId === start.requestId)!;
    expect(start).toMatchObject({ method: 'POST' });
    // v4 uses a release-hashed update route; both documented URIs end in
    // `/update`, and capture must preserve the actual runtime value.
    expect(start.uri).toContain('/update');
    expect(start.payloadBytes).toBeGreaterThan(0);
    expect(terminal.responseBytes).toBeGreaterThan(0);

    // EventBeacon dispatches to its #[On] listener, producing a follow-up
    // request. The interaction may cascade, but every actual request keeps
    // its own start/terminal identity.
    await clearFrames(page);
    await page.click('button:has-text("dispatch beacon-pinged")');
    await expect.poll(async () => (await events(page)).filter((event) => event.type === 'request:success').length).toBeGreaterThanOrEqual(2);
    captured = await events(page);
    const starts = captured.filter((event) => event.type === 'request:start').map((event) => event.requestId);
    const terminals = captured.filter((event) => event.type === 'request:success' || event.type === 'request:error').map((event) => event.requestId);
    expect(new Set(terminals)).toEqual(new Set(starts));
    expect(starts.length).toBe(terminals.length);
  } finally {
    await context.close();
  }
});

test('failure and payload-size fixture paths retain accurate terminal sizes', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });

    await clearFrames(page);
    await page.click('button:has-text("inflate cargo ballast")');
    await expect.poll(async () => (await events(page)).find((event) => event.type === 'request:success')?.responseBytes ?? 0).toBeGreaterThanOrEqual(100 * 1024);
    let captured = await events(page);
    expect(captured.find((event) => event.type === 'request:success')?.responseBytes).toBeGreaterThanOrEqual(100 * 1024);

    await clearFrames(page);
    await page.click('button:has-text("jettison cargo ballast")');
    await expect.poll(async () => (await events(page)).some((event) => event.type === 'request:success')).toBe(true);
    captured = await events(page);
    expect(captured.find((event) => event.type === 'request:start')!.payloadBytes).toBeGreaterThanOrEqual(100 * 1024);
    expect(captured.find((event) => event.type === 'request:success')!.responseBytes).toBeLessThan(100 * 1024);

    await clearFrames(page);
    await page.click('button:has-text("+")');
    await expect.poll(async () => (await events(page)).some((event) => event.type === 'request:success')).toBe(true);
    captured = await events(page);
    expect(captured.find((event) => event.type === 'request:start')!.payloadBytes).toBeLessThan(100 * 1024);
    expect(captured.find((event) => event.type === 'request:success')!.responseBytes).toBeLessThan(100 * 1024);

    await clearFrames(page);
    await page.click('button:has-text("breach cargo hold")');
    await expect.poll(async () => (await events(page)).some((event) => event.type === 'request:error'), { timeout: 10_000 }).toBe(true);
    captured = await events(page);
    const error = captured.find((event) => event.type === 'request:error')!;
    expect(error.status).toBe(500);
    expect(error.responseBytes).toBeGreaterThan(0);
    expect(captured.some((event) => event.type === 'commit:error')).toBe(true);
  } finally {
    await context.close();
  }
});

test('a page-forged upward cmd:set never reaches the panel Port', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    const peer = await openPanelPeer(context);

    await expect.poll(() => page.evaluate(() => window.__wpTokens.at(-1) ?? null)).not.toBeNull();
    await page.evaluate(() => {
      const token = window.__wpTokens.at(-1)!;
      window.postMessage({
        source: '__wireprobe',
        dir: 'to-panel',
        token,
        frame: { pv: 1, kind: 'cmd:set', data: { id: 'forged', componentId: 'victim', path: 'count', value: 99 } },
      }, '*');
    });
    await page.waitForTimeout(300);
    const relayed = await peer.evaluate(() => {
      const scope = window as typeof window & { __wpPeerFrames?: Array<{ kind?: string; data?: { id?: string } }> };
      return scope.__wpPeerFrames?.some((frame) => frame.kind === 'cmd:set' && frame.data?.id === 'forged') ?? false;
    });
    expect(relayed).toBe(false);
  } finally {
    await context.close();
  }
});

test('state-bearing set/call/inspect frames round-trip over the live bridge', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    await expect.poll(async () => (await events(page)).filter((event) => event.type === 'component:init').length).toBeGreaterThanOrEqual(6);
    const captured = await events(page);
    const counter = captured.find((event) => event.type === 'component:init' && event.component?.name === 'counter')!.component!;
    const cargo = captured.find((event) => event.type === 'component:init' && event.component?.name === 'cargo-hold')!.component!;

    const peer = await openPanelPeer(context);

    const send = (frame: unknown) => peer.evaluate((message) => {
      const scope = window as typeof window & { __wpPeerPort?: chrome.runtime.Port };
      scope.__wpPeerPort!.postMessage(message);
    }, frame);
    const result = (id: string) => peer.evaluate((correlationId) => {
      const scope = window as typeof window & { __wpPeerFrames?: Array<{ kind?: string; data?: { id?: string; ok?: boolean; value?: unknown } }> };
      return scope.__wpPeerFrames?.find((frame) => frame.kind === 'cmd:result' && frame.data?.id === correlationId)?.data ?? null;
    }, id);

    await send({ pv: 1, kind: 'cmd:set', data: { id: 'set-live', componentId: counter.id, path: 'count', value: 7 } });
    await expect.poll(() => result('set-live')).toMatchObject({ ok: true });
    await expect(page.locator('.fixture').filter({ hasText: 'Counter' }).locator('strong')).toHaveText('7');

    await send({ pv: 1, kind: 'cmd:call', data: { id: 'call-live', componentId: counter.id, method: 'increment', params: [] } });
    await expect.poll(() => result('call-live')).toMatchObject({ ok: true });
    await expect(page.locator('.fixture').filter({ hasText: 'Counter' }).locator('strong')).toHaveText('8');

    await send({ pv: 1, kind: 'cmd:inspect', data: { id: 'inspect-live', componentId: cargo.id, path: 'ballast' } });
    await expect.poll(() => result('inspect-live')).toMatchObject({ ok: true });
    const inspected = await result('inspect-live');
    expect(typeof inspected!.value).toBe('string');
    expect((inspected!.value as string).length).toBeGreaterThan(10 * 1024);
  } finally {
    await context.close();
  }
});
