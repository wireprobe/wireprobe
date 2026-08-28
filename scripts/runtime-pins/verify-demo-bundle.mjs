#!/usr/bin/env node
/**
 * Corpus oracle (M5.4 §1) — does the committed corpus actually describe the
 * runtime CI runs against?
 *
 * `verify-runtime-pins.mjs` compares `src/` to `corpus.json` and never opens a
 * bundle; the corpus was built from bundles downloaded from GitHub. Both can
 * be internally consistent while describing something other than the code the
 * demo serves. This closes that loop: extract from the bundle composer
 * actually installed, and require it to equal the corpus entry for the version
 * composer.json pins.
 *
 * It runs where `demo/*​/vendor` exists — the e2e job — and is skipped, loudly,
 * where it does not. `demo/*​/vendor` is gitignored, so "absent" is the normal
 * state on a fresh checkout and must never read as "verified".
 *
 *   node scripts/runtime-pins/verify-demo-bundle.mjs [v3|v4]
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { extractAll } from './extract.mjs';

const ROOT = resolve(process.cwd());
const { releases } = JSON.parse(readFileSync(resolve(ROOT, 'scripts/runtime-pins/corpus.json'), 'utf8'));

const requested = process.argv[2];
const lanes = requested ? [requested] : ['v3', 'v4'];
const failures = [];
let checked = 0;

for (const lane of lanes) {
  const demo = `demo/livewire-${lane}`;
  const manifest = resolve(ROOT, demo, 'composer.json');
  const bundle = resolve(ROOT, demo, 'vendor/livewire/livewire/dist/livewire.js');

  if (!existsSync(manifest)) {
    failures.push(`${demo}: no composer.json — is the lane name right?`);
    continue;
  }
  if (!existsSync(bundle)) {
    console.log(`  · ${lane}: vendor not installed, skipped (run \`scripts/composer install\` in ${demo})`);
    continue;
  }

  // The pin is exact on both lanes; a range would make "which corpus entry"
  // a guess, and this check exists to remove guesses.
  const pinned = JSON.parse(readFileSync(manifest, 'utf8')).require?.['livewire/livewire'];
  if (!/^\d+\.\d+\.\d+$/.test(pinned ?? '')) {
    failures.push(`${demo}: livewire/livewire is pinned as '${pinned}' — an exact version is required`);
    continue;
  }
  const recorded = releases[pinned];
  if (!recorded) {
    failures.push(`${demo}: the corpus has no entry for ${pinned} — run \`pnpm corpus\``);
    continue;
  }

  const actual = extractAll(readFileSync(bundle, 'utf8'));
  const before = failures.length;

  // The asset id lives beside the bundle, not inside it (ADR-0010 amendment 1),
  // so it is checked here rather than by the extractors.
  const manifestPath = resolve(ROOT, demo, 'vendor/livewire/livewire/dist/manifest.json');
  if (existsSync(manifestPath)) {
    const installedId = JSON.parse(readFileSync(manifestPath, 'utf8'))['/livewire.js'];
    if (installedId !== recorded.assetId) {
      failures.push(
        `${demo} (${pinned}): asset id differs from the corpus\n      installed: ${installedId}\n      corpus:    ${recorded.assetId}`,
      );
    }
  }
  for (const key of ['alpine', 'magics', 'lifecycle', 'hooks', 'wireAliases', 'wireProperties', 'dispatchFields', 'specialEffects', 'detect']) {
    const a = JSON.stringify(actual[key]);
    const b = JSON.stringify(recorded[key]);
    if (a !== b) {
      failures.push(`${demo} (${pinned}): ${key} differs from the corpus\n      installed: ${a}\n      corpus:    ${b}`);
    }
  }
  if (failures.length > before) continue;
  checked += 1;
  console.log(`  · ${lane}: livewire ${pinned} — installed bundle matches the corpus`);
}

if (failures.length > 0) {
  console.error('demo-bundle oracle FAILED:');
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  console.error('\n  the corpus claims to describe what CI runs against; one of them is wrong.');
  process.exit(1);
}
console.log(`demo-bundle oracle passed: ${checked} lane(s) verified against the corpus`);
