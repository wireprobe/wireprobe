/**
 * Component snapshot (M2 §1) — the JSON-safe registry representation shared
 * by `component:init`, `commit:success`, and the `sync:full` components
 * array. Never exposes adapter or Livewire implementation objects; `state`
 * is serializer output only (spec §2.2).
 */

import type { JsonRecord } from './json';
import { isJsonRecord } from './json';

export interface ComponentSnapshot {
  id: string;
  /** Display name — the component alias, e.g. "counter". */
  name: string;
  /** Nearest containing `[wire:id]` ancestor's id; null at a root (M2 §3). */
  parentId: string | null;
  /** Serialized top-level state, keyed by property name. */
  state: JsonRecord;
  /** Type-badge labels keyed by canonical property path (spec §2.2). */
  badges: Record<string, string>;
}

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

export function isComponentSnapshot(value: unknown): value is ComponentSnapshot {
  if (typeof value !== 'object' || value === null) return false;
  const snap = value as Record<string, unknown>;
  if (!isNonEmptyString(snap['id'])) return false;
  if (typeof snap['name'] !== 'string') return false;
  if (snap['parentId'] !== null && !isNonEmptyString(snap['parentId'])) return false;
  if (!isJsonRecord(snap['state'])) return false;
  const badges = snap['badges'];
  if (typeof badges !== 'object' || badges === null || Array.isArray(badges)) return false;
  return Object.values(badges).every((label) => typeof label === 'string');
}
