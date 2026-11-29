<script setup lang="ts">
/**
 * One Diagnostics fact: its label in a fixed column, then the value with its
 * note beside it — a note too long for the line goes under the value, so the
 * two columns hold at every width. The value turns into a filled severity chip only
 * when it is a problem (a refused contract, a cut payload, a root that never
 * registered, a missing capability) — the chip is the value itself, glyph and
 * the same word, so a normal value stays plain text and the colour means
 * something when it appears. A long note wraps instead of being cut. The text
 * and its order are unchanged: Diagnostics is pasted into bug reports.
 *
 * The `value` slot replaces the value with a control (the theme choice); the
 * label and the note keep their places.
 */
import CopyButton from './ui/CopyButton.vue';
import { panelFrame } from './ui/panel-frame';
import StatusChip from './ui/StatusChip.vue';
import type { StatusTone } from './ui/types';

defineProps<{ label: string; value: string; note?: string | null; tone?: StatusTone | null; copy?: string | null }>();
</script>

<template>
  <div
    class="grid grid-cols-[124px_minmax(0,1fr)] items-baseline gap-x-3 @max-[320px]:grid-cols-[100px_minmax(0,1fr)]"
    :class="panelFrame.short ? 'py-1' : 'py-2'"
    data-wp-diagnostics-row
  >
    <span class="text-small whitespace-nowrap text-text-muted">{{ label }}</span>
    <span class="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
      <span class="flex min-w-0 items-center gap-1.5">
        <slot name="value">
          <StatusChip v-if="tone" :tone="tone" :label="value" />
          <span v-else class="min-w-0 font-mono text-small tabular-nums [overflow-wrap:anywhere]">{{ value }}</span>
          <CopyButton v-if="copy" :value="copy" :label="`Copy ${label}`" />
        </slot>
      </span>
      <span v-if="note" class="min-w-0 text-small text-text-muted">{{ note }}</span>
    </span>
  </div>
</template>
