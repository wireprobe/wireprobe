#!/usr/bin/env node
/**
 * Regenerates `tests/fixtures/runtime-bundles/*.js` — verbatim line excerpts
 * of four real Livewire bundles, kept small enough to commit.
 *
 * The excerpt is only trustworthy while it still extracts to what the FULL
 * bundle extracted to, which is what `tests/runtime-pins.test.ts` asserts
 * against the corpus. Regenerating is therefore a command rather than a
 * described procedure: run `pnpm corpus` first (it caches full bundles under
 * `.runtime-pins-cache/`), then `node scripts/runtime-pins/build-fixtures.mjs`.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(process.cwd());
/** The two majors' first releases and the two the demos pin — the widest span
 * that still fits in a reviewable fixture. */
const VERSIONS = ['3.0.0', '3.8.6', '4.0.0', '4.4.2'];

/** One per extractor. A line matching any of these is kept, verbatim. */
const PATTERNS = [
  /magic\("[a-zA-Z]+"/,
  /"(?:livewire|alpine):[a-z]+"/,
  /\btrigger(?:Async)?\d*\("[a-zA-Z.]+"/,
  /wireProperty\("\$[a-zA-Z]+"/,
  /dispatches\.forEach\(\(\{/,
  /version: *"\d+\.\d+\.\d+"/,
  /effects(?:\.(?:html|redirect|redirectUsingNavigate|download)\b|\["redirect"\])/,
  /download\.(?:content|contentType|name)\b/,
  /\binterceptRequest\b/,
];

for (const version of VERSIONS) {
  const lines = readFileSync(resolve(ROOT, `.runtime-pins-cache/v${version}.js`), 'utf8').split('\n');
  const keep = new Set();
  lines.forEach((line, index) => {
    if (PATTERNS.some((pattern) => pattern.test(line))) keep.add(index);
  });
  // The alias map is a block, not a line — keep it whole.
  const start = lines.findIndex((line) => /var aliases = \{/.test(line));
  if (start >= 0) {
    for (let index = start; index < lines.length; index += 1) {
      keep.add(index);
      if (/^\s*\};\s*$/.test(lines[index])) break;
    }
  }
  const picked = [...keep].sort((a, b) => a - b).map((index) => lines[index]);
  const header =
    `// Excerpt of livewire/livewire v${version} dist/livewire.js — the lines the\n` +
    `// runtime-pin extractors match, verbatim, nothing rewritten.\n` +
    `// Regenerate with: node scripts/runtime-pins/build-fixtures.mjs\n`;
  writeFileSync(resolve(ROOT, `tests/fixtures/runtime-bundles/${version}.js`), `${header}${picked.join('\n')}\n`);
  console.log(`${version.padEnd(8)} ${String(picked.length).padStart(4)} lines`);
}
