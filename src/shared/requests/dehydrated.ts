/**
 * Livewire's dehydrated snapshot form (spec §2.2).
 *
 * Rich property types travel as `[value, meta]` tuples where `meta.s` names
 * the synthesizer ('arr', 'clctn', 'mdl', 'enm', 'cbn', …). Tuples nest only
 * inside a tuple's value: a collection's items are tuples inside the
 * collection's own tuple. The shape is the same in Livewire 3 and 4.
 *
 * A user array that happens to match `[x, {s: '…'}]` is read as a tuple too.
 * Badges accept that as a type hint; the request diff accepts it because the
 * array then still shows up, one level shallower.
 */

export type DehydratedTuple = [unknown, Record<string, unknown>];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isDehydratedTuple = (value: unknown): value is DehydratedTuple =>
  Array.isArray(value) &&
  value.length === 2 &&
  isRecord(value[1]) &&
  typeof value[1]['s'] === 'string';
