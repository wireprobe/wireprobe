/**
 * Companion payloads, end to end — with no companion installed anywhere.
 *
 * Golden fixtures are injected at the network level by the same pure
 * functions the dev proxy and the launcher use; the demo serves ordinary
 * responses, and nothing in it emits anything. What this proves is the
 * extension's half: page → agent → protocol → panel, on both majors.
 *
 * The panel is the real `panel.html`, opened as a tab with the one devtools
 * API it reads at startup (`inspectedWindow.tabId`) stubbed in — so the
 * Queries block and the Diagnostics group are asserted as rendered, not just
 * as frames on a Port.
 */

import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { installCompanionRoutes, type CompanionFixtures } from '../../scripts/companion-fixtures/routes.mjs';

const DIST = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const FIXTURES = new URL('../../tests/fixtures/companion/', import.meta.url);
const DEMO_PORT = process.env['DEMO_PORT'] ?? '8080';
const DEMO_URL = `http://localhost:${DEMO_PORT}`;
const MAJOR = process.env['DEMO_LIVEWIRE'] === '4' ? 'v4' : 'v3';
const PINNED = MAJOR === 'v4' ? '4.4.7' : '3.8.10';

const fixture = (path: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(path, FIXTURES), 'utf8')) as Record<string, unknown>;

interface CapturedEvent {
  type: string;
  requestId?: string;
  phase?: string;
  payloadId?: string;
  bytes?: number;
  responseBytes?: number;
  responseBytesApproximate?: boolean;
}

declare global {
  interface Window {
    __wpCompanionFrames: { kind: string; data?: { events?: CapturedEvent[] } }[];
    __wpBlockAtInit?: boolean;
    __wpBlockAtNavigated?: boolean[];
  }
}

async function launch(fixtures?: CompanionFixtures): Promise<{ context: BrowserContext; page: Page }> {
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });
  await context.addInitScript(() => {
    if (location.protocol === 'chrome-extension:') return;
    window.__wpCompanionFrames = [];
    window.__wpBlockAtNavigated = [];
    window.addEventListener('message', (event: MessageEvent) => {
      const message = event.data as { source?: string; dir?: string; frame?: Window['__wpCompanionFrames'][number] } | null;
      if (message?.source === '__wireprobe' && message.dir === 'to-panel' && message.frame) {
        window.__wpCompanionFrames.push(message.frame);
      }
    });
    // Pin-first: is the document block already parsed when Livewire boots,
    // and after a wire:navigate swap?
    const has = () => document.querySelector('script[type="application/json"][data-wireprobe]') !== null;
    document.addEventListener('livewire:init', () => { window.__wpBlockAtInit = has(); });
    document.addEventListener('livewire:navigated', () => { window.__wpBlockAtNavigated!.push(has()); });
  });
  if (fixtures) await installCompanionRoutes(context, fixtures);
  const page = await context.newPage();
  for (const other of context.pages()) if (other !== page) await other.close();
  return { context, page };
}

const events = (page: Page) =>
  page.evaluate(() =>
    window.__wpCompanionFrames.filter((frame) => frame.kind === 'evt').flatMap((frame) => frame.data?.events ?? []),
  );

const ofType = async (page: Page, type: string) => (await events(page)).filter((e) => e.type === type);

/** The real panel UI in a tab, pointed at the demo page's tab. */
async function openPanel(context: BrowserContext): Promise<Page> {
  let worker = context.serviceWorkers()[0];
  worker ??= await context.waitForEvent('serviceworker');
  const tabId = await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab!.id!;
  });
  const extensionId = new URL(worker.url()).host;
  const panel = await context.newPage();
  await panel.addInitScript((id: number) => {
    const devtools = {
      inspectedWindow: { tabId: id },
      network: { onNavigated: { addListener: () => {} } },
      panels: { themeName: 'default' },
    };
    Object.defineProperty(chrome, 'devtools', { value: devtools, configurable: true });
  }, tabId);
  await panel.goto(`chrome-extension://${extensionId}/panel.html`);
  return panel;
}

