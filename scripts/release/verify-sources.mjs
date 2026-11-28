#!/usr/bin/env node
/**
 * `pnpm verify:sources`: the sources archive builds the extension that ships.
 *
 * Firefox Add-ons builds from the sources archive and compares. This does the
 * same before anyone else has to: it unpacks the archive into an empty
 * directory, installs from the lockfile, runs `pnpm build`, and compares the
 * result with each release archive in `.output/`, file by file and byte by
 * byte. The Firefox archive must be there (`pnpm zip:firefox` makes it with
 * the sources archive); the Chrome archive is compared when present.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { OUTPUT_DIRS } from '../verify-manifests.mjs';
import { readZip } from './read-zip.mjs';
import { archiveNames } from './zip.mjs';

function files(dir) {
  const out = new Map();
  const walk = (current) => {
    for (const name of readdirSync(current)) {
      const path = join(current, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.set(relative(dir, path).split('\\').join('/'), readFileSync(path));
    }
  };
  walk(dir);
  return out;
}

const root = process.cwd();
const { name, version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const sourcesPath = resolve(root, '.output', archiveNames(name, version, 'firefox').sources);
const firefoxPath = resolve(root, '.output', archiveNames(name, version, 'firefox').extension);
for (const path of [sourcesPath, firefoxPath]) {
  if (!existsSync(path)) {
    console.error(`${relative(root, path)} is missing: run \`pnpm zip:firefox\` first`);
    process.exit(2);
  }
}

const work = mkdtempSync(join(tmpdir(), 'wireprobe-sources-'));
let failures = [];
try {
  for (const entry of readZip(readFileSync(sourcesPath))) {
    const target = resolve(work, entry.name);
    if (!target.startsWith(work)) throw new Error(`${entry.name}: path leaves the archive`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, entry.data);
  }
  for (const args of [
    ['install', '--frozen-lockfile'],
    ['build'],
  ]) {
    const result = spawnSync('pnpm', args, { cwd: work, stdio: 'inherit' });
    if (result.status !== 0) {
      failures.push(`\`pnpm ${args.join(' ')}\` failed in the unpacked sources (exit ${result.status})`);
      break;
    }
  }
  if (failures.length === 0) {
    for (const browser of Object.keys(OUTPUT_DIRS)) {
      const archiveName = archiveNames(name, version, browser).extension;
      const archivePath = resolve(root, '.output', archiveName);
      if (!existsSync(archivePath)) {
        console.log(`${archiveName}: not present, not compared`);
        continue;
      }
      const rebuilt = files(resolve(work, '.output', OUTPUT_DIRS[browser]));
      const shipped = new Map(readZip(readFileSync(archivePath)).map((entry) => [entry.name, entry.data]));
      for (const [path, data] of shipped) {
        const again = rebuilt.get(path);
        if (again === undefined) failures.push(`${archiveName}: ${path} is not produced by a build from the sources`);
        else if (!again.equals(data)) failures.push(`${archiveName}: ${path} differs from a build from the sources`);
      }
      for (const path of rebuilt.keys()) {
        if (!shipped.has(path)) failures.push(`${archiveName}: a build from the sources also produces ${path}`);
      }
      if (failures.length === 0) console.log(`${archiveName}: ${shipped.size} files, identical to a build from the sources`);
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error('sources archive FAILED:');
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  process.exit(1);
}
console.log('sources archive passed: it builds the extension that the release archives hold');
