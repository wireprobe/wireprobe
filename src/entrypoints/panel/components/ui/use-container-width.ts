/**
 * Observed width of one element (M5 §1).
 *
 * The panel's viewport is set by wherever the user docked DevTools, so layout
 * decisions are made against the CONTAINER, never a media query — the same
 * panel is 1440px docked to the bottom and 400px docked to the side.
 *
 * Starts at Infinity so the first paint uses the roomy layout and narrows on
 * measurement, rather than flashing the stacked layout on every open.
 */

import { onBeforeUnmount, ref, type Ref } from 'vue';

/** Below this, master-detail stacks instead of shrinking into unusability. */
export const NARROW_WIDTH = 560;
/** Below this, the header keeps only its glyph, dot and tabs. */
export const COMPACT_HEADER_WIDTH = 720;
/**
 * A detail pane carries a side rail ONLY above this width. Below it the
 * rail's sections join the single column at full width, so the pane's height
 * carries the overflow instead of its width absorbing three panes.
 *
 * Keyed on the PANE, not the window — dragging the split divider
 * re-evaluates it, exactly like a container query.
 */
export const RAIL_BESIDE_WIDTH = 960;

export function useContainerWidth(): {
  width: Ref<number>;
  bind: (element: Element | null) => void;
} {
  const width = ref(Number.POSITIVE_INFINITY);

  const observer =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver((entries) => {
          const measured = entries[0]?.contentRect.width;
          if (typeof measured === 'number' && measured > 0) width.value = measured;
        });

  onBeforeUnmount(() => observer?.disconnect());

  return {
    width,
    bind: (element) => {
      if (element && observer) observer.observe(element);
    },
  };
}

/**
 * The same observation on the other axis (M5.2 §4). A detail pane's HEIGHT is
 * what decides whether two stacked sections can each be a pane or have to
 * share one scroll, and the panel's height is set by wherever DevTools was
 * docked — so it is a container measurement like every other layout decision
 * here, never a media query.
 */
/**
 * Below this a stacked split becomes ONE scroll instead of two panes. The
 * reference frame is 1100–1600 × 280–450 (DevTools docked to the bottom), and
 * two 150px panes there help nobody.
 */
export const SPLIT_STACKED_HEIGHT = 520;

export function useContainerHeight(): {
  height: Ref<number>;
  bind: (element: Element | null) => void;
} {
  const height = ref(Number.POSITIVE_INFINITY);

  const observer =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver((entries) => {
          const measured = entries[0]?.contentRect.height;
          if (typeof measured === 'number' && measured > 0) height.value = measured;
        });

  onBeforeUnmount(() => observer?.disconnect());

  return {
    height,
    bind: (element) => {
      if (element && observer) observer.observe(element);
    },
  };
}
