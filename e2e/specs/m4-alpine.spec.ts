/**
 * M4 shared e2e: Alpine-in-context on both Livewire majors.
 *
 * Scope refreshes now follow the panel's selection (ADR-0008), so the refresh
 * assertions here need a real panel Port to select with — and the negative
 * case, no selection meaning no refresh, is asserted alongside it.
 */

import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { openPanelPeer, send } from './peer';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const DEMO_PORT = process.env['DEMO_PORT'] ?? '8080';
const DEMO_URL = `http://localhost:${DEMO_PORT}`;

interface CapturedEvent {
  type: string;
  ts?: number;
  componentId?: string;
  commitId?: string;
  name?: string;
  component?: {
    id: string;
    name: string;
    alpine?: {
      count: number;
      scopes: Array<{ label: string; data?: Record<string, unknown> }>;
    };
  };
  scopes?: {
    count: number;
    scopes: Array<{ label: string; data?: Record<string, unknown> }>;
  };
}

interface CapturedFrame {
  kind: string;
  data?: { events?: CapturedEvent[]; components?: CapturedEvent['component'][] };
}

declare global {
  interface Window { __wpM4AlpineFrames: CapturedFrame[] }
}

async function launch(): Promise<{ context: BrowserContext; page: Page; errors: string[] }> {
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });
  await context.addInitScript(() => {
    window.__wpM4AlpineFrames = [];
    window.addEventListener('message', (event: MessageEvent) => {
      const message = event.data as { source?: string; dir?: string; frame?: CapturedFrame } | null;
      if (message?.source === '__wireprobe' && message.dir === 'to-panel' && message.frame) {
        window.__wpM4AlpineFrames.push(message.frame);
      }
    });
  });
  const errors: string[] = [];
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  for (const other of context.pages()) if (other !== page) await other.close();
  return { context, page, errors };
}

const events = (page: Page): Promise<CapturedEvent[]> => page.evaluate(() =>
  window.__wpM4AlpineFrames
    .filter((frame) => frame.kind === 'evt')
    .flatMap((frame) => frame.data?.events ?? []),
);

const clear = (page: Page) => page.evaluate(() => { window.__wpM4AlpineFrames = []; });

const scopeData = (event: CapturedEvent): Record<string, unknown>[] => {
  const forest = event.type === 'component:init' ? event.component?.alpine : event.scopes;
  return forest?.scopes.flatMap((scope) => scope.data ? [scope.data] : []) ?? [];
};

test('captures only in-component Alpine scopes and refreshes pure x-model state', async () => {
  const { context, page, errors } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    await expect.poll(async () => (await events(page)).some((event) =>
      (event.type === 'component:init' && event.component?.alpine?.count) ||
      (event.type === 'alpine:scopes' && event.scopes?.count),
    ), { timeout: 15_000 }).toBe(true);

    const captured = await events(page);
    const alpineEvents = captured.filter((event) =>
      event.type === 'alpine:scopes' || (event.type === 'component:init' && event.component?.alpine));
    const allData = alpineEvents.flatMap(scopeData);
    expect(allData.some((data) => data['label'] === 'initial')).toBe(true);
    expect(allData.some((data) => {
      const large = data['large'] as { reason?: string } | undefined;
      return large?.reason === 'size';
    })).toBe(true);
    expect(allData.some((data) => {
      const helper = data['helper'] as { reason?: string } | undefined;
      return helper?.reason === 'unsupported';
    })).toBe(true);
    expect(JSON.stringify(await page.evaluate(() => window.__wpM4AlpineFrames)))
      .not.toContain('alpine-outside-livewire');

    // Read the id before clearing: `component:init` is where it lives.
    const beaconId = (await events(page)).find((event) =>
      event.type === 'component:init' && event.component?.alpine)?.component?.id;
    expect(beaconId).toBeDefined();

    // Nothing is selected yet, so nothing is refreshed: capturing a component
    // no reader has open would run its getters for an event no pane renders.
    await clear(page);
    await page.getByLabel('Alpine-only value').fill('changed-with-nothing-selected');
    await page.waitForTimeout(400);
    expect((await events(page)).filter((event) => event.type === 'alpine:scopes')).toEqual([]);

    // Select it, the way the panel does, and the interaction refresh is back.
    const peer = await openPanelPeer(context);
    await send(peer, { pv: 1, kind: 'cmd:watch', data: { id: 'w1', componentId: beaconId } });

    await clear(page);
    await page.getByLabel('Alpine-only value').fill('changed-without-livewire');
    await expect.poll(async () => (await events(page)).some((event) =>
      event.type === 'alpine:scopes' &&
      scopeData(event).some((data) => data['label'] === 'changed-without-livewire'),
    )).toBe(true);
    const interactionEvents = await events(page);
    expect(interactionEvents.some((event) => event.type.startsWith('commit:'))).toBe(false);
    expect(interactionEvents.some((event) => event.type === 'dom:event')).toBe(false);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('$dispatch yields a CustomEvent row before its independent Livewire commit', async () => {
  const { context, page, errors } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });
    await clear(page);
    await page.getByRole('button', { name: 'dispatch Alpine beacon' }).click();
    await expect.poll(async () => {
      const captured = await events(page);
      return captured.some((event) => event.type === 'dom:event' && event.name === 'wireprobe-alpine') &&
        captured.some((event) => event.type === 'commit:start');
    }).toBe(true);
    const captured = await events(page);
    const domIndex = captured.findIndex((event) => event.type === 'dom:event' && event.name === 'wireprobe-alpine');
    const commitIndex = captured.findIndex((event) => event.type === 'commit:start');
    expect(domIndex).toBeGreaterThanOrEqual(0);
    expect(commitIndex).toBeGreaterThan(domIndex);
    expect(captured.filter((event) => event.type === 'dom:event').map((event) => event.name))
      .toEqual(['wireprobe-alpine']);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
