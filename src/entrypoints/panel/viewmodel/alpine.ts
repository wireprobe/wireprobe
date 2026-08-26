/**
 * Alpine scope presentation (M5.2 §4).
 *
 * The forest the agent sends is a TREE — on a page composed from Blade
 * partials it is the page's own decomposition, one `x-data` per partial, and
 * Livewire cannot see it because `@include` is not a component boundary. So
 * the panel renders it as a tree rather than as a list of cards, and this
 * module is where "which rows, at what depth, showing what" is decided —
 * away from the template, where it can be tested.
 */

import { ALPINE_WIRE_MARKER, type AlpineScopeForest, type AlpineScopeSnapshot, type JsonRecord, type JsonValue } from '../../../protocol';
import { isScopeIdentifier } from '../../../shared/alpine/name';

/** Expansion keys for rows inside a scope. A Livewire property named `rows`
 * and an Alpine key named `rows` are different rows on screen, so they must
 * open and close separately. */
export const ALPINE_PATH_PREFIX = '__alpine.';

export const alpineExpansionPath = (scopeKey: string, path: string): string =>
  `${ALPINE_PATH_PREFIX}${scopeKey}.${path}`;

/** The scope key an expansion path belongs to, or null for a Livewire path. */
export function scopeKeyOfExpansionPath(path: string): string | null {
  if (!path.startsWith(ALPINE_PATH_PREFIX)) return null;
  const rest = path.slice(ALPINE_PATH_PREFIX.length);
  const dot = rest.indexOf('.');
  return dot === -1 ? (rest.length > 0 ? rest : null) : rest.slice(0, dot);
}

/** Entries a scope owns. `$wire` is a binding marker, not a key the developer
 * wrote, so it never counts toward "does this scope hold anything". */
export function ownEntries(data: JsonRecord | undefined): [string, JsonValue][] {
  if (data === undefined) return [];
  return Object.entries(data).filter(([key]) => key !== ALPINE_WIRE_MARKER && key !== '$wire');
}

/**
 * The component a forest's scopes are bound to through `$wire`, or null.
 *
 * §3.2 wants the scope↔component binding always visible, and M4 rendered the
 * marker as a row inside every scope that carried one. It is the same fact
 * for every scope in a component — the agent mints it per scope and ADR-0004
 * then dedupes it into the roots — so it is stated ONCE for the section
 * instead of repeated down the tree, where it displaced keys the author
 * actually wrote.
 */
export function wireBindingOf(forest: AlpineScopeForest | undefined): string | null {
  for (const scope of forest?.scopes ?? []) {
    const marker = scope.data?.['$wire'];
    if (
      typeof marker === 'object' && marker !== null && !Array.isArray(marker) &&
      (marker as Record<string, unknown>)[ALPINE_WIRE_MARKER] === 'wire' &&
      typeof (marker as Record<string, unknown>)['componentId'] === 'string'
    ) {
      return (marker as Record<string, string>)['componentId']!;
    }
  }
  return null;
}

/** Depth in the forest, from the parent chain. Cycle-safe: `parentScope` is
 * validated to point backwards, but the panel never trusts that alone. */
export function scopeDepth(scopes: readonly AlpineScopeSnapshot[], index: number): number {
  let depth = 0;
  let parent = scopes[index]?.parentScope ?? null;
  const seen = new Set<number>();
  while (parent !== null && !seen.has(parent) && scopes[parent]) {
    seen.add(parent);
    depth += 1;
    parent = scopes[parent]!.parentScope;
  }
  return depth;
}

/**
 * What to call a scope on screen.
 *
 * A bare identifier is the `Alpine.data()` registration idiom and is shown
 * verbatim — it is the name the author thinks in. A longer expression is an
 * inline object literal, which is not a name: it collapses to `{…}` and keeps
 * its full text in the tooltip. With no expression at all there is nothing to
 * name, and the element selector speaks instead.
 */
export function scopeDisplayName(scope: AlpineScopeSnapshot): string | null {
  if (scope.name === undefined) return null;
  return isScopeIdentifier(scope.name) ? scope.name : '{…}';
}

const matches = (haystack: string | undefined, needle: string): boolean =>
  haystack !== undefined && haystack.toLowerCase().includes(needle);

/** A scope matches a filter through its name, its selector, or a key it owns
 * — the three things a reader would type looking for it. */
export function scopeMatches(scope: AlpineScopeSnapshot, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === '') return true;
  if (matches(scope.name, needle) || matches(scope.label, needle)) return true;
  return ownEntries(scope.data).some(([key]) => key.toLowerCase().includes(needle));
}

export interface ScopeRow {
  scope: AlpineScopeSnapshot;
  depth: number;
  /**
   * A scope that owns no keys of its own — a bare `x-data` hosting an
   * `x-init`, two of which sit in the reported nine-scope forest. It carries
   * the tree and nothing else, so it gets a thin row rather than a card with
   * an empty body.
   */
  structural: boolean;
  /** Own keys the scope holds — reported even while collapsed, because the
   * header's count is a fact about the scope, not about the caret. */
  keyCount: number;
  entries: [string, JsonValue][];
  hasChildren: boolean;
  /** Display name of `parentScope`, for the "inherited from" link. */
  parentName: string | null;
  /** Dimmed to structure because a filter kept it only to reach a match. */
  filteredOut: boolean;
}

export interface ScopeRowOptions {
  query?: string;
  isCollapsed?: (key: string) => boolean;
}

const displayFor = (scope: AlpineScopeSnapshot): string =>
  scopeDisplayName(scope) ?? scope.label;

