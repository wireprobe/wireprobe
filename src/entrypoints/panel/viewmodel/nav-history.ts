/**
 * The panel's own back and forward (M6.6): a list of the views the reader
 * visited, each a tab and what was selected in it.
 *
 * A step is a change of tab — by its tab button or by a link that leads to
 * another tab ("Show in Timeline", "Open request", "Open in Server") — or a
 * link that leads elsewhere INSIDE a tab (a query in a component's Details
 * opens it on the Queries sub-tab): the reader followed a link either way,
 * and Back is how they return from one. Picking another row inside a tab is
 * not a step: the entry for a view is written when the reader leaves it, so
 * going back returns to what was selected last.
 *
 * Pure: the store owns the state and applies a location; nothing here reads
 * or writes it.
 */

export interface NavLocation<Tab extends string = string, Within = unknown> {
  tab: Tab;
  /** What was selected in that tab — a component id, an event key, a request
   * id, a payload key, a commit id — or nothing. */
  target: string | null;
  /** Where the reader was inside that tab — its sub-tab and what was selected
   * under it — for a tab with links inside it. Opaque here: the store writes
   * it and applies it. */
  within?: Within;
}

export interface NavHistory<Tab extends string = string, Within = unknown> {
  entries: NavLocation<Tab, Within>[];
  /** The entry the reader is on. */
  index: number;
}

/** Entries kept; the oldest give way. */
export const NAV_HISTORY_LIMIT = 50;

export function emptyHistory<Tab extends string, Within = unknown>(start: NavLocation<Tab, Within>): NavHistory<Tab, Within> {
  return { entries: [start], index: 0 };
}

/**
 * The reader moved to another view. The entry they leave is rewritten with
 * what was selected there, everything ahead of it is dropped (a new step ends
 * the forward list, as in a browser), and the view they arrive at is added.
 */
export function visit<Tab extends string, Within = unknown>(
  history: NavHistory<Tab, Within>,
  leaving: NavLocation<Tab, Within>,
  arriving: NavLocation<Tab, Within>,
): NavHistory<Tab, Within> {
  const kept = [...history.entries.slice(0, history.index), leaving, arriving];
  const entries = kept.slice(Math.max(0, kept.length - NAV_HISTORY_LIMIT));
  return { entries, index: entries.length - 1 };
}

/**
 * One step back (-1) or forward (+1), or null where there is none. The entry
 * left is rewritten first, so the opposite step returns to it as it was.
 */
export function step<Tab extends string, Within = unknown>(
  history: NavHistory<Tab, Within>,
  leaving: NavLocation<Tab, Within>,
  delta: -1 | 1,
): NavHistory<Tab, Within> | null {
  const index = history.index + delta;
  if (index < 0 || index >= history.entries.length) return null;
  const entries = history.entries.map((entry, i) => (i === history.index ? leaving : entry));
  return { entries, index };
}

/** The entry one step away, or null: what a button would lead to. */
export function neighbour<Tab extends string, Within = unknown>(
  history: NavHistory<Tab, Within>,
  delta: -1 | 1,
): NavLocation<Tab, Within> | null {
  return history.entries[history.index + delta] ?? null;
}

/** Entries whose target no longer exists keep their tab and lose the target. */
export function forgetTargets<Tab extends string, Within = unknown>(
  history: NavHistory<Tab, Within>,
  tab: Tab,
  exists: (target: string) => boolean,
): NavHistory<Tab, Within> {
  let changed = false;
  const entries = history.entries.map((entry) => {
    if (entry.tab !== tab || entry.target === null || exists(entry.target)) return entry;
    changed = true;
    return { tab: entry.tab, target: null };
  });
  return changed ? { entries, index: history.index } : history;
}
