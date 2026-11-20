<script setup lang="ts">
/**
 * The Wireprobe mark: a green tile the wire crosses from edge to edge, tracing
 * a W. The same drawing and the same two colours as the toolbar icon, in both
 * themes. The wire is snapped to whole pixels for the size given, so its edges
 * stay sharp at the two sizes the top bar uses; the W scales with it.
 */
import { computed } from 'vue';

const props = defineProps<{ size: number }>();

const line = computed(() => {
  // The master is on a 16-unit grid: tile corner radius 3.5, wire 2 units
  // thick with its top at 4 (below the corner's curve, so it needs no
  // clipping), the W between x 3 and 13.
  const unit = props.size / 16;
  const thick = Math.max(2, Math.round(2 * unit));
  const top = Math.round(4 * unit);
  const shift = top + thick / 2 - 5 * unit;
  const at = (x: number, y: number) => `${+(x * unit).toFixed(2)} ${+(y * unit + shift).toFixed(2)}`;
  return {
    thick,
    top,
    radius: +(3.5 * unit).toFixed(2),
    lead: +(3.2 * unit).toFixed(2),
    stroke: +(1.8 * unit).toFixed(2),
    w: `M${at(3, 5)}L${at(5.5, 11.4)} ${at(8, 6.3)} ${at(10.5, 11.4)} ${at(13, 5)}`,
  };
});
</script>

<template>
  <svg
    :width="size"
    :height="size"
    :viewBox="`0 0 ${size} ${size}`"
    aria-hidden="true"
    focusable="false"
    class="shrink-0 fill-on-mark stroke-on-mark"
    stroke-width="0"
  >
    <rect :width="size" :height="size" :rx="line.radius" class="fill-mark" />
    <rect x="0" :y="line.top" :width="line.lead" :height="line.thick" />
    <rect :x="size - line.lead" :y="line.top" :width="line.lead" :height="line.thick" />
    <path
      :d="line.w"
      fill="none"
      :stroke-width="line.stroke"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
</template>