/**
 * The rows to render, in forest order.
 *
 * Collapsing a scope hides its descendants — it is a tree, and a subtree that
 * outlives its parent's caret is not one. Filtering keeps the ancestors of a
 * match so the match stays locatable, but marks them `filteredOut` so nobody
 * reads them as hits.
 */
export function scopeRows(
  forest: AlpineScopeForest | undefined,
  options: ScopeRowOptions = {},
): ScopeRow[] {
  const scopes = forest?.scopes ?? [];
  if (scopes.length === 0) return [];
  const query = (options.query ?? '').trim();
  const isCollapsed = options.isCollapsed ?? (() => false);

  const childCount = new Array<number>(scopes.length).fill(0);
  for (const scope of scopes) {
    if (scope.parentScope !== null && scopes[scope.parentScope]) {
      childCount[scope.parentScope] = (childCount[scope.parentScope] ?? 0) + 1;
    }
  }

  // Which scopes survive the filter, plus every ancestor needed to reach them.
  const hit = scopes.map((scope) => scopeMatches(scope, query));
  const visible = [...hit];
  if (query !== '') {
    for (let index = scopes.length - 1; index >= 0; index -= 1) {
      if (!visible[index]) continue;
      const parent = scopes[index]!.parentScope;
      if (parent !== null && scopes[parent]) visible[parent] = true;
    }
  }

  const collapsedAncestor = new Array<boolean>(scopes.length).fill(false);
  const rows: ScopeRow[] = [];
  for (const scope of scopes) {
    const parent = scope.parentScope === null ? undefined : scopes[scope.parentScope];
    if (parent !== undefined) {
      collapsedAncestor[scope.index] =
        collapsedAncestor[parent.index]! || isCollapsed(parent.key);
    }
    if (!visible[scope.index]) continue;
    // A filter overrides collapse: a hidden match is a filter that lied.
    if (query === '' && collapsedAncestor[scope.index]) continue;

    const entries = ownEntries(scope.data);
    const open = query !== '' || !isCollapsed(scope.key);
    rows.push({
      scope,
      depth: scopeDepth(scopes, scope.index),
      structural: scope.data !== undefined && entries.length === 0,
      keyCount: entries.length,
      entries: open ? entries : [],
      hasChildren: childCount[scope.index]! > 0,
      parentName: parent === undefined ? null : displayFor(parent),
      filteredOut: query !== '' && !hit[scope.index],
    });
  }
  return rows;
}

/**
 * The keys a scope inherits, resolved panel-side from the ancestors already
 * in the forest (M5.2 §4). Costs the protocol nothing: `Alpine.$data` merges
 * ancestors into every child, ADR-0004 strips the duplicates back out, and
 * this puts them back on demand from where they were kept.
 *
 * A key the scope shadows is NOT inherited — it holds a different value, the
 * agent left it as own, and the child's own row is the true one.
 */
export function inheritedEntries(
  scopes: readonly AlpineScopeSnapshot[],
  index: number,
): { from: string; entries: [string, JsonValue][] }[] {
  const groups: { from: string; entries: [string, JsonValue][] }[] = [];
  const seenKeys = new Set(ownEntries(scopes[index]?.data).map(([key]) => key));
  const seenScopes = new Set<number>([index]);
  let parent = scopes[index]?.parentScope ?? null;
  while (parent !== null && !seenScopes.has(parent) && scopes[parent]) {
    seenScopes.add(parent);
    const source = scopes[parent]!;
    const entries = ownEntries(source.data).filter(([key]) => !seenKeys.has(key));
    for (const [key] of entries) seenKeys.add(key);
    if (entries.length > 0) groups.push({ from: displayFor(source), entries });
    parent = source.parentScope;
  }
  return groups;
}

/**
 * True when an ancestor's own values were shed to the byte budget, so the keys
 * this scope inherits cannot be resolved from the forest.
 *
 * It is the ONLY reason worth explaining. A scope can also resolve nothing
 * because every ancestor genuinely holds nothing a reader wrote — and
 * "nothing to inherit" needs no sentence, it needs silence.
 */
export function inheritedWasShed(
  scopes: readonly AlpineScopeSnapshot[],
  index: number,
): boolean {
  const seen = new Set<number>([index]);
  let parent = scopes[index]?.parentScope ?? null;
  while (parent !== null && !seen.has(parent) && scopes[parent]) {
    seen.add(parent);
    if (scopes[parent]!.data === undefined) return true;
    parent = scopes[parent]!.parentScope;
  }
  return false;
}

/**
 * Scopes that should start collapsed, once a component has enough of them that
 * opening all is a wall rather than a view.
 *
 * Only scopes that OWN something are collapsed, and only past the first such
 * scope. Two rules, both learned from the reported nine-scope forest:
 *
 * - a structural wrapper collapses its whole subtree, which is the opposite of
 *   a useful default;
 * - and if the wrapper counted as "the first", the first scope with anything
 *   in it started shut, so the section opened showing nothing at all.
 */
export const DEFAULT_COLLAPSE_THRESHOLD = 3;

export function defaultCollapsedKeys(forest: AlpineScopeForest | undefined): string[] {
  const scopes = forest?.scopes ?? [];
  if (scopes.length < DEFAULT_COLLAPSE_THRESHOLD) return [];
  const owning = scopes.filter(
    (scope) => scope.data === undefined || ownEntries(scope.data).length > 0,
  );
  return owning.slice(1).map((scope) => scope.key);
}
