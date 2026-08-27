/**
 * Reactive watch on the ONE component the panel is looking at (ADR-0007).
 *
 * The gap this closes: page JavaScript can move Livewire state with
 * `$wire.set(name, value, false)` or `$wire.name = value` and produce no
 * request and no DOM event — the shape every third-party widget behind
 * `wire:ignore` has. Interaction triggers cannot see it, because there is no
 * interaction to see. The write itself is the only observable moment, and
 * both forms land in Livewire's reactive state object, so subscribing to that
 * object is the only trigger that fires on the thing we actually care about.
 *
 * ## Why not `$wire.$watch`, which is the documented API
 *
 * Measured, on Livewire 3.8.2, 4.3.3 and standalone Alpine 3.16.3:
 * `$wire.$watch` is `Alpine.watch`, whose effect body calls
 * `JSON.stringify(value)` with no guard, and Alpine's `flushJobs` has no
 * try/catch. A page writing a cyclic value into a watched property therefore
 * throws inside the flush, which leaves `flushing` true forever — **every
 * Alpine binding on the page stops updating**, in unrelated components too.
 * Without the watcher the same write is harmless, so the devtool is the
 * cause, and the throw is inside Livewire's own code where we cannot guard
 * it. It is also unstoppable on Livewire 3, whose `$watch` returns no unwatch
 * handle, and undetectable: `$wire` is a Proxy with no `has` trap and a
 * method-call fallback, so `typeof $wire.$watch === 'function'` is true for
 * every name, and calling one that does not exist fires a server request.
 *
 * So the effect is ours, and the three things that make it safe are the three
 * things Alpine's own version does not do: the body is wrapped, the walk is
 * bounded and cycle-safe, and nothing runs inside the flush except reads.
 *
 * The CONSEQUENCE is what is pinned, not the cause: `e2e/specs/runtime-pins
 * .spec.ts` writes a cyclic value into a watched property and asserts that
 * both an unrelated Alpine binding and this watch are still alive afterwards.
 * That assertion stays true whether or not Livewire ever guards `flushJobs`,
 * which is ADR-0009 §4's rule — prefer the defence that does not need to know
 * the version — applied to its own test.
 *
 * ## Passivity, and what it costs (§6c)
 *
 * §6c says the agent registers nothing with Alpine. This registers exactly one
 * effect, for exactly the component the panel has selected, for exactly as
 * long as it is selected. The narrowing is on the measurement: this preserves
 * "loaded ≡ unloaded" better than the documented call it replaces — it cannot
 * throw into the flush, it is cheaper than `JSON.stringify` over the same
 * state, and a plain effect job is non-structural, so Alpine 3.16's job sort
 * leaves the relative order of the page's own effects intact.
 */

import { SERIALIZATION_DEFAULTS } from '../serialization';

/** Alpine's documented reactivity entry point (alpinejs.dev/advanced/reactivity). */
export interface AlpineEffectRuntime {
  effect?: (callback: () => void) => unknown;
}

export interface StateReader {
  names: string[];
  read: (name: string) => unknown;
}

/**
 * How deep the subscription walks. The serializer renders six levels, so a
 * change deeper than that cannot alter what the pane shows — subscribing past
 * it would be work with no visible effect.
 */
export const STATE_WATCH_MAX_DEPTH = SERIALIZATION_DEFAULTS.maxDepth;
/**
 * How many values one subscription pass may read. A guard against a state
 * object big enough to make every write expensive, not a correctness knob:
 * past it, the trailing part of the state keeps the triggers it always had —
 * commits, observed interaction, and Re-read.
 */
export const STATE_WATCH_MAX_NODES = 10_000;

interface WatchEntry {
  /** The unwatch. An effect that reads nothing registers no dependencies and
   * is never scheduled again, so flipping this false IS the release — and it
   * is the only one available on Livewire 3. */
  alive: boolean;
  /** The first run only subscribes; it must not report a change. */
  first: boolean;
  /** Alpine's effect runner, when it returned one: re-running is what
   * re-subscribes a dormant effect, so a re-selected component reuses its
   * effect instead of leaking a new one. */
  rerun?: () => void;
}

export interface LiveStateWatchOptions {
  maxDepth?: number;
  maxNodes?: number;
}

export class LiveStateWatcher {
  private readonly entries = new Map<string, WatchEntry>();
  private watchedId: string | null = null;

