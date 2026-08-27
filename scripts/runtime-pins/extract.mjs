/**
 * Runtime-pin extraction (M5.4 §1) — reads the closed sets and named surfaces
 * ADR-0009 governs out of a Livewire `dist/livewire.js`.
 *
 * These are the same patterns that verified the 2026-08-27 re-pin by hand,
 * promoted from "three greps someone remembers to run" into code that a build
 * can fail on.
 *
 * ## Two rules every extractor here obeys
 *
 * **Anchor on string literals, never on identifiers.** Livewire's bundler
 * renames `trigger` to `trigger2` from 3.5.0 onward, because Vue's reactivity
 * exports a colliding `trigger`. A pattern written against `trigger(` matches
 * 3.0.0 and returns ZERO on every release after it — which reads identically
 * to "this bundle has no hooks". Identifiers are minifier output; the strings
 * they are called with are the contract.
 *
 * **Fail loudly on an implausible result.** The failure above is the dangerous
 * one precisely because an empty set looks like a clean diff. Every extractor
 * declares the smallest count seen across the published corpus (the 3.0.0
 * floor, measured) and throws below it. An extractor that silently returns
 * nothing is worse than no extractor: it reports "no drift" forever.
 */

export class ExtractionError extends Error {
  constructor(what, detail) {
    super(`cannot extract ${what}: ${detail}`);
    this.name = 'ExtractionError';
  }
}

/** Smallest count observed across every published 3.x/4.x release (3.0.0 is
 * the floor for all of them). A result below one of these means the pattern
 * stopped matching, not that Livewire shrank. */
const FLOORS = {
  magics: 13,
  lifecycle: 10,
  hooks: 16,
  wireAliases: 13,
  wireProperties: 16,
  dispatchFields: 4,
};

const sortedUnique = (values) => [...new Set(values)].sort();

const matchAll = (source, pattern, group = 1) =>
  [...source.matchAll(pattern)].map((match) => match[group]);

function guard(what, values, floor) {
  if (values.length < floor) {
    throw new ExtractionError(what, `found ${values.length}, expected at least ${floor}`);
  }
  return values;
}

/**
 * Alpine's own version, from the single `version: "x.y.z"` property on
 * Alpine's exported object. Exactly one distinct literal of this shape exists
 * per bundle — verified across the corpus — so an ambiguous result is a
 * changed bundle shape, not a judgement call.
 */
export function extractAlpineVersion(source) {
  const found = sortedUnique(matchAll(source, /version: *"(\d+\.\d+\.\d+)"/g));
  if (found.length !== 1) {
    throw new ExtractionError('the Alpine version', `expected exactly 1 candidate, found ${found.length}`);
  }
  return found[0];
}

/**
 * Alpine's magic surface. Registered as `magic("name")` — the `$` is Alpine's
 * own prefix and is added back here, because `ALPINE_MAGIC_NAMES` stores the
 * form that appears as a key on the scope proxy.
 */
