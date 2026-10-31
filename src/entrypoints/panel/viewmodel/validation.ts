/**
 * Validation errors in the Component detail (M6.3 §2, decision H).
 *
 * The companion is the only source: the extension never captures them. A
 * key is dotted (`form.email`, `items.2.qty`) and need not name a public
 * property, so it attaches to the DEEPEST existing property path it starts
 * with; a key that matches none (a computed name, a custom key) is listed on
 * its own, under its key. Exact path prefixes only — no fuzzy matching.
 * Wildcard rules arrive from the validator as concrete keys already.
 */

import type {
  CompanionValidationEntry,
  JsonRecord,
  NormalizedEvent,
} from '../../../protocol';
import { joinPath } from '../../../shared/serialization';
import { statePathExists } from './state-paths';

export interface ComponentValidation {
  /** Entries by the state path they attach to. */
  byPath: ReadonlyMap<string, CompanionValidationEntry[]>;
  /** Entries whose key matches no property. */
  unmatched: CompanionValidationEntry[];
  /** The component's lists were cut to a cap in that payload. */
  truncated: boolean;
}

/**
 * The newest payload that reported this component decides: a later update
 * that reports it without validation means the errors are gone.
 */
export function latestValidation(
  events: readonly NormalizedEvent[],
  componentId: string,
): { entries: CompanionValidationEntry[]; truncated: boolean } | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]!;
    if (event.type !== 'pro:data') continue;
    const component = event.data.components?.find((c) => c.id === componentId);
    if (component === undefined) continue;
    return { entries: component.validation ?? [], truncated: component.truncated === true };
  }
  return null;
}

/** The deepest prefix of `key` that exists in `state`, or null. */
export function attachPath(state: JsonRecord, key: string): string | null {
  const segments = key.split('.');
  let found: string | null = null;
  let path = '';
  for (const segment of segments) {
    path = joinPath(path, segment);
    if (!statePathExists(state, path)) break;
    found = path;
  }
  return found;
}

export function attachValidation(
  state: JsonRecord,
  entries: readonly CompanionValidationEntry[],
  truncated = false,
): ComponentValidation {
  const byPath = new Map<string, CompanionValidationEntry[]>();
  const unmatched: CompanionValidationEntry[] = [];
  for (const entry of entries) {
    const path = attachPath(state, entry.key);
    if (path === null) {
      unmatched.push(entry);
      continue;
    }
    byPath.set(path, [...(byPath.get(path) ?? []), entry]);
  }
  return { byPath, unmatched, truncated };
}
