/** M4 v4-only interceptor paths. */

import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const IS_V4 = (process.env['DEMO_LIVEWIRE'] ?? '3') === '4';
const DIST = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const DEMO_URL = `http://localhost:${process.env['DEMO_PORT'] ?? '8080'}`;

interface EventRow {
  type: string;
  actionId?: string;
  commitId?: string;
  method?: string;
  params?: unknown;
}
interface Frame { kind: string; data?: { events?: EventRow[] } }

declare global { interface Window { __wpM4V4Frames: Frame[] } }

async function launch(): Promise<{ context: BrowserContext; page: Page }> {
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });
  await context.addInitScript(() => {
    window.__wpM4V4Frames = [];
    window.addEventListener('message', (event: MessageEvent) => {
      const message = event.data as { source?: string; dir?: string; frame?: Frame } | null;
      if (message?.source === '__wireprobe' && message.dir === 'to-panel' && message.frame) {
        window.__wpM4V4Frames.push(message.frame);
      }
    });
  });
  const page = await context.newPage();
  for (const other of context.pages()) if (other !== page) await other.close();
  return { context, page };
}

const events = (page: Page): Promise<EventRow[]> => page.evaluate(() =>
  window.__wpM4V4Frames.filter((frame) => frame.kind === 'evt').flatMap((frame) => frame.data?.events ?? []),
);
const clear = (page: Page) => page.evaluate(() => { window.__wpM4V4Frames = []; });

test.skip(!IS_V4, 'Livewire v4 lane only');

test('Semaphore exposes pre-association cancel, normal skip, and two actions in one commit', async () => {
  const { context, page } = await launch();
  try {
    await page.goto(DEMO_URL, { waitUntil: 'networkidle' });

    await clear(page);
    await page.getByRole('button', { name: 'rapid slow action' }).click();
    await expect.poll(async () => (await events(page)).some((event) => event.type === 'action:cancelled'), {
      timeout: 10_000,
    }).toBe(true);
    await expect.poll(async () => (await events(page)).some((event) => event.type === 'action:success'), {
      timeout: 10_000,
    }).toBe(true);
    let captured = await events(page);
    const cancelled = captured.find((event) => event.type === 'action:cancelled')!;
    const cancelledStart = captured.find((event) =>
      event.type === 'action:start' && event.actionId === cancelled.actionId)!;
    expect(cancelled.commitId).toBeUndefined();
    expect(cancelledStart.commitId).toBeUndefined();
    expect(cancelled.method).toBe('slow');
    await expect(page.locator('.fixture').filter({ hasText: 'Semaphore (v4 actions)' }).locator('strong'))
      .toHaveText('1');

    // Let the agent's 100 ms batch and bridge relay drain before replacing
    // the page-side oracle for the next independent interaction.
    await page.waitForTimeout(250);
    await clear(page);
    await page.getByRole('button', { name: 'skip unchanged reactive child' }).click();
    await expect.poll(async () => {
      const observed = await events(page);
      return observed.some((terminal) =>
        terminal.type === 'commit:skipped' && observed.some((start) =>
          start.type === 'commit:start' && start.commitId === terminal.commitId));
    }).toBe(true);
    captured = await events(page);
    const skipped = captured.find((terminal) =>
      terminal.type === 'commit:skipped' && captured.some((start) =>
        start.type === 'commit:start' && start.commitId === terminal.commitId))!;
    expect(skipped).toBeDefined();

    await clear(page);
    await page.getByRole('button', { name: 'bundle two actions' }).click();
    await expect.poll(async () => (await events(page)).filter((event) => event.type === 'action:success' && event.method === 'mark').length).toBe(2);
    captured = await events(page);
    const starts = captured.filter((event) => event.type === 'action:start' && event.method === 'mark');
    expect(starts).toHaveLength(2);
    expect(new Set(starts.map((event) => event.commitId)).size).toBe(1);
    expect(starts.every((event) => event.commitId !== undefined)).toBe(true);
  } finally {
    await context.close();
  }
});
