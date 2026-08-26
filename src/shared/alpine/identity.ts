/**
 * Scope identity (M5.2 §1, ADR-0005 §1/§2).
 *
 * A scope's address is its ELEMENT. Keys are minted once per `x-data` element
 * into a `WeakMap` and never re-minted, so the same element reports the same
 * key across every capture — measured: Livewire's morph preserves the
 * elements it patches on both majors. A replaced element gets a new key,
 * because Alpine re-initialised it and it genuinely is a different scope.
 *
 * The `WeakMap` is the whole mechanism. It retains nothing, so a detached
 * subtree is collected exactly as it would be without us, and there is no
 * reverse map: resolving a key back to an element re-enumerates the
 * component's own `x-data` elements and PEEKS, never mints (see `resolve.ts`).
 * A key that no longer resolves is a scope that has left the page, which is
 * the honest answer an index could never give — an index always resolves to
 * something.
 *
 * The counter is deliberately readable rather than random: `cmd:*` is never
 * accepted from the page side, so unguessability buys nothing, and "scope s7"
 * in a log is worth more than twenty hex characters.
 */

let keys = new WeakMap<Element, string>();
let minted = 0;

/** The element's key, minting one on first sight. Capture-path only. */
export function scopeKeyFor(element: Element): string {
  const existing = keys.get(element);
  if (existing !== undefined) return existing;
  minted += 1;
  const key = `s${minted}`;
  keys.set(element, key);
  return key;
}

/** The element's key if it has one. Never mints — the resolution path must
 * not be able to invent an identity for an element no capture ever saw. */
export function peekScopeKey(element: Element): string | undefined {
  return keys.get(element);
}

/** Test seam only: forget every minted key. Never called in production — the
 * map's lifetime is the document's. */
export function resetScopeKeys(): void {
  keys = new WeakMap<Element, string>();
  minted = 0;
}
