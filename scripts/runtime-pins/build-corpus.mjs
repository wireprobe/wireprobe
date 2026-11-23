#!/usr/bin/env node
/**
 * Corpus builder (M5.4 §1) — the ONE thing in the runtime-pin machinery that
 * touches the network.
 *
 * It downloads every published stable Livewire 3.x/4.x bundle, runs the
 * extractors over each, and writes `corpus.json`: not the bundles, the
 * extracted FACTS. That file is committed, so every check that reads it — the
 * build-time verifier, the tests — runs offline and deterministically. A new
 * Livewire release shows up as a handful of added lines in one reviewed file,
 * which is the artifact this whole scheme exists to produce.
 *
 *   pnpm corpus                     # build/refresh, then print the summary
 *   pnpm corpus --check             # rebuild in memory and FAIL if corpus.json differs
 *   pnpm corpus --cache-only        # fetch bundles ONLY: no extraction, no write
 *   pnpm corpus --cache-only --anchors   # ...and only each major's first and last
 *
 * `--cache-only` exists for CI: warming the cache for the runtime-surface
 * sweep must NOT also assert that the committed corpus is current, or a
 * Livewire release on a Tuesday turns every unrelated pull request red. That
 * assertion belongs to a scheduled refresh, deliberately, and is what
 * `--check` is for.
 *
 * Bundles are cached under `.runtime-pins-cache/` (gitignored) so a re-run
 * fetches only what is new. Sizes for the variants we do not parse come from
 * HEAD requests, which cost nothing.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { anchorVersions } from './anchors.mjs';
import { extractAll } from './extract.mjs';

const ROOT = resolve(process.cwd());
const OUT = resolve(ROOT, 'scripts/runtime-pins/corpus.json');
/** Shipped INSIDE the panel bundle (ADR-0010) — the corpus is a build-time
 * record, this is the small derived slice the panel actually needs. */
const DICTIONARY = resolve(ROOT, 'src/entrypoints/panel/runtime-dictionary.json');
const CACHE = resolve(ROOT, '.runtime-pins-cache');
const PACKAGIST = 'https://repo.packagist.org/p2/livewire/livewire.json';
const RAW = (tag, file) => `https://raw.githubusercontent.com/livewire/livewire/${tag}/dist/${file}`;
const CONCURRENCY = 10;

/** The four files Livewire may serve. The public route is always
 * `/livewire/livewire.js`, so which one an app got is invisible from the URL —
 * a size dictionary has to be the union over all of them (ADR-0010). */
const VARIANTS = { js: 'livewire.js', min: 'livewire.min.js', csp: 'livewire.csp.js', cspMin: 'livewire.csp.min.js' };

const checkOnly = process.argv.includes('--check');
const cacheOnly = process.argv.includes('--cache-only');
const anchorsOnly = process.argv.includes('--anchors');

const semver = (tag) => tag.replace(/^v/, '').split('.').map(Number);
const bySemver = (a, b) => {
  const [x, y] = [semver(a), semver(b)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

async function mapLimit(items, limit, worker) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        out[index] = await worker(items[index], index);
      }
    }),
  );
  return out;
}

async function listStableTags() {
  const response = await fetch(PACKAGIST);
  if (!response.ok) throw new Error(`packagist responded ${response.status}`);
  const body = await response.json();
  return body.packages['livewire/livewire']
    .map((entry) => entry.version)
    .filter((tag) => /^v[34]\.\d+\.\d+$/.test(tag))
    .sort(bySemver);
}

/**
 * The asset-version hash Livewire renders as `livewire.js?id=<hash>`.
 *
 * It is `dist/manifest.json`, a content hash of the built JS — so it groups
 * releases exactly as the byte length does, and is a second key into the same
 * dictionary rather than a second kind of claim (ADR-0010 amendment 1). It is
 * recorded because it survives what the size reading does not: a cached
 * compressed response.
 */
async function assetId(tag) {
  const response = await fetch(RAW(tag, 'manifest.json'));
  if (!response.ok) return undefined;
  const manifest = await response.json().catch(() => null);
  const id = manifest?.['/livewire.js'];
  return typeof id === 'string' && /^[A-Za-z0-9]{4,64}$/.test(id) ? id : undefined;
}

async function bundleSource(tag) {
  const cached = join(CACHE, `${tag}.js`);
  if (existsSync(cached)) return { source: readFileSync(cached, 'utf8'), fetched: false };
  const response = await fetch(RAW(tag, VARIANTS.js));
  if (!response.ok) throw new Error(`${VARIANTS.js} responded ${response.status}`);
  const source = await response.text();
  writeFileSync(cached, source);
  return { source, fetched: true };
}

