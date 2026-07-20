/**
 * Detection e2e: detection reaches the background, asserted via the
 * BADGE ORACLE — `chrome.action.getBadgeText()` is readable where icon state
 * is not. Extensions require a persistent context; the tab is resolved with
 * `chrome.tabs.query({ active: true, currentWindow: true })` (tab IDs need no
 * `tabs` permission, but URLs are not exposed — never match by URL).
 */

import { chromium, expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DIST = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const DEMO_PORT = process.env['DEMO_PORT'] ?? '8080';
const DEMO_URL = `http://localhost:${DEMO_PORT}`;
const DEMO_LIVEWIRE = process.env['DEMO_LIVEWIRE'] ?? '3';

test(`toolbar badge flips to "${DEMO_LIVEWIRE}" on the demo app and stays empty on a non-Livewire page`, async () => {
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });

  try {
    let [worker] = context.serviceWorkers();
    worker ??= await context.waitForEvent('serviceworker');

    const page = await context.newPage();
    // Close the default about:blank tab so the demo tab is the active one.
    for (const other of context.pages()) {
      if (other !== page) await other.close();
    }

    const badgeOfActiveTab = () =>
      worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.id === undefined) return null;
        return chrome.action.getBadgeText({ tabId: tab.id });
      });

    await page.goto(`${DEMO_URL}/`, { waitUntil: 'networkidle' });
    await expect.poll(badgeOfActiveTab, { timeout: 15_000 }).toBe(DEMO_LIVEWIRE);

    // Non-Livewire page in the same tab: navigation resets per-tab badge and
    // the agent never detects anything — badge must stay empty.
    await page.goto(`${DEMO_URL}/plain`, { waitUntil: 'networkidle' });
    await expect.poll(badgeOfActiveTab, { timeout: 5_000 }).toBe('');
  } finally {
    await context.close();
  }
});