const showTab = (panel: Page, name: string) =>
  panel.locator('button', { hasText: new RegExp(`^\\s*${name}`) }).first().click();

test('an injected fixture travels page → agent → protocol → panel, and renders', async () => {
  const boot = fixture(`valid/${MAJOR}-boot.json`);
  const update = fixture(`valid/${MAJOR}-update.json`);
  const { context, page } = await launch({ boot, update });
  try {
    await page.goto(`${DEMO_URL}/harbor`);
    await expect.poll(() => ofType(page, 'pro:data')).toHaveLength(1);
    const [bootData] = await ofType(page, 'pro:data');
    expect(bootData).toMatchObject({ phase: 'boot', payloadId: boot['id'] });
    expect(bootData!.requestId).toBeUndefined();
    // Pin-first 1: the block is in the DOM when `livewire:init` fires.
    expect(await page.evaluate(() => window.__wpBlockAtInit)).toBe(true);

    const panel = await openPanel(context);
    await showTab(panel, 'Diagnostics');
    await expect(panel.locator('[data-wp-companion]')).toContainText('observed on this page');
    await expect(panel.locator('[data-wp-companion]')).not.toContainText('not observed');
    await expect(panel.locator('[data-wp-companion]')).toContainText('1.0.0');
    // The companion's exact release wins over the bundle-size identification.
    await expect(panel.getByText('reported by the companion')).toBeVisible();
    await expect(panel.getByText(PINNED, { exact: true }).first()).toBeVisible();

    await page.getByRole('button', { name: 'count cargo' }).click();
    await expect.poll(() => ofType(page, 'request:success')).toHaveLength(1);
    // Pin-first 4: the rewritten body still reaches Livewire intact — it
    // applied the update (six ships, two voyages each).
    await expect(page.getByText('cargo: 12')).toBeVisible();
    const [success] = await ofType(page, 'request:success');
    const updates = (await ofType(page, 'pro:data')).filter((e) => e.phase === 'update');
    expect(updates).toHaveLength(1);
    // Exact correlation: the payload belongs to the request it was read from.
    expect(updates[0]!.requestId).toBe(success!.requestId);
    // The member was located in the response text, so both sizes are exact.
    expect(success!.responseBytesApproximate).toBeUndefined();
    expect(updates[0]!.bytes).toBeGreaterThan(0);

    await showTab(panel, 'Requests');
    const block = panel.locator('[data-wp-queries]');
    await expect(block).toBeVisible();
    await expect(block).toContainText('select * from "voyages" where "voyages"."ship_id" = ?');
    await expect(block).toContainText('N+1 suspected');
    await expect(block).toContainText('withheld by the companion — framework credential table sessions');
    await expect(panel.locator('[data-wp-companion-cost]')).toContainText('companion data');
  } finally {
    await context.close();
  }
});

test('a malformed payload is dropped at the agent and the panel keeps working', async () => {
  const fixtures: CompanionFixtures = { update: fixture('invalid/malformed-types.json') };
  const { context, page } = await launch(fixtures);
  try {
    await page.goto(`${DEMO_URL}/harbor`);
    await page.getByRole('button', { name: 'count cargo' }).click();
    await expect.poll(() => ofType(page, 'request:success')).toHaveLength(1);
    expect(await ofType(page, 'pro:data')).toHaveLength(0);
    // Silently: no state change either — a stranger's data is not a companion.
    expect(await ofType(page, 'companion:state')).toHaveLength(0);

    const panel = await openPanel(context);
    await showTab(panel, 'Requests');
    await expect(panel.getByText('ship-log').first()).toBeVisible();
    await expect(panel.locator('[data-wp-queries]')).toHaveCount(0);
    await showTab(panel, 'Diagnostics');
    await expect(panel.locator('[data-wp-companion]')).toContainText('not observed on this page');

    // And a good payload on the next request still reads.
    fixtures.update = fixture(`valid/${MAJOR}-update.json`);
    await page.getByRole('button', { name: 'count cargo' }).click();
    await expect.poll(() => ofType(page, 'pro:data')).toHaveLength(1);
  } finally {
    await context.close();
  }
});

