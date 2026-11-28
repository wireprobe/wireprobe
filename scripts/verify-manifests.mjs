#!/usr/bin/env node
/**
 * Build-output verification (spec §4).
 *
 * Runs as a step of `pnpm build`, and again on the manifest inside each
 * release archive (`scripts/release/zip.mjs`). Fails when a manifest violates
 * the frozen contract:
 * - both targets MV3 (an MV2 Firefox artifact is a build failure)
 * - empty `permissions` in PRODUCTION output
 * - the version is package.json's
 * - `action` key present, with the popup declared
 * - Chrome: background.service_worker; Firefox: background.scripts (event
 *   page — Firefox has no background.service_worker)
 * - Firefox: gecko id + strict_min_version 128.0, and no data collection
 *   declared (`data_collection_permissions.required` is `["none"]`)
 *
 * `node scripts/verify-manifests.mjs` checks both targets; pass `chrome` or
 * `firefox` to check one.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Browser name → its directory under `.output/`. */
export const OUTPUT_DIRS = { chrome: 'chrome-mv3', firefox: 'firefox-mv3' };

/**
 * Every rule `manifest` breaks, as one line each. `packageVersion` is the
 * version in package.json, which the manifest must carry unchanged.
 */
export function manifestFailures(browser, manifest, packageVersion) {
  const failures = [];
  const check = (label, condition) => {
    if (!condition) failures.push(`${browser}: ${label}`);
  };

  check(
    browser === 'firefox' ? 'manifest_version === 3 (MV2 artifact = build failure)' : 'manifest_version === 3',
    manifest.manifest_version === 3,
  );
  check('permissions is an empty array', Array.isArray(manifest.permissions) && manifest.permissions.length === 0);
  check(
    `version is package.json's (${packageVersion})`,
    manifest.version === packageVersion &&
      (manifest.version_name === undefined || manifest.version_name === packageVersion),
  );
  check('action key present', typeof manifest.action === 'object' && manifest.action !== null);
  check('action.default_popup is popup.html', manifest.action?.default_popup === 'popup.html');

  if (browser === 'chrome') {
    check('background.service_worker declared', typeof manifest.background?.service_worker === 'string');
    check('minimum_chrome_version 111', manifest.minimum_chrome_version === '111');
  } else if (browser === 'firefox') {
    const gecko = manifest.browser_specific_settings?.gecko;
    check(
      'background.scripts declared (event page, no service worker)',
      Array.isArray(manifest.background?.scripts) && manifest.background.scripts.length > 0,
    );
    check('gecko.strict_min_version === "128.0"', gecko?.strict_min_version === '128.0');
    check('stable gecko.id present', typeof gecko?.id === 'string' && gecko.id.length > 0);
    const required = gecko?.data_collection_permissions?.required;
    check(
      'gecko.data_collection_permissions.required is ["none"]',
      Array.isArray(required) && required.length === 1 && required[0] === 'none',
    );
  } else {
    failures.push(`${browser}: not a target of this extension`);
  }
  return failures;
}

/** The version in package.json, read from the working directory. */
export function packageVersion() {
  return JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')).version;
}

/** The rules the built manifest of `browser` under `.output/` breaks. */
export function builtManifestFailures(browser, version = packageVersion()) {
  const path = resolve(process.cwd(), '.output', OUTPUT_DIRS[browser], 'manifest.json');
  return manifestFailures(browser, JSON.parse(readFileSync(path, 'utf8')), version);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const browsers = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(OUTPUT_DIRS);
  const failures = [];
  for (const browser of browsers) {
    if (!(browser in OUTPUT_DIRS)) {
      console.error(`unknown target "${browser}" (expected: ${Object.keys(OUTPUT_DIRS).join(', ')})`);
      process.exit(2);
    }
    failures.push(...builtManifestFailures(browser));
  }
  if (failures.length > 0) {
    console.error('manifest verification FAILED:');
    for (const failure of failures) console.error(`  ✗ ${failure}`);
    process.exit(1);
  }
  console.log(
    `manifest verification passed: ${browsers.map((browser) => OUTPUT_DIRS[browser]).join(' + ')} conform to spec §4`,
  );
}
