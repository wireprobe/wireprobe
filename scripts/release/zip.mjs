#!/usr/bin/env node
/**
 * Release archives: `pnpm zip` (Chrome) and `pnpm zip:firefox` (Firefox, with
 * the sources archive Firefox Add-ons reviews the build from).
 *
 * WXT builds and zips. This wraps it so that an archive cannot be produced
 * without the checks `pnpm build` makes, and so that each archive is opened
 * again and held to them:
 * - the source checks that precede `wxt build` in `pnpm build` (PREFLIGHT);
 * - the built manifest and the bundle scan, for the target;
 * - the extension archive holds exactly the built files, byte for byte, and
 *   the manifest inside it passes the manifest rules (version, permissions);
 * - the sources archive holds tracked files only, the files a build starts
 *   from, and package.json at the same version.
 *
 * Any failure exits non-zero and removes the archives it was about to leave.
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanDir } from '../verify-bundle.mjs';
import { builtManifestFailures, manifestFailures, OUTPUT_DIRS } from '../verify-manifests.mjs';
import { readZip } from './read-zip.mjs';

/** The checks that run before `wxt build` in the `build` script of package.json. */
export const PREFLIGHT = [
  'scripts/verify-tokens.mjs',
  'scripts/verify-runtime-pins.mjs',
  'scripts/verify-companion-contract.mjs',
];

/** What a build from the sources archive starts from. */
export const SOURCES_REQUIRED = [
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'wxt.config.ts',
  'LICENSE',
  'README.md',
];

/** Archive names, as WXT's default templates produce them. */
export function archiveNames(name, version, browser) {
  return {
    extension: `${name}-${version}-${browser}.zip`,
    sources: browser === 'firefox' ? `${name}-${version}-sources.zip` : null,
  };
}

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/**
 * What is wrong with an extension archive. `entries` is the archive, `built`
 * maps each built file's path to its bytes.
 */
export function extensionArchiveFailures(browser, entries, built, version) {
  const failures = [];
  const inArchive = new Map(entries.map((entry) => [entry.name, entry.data]));
  if (inArchive.size !== entries.length) failures.push('the archive names a file twice');
  for (const [path, data] of built) {
    const archived = inArchive.get(path);
    if (archived === undefined) failures.push(`${path}: built, missing from the archive`);
    else if (!archived.equals(data)) failures.push(`${path}: differs from the built file`);
  }
  for (const path of inArchive.keys()) {
    if (!built.has(path)) failures.push(`${path}: in the archive, not among the built files`);
  }
  const manifest = inArchive.get('manifest.json');
  if (manifest === undefined) failures.push('manifest.json: missing at the archive root');
  else failures.push(...manifestFailures(browser, JSON.parse(manifest.toString('utf8')), version));
  return failures;
}

/**
 * What is wrong with the sources archive. `tracked` is the set of paths git
 * tracks: an untracked file is a local file, and no local file is published.
 */
export function sourcesArchiveFailures(entries, tracked, version) {
  const failures = [];
  const names = new Set(entries.map((entry) => entry.name));
  for (const name of names) {
    if (!tracked.has(name)) failures.push(`${name}: not tracked by git`);
  }
  for (const required of SOURCES_REQUIRED) {
    if (!names.has(required)) failures.push(`${required}: missing`);
  }
  if (![...names].some((name) => name.startsWith('src/'))) failures.push('src/: missing');
  const packageJson = entries.find((entry) => entry.name === 'package.json');
  if (packageJson && JSON.parse(packageJson.data.toString('utf8')).version !== version) {
    failures.push(`package.json: version is not ${version}`);
  }
  return failures;
}

function builtFiles(dir) {
  const files = new Map();
  const walk = (current) => {
    for (const name of readdirSync(current)) {
      const path = join(current, name);
      if (statSync(path).isDirectory()) walk(path);
      else files.set(relative(dir, path).split('\\').join('/'), readFileSync(path));
    }
  };
  walk(dir);
  return files;
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.status !== 0) {
    console.error(`release archive FAILED: ${[command, ...args].join(' ')} exited with ${result.status}`);
    process.exit(1);
  }
}

function git(args) {
  const result = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return result.status === 0 ? result.stdout : null;
}

function main() {
  const browser = process.argv[2];
  if (!(browser in OUTPUT_DIRS)) {
    console.error(`usage: node scripts/release/zip.mjs <${Object.keys(OUTPUT_DIRS).join('|')}>`);
    process.exit(2);
  }
  const root = process.cwd();
  const { name, version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  const names = archiveNames(name, version, browser);
  const paths = Object.values(names)
    .filter((file) => file !== null)
    .map((file) => resolve(root, '.output', file));

  // A stale archive of the same name must not be the one that gets checked.
  for (const path of paths) rmSync(path, { force: true });

  for (const script of PREFLIGHT) run(process.execPath, [script]);
  run(process.execPath, [resolve(root, 'node_modules/wxt/bin/wxt.mjs'), 'zip', '-b', browser]);

  const failures = [];
  const outputDir = resolve(root, '.output', OUTPUT_DIRS[browser]);
  failures.push(...builtManifestFailures(browser, version));
  failures.push(...scanDir(outputDir).map((violation) => `${OUTPUT_DIRS[browser]}/${violation}`));

  const extensionPath = resolve(root, '.output', names.extension);
  if (!existsSync(extensionPath)) failures.push(`${names.extension}: not produced`);
  else {
    const entries = readZip(readFileSync(extensionPath));
    failures.push(
      ...extensionArchiveFailures(browser, entries, builtFiles(outputDir), version).map(
        (failure) => `${names.extension}: ${failure}`,
      ),
    );
  }

  if (names.sources !== null) {
    const sourcesPath = resolve(root, '.output', names.sources);
    const listing = git(['ls-files', '-z']);
    if (!existsSync(sourcesPath)) failures.push(`${names.sources}: not produced`);
    else if (listing === null) failures.push(`${names.sources}: git could not list the tracked files, so it is unchecked`);
    else {
      const tracked = new Set(listing.split('\0').filter(Boolean));
      failures.push(
        ...sourcesArchiveFailures(readZip(readFileSync(sourcesPath)), tracked, version).map(
          (failure) => `${names.sources}: ${failure}`,
        ),
      );
    }
  }

  if (failures.length > 0) {
    for (const path of paths) rmSync(path, { force: true });
    console.error('release archive FAILED (the archives were removed):');
    for (const failure of failures) console.error(`  ✗ ${failure}`);
    process.exit(1);
  }

  console.log(`release archives passed (${browser}, version ${version}):`);
  for (const path of paths) {
    const data = readFileSync(path);
    console.log(`  ${sha256(data)}  ${relative(root, path)}  (${data.length} bytes)`);
  }
  const commit = git(['rev-parse', 'HEAD'])?.trim();
  const dirty = git(['status', '--porcelain']);
  if (commit) console.log(`  built from commit ${commit}`);
  if (dirty === null || dirty.trim() !== '') {
    console.log('  NOTE: the working tree has uncommitted changes; a release is built from a clean checkout of its tag');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
