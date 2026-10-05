#!/usr/bin/env node
/**
 * Companion contract gate (ADR-0012) — part of `pnpm build`.
 *
 * `src/protocol/companion.ts` is the contract. Two artifacts are derived from
 * it and vendored by the companion's repository: the generated JSON Schema
 * and the hand-written golden fixtures. This fails the build when
 *
 * 1. the committed schema differs from a fresh generation, or
 * 2. any fixture under `tests/fixtures/companion/valid/` fails — or any under
 *    `invalid/` passes — under EITHER the schema (Ajv) or the TypeScript
 *    validator `isCompanionPayload`, or
 * 3. the committed checksum manifest (`tests/fixtures/companion/CHECKSUMS`)
 *    does not match the schema and fixtures it lists, or lists a different
 *    set of files. The companion vendors the manifest with the files and
 *    checks them against it on its side.
 *
 * The two validators agreeing on every fixture is the drift guard: the
 * companion repository runs the schema, the extension runs the TypeScript,
 * and a disagreement would mean one side accepts what the other drops.
 *
 * Node 20 cannot import TypeScript, so the protocol directory is transpiled
 * with the TypeScript compiler already in the tree into a temporary
 * directory first. Only `src/protocol/` is transpiled: it imports nothing
 * outside itself.
 */

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import Ajv from 'ajv';
import ts from 'typescript';
import { MANIFEST_PATH, serializeManifest } from './companion-fixtures/checksums.mjs';
import { generateSchema, SCHEMA_PATH, serializeSchema } from './companion-fixtures/schema.mjs';

const ROOT = resolve(process.cwd());
const FIXTURES = resolve(ROOT, 'tests/fixtures/companion');
const failures = [];

// 1. Schema freshness.
const committed = readFileSync(resolve(ROOT, SCHEMA_PATH), 'utf8');
const fresh = serializeSchema(generateSchema());
if (committed !== fresh) {
  failures.push(
    `${SCHEMA_PATH} is stale — run: node scripts/companion-fixtures/generate-schema.mjs`,
  );
}

// 2. The TypeScript validator, transpiled.
async function loadProtocol() {
  const out = mkdtempSync(join(tmpdir(), 'wireprobe-protocol-'));
  const dir = resolve(ROOT, 'src/protocol');
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.ts'))) {
    const { outputText } = ts.transpileModule(readFileSync(join(dir, file), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    const rewritten = outputText.replace(/(from\s+['"])(\.\/[^'"]+)(['"])/g, '$1$2.mjs$3');
    writeFileSync(join(out, file.replace(/\.ts$/, '.mjs')), rewritten);
  }
  try {
    return await import(pathToFileURL(join(out, 'index.mjs')).href);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

const protocol = await loadProtocol();
const ajv = new Ajv({ allErrors: true, strict: false });
const validateSchema = ajv.compile(JSON.parse(fresh));

let checked = 0;
for (const [category, expected] of [['valid', true], ['invalid', false]]) {
  const dir = join(FIXTURES, category);
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.json')).sort()) {
    const fixture = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    const bySchema = validateSchema(fixture) === true;
    const byTypes = protocol.isCompanionPayload(fixture) === true;
    checked += 1;
    if (bySchema !== expected || byTypes !== expected) {
      const detail = bySchema !== expected && validateSchema.errors
        ? ` (schema: ${ajv.errorsText(validateSchema.errors)})`
        : '';
      failures.push(
        `${category}/${file}: expected ${expected ? 'valid' : 'invalid'}, schema said ${bySchema}, isCompanionPayload said ${byTypes}${detail}`,
      );
    }
  }
}

// 3. The checksum manifest the companion vendors.
let manifest = null;
try {
  manifest = readFileSync(resolve(ROOT, MANIFEST_PATH), 'utf8');
} catch {
  failures.push(`${MANIFEST_PATH} is missing — run: node scripts/companion-fixtures/checksums.mjs`);
}
if (manifest !== null && manifest !== serializeManifest(ROOT)) {
  failures.push(
    `${MANIFEST_PATH} is stale — run: node scripts/companion-fixtures/checksums.mjs`,
  );
}

if (failures.length > 0) {
  console.error('companion contract verification FAILED:');
  for (const failure of failures) console.error(`  · ${failure}`);
  process.exit(1);
}
console.log(
  `companion contract verification passed: schema current, ${checked} fixtures agree, checksums current`,
);
