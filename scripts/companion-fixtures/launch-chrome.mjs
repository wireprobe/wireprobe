#!/usr/bin/env node
/**
 * Headed Chrome with the built extension, real DevTools open, and golden
 * companion fixtures injected into a demo — caller 2 of the one injector.
 * The same persistent-context setup the e2e suite uses, the same routes;
 * for building the panel's companion surfaces by hand, with no companion
 * installed.
 *
 *   node scripts/companion-fixtures/launch-chrome.mjs [v3|v4]
 *
 * Open the Wireprobe panel in the DevTools window that comes up. Every page
 * load carries a boot payload and every Livewire update an update payload,
 * each with a fresh id. Close the browser to stop.
 *
 * Ports resolve shell env → .env → default, like `scripts/run-extension`.
 */

import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { installCompanionRoutes } from './routes.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const major = process.argv[2] ?? 'v3';
if (!['v3', 'v4'].includes(major)) {
  console.error('usage: launch-chrome.mjs [v3|v4]');
  process.exit(64);
}

function resolvePort(name, fallback) {
  if (process.env[name]) return process.env[name];
  try {
    const line = readFileSync(resolve(ROOT, '.env'), 'utf8')
      .split('\n')
      .find((entry) => entry.startsWith(`${name}=`));
    if (line) return line.slice(name.length + 1).trim();
  } catch {
    // no .env — the default stands
  }
  return fallback;
}

const port = major === 'v4' ? resolvePort('DEMO_V4_PORT', '8081') : resolvePort('DEMO_PORT', '8080');
const dist = resolve(ROOT, '.output/chrome-mv3');
if (!existsSync(dist)) {
  console.error("missing .output/chrome-mv3 — run 'pnpm build' first");
  process.exit(1);
}

// Playwright lives in the e2e workspace; resolve it from there.
const { chromium } = createRequire(resolve(ROOT, 'e2e/package.json'))('@playwright/test');
const load = (name) =>
  JSON.parse(readFileSync(resolve(ROOT, 'tests/fixtures/companion/valid', name), 'utf8'));

const context = await chromium.launchPersistentContext('', {
  headless: false,
  viewport: null,
  args: [
    `--disable-extensions-except=${dist}`,
    `--load-extension=${dist}`,
    '--auto-open-devtools-for-tabs',
  ],
});
await installCompanionRoutes(
  context,
  {
    boot: load(`${major}-boot.json`),
    update: load(`${major}-update.json`),
    byCall: { provision: load(`${major}-update-provision.json`), notify: load(`${major}-update-notify.json`) },
  },
  { freshIds: true },
);
const page = context.pages()[0] ?? (await context.newPage());
await page.goto(`http://localhost:${port}/harbor`);
console.log(`fixture launcher: ${major} demo on :${port}, payloads injected — close the browser to stop`);
context.on('close', () => process.exit(0));