/**
 * Byte length of each served variant, from HEAD requests.
 *
 * **`accept-encoding: identity` is load-bearing.** Node's fetch negotiates
 * gzip by default, and the origin then answers with the COMPRESSED
 * `content-length` — 74 828 instead of 226 333 for one measured bundle. That
 * is the same distinction a runtime read faces between `encodedBodySize`
 * (compression- and server-dependent) and `decodedBodySize` (not), and getting
 * it wrong here would poison the dictionary with numbers no browser will ever
 * report. The `js` length is cross-checked against the bytes we already hold,
 * so a future change in that negotiation fails the build instead of silently
 * recording the wrong unit.
 *
 * A variant a release does not ship is absent, never zero — zero is the
 * sentinel a runtime read uses for "size not available", and the two must
 * never be confusable.
 */
async function variantSizes(tag, jsSource) {
  const actualJsBytes = Buffer.byteLength(jsSource);
  // Settled in VARIANTS order, not completion order, so the written key order
  // is the same on every run and a rerun with no new release changes nothing.
  const lengths = await Promise.all(
    Object.entries(VARIANTS).map(async ([key, file]) => {
      const response = await fetch(RAW(tag, file), {
        method: 'HEAD',
        headers: { 'accept-encoding': 'identity' },
      });
      if (!response.ok) return [key, undefined];
      const length = Number(response.headers.get('content-length'));
      return [key, Number.isInteger(length) && length > 0 ? length : undefined];
    }),
  );
  const sizes = {};
  for (const [key, length] of lengths) if (length !== undefined) sizes[key] = length;
  if (sizes.js !== actualJsBytes) {
    throw new Error(
      `size unit mismatch: HEAD reported ${sizes.js} for livewire.js, the bytes are ${actualJsBytes}` +
        ' — the origin is compressing the reported length',
    );
  }
  return sizes;
}

// --- build -----------------------------------------------------------------

const startedAt = Date.now();
mkdirSync(CACHE, { recursive: true });

const previous = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { releases: {} };
const allTags = await listStableTags();
const tags = anchorsOnly
  ? anchorVersions(allTags.map((tag) => tag.replace(/^v/, ''))).map((version) => `v${version}`)
  : allTags;

if (cacheOnly) {
  let warmed = 0;
  await mapLimit(tags, CONCURRENCY, async (tag) => {
    const { fetched } = await bundleSource(tag);
    if (fetched) warmed += 1;
  });
  console.log(
    `\ncache warmed: ${tags.length} bundle(s) ready (${warmed} downloaded, ${tags.length - warmed} already cached)`,
  );
  console.log(`  ${tags.join(', ')}\n`);
  process.exit(0);
}

const failures = [];
let fetchedCount = 0;

const built = await mapLimit(tags, CONCURRENCY, async (tag) => {
  try {
    const { source, fetched } = await bundleSource(tag);
    if (fetched) fetchedCount += 1;
    const facts = extractAll(source);
    // A short content digest of the unminified bundle. Releases that share one
    // are byte-identical — a PHP-only release ships the previous JS — so they
    // are the SAME runtime, and no client-side signal can or should separate
    // them (ADR-0010). It is what makes a `3.7.5-3.7.9` range a fact.
    const digest = createHash('sha256').update(source).digest('hex').slice(0, 12);
    const [sizes, id] = await Promise.all([variantSizes(tag, source), assetId(tag)]);
    return [tag.replace(/^v/, ''), { digest, ...facts, sizes, ...(id ? { assetId: id } : {}) }];
  } catch (error) {
    failures.push(`${tag}: ${error.message}`);
    return null;
  }
});

const releases = Object.fromEntries(built.filter(Boolean));
const corpus = {
  // Deliberately NOT a timestamp: a regenerated corpus with identical facts
  // must produce an identical file, or `--check` is noise and every refresh is
  // a diff. What the file records is the runtimes, not when we looked.
  source: 'https://raw.githubusercontent.com/livewire/livewire/<tag>/dist/',
  releases,
};

/**
 * The size dictionary the panel ships (ADR-0010).
 *
 * Byte length identifies the runtime: 218 distinct sizes across 220 distinct
 * bundles, measured. It is derived rather than authored, and it maps a size to
 * ALL the releases carrying it — a byte-identical group is a fact about those
 * releases, not an ambiguity to resolve by picking one of them.
 *
 * `alpine` rides along as the cross-check ADR-0010 decision 3 asks for: the
 * panel already knows the running Alpine version, so a size match whose
 * recorded Alpine disagrees with what the page reports is dropped rather than
 * displayed.
 */
function buildDictionary(entries) {
  const bySize = {};
  const byAssetId = {};
  const alpine = {};
  for (const [version, release] of Object.entries(entries)) {
    alpine[version] = release.alpine;
    for (const size of Object.values(release.sizes)) {
      const key = String(size);
      if (!bySize[key]) bySize[key] = [];
      if (!bySize[key].includes(version)) bySize[key].push(version);
    }
    if (release.assetId) {
      if (!byAssetId[release.assetId]) byAssetId[release.assetId] = [];
      byAssetId[release.assetId].push(version);
    }
  }
  for (const key of Object.keys(bySize)) bySize[key].sort(bySemver);
  for (const key of Object.keys(byAssetId)) byAssetId[key].sort(bySemver);
  const orderedSizes = Object.fromEntries(
    Object.keys(bySize).sort((a, b) => Number(a) - Number(b)).map((key) => [key, bySize[key]]),
  );
  const orderedIds = Object.fromEntries(
    Object.keys(byAssetId).sort().map((key) => [key, byAssetId[key]]),
  );
  return { releases: Object.keys(entries).length, bySize: orderedSizes, byAssetId: orderedIds, alpine };
}

