/**
 * Runtime coverage tracking (M5.4 §7, ADR-0009 §5).
 *
 * Livewire publishes no version to the browser, so an untested runtime can
 * reach us at any time and we can neither refuse it nor branch on it. What is
 * left is the rule this module serves: every version dependency degrades to a
 * MISSING FEATURE, never a broken panel, and the loss is **visible** rather
 * than silent.
 *
 * ## Only unavailability is reported, and only when observed
 *
 * A key is reported unavailable when something actually showed it was — the
 * `morphed` hook accepted a listener and, after repeated morphs, never called
 * it. It is NOT reported because a version number suggested it. Wireprobe
 * refuses to invent facts it cannot observe, and a version we cannot read is
 * the purest form of a fact we cannot observe.
 *
 * The other direction is deliberately not symmetric. `available` clears a key
 * rather than asserting anything, and a key that was never reported at all
 * stays absent. "Absent" therefore means *"nothing has shown this is
 * missing"* — which covers both "it works" and "we have not learned yet", and
 * refuses to promise which.
 */

import type { RuntimeCoverageKey } from '../protocol';

export class RuntimeCoverage {
  private readonly unavailable = new Set<RuntimeCoverageKey>();

  /**
   * Record what was observed about one capability.
   *
   * Returns the new full snapshot when the set CHANGED, and null otherwise —
   * so a caller can emit on change without tracking previous state itself.
   * Adapters report the same fact repeatedly (once per morph, say); this is
   * what keeps that from becoming a stream of identical events.
   */
  report(key: RuntimeCoverageKey, available: boolean): RuntimeCoverageKey[] | null {
    const had = this.unavailable.has(key);
    if (available === !had) return null;
    if (available) this.unavailable.delete(key);
    else this.unavailable.add(key);
    return this.snapshot();
  }

  /** The current set, for `sync:full`. Empty means nothing was observed to be
   * missing — which is not the same as everything working. */
  snapshot(): RuntimeCoverageKey[] {
    return [...this.unavailable];
  }

  // Deliberately no `reset()`. A `wire:navigate` navigation replaces the DOM
  // but NOT the runtime — same bundle, same Livewire instance — so what was
  // observed about it stays true. A full document load builds a new agent and
  // a new tracker anyway.
}
