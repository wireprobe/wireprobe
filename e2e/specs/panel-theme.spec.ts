/**
 * The panel's theme, in the real `panel.html`: Auto follows DevTools; a choice
 * made under Diagnostics → Extension wins over it, is applied at once, and is
 * still there when the panel opens again.
 */

import { chromium, expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { openPanel } from './peer';

const DIST = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const DEMO_URL = `http://localhost:${process.env['DEMO_PORT'] ?? '8080'}`;

test('a theme chosen in Diagnostics is applied at once and kept; Auto follows DevTools again', async () => {
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });
  try {
    const page = await context.newPage();
    for (const other of context.pages()) if (other !== page) await other.close();
    await page.goto(DEMO_URL);

    // The stand-in for DevTools reports its light theme ("default").
    const panel = await openPanel(context);
    const root = panel.locator('html');
    const row = panel.locator('[data-wp-theme-row]');
    const choice = (name: string) => row.getByRole('button', { name, exact: true });
    await expect(root).toHaveAttribute('data-theme', 'light');

    await panel.locator('[data-wp-tab="diagnostics"]').click();
    await expect(choice('Auto')).toHaveAttribute('aria-pressed', 'true');
    await expect(row).toContainText('follows DevTools');

    await choice('Dark').click();
    await expect(root).toHaveAttribute('data-theme', 'dark');
    await expect(choice('Dark')).toHaveAttribute('aria-pressed', 'true');
    await expect(row).toContainText('chosen here');

    // The choice outlives the panel: DevTools still says light, the panel opens dark.
    await panel.reload();
    await expect(root).toHaveAttribute('data-theme', 'dark');

    await panel.locator('[data-wp-tab="diagnostics"]').click();
    await choice('Auto').click();
    await expect(root).toHaveAttribute('data-theme', 'light');
    await expect(row).toContainText('follows DevTools');
  } finally {
    await context.close();
  }
});