const dictionary = buildDictionary(releases);
const asFile = (value) => `${JSON.stringify(value, null, 2)}\n`;

if (checkOnly) {
  const stale = [
    [OUT, asFile(corpus)],
    [DICTIONARY, asFile(dictionary)],
  ].filter(([path, expected]) => (existsSync(path) ? readFileSync(path, 'utf8') : '') !== expected);
  if (stale.length > 0) {
    console.error('corpus check FAILED: out of date — run `pnpm corpus`');
    for (const [path] of stale) console.error(`  ✗ ${path.replace(`${ROOT}/`, '')}`);
    process.exit(1);
  }
} else if (failures.length === 0) {
  // A release that could not be read is missing from `corpus`. Writing it
  // would drop that release from the committed files, and with the network
  // down it would empty them; the failures are reported below instead.
  writeFileSync(OUT, asFile(corpus));
  writeFileSync(DICTIONARY, asFile(dictionary));
}

// --- summary ---------------------------------------------------------------

const versions = Object.keys(releases).sort(bySemver);
const added = versions.filter((version) => !previous.releases[version]);
const SETS = ['magics', 'lifecycle', 'hooks', 'wireAliases', 'wireProperties', 'dispatchFields'];

/** Where each set changed, walking the corpus in release order per major. */
function history(set) {
  const events = [];
  for (const major of [3, 4]) {
    let seen = null;
    for (const version of versions.filter((v) => semver(v)[0] === major)) {
      const now = releases[version][set];
      if (seen) {
        const gained = now.filter((name) => !seen.includes(name));
        const lost = seen.filter((name) => !now.includes(name));
        if (gained.length || lost.length) {
          events.push(`${version} ${[...gained.map((n) => `+${n}`), ...lost.map((n) => `-${n}`)].join(' ')}`);
        }
      }
      seen = now;
    }
  }
  return events;
}

const runtimes = new Set(versions.map((version) => releases[version].digest));

/** size -> the releases shipping a variant of that byte length. A size is
 * AMBIGUOUS only when the releases sharing it are genuinely different runtimes;
 * byte-identical releases sharing a size is the expected case, not a clash. */
const sizeIndex = new Map();
for (const version of versions) {
  for (const size of Object.values(releases[version].sizes)) {
    sizeIndex.set(size, [...(sizeIndex.get(size) ?? []), version]);
  }
}
const sizeCollisions = [...sizeIndex.entries()]
  .map(([size, group]) => [size, [...new Set(group)]])
  .filter(([, group]) => new Set(group.map((version) => releases[version].digest)).size > 1);

const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
const majorCount = (major) => versions.filter((v) => semver(v)[0] === major).length;

console.log(`\ncorpus ${checkOnly ? 'check' : 'build'} complete in ${seconds}s`);
console.log(`  releases      ${versions.length}  (3.x ${majorCount(3)} · 4.x ${majorCount(4)})`);
console.log(`  downloaded    ${fetchedCount} new, ${versions.length - fetchedCount} from cache`);
console.log(`  distinct runtimes   ${runtimes.size} (releases sharing a digest ship identical JS)`);
console.log(`  distinct sizes      ${sizeIndex.size} across ${[...sizeIndex.values()].reduce((total, group) => total + group.length, 0)} variant files`);
console.log(`  ambiguous sizes     ${sizeCollisions.length} (byte lengths that cannot separate two runtimes)`);
console.log(`  asset ids           ${versions.filter((v) => releases[v].assetId).length}/${versions.length} releases publish one`);

if (added.length > 0) {
  const shown = added.length > 12 ? `${added.slice(0, 12).join(', ')} … and ${added.length - 12} more` : added.join(', ');
  console.log(`\n  new since the committed corpus (${added.length}): ${shown}`);
} else if (Object.keys(previous.releases).length > 0) {
  console.log('\n  no releases added since the committed corpus');
}

console.log('\n  set history (where each closed set changed):');
for (const set of SETS) {
  const events = history(set);
  console.log(`    ${set.padEnd(16)} ${events.length === 0 ? 'stable across every release' : `${events.length} change(s)`}`);
  for (const event of events) console.log(`      ${event}`);
}

if (sizeCollisions.length > 0) {
  console.log('\n  ambiguous sizes (ADR-0010 — a byte length these runtimes share):');
  for (const [size, group] of sizeCollisions) console.log(`    ${size}  ${group.join(', ')}`);
}

if (failures.length > 0) {
  console.error(`\n  EXTRACTION FAILURES (${failures.length}) — a pattern stopped matching:`);
  for (const failure of failures) console.error(`    ✗ ${failure}`);
  if (!checkOnly) console.error('\n  The committed corpus was left as it is.');
  process.exit(1);
}
console.log('');