  constructor(
    private readonly alpine: () => AlpineEffectRuntime | null | undefined,
    private readonly resolve: (componentId: string) => StateReader | null,
    private readonly onChange: (componentId: string) => void,
    private readonly options: LiveStateWatchOptions = {},
  ) {}

  /** True where a reactive watch is possible at all — an Alpine-less page
   * keeps exactly the triggers it had before. */
  get available(): boolean {
    try {
      return typeof this.alpine()?.effect === 'function';
    } catch {
      return false;
    }
  }

  /** Point the watch at one component, or clear it with `null`. */
  watch(componentId: string | null): void {
    if (this.watchedId === componentId) return;
    this.deactivate(this.watchedId);
    this.watchedId = componentId;
    if (componentId !== null) this.activate(componentId);
  }

  /** A destroyed component's effect can never fire again; drop the entry so
   * the map does not accumulate across a long-lived page. */
  forget(componentId: string): void {
    this.deactivate(componentId);
    this.entries.delete(componentId);
    if (this.watchedId === componentId) this.watchedId = null;
  }

  dispose(): void {
    for (const entry of this.entries.values()) entry.alive = false;
    this.entries.clear();
    this.watchedId = null;
  }

  private deactivate(componentId: string | null): void {
    if (componentId === null) return;
    const entry = this.entries.get(componentId);
    if (entry) entry.alive = false;
  }

  private activate(componentId: string): void {
    const existing = this.entries.get(componentId);
    if (existing?.rerun) {
      existing.alive = true;
      existing.first = true;
      try {
        existing.rerun();
        return;
      } catch {
        // Fall through and register a fresh effect; the stale one stays dead.
        existing.alive = false;
      }
    }
    this.register(componentId);
  }

  private register(componentId: string): void {
    const effect = this.alpine()?.effect;
    if (typeof effect !== 'function') return;
    const previous = this.entries.get(componentId);
    if (previous) previous.alive = false;

    const entry: WatchEntry = { alive: true, first: true };
    this.entries.set(componentId, entry);

    const body = (): void => {
      // NOTHING may throw out of here: `flushJobs` has no try/catch, and an
      // exception inside it wedges the page's reactivity permanently.
      if (!entry.alive) return;
      try {
        const reader = this.resolve(componentId);
        if (!reader) return;
        const budget = { nodes: 0 };
        const seen = new WeakSet<object>();
        const maxDepth = this.options.maxDepth ?? STATE_WATCH_MAX_DEPTH;
        const maxNodes = this.options.maxNodes ?? STATE_WATCH_MAX_NODES;
        for (const name of reader.names) {
          let value: unknown;
          try {
            value = reader.read(name);
          } catch {
            continue;
          }
          subscribe(value, 0, seen, budget, maxDepth, maxNodes);
        }
      } catch {
        // A hostile reader is a lost subscription, never a broken page.
      }
      if (entry.first) {
        entry.first = false;
        return;
      }
      // Out of the flush before doing anything: the callback re-reads and
      // emits, and none of that belongs inside Alpine's scheduler.
      queueMicrotask(() => {
        if (entry.alive) this.onChange(componentId);
      });
    };

    let handle: unknown;
    try {
      handle = effect(body);
    } catch {
      entry.alive = false;
      this.entries.delete(componentId);
      return;
    }
    if (typeof handle === 'function') entry.rerun = handle as () => void;
  }
}

/**
 * Read every value the pane can show, so the reactive engine records a
 * dependency on each. The return value is discarded — the reads ARE the
 * subscription.
 *
 * `Object.keys` is deliberate: enumerating registers the key-set dependency,
 * which is what makes an *added* property trigger the effect and not only a
 * changed one. Cycles terminate on the `WeakSet` rather than by throwing, and
 * each read is guarded on its own so one hostile getter costs its own key and
 * not the rest of the subscription.
 */
function subscribe(
  value: unknown,
  depth: number,
  seen: WeakSet<object>,
  budget: { nodes: number },
  maxDepth: number,
  maxNodes: number,
): void {
  if (depth > maxDepth || budget.nodes >= maxNodes) return;
  budget.nodes += 1;
  if (value === null || typeof value !== 'object') return;
  if (seen.has(value)) return;
  seen.add(value);

  let keys: string[];
  try {
    keys = Object.keys(value);
  } catch {
    return;
  }
  for (const key of keys) {
    let next: unknown;
    try {
      next = (value as Record<string, unknown>)[key];
    } catch {
      continue;
    }
    subscribe(next, depth + 1, seen, budget, maxDepth, maxNodes);
  }
}
