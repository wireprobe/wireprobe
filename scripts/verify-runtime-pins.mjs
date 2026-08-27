#!/usr/bin/env node
/**
 * Runtime-pin verification (M5.4 §2, ADR-0009 §3).
 *
 * Runs in `pnpm build` beside verify-tokens and verify-manifests. Compares the
 * closed sets in `src/` against `scripts/runtime-pins/corpus.json` — every
 * published stable Livewire 3.x/4.x release — and fails the build with a diff.
 *
 * Offline and deterministic: the corpus is committed, so this never touches
 * the network and never needs `demo/*​/vendor`, which is gitignored and absent
 * from the CI job that runs the build.
 *
 * The three comparison rules live in `runtime-pins/rules.mjs`, so the tests
 * exercise the same code this does. What is here is the wiring: which constant
 * in `src/` maps to which fact in the corpus, and the reason behind every name
 * we carry that the runtime never published under that name.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bySemver, checkClosedSet, checkRegisteredHooks } from './runtime-pins/rules.mjs';

const ROOT = resolve(process.cwd());
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');
const { releases } = JSON.parse(read('scripts/runtime-pins/corpus.json'));

const failures = [];
const notes = [];
const collect = ({ failures: bad, notes: seen }) => {
  failures.push(...bad);
  notes.push(...seen);
};

/**
 * Pull a string-literal list out of a TypeScript source. Anchored on the
 * exported identifier, so a rename fails here rather than silently matching
 * some other array — and an empty parse is its own failure, because "found
 * nothing" must never read as "nothing to check".
 */
function constantFrom(path, identifier) {
  const block = read(path).match(
    // The negative lookahead is load-bearing: without it `ALPINE_MAGIC_NAMES`
    // also matches `ALPINE_MAGIC_NAMES_RENAMED`, so a rename reads as a clean
    // pass — the same identifier-anchoring trap the extractors document.
    new RegExp(String.raw`export const ${identifier}(?![A-Za-z0-9_$])[^=]*=\s*(?:new Set\()?\[([\s\S]*?)\]`),
  );
  if (!block) {
    failures.push(`cannot parse ${identifier} out of ${path} — the constant moved or changed shape`);
    return new Set();
  }
  const names = [...block[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  if (names.length === 0) failures.push(`parsed ${identifier} out of ${path} but found no names`);
  return new Set(names);
}

/** Hook names our adapters register. `Livewire.hook()` validates nothing, so a
 * name that does not exist is a listener that is accepted and never called. */
const registeredHooks = (path) =>
  [...read(path).matchAll(/\bhook\('([a-zA-Z.]+)'/g)].map((match) => match[1]);

/**
 * Names we carry that the runtime never published under that name. Rule 3
 * skips these, and every one states why — an unexplained extra cannot be told
 * apart from a set that quietly went stale.
 */
const DELIBERATE_EXTRAS = {
  V3_RESERVED_CALL_NAMES: {
    __instance: 'proxy-internal: returned before any alias lookup',
    then: 'the proxy excludes it so a $wire is never mistaken for a thenable',
    toggle: 'denied defensively — $toggle exists; the bare name never resolved on 3.x',
    refresh: 'denied defensively — $refresh is the one mapped exception (commands.ts)',
    parent: 'denied defensively — $parent exists; the bare name never resolved on 3.x',
  },
  V4_RESERVED_CALL_NAMES: {
    __instance: 'proxy-internal, never an alias',
    then: 'as above',
    toJSON: 'the v4 proxy answers it; serializing a $wire must not reach the fallback',
  },
};

collect(
  checkClosedSet({
    label: 'ALPINE_MAGIC_NAMES',
    ours: constantFrom('src/shared/alpine/capture.ts', 'ALPINE_MAGIC_NAMES'),
    releases,
    factOf: (release) => release.magics,
  }),
);

collect(
  checkClosedSet({
    label: 'LIFECYCLE_EVENT_NAMES',
    ours: constantFrom('src/protocol/events.ts', 'LIFECYCLE_EVENT_NAMES'),
    releases,
    factOf: (release) => release.lifecycle,
  }),
);

collect(
  checkClosedSet({
    label: 'KNOWN_DISPATCH_FIELDS',
    ours: constantFrom('src/adapters/livewire/dispatch-target.ts', 'KNOWN_DISPATCH_FIELDS'),
    releases,
    factOf: (release) => release.dispatchFields,
    // The set is the UNION of both majors' targeting fields; neither major
    // carries the other's, which is the whole reason they normalize onto one.
    extras: { to: 'v3 only', component: 'v4 only', ref: 'v4 only', el: 'v4 only' },
  }),
);

for (const [major, identifier] of [
  [3, 'V3_RESERVED_CALL_NAMES'],
  [4, 'V4_RESERVED_CALL_NAMES'],
]) {
  collect(
    checkClosedSet({
      label: identifier,
      ours: constantFrom('src/adapters/livewire/commands.ts', identifier),
      releases,
      factOf: (release) => release.wireAliases,
      majors: [major],
      extras: DELIBERATE_EXTRAS[identifier],
    }),
  );
}

/**
 * The response-effect keys we pull out of the generic path (effects.ts's
 * SPECIAL_KEYS) and the download identity fields. These are presence checks,
 * not a closed set: `effects` is an open record, and every key we do not name
 * is serialized generically. A rename of one we DO name is silent — we simply
 * stop reporting redirects, or downloads — which is why it fails a build.
 */
{
  const SPECIAL_KEYS = constantFrom('src/adapters/livewire/effects.ts', 'SPECIAL_KEYS');
  const DOWNLOAD_FIELDS = ['name', 'contentType'];
  for (const major of [3, 4]) {
    const newest = Object.keys(releases)
      .filter((version) => Number(version.split('.')[0]) === major)
      .sort(bySemver)
      .at(-1);
    const facts = releases[newest].specialEffects;
    for (const key of SPECIAL_KEYS) {
      if (facts[key] !== true) {
        failures.push(`effects.${key} is not present in ${newest} — captureEffects would silently stop reporting it`);
      }
    }
    for (const field of DOWNLOAD_FIELDS) {
      if (!facts.downloadFields.includes(field)) {
        failures.push(`effects.download.${field} is not present in ${newest} — the download identity would be empty`);
      }
    }
  }
}

for (const [major, path] of [
  [3, 'src/adapters/livewire/v3/index.ts'],
  [3, 'src/adapters/livewire/v3/request-capture.ts'],
  [4, 'src/adapters/livewire/v4/index.ts'],
]) {
  collect(checkRegisteredHooks({ names: registeredHooks(path), releases, major, source: path }));
}

if (failures.length > 0) {
  console.error('runtime-pin verification FAILED:');
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  console.error('\n  the corpus records what Livewire ships; run `pnpm corpus` if it is stale.');
  process.exit(1);
}

const scoped = [...new Set(notes)].sort();
console.log(
  `runtime-pin verification passed: ${Object.keys(releases).length} releases, ${scoped.length} version-scoped feature(s)`,
);
for (const note of scoped) console.log(`  · ${note}`);
