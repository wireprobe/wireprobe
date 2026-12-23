/**
 * The argument of a lazy component's `__lazyLoad` call.
 *
 * A lazy component is rendered as a placeholder that calls
 * `$wire.__lazyLoad('<argument>')` once it is on screen. The argument is the
 * snapshot of a container component holding what the real component is to be
 * mounted with (`forMount`) and its name (`forComponent`), as Base64 of its
 * JSON: signed by the snapshot's checksum, not encrypted. Livewire has built
 * it this way since 3.0 and does in 4.
 *
 * Read here so a request can show the mount parameters, not 1 KB of Base64.
 * Anything that does not decode to that shape — an argument capped at
 * capture, another encoding in a release to come — is null, and the call
 * then reads as any other call does.
 */

import type { JsonValue } from '../../protocol';
import { collectBadges } from './badges';

export const LAZY_LOAD_METHOD = '__lazyLoad';

export interface LazyLoadArgument {
  /** The component the parameters are for, when the snapshot names it. */
  component: string | null;
  /** The mount parameters, dehydrated as Livewire sent them. */
  forMount: JsonValue;
  /** Type badges for the parameters, keyed by path under `forMount`. */
  badges: Record<string, string>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function decode(encoded: string): unknown {
  try {
    const binary = atob(encoded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
}

/** A list reads a call on every render: decode each call once. */
const read = new WeakMap<object, LazyLoadArgument | null>();

export function lazyLoadArgument(call: { method: string; params: JsonValue }): LazyLoadArgument | null {
  if (call.method !== LAZY_LOAD_METHOD) return null;
  const known = read.get(call);
  if (known !== undefined) return known;
  const argument = readArgument(call.params);
  read.set(call, argument);
  return argument;
}

function readArgument(params: JsonValue): LazyLoadArgument | null {
  const encoded = Array.isArray(params) ? params[0] : params;
  if (typeof encoded !== 'string' || encoded.length === 0) return null;
  const snapshot = decode(encoded);
  if (!isRecord(snapshot)) return null;
  const data = snapshot['data'];
  if (!isRecord(data) || !('forMount' in data)) return null;
  const component = data['forComponent'];
  // Null prototype: a parameter named `__proto__` must key an own badge.
  const badges: Record<string, string> = Object.create(null) as Record<string, string>;
  collectBadges(data['forMount'], 'forMount', 1, badges);
  return {
    component: typeof component === 'string' && component.length > 0 ? component : null,
    forMount: data['forMount'] as JsonValue,
    badges,
  };
}
