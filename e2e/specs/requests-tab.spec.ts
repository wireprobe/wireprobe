/**
 * The Requests tab on real demo requests (M6.5): a call that fills a
 * collection reads as one property in Changes, its values folded by record;
 * a request that pools several components lists them in Overview.
 */

import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const DEMO_URL = `http://localhost:${process.env['DEMO_PORT'] ?? '8080'}`;

interface Frame {
  kind: string;
  data?: { events?: { type: string; entries?: unknown[] }[] };
}

declare global {
  interface Window {
    __wpRequestFrames: Frame[];
  }
}

async function launch(): Promise<{ context: BrowserContext; page: Page }> {
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });
  await context.addInitScript(() => {
    if (location.protocol === 'chrome-extension:') return;
    window.__wpRequestFrames = [];
    window.addEventListener('message', (event: MessageEvent) => {
      const message = event.data as { source?: string; dir?: string; frame?: Frame } | null;
      if (message?.source === '__wireprobe' && message.dir === 'to-panel' && message.frame) {
        window.__wpRequestFrames.push(message.frame);
      }
    });
  });
  const page = await context.newPage();
  for (const other of context.pages()) if (other !== page) await other.close();
  return { context, page };
}

const successes = (page: Page) =>
  page.evaluate(() =>
    window.__wpRequestFrames
      .filter((frame) => frame.kind === 'evt')
      .flatMap((frame) => frame.data?.events ?? [])
      .filter((event) => event.type === 'request:success'),
  );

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

test('a call that fills a collection is one property in Changes, its values folded by record', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(`${DEMO_URL}/harbor`);
    await page.getByRole('button', { name: 'find voyages' }).click();
    await expect(page.getByText(/found \d+ voyages/)).toBeVisible();
    await expect.poll(async () => (await successes(page)).length).toBe(1);

    const panel = await openPanel(context);
    await showTab(panel, 'Requests');
    const row = panel.locator('[data-wp-row]').first();
    await expect(row.locator('[data-wp-row-component]')).toContainText('voyage-board');
    await expect(row.locator('[data-wp-row-call]')).toContainText('find()');

    // The digest names the two properties; Changes counts them in the diff colours.
    await expect(panel.locator('[data-wp-digest-changed]')).toContainText('found');
    await expect(panel.locator('[data-wp-digest-changed]')).toContainText('searches');
    await expect(panel.locator('[data-wp-change-count]')).toContainText('~2');

    await panel.locator('[data-wp-request-tab="changes"]').click();
    const rows = panel.locator('[data-wp-change-row]');
    await expect(rows).toHaveCount(2);
    // Scalars first: the counter, then the collection as ONE change with its count.
    await expect(rows.nth(0)).toContainText('searches');
    await expect(rows.nth(1)).toContainText('found');
    await expect(rows.nth(1)).toContainText('records');
    await rows.nth(1).click();
    const details = panel.locator('[data-wp-change-details]');
    await expect(details).toContainText('property · found');
    // Records: the first open, each of the others opening on click — every value reachable.
    const records = details.locator('[data-wp-record-toggle]');
    await expect(records.first()).toHaveAttribute('aria-expanded', 'true');
    await expect(records.nth(1)).toHaveAttribute('aria-expanded', 'false');
    const values = details.locator('[data-wp-record-value]');
    const firstOnly = await values.count();
    expect(firstOnly).toBeGreaterThan(0);
    await records.nth(1).click();
    await expect(records.nth(1)).toHaveAttribute('aria-expanded', 'true');
    await expect(values).toHaveCount(firstOnly * 2);
    // Property paths below the record, never Livewire's wrapper paths.
    await expect(values.filter({ hasText: 'ref' }).first()).toBeVisible();
  } finally {
    await context.close();
  }
});