export function extractMagics(source) {
  const names = sortedUnique(matchAll(source, /magic\("([a-zA-Z]+)"/g)).map((name) => `$${name}`);
  return guard('Alpine magic names', names, FLOORS.magics);
}

/** The `livewire:*` / `alpine:*` CustomEvents the runtime dispatches. */
export function extractLifecycle(source) {
  const names = sortedUnique(matchAll(source, /"((?:livewire|alpine):[a-z]+)"/g));
  return guard('lifecycle event names', names, FLOORS.lifecycle);
}

/**
 * Every hook name the runtime fires. `trigger`/`triggerAsync` are the only
 * things that fire one, and `Livewire.hook()` accepts any string without
 * validating it — so a name absent here is a listener that is registered,
 * accepted, and never called. That silence is what makes this set worth
 * extracting (`morphed` did not exist before Livewire 3.6.0).
 */
export function extractHooks(source) {
  const names = sortedUnique(matchAll(source, /\btrigger(?:Async)?\d*\("([a-zA-Z.]+)"/g));
  return guard('hook names', names, FLOORS.hooks);
}

/**
 * The `$wire` alias map — the non-dollar names the proxy resolves to a
 * built-in. This is the fastest-drifting set in the corpus (four changes
 * across the two majors) and the most expensive to get wrong: a name we fail
 * to deny is a `cmd:call` that reaches the fallback and fires a real commit.
 */
export function extractWireAliases(source) {
  const block = source.match(/var aliases = \{([\s\S]*?)\};/);
  if (!block) throw new ExtractionError('the $wire alias map', 'no `var aliases = {…}` block');
  const names = sortedUnique(matchAll(block[1], /"([a-zA-Z]+)":/g));
  return guard('$wire aliases', names, FLOORS.wireAliases);
}

/** The dollar-prefixed `$wire` properties, registered as `wireProperty("$x")`. */
export function extractWireProperties(source) {
  const names = sortedUnique(matchAll(source, /wireProperty\("(\$[a-zA-Z]+)"/g));
  return guard('$wire properties', names, FLOORS.wireProperties);
}

/**
 * The `effects.dispatches` entry fields, read off the destructuring parameter
 * of `dispatchEvents`. Defaults (`params = {}`) are stripped and renames
 * (`component: componentName`) resolve to the SOURCE key, which is the field
 * the payload actually carries.
 */
export function extractDispatchFields(source) {
  const block = source.match(/dispatches\.forEach\(\(\{([^)]*?)\}\)\s*=>/);
  if (!block) throw new ExtractionError('the dispatch entry fields', 'no `dispatches.forEach({…})` destructure');
  const fields = block[1]
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    // `params = {}` -> params · `component: componentName` -> component
    .map((part) => part.split(/[:=]/)[0].trim())
    .filter((name) => /^[a-zA-Z]+$/.test(name));
  return guard('dispatch entry fields', sortedUnique(fields), FLOORS.dispatchFields);
}

/**
 * The response-effect keys `captureEffects` handles explicitly, and the fields
 * of the download identity.
 *
 * `effects` is NOT a closed set and must not be checked as one: every key we
 * do not name is serialized generically, so a new one flows through on its own
 * and neither leaks nor goes missing. What is load-bearing is the four keys we
 * pull OUT of that generic path — rename `redirect` and we stop reporting
 * redirects, silently — so these are presence facts, not a membership set.
 */
export function extractSpecialEffects(source) {
  const present = (key) =>
    new RegExp(String.raw`effects(?:\.${key}\b|\["${key}"\])`).test(source);
  return {
    html: present('html'),
    redirect: present('redirect'),
    redirectUsingNavigate: present('redirectUsingNavigate'),
    download: present('download'),
    downloadFields: ['content', 'contentType', 'name'].filter((field) =>
      new RegExp(String.raw`download\.${field}\b`).test(source),
    ),
  };
}

/**
 * The two presence facts `detectVersion` orders itself by. Recorded per
 * release so the ordering rule — v4 KEEPS `Livewire.hook`, so the specific
 * test must come first — is asserted against the whole published history
 * rather than against whichever two versions the demos happen to pin.
 */
export function extractDetect(source) {
  return {
    interceptRequest: /\binterceptRequest\b/.test(source),
    hook: /\btrigger(?:Async)?\d*\("commit"/.test(source),
  };
}

/** Everything above, for one bundle. Throws on the first pattern that fails. */
export function extractAll(source) {
  return {
    alpine: extractAlpineVersion(source),
    magics: extractMagics(source),
    lifecycle: extractLifecycle(source),
    hooks: extractHooks(source),
    wireAliases: extractWireAliases(source),
    wireProperties: extractWireProperties(source),
    dispatchFields: extractDispatchFields(source),
    specialEffects: extractSpecialEffects(source),
    detect: extractDetect(source),
  };
}