test('an unknown contract version is stated, never read', async () => {
  const { context, page } = await launch({ update: fixture('invalid/unknown-v.json') });
  try {
    await page.goto(`${DEMO_URL}/harbor`);
    await page.getByRole('button', { name: 'count cargo' }).click();
    await expect.poll(() => ofType(page, 'companion:state')).toHaveLength(1);
    expect(await ofType(page, 'pro:data')).toHaveLength(0);
    const panel = await openPanel(context);
    await showTab(panel, 'Diagnostics');
    await expect(panel.locator('[data-wp-companion]')).toContainText(
      'payload version 2 is not supported by this extension — update the extension',
    );
  } finally {
    await context.close();
  }
});

test('the boot payload survives wire:navigate without duplicating', async () => {
  const fixtures: CompanionFixtures = { boot: fixture(`valid/${MAJOR}-boot.json`) };
  const { context, page } = await launch(fixtures);
  // Arriving on a page by wire:navigate must be as clean as loading it: a
  // script that only runs at `alpine:init` never runs again after a swap.
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  try {
    await page.goto(`${DEMO_URL}/harbor`);
    await expect.poll(() => ofType(page, 'pro:data')).toHaveLength(1);

    // The swapped-in page carries the SAME payload id: read again, emitted once.
    await page.getByRole('link', { name: 'second page (wire:navigate)' }).click();
    await expect.poll(() => ofType(page, 'page:navigated')).toHaveLength(1);
    await page.waitForTimeout(250);
    expect(await ofType(page, 'pro:data')).toHaveLength(1);
    // Pin-first 1, the navigate read point: the new block is in the DOM at
    // `livewire:navigated`, where the agent re-reads.
    expect(await page.evaluate(() => window.__wpBlockAtNavigated)).toContain(true);

    // A page with a DIFFERENT payload id is a new payload.
    fixtures.boot = { ...fixture(`valid/${MAJOR}-boot.json`), id: 'after-navigate' };
    await page.getByRole('link', { name: 'back to fixtures (wire:navigate)' }).click();
    await expect.poll(async () => (await ofType(page, 'pro:data')).map((e) => e.payloadId)).toStrictEqual([
      fixture(`valid/${MAJOR}-boot.json`)['id'],
      'after-navigate',
    ]);

    // Still one agent session: a navigate is not a document load, and the
    // document stays observed.
    const panel = await openPanel(context);
    await showTab(panel, 'Diagnostics');
    await expect(panel.locator('[data-wp-companion]')).toContainText('observed on this page');
    await expect(panel.locator('[data-wp-companion]')).not.toContainText('not observed');
    expect(pageErrors, 'uncaught errors after wire:navigate').toStrictEqual([]);
  } finally {
    await context.close();
  }
});

test('with no companion anywhere, the panel shows no server data and says so', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(`${DEMO_URL}/harbor`);
    await page.getByRole('button', { name: 'count cargo' }).click();
    await expect.poll(() => ofType(page, 'request:success')).toHaveLength(1);
    expect(await ofType(page, 'pro:data')).toHaveLength(0);
    expect(await ofType(page, 'companion:state')).toHaveLength(0);
    const [success] = await ofType(page, 'request:success');
    expect(success!.responseBytesApproximate).toBeUndefined();

    const panel = await openPanel(context);
    await showTab(panel, 'Requests');
    await expect(panel.getByText('ship-log').first()).toBeVisible();
    await expect(panel.locator('[data-wp-queries]')).toHaveCount(0);
    await expect(panel.locator('[data-wp-companion-cost]')).toHaveCount(0);
    await showTab(panel, 'Diagnostics');
    await expect(panel.locator('[data-wp-companion]')).toContainText('not observed on this page');
  } finally {
    await context.close();
  }
});