test('a request that pools several components lists them in Overview', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(`${DEMO_URL}/harbor`);
    await page.getByRole('button', { name: 'roll call' }).click();
    await expect(page.getByText('answered 1').first()).toBeVisible();
    // The roll call's own request, then the children's pooled answers: wait for the pooled one.
    const largest = async () => Math.max(0, ...(await successes(page)).map((event) => event.entries?.length ?? 0));
    await expect.poll(largest).toBeGreaterThan(1);
    const pooled = await largest();

    const panel = await openPanel(context);
    await showTab(panel, 'Requests');
    const pooledRow = panel.locator('[data-wp-row]').filter({ hasText: `+${pooled - 1}` }).first();
    await expect(pooledRow).toBeVisible();
    await pooledRow.click();
    await expect(panel.locator('[data-wp-request-tab="overview"]')).toContainText(String(pooled));
    // One section per component, each under the shared heading — as in Changes.
    await expect(panel.locator('[data-wp-overview-component]')).toHaveCount(pooled);
    await expect(panel.locator('[data-wp-overview-component]').nth(1)).toContainText('crew-badge');
    // The badges answered an event: the row and the calls read "on roll-call".
    await expect(pooledRow.locator('[data-wp-row-call]')).toContainText('on roll-call');
    await expect(panel.locator('[data-wp-call-line]').first()).toContainText('on roll-call');
  } finally {
    await context.close();
  }
});

test("an event's origin links to its commit in the Timeline, and to its request where Livewire records one", async () => {
  const { context, page } = await launch();
  try {
    await page.goto(`${DEMO_URL}/`);
    await page.getByRole('button', { name: 'dispatch beacon-pinged' }).click();
    await expect(page.getByText('pings heard: 1')).toBeVisible();

    const panel = await openPanel(context);
    await showTab(panel, 'Events');
    await panel.locator('[data-wp-row]', { hasText: 'beacon-pinged' }).first().click();
    const origin = panel.locator('[data-wp-event-origin]');
    const links = panel.locator('[data-wp-event-links]');
    await expect(origin).toContainText('commit');
    // Livewire 4 records the commit's call and its request; Livewire 3 records neither, and the line says so.
    if ((process.env['DEMO_LIVEWIRE'] ?? '3') === '4') {
      await expect(origin).toContainText('ping()');
      await expect(links.locator('[data-wp-event-open-request]')).toBeVisible();
    } else {
      await expect(links.locator('[data-wp-event-no-request-link]')).toBeVisible();
    }
    await links.locator('[data-wp-event-show-in-timeline]').click();
    await expect(panel.locator('[data-wp-commit-row].bg-surface-selected')).toHaveCount(1);
    await expect(panel.locator('[data-wp-commit-row].bg-surface-selected')).toContainText('event-beacon');

    // The header's back returns to the event the link was followed from; forward leads to the commit again.
    const back = panel.locator('[data-wp-history="back"]');
    const forward = panel.locator('[data-wp-history="forward"]');
    await expect(back).toHaveAttribute('title', 'Back to Events');
    await expect(forward).toBeDisabled();
    await back.click();
    await expect(panel.locator('[data-wp-tab="events"]')).toHaveAttribute('aria-current', 'page');
    await expect(panel.locator('[data-wp-event-summary]')).toContainText('beacon-pinged');
    await expect(forward).toHaveAttribute('title', 'Forward to Timeline');
    await forward.click();
    await expect(panel.locator('[data-wp-commit-row].bg-surface-selected')).toHaveCount(1);

    // The commit pointed out has its Details open; a dispatched event under it shows its payload whole.
    const details = panel.locator('[data-wp-timeline-details]');
    await expect(details.locator('[data-wp-timeline-details-what]')).toContainText('commit');
    await panel.locator('[data-wp-dispatch-row]', { hasText: 'beacon-pinged' }).first().click();
    await expect(details.locator('[data-wp-timeline-details-what]')).toHaveText('event · beacon-pinged');
    await expect(details.locator('[data-wp-timeline-value]')).toContainText('at');
    await details.locator('[data-wp-timeline-details-close]').click();
    await expect(details).toHaveCount(0);
  } finally {
    await context.close();
  }
});
