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
