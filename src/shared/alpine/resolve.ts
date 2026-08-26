/**
 * Scope-addressed reads (M5.2 §2, ADR-0005 §2/§3).
 *
 * Version-independent, like the overlay and the interaction observer: this
 * needs the registry and Alpine, never Livewire, so it lives in the page
 * agent's shared surface and no version adapter ever sees a scope-addressed
 * command.
 *
 * Resolution RE-ENUMERATES. There is no retained handle and no reverse map:
 * nothing may hold a page element alive on the extension's behalf, and
 * walking one component's `x-data` elements at click time is not a cost worth
 * engineering away. A key that no longer resolves means the scope has left
 * the page, and saying so is the whole point — an index always resolved to
 * *something*, which is how a stale click used to read a neighbour's data.
 */

import type { JsonValue } from '../../protocol';
import { ownedScopeElements } from './capture';
import { peekScopeKey } from './identity';
import { splitPath, serializeValueAtPath } from '../serialization';
import type { AlpineRuntime } from './capture';

export const SCOPE_GONE = 'that Alpine scope is no longer on the page';
export const SCOPE_UNAVAILABLE = 'Alpine is not available on this page';

/** The live element for a scope key inside one component root, or null. */
export function resolveScopeElement(root: Element, key: string): Element | null {
  for (const element of ownedScopeElements(root)) {
    if (peekScopeKey(element) === key) return element;
  }
  return null;
}

export type ScopeReadResult =
  | { ok: true; value: JsonValue }
  | { ok: false; error: string };

/**
 * Read one path out of a live scope.
 *
 * The path is relative to the scope's own data record — the record the panel
 * rendered — and the merged proxy resolves it identically, because ADR-0004
 * strips inherited keys from children, so a path in a child scope always
 * names a key that scope owns.
 *
 * Every segment is read in its own guard. A throwing getter, a missing
 * segment or a scalar in the middle of the path ends the walk as a failure
 * rather than as a plausible-looking wrong value.
 *
 * §6a/§6c's carve-out applies here in its mildest form: this may run
 * page-defined getters along one path, at the moment the user clicked it.
 */
export function readScopePath(
  root: Element,
  key: string,
  path: string,
  alpine: AlpineRuntime | null | undefined,
): ScopeReadResult {
  if (typeof alpine?.$data !== 'function') return { ok: false, error: SCOPE_UNAVAILABLE };
  const element = resolveScopeElement(root, key);
  if (!element) return { ok: false, error: SCOPE_GONE };

  let cursor: unknown;
  try {
    cursor = alpine.$data(element);
  } catch {
    return { ok: false, error: 'reading the scope failed locally' };
  }

  for (const segment of splitPath(path)) {
    if ((typeof cursor !== 'object' || cursor === null) && typeof cursor !== 'function') {
      return { ok: false, error: `no value at ${path}` };
    }
    try {
      cursor = (cursor as Record<string, unknown>)[segment];
    } catch {
      return { ok: false, error: `reading ${segment} failed locally` };
    }
    if (cursor === undefined) return { ok: false, error: `no value at ${path}` };
  }

  return { ok: true, value: serializeValueAtPath(path, cursor) };
}
