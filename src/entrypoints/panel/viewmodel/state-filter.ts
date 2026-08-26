/**
 * Filtering a serialized state tree by property name (M5.2 follow-up).
 *
 * The Alpine section's filter earned its place, and the Livewire pane needs
 * the same thing more: on a real form the interesting values sit inside one
 * `form` object with fifty keys in it, so a filter that only looked at the
 * top level would find nothing worth finding. This one matches at ANY depth
 * and keeps the ancestors of a match, so a hit is always shown in the place
 * it actually lives.
 *
 * It matches the LAST path segment — the property's own name, which is what a
 * reader types. Matching the whole path would make `form` a hit for all fifty
 * of its descendants, which is a flood rather than a filter.
 *
 * Values are deliberately not searched. A key name is a stable thing a
 * developer knows; a value is whatever the page happens to hold this second,
 * and searching it would make the same query mean different things a keystroke
 * apart.
 */

import type { JsonRecord, JsonValue } from '../../../protocol';
import { joinPath } from '../../../shared/serialization';

/**
 * Bound on nodes visited. The serializer already caps depth at 6 and each
 * property at 10 KB, so a real tree is far smaller — this exists so a
 * pathological payload cannot make filtering cost more than rendering.
 */
const MAX_NODES = 20_000;

/**
 * Depth bound. The node budget alone does not protect the stack — it stops the
 * walk after N nodes, but by then the recursion is already N frames deep. The
 * serializer caps at depth 6 and an inspected value restarts from 6, so 32 is
 * far above anything real and still far below a stack overflow.
 */
const MAX_DEPTH = 32;

export interface StateFilter {
  /** Paths to render: every match, plus the ancestors that reach it. */
  visible: ReadonlySet<string>;
  /** Containers to open regardless of the reader's collapse state — a hidden
   * match is a filter that lied. */
  expand: ReadonlySet<string>;
  /** Paths that matched on their own, as opposed to being kept as a route. */
  matched: ReadonlySet<string>;
  /** Top-level properties the filter removed, for the "N hidden" line. */
  hidden: number;
}

const entriesOf = (value: JsonValue): [string | number, JsonValue][] => {
  if (Array.isArray(value)) return value.map((child, index) => [index, child]);
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value as JsonRecord);
  }
  return [];
};

/**
 * Returns null for an empty query — "no filter" is not the same as "a filter
 * that matches everything", and callers render the unfiltered tree for it
 * rather than consulting a set for every row.
 */
export function filterStateTree(
  record: JsonRecord,
  query: string,
  isStub: (value: JsonValue) => boolean = () => false,
): StateFilter | null {
  const needle = query.trim().toLowerCase();
  if (needle === '') return null;

  const visible = new Set<string>();
  const expand = new Set<string>();
  const matched = new Set<string>();
  let budget = MAX_NODES;

  /** True when this subtree contains anything worth showing. */
  const walk = (value: JsonValue, path: string, name: string, ancestors: string[]): boolean => {
    if (budget-- <= 0 || ancestors.length > MAX_DEPTH) return false;
    const hit = name.toLowerCase().includes(needle);
    // A stub is a leaf even though it is an object: descending into one would
    // match the serializer's own bookkeeping keys (`__lw_stub`, `reason`).
    const children = isStub(value) ? [] : entriesOf(value);
    let descendantHit = false;
    for (const [segment, child] of children) {
      if (walk(child, joinPath(path, segment), String(segment), [...ancestors, path])) {
        descendantHit = true;
      }
    }
    if (!hit && !descendantHit) return false;

    visible.add(path);
    if (hit) matched.add(path);
    // Open every container between the root and a hit, and open the hit
    // itself when the match is the container rather than something inside it.
    for (const ancestor of ancestors) {
      visible.add(ancestor);
      expand.add(ancestor);
    }
    if (descendantHit) expand.add(path);
    return true;
  };

  let hidden = 0;
  for (const [key, value] of Object.entries(record)) {
    if (!walk(value, joinPath('', key), key, [])) hidden += 1;
  }

  return { visible, expand, matched, hidden };
}
