/**
 * Keyboard navigation for the panel's main lists (Components, Events,
 * Timeline, Requests).
 *
 * Roving tabindex, selection follows focus: exactly ONE row is a tab stop, so
 * Tab enters the list and the next Tab leaves it instead of walking every row
 * in a list that is thousands long by design. From inside, Up/Down step by one
 * and Home/End jump to the ends — clamped at both, never wrapping, because a
 * list that silently teleports from the last row to the first hides the fact
 * that you reached the end.
 *
 * The cursor starts from the row that HAS FOCUS, not from the active key: a
 * list can be focused with nothing selected (Requests opens the newest request
 * without selecting it), and reading the selection there would spend the first
 * ArrowDown re-landing on the row the user is already standing on.
 *
 * Rows are addressed by INDEX, never by a selector built from a row key: keys
 * carry page-controlled text (component ids, event names) that has no business
 * being spliced into a query string. The Nth `[data-wp-row]` element under the
 * container is the Nth key by construction — one `v-for` renders both.
 */

import { computed } from 'vue';

/** Marks a navigable row. Present on top-level rows only — nested rows (a
 * commit's actions, its dispatches) are detail, not stops on the way down. */
export const ROW_ATTR = 'data-wp-row';

export interface ListNavOptions {
  /** Row keys in rendered order — the order the DOM lays them out. */
  keys: () => readonly string[];
  /** The active row's key, or null when the list has no active row. */
  active: () => string | null;
  /** Make a row active. Called only when the key actually changes. */
  activate: (key: string) => void;
}

export interface ListNav {
  /** Bind to the scroll container; rows bubble their keydown to it. */
  onKeydown: (event: KeyboardEvent) => void;
  /** Roving tabindex for one row — 0 for the single tab stop, -1 for the rest. */
  tabIndex: (key: string) => number;
}

export function useListNav(options: ListNavOptions): ListNav {
  /**
   * The tab stop is the active row while it is actually listed — a filter can
   * hide the selection without clearing it — and otherwise the first row, so
   * Tab always reaches the list and always lands somewhere visible.
   */
  const tabStop = computed(() => {
    const keys = options.keys();
    const active = options.active();
    if (active !== null && keys.includes(active)) return active;
    return keys[0] ?? null;
  });

  function onKeydown(event: KeyboardEvent): void {
    // Modified arrows belong to the browser (word-scroll, history, spatial
    // navigation); the list only claims the bare keystroke.
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    const container = event.currentTarget;
    const target = event.target;
    if (!(container instanceof HTMLElement) || !(target instanceof HTMLElement)) return;
    // Only a row drives the list. Anything focusable INSIDE a row that is not
    // itself the row keeps its own key handling.
    if (target.closest(`[${ROW_ATTR}]`) !== target) return;

    const elements = rowsOf(container);
    const from = elements.indexOf(target);
    if (from < 0 || elements.length === 0) return;

    let next: number;
    switch (event.key) {
      case 'ArrowDown':
        next = Math.min(from + 1, elements.length - 1);
        break;
      case 'ArrowUp':
        next = Math.max(from - 1, 0);
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = elements.length - 1;
        break;
      default:
        return;
    }

    // Claimed even when the row does not move: at the ends, the alternative is
    // the container scrolling away from the row that still has focus.
    event.preventDefault();
    const key = options.keys()[next];
    if (key !== undefined && key !== options.active()) options.activate(key);
    elements[next]?.focus({ preventScroll: true });
    revealRow(elements[next]);
  }

  return {
    onKeydown,
    tabIndex: (key) => (key === tabStop.value ? 0 : -1),
  };
}

const rowsOf = (container: HTMLElement): HTMLElement[] => [
  ...container.querySelectorAll<HTMLElement>(`[${ROW_ATTR}]`),
];

/**
 * Scroll the minimum that brings the row into view — `focus` above already
 * declined the browser's own scrolling, which centres. A held arrow key should
 * walk the list, not fling it row by row into the middle of the pane.
 */
function revealRow(row: HTMLElement | undefined): void {
  // happy-dom (and any non-layout DOM) ships no scrollIntoView.
  if (row !== undefined && typeof row.scrollIntoView === 'function') {
    row.scrollIntoView({ block: 'nearest' });
  }
}
