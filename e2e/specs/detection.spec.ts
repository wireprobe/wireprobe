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

    // The toolbar popup's address for the active tab: it carries the version
    // where the icon is lit and is the plain page where it is not.
    const popupOfActiveTab = () =>
      worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.id === undefined) return null;
        const address = new URL(await chrome.action.getPopup({ tabId: tab.id }));
        return address.pathname.slice(1) + address.search;
      });

    await page.goto(`${DEMO_URL}/`, { waitUntil: 'networkidle' });
    await expect.poll(badgeOfActiveTab, { timeout: 15_000 }).toBe(DEMO_LIVEWIRE);
    await expect.poll(popupOfActiveTab, { timeout: 5_000 }).toBe(`popup.html?v=${DEMO_LIVEWIRE}`);

    // Non-Livewire page in the same tab: navigation resets per-tab badge and
    // the agent never detects anything — badge must stay empty.
    await page.goto(`${DEMO_URL}/plain`, { waitUntil: 'networkidle' });
    await expect.poll(badgeOfActiveTab, { timeout: 5_000 }).toBe('');
    await expect.poll(popupOfActiveTab, { timeout: 5_000 }).toBe('popup.html');

    // The popup page itself, in both of its states.
    const origin = `chrome-extension://${new URL(worker.url()).host}`;
    const popup = await context.newPage();
    await popup.goto(`${origin}/popup.html?v=${DEMO_LIVEWIRE}`);
    await expect(popup.locator('[data-wp-popup-status]')).toHaveText(`Livewire v${DEMO_LIVEWIRE} detected on this page`);
    await popup.goto(`${origin}/popup.html`);
    await expect(popup.locator('[data-wp-popup-status]')).toHaveText('No Livewire 3 or 4 detected on this page');
  } finally {
    await context.close();
  }
});
