#!/usr/bin/env node
/**
 * The companion contract's checksum manifest (ADR-0012).
 *
 * The companion's repository vendors the generated schema and the golden
 * fixtures. This manifest names every vendored file with its SHA-256, in
 * `sha256sum` format with paths relative to the repository root, so either
 * side can check it with `sha256sum -c`. The companion vendors the manifest
 * unchanged and fails its own tests when a vendored file does not match it;
 * `pnpm build` fails here when the committed manifest does not match the
 * files. The `captured/` recordings are not part of the contract and are not
 * listed.
 *
 * Run it after changing the schema or a fixture:
 *
 *   node scripts/companion-fixtures/checksums.mjs
 */

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHEMA_PATH } from './schema.mjs';

export const MANIFEST_PATH = 'tests/fixtures/companion/CHECKSUMS';
const FIXTURE_DIRS = ['tests/fixtures/companion/valid', 'tests/fixtures/companion/invalid'];

/** Every file the companion vendors, as repository-relative paths, sorted. */
export function contractFiles(root) {
  const files = [SCHEMA_PATH];
  for (const dir of FIXTURE_DIRS) {
    for (const name of readdirSync(resolve(root, dir)).filter((n) => n.endsWith('.json'))) {
      files.push(join(dir, name));
    }
  }
  return files.sort();
}

export function serializeManifest(root) {
  return contractFiles(root)
    .map((file) => {
      const digest = createHash('sha256').update(readFileSync(resolve(root, file))).digest('hex');
      return `${digest}  ${file}\n`;
    })
    .join('');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.cwd());
  writeFileSync(resolve(root, MANIFEST_PATH), serializeManifest(root));
  console.log(`wrote ${MANIFEST_PATH}`);
}
