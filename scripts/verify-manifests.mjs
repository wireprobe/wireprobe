#!/usr/bin/env node
/**
 * Build-output verification (spec §4).
 *
 * Runs as the final step of `pnpm build`. Fails the build when either
 * manifest violates the frozen contract:
 * - both targets MV3 (an MV2 Firefox artifact is a build failure)
 * - empty `permissions` in PRODUCTION output
 * - `action` key present, with the popup declared
 * - Chrome: background.service_worker; Firefox: background.scripts (event
 *   page — Firefox has no background.service_worker)
 * - Firefox: gecko id + strict_min_version 128.0
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const failures = [];

function check(label, condition) {
  if (!condition) failures.push(label);
}

function load(dir) {
  const path = resolve(process.cwd(), '.output', dir, 'manifest.json');
  return JSON.parse(readFileSync(path, 'utf8'));
}

const chrome = load('chrome-mv3');
check('chrome: manifest_version === 3', chrome.manifest_version === 3);
check('chrome: permissions is an empty array', Array.isArray(chrome.permissions) && chrome.permissions.length === 0);
check('chrome: action key present', typeof chrome.action === 'object' && chrome.action !== null);
check('chrome: action.default_popup is popup.html', chrome.action?.default_popup === 'popup.html');
check('chrome: background.service_worker declared', typeof chrome.background?.service_worker === 'string');
check('chrome: minimum_chrome_version 111', chrome.minimum_chrome_version === '111');

const firefox = load('firefox-mv3');
check('firefox: manifest_version === 3 (MV2 artifact = build failure)', firefox.manifest_version === 3);
check('firefox: permissions is an empty array', Array.isArray(firefox.permissions) && firefox.permissions.length === 0);
check('firefox: action key present', typeof firefox.action === 'object' && firefox.action !== null);
check('firefox: action.default_popup is popup.html', firefox.action?.default_popup === 'popup.html');
check(
  'firefox: background.scripts declared (event page, no service worker)',
  Array.isArray(firefox.background?.scripts) && firefox.background.scripts.length > 0,
);
check(
  'firefox: gecko.strict_min_version === "128.0"',
  firefox.browser_specific_settings?.gecko?.strict_min_version === '128.0',
);
check(
  'firefox: stable gecko.id present',
  typeof firefox.browser_specific_settings?.gecko?.id === 'string' &&
    firefox.browser_specific_settings.gecko.id.length > 0,
);

if (failures.length > 0) {
  console.error('manifest verification FAILED:');
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  process.exit(1);
}
console.log('manifest verification passed: chrome-mv3 + firefox-mv3 conform to spec §4');
