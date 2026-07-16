/**
 * Canonical-path resolution against a serialized state record — used to
 * prune panel-local expanded/selection state after a `sync:full`
 * replacement (M2 §5): references that still resolve survive, the rest go.
 */

import type { JsonRecord, JsonValue } from '../../../protocol';
import { splitPath } from '../../../shared/serialization';

export function statePathExists(state: JsonRecord, path: string): boolean {
  const segments = splitPath(path);
  if (segments.length === 0) return false;
  let current: JsonValue = state;
  for (const segment of segments) {
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return false;
      current = current[index]!;
    } else if (typeof current === 'object' && current !== null) {
      if (!Object.prototype.hasOwnProperty.call(current, segment)) return false;
      current = (current as JsonRecord)[segment]!;
    } else {
      return false;
    }
  }
  return true;
}
