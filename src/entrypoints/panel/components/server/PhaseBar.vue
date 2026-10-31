<script setup lang="ts">
/**
 * The phase bar (M6.3 §1): one segment per phase the payload reported, in
 * lifecycle order, on the payload's own scale. 1px gaps; a phase that
 * happened is never narrower than 2px; a phase the payload omits is not
 * drawn. View is a hatched span at the END of Render — measured inside it,
 * so never a segment of its own.
 */
import { PHASE_LABEL, type PhaseSegment } from '../../viewmodel/server';

defineProps<{ segments: PhaseSegment[] }>();
</script>

<template>
  <span class="flex h-2 w-full items-center gap-px overflow-hidden" aria-hidden="true" data-wp-phase-bar>
    <i
      v-for="segment in segments"
      :key="segment.phase"
      class="relative block h-2 min-w-[2px] shrink-0"
      :class="`wp-phase-${segment.phase}`"
      :style="{ width: `${segment.share * 100}%` }"
      :title="PHASE_LABEL[segment.phase]"
      ><b
        v-if="segment.viewShare !== undefined && segment.viewShare > 0"
        class="wp-view-hatch"
        :style="{ width: `${segment.viewShare * 100}%` }"
    /></i>
  </span>
</template>
