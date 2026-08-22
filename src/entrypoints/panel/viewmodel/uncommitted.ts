/**
 * Uncommitted-value marking (M5.1 §2) — the panel-side diff between what the
 * component's state IS right now and what it was as of the last commit.
 *
 * Zero protocol cost: both sides are already mirrored (`components[].state`
 * against `committedState`), so no frame carries a dirty flag and the agent
 * stays free of a second notion of "changed".
 *
 * The word is `uncommitted`, never `pending`: `pending` is the panel's
 * in-flight status tone (clock glyph, waiting on the server), and the whole
 * point of this marking is that these values have NOT been sent anywhere.
 *
 * The diff is taken over the RENDERED side. A path counts as uncommitted
 * when its current value differs from the committed value at the same path,
 * or when the committed side has nothing there. Keys the committed side has
 * and the current state does not are still counted — they roll up into the
 * visible ancestor — except at the top level, where there is no ancestor row
 * for them to roll up into and counting them would claim more than the pane
 * shows.
 *
 * The count is of VALUES, not of properties. A count of properties disagrees
 * with what the reader can see: three changed fields inside one object are
 * three marks in the tree, and a header saying "1" next to them reads as a
 * bug. Values is also the unit an ancestor's tooltip already speaks
 * ("3 uncommitted values inside"), so the two now always agree.
 */

import type { JsonRecord, JsonValue } from '../../../protocol';
import { isSerializedStub, joinPath } from '../../../shared/serialization';

export interface UncommittedMarks {
  /**
   * Path → uncommitted values at or under it. Leaves count 1; containers
   * carry the sum of their descendants, which is what lets a collapsed
   * object still show that something inside it has changed.
   */
  counts: ReadonlyMap<string, number>;
  /** Uncommitted values reachable from a rendered row — the header's count. */
  values: number;
}

export const NO_UNCOMMITTED: UncommittedMarks = { counts: new Map(), values: 0 };

const isContainer = (value: JsonValue): value is JsonValue[] | Record<string, JsonValue> =>
  typeof value === 'object' && value !== null && !isSerializedStub(value);

function bump(counts: Map<string, number>, path: string, ancestors: readonly string[]): void {
  counts.set(path, (counts.get(path) ?? 0) + 1);
  for (const ancestor of ancestors) counts.set(ancestor, (counts.get(ancestor) ?? 0) + 1);
}

function walk(
  current: JsonValue,
  committed: JsonValue | undefined,
  path: string,
  ancestors: readonly string[],
  counts: Map<string, number>,
): void {
  // Nothing committed at this path at all — the whole subtree is new.
  if (committed === undefined) {
    bump(counts, path, ancestors);
    return;
  }

  const currentStub = isSerializedStub(current) ? current : null;
  const committedStub = isSerializedStub(committed) ? committed : null;
  if (currentStub || committedStub) {
    // Capped values cannot be compared by content; size is the only honest
    // discriminator, and it is the same rule the request diff uses.
    if (!currentStub || !committedStub || currentStub.size !== committedStub.size) {
      bump(counts, path, ancestors);
    }
    return;
  }

  if (isContainer(current) && isContainer(committed)) {
    if (Array.isArray(current) !== Array.isArray(committed)) {
      bump(counts, path, ancestors);
      return;
    }
    const nested = [path, ...ancestors];
    const keys = new Set([...Object.keys(current), ...Object.keys(committed)]);
    for (const key of keys) {
      const childPath = joinPath(path, Array.isArray(current) ? Number(key) : key);
      const hasCurrent = Object.prototype.hasOwnProperty.call(current, key);
      if (!hasCurrent) {
        // Present when committed, gone now: no row of its own, but the
        // ancestor rollup makes the change visible where a row does exist.
        bump(counts, childPath, nested);
        continue;
      }
      walk(
        (current as Record<string, JsonValue>)[key]!,
        Object.prototype.hasOwnProperty.call(committed, key)
          ? (committed as Record<string, JsonValue>)[key]!
          : undefined,
        childPath,
        nested,
        counts,
      );
    }
    return;
  }

  // Strict equality, not Object.is: a JSON round-trip can turn 0.0 into -0
  // (PHP's json_encode emits -0.0), and Object.is would report a phantom
  // change between two values that both render as "0".
  if (current !== committed) bump(counts, path, ancestors);
}

/**
 * Marks for one component. A null baseline — no commit seen yet, or a
 * `sync:full` that replaced the mirror — yields no marks at all rather than
 * a pane full of false positives.
 */
export function deriveUncommitted(
  state: JsonRecord,
  committed: JsonRecord | null,
): UncommittedMarks {
  if (committed === null || committed === state) return NO_UNCOMMITTED;
  const counts = new Map<string, number>();
  let values = 0;
  for (const key of Object.keys(state)) {
    const path = joinPath('', key);
    walk(
      state[key]!,
      Object.prototype.hasOwnProperty.call(committed, key) ? committed[key]! : undefined,
      path,
      [],
      counts,
    );
    // Every ancestor accumulates one per leaf beneath it, so a top-level
    // entry's own count IS the number of uncommitted values under it.
    values += counts.get(path) ?? 0;
  }
  // Keys the committed side has and this one does not: counted into the
  // total so the marks stay truthful, but never into the property count —
  // they have no row, and a count that outran the visible marks would be
  // exactly the kind of claim this feature exists to avoid.
  for (const key of Object.keys(committed)) {
    if (!Object.prototype.hasOwnProperty.call(state, key)) {
      counts.set(joinPath('', key), (counts.get(joinPath('', key)) ?? 0) + 1);
    }
  }
  return { counts, values };
}
