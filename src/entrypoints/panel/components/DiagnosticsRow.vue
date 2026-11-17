<script setup lang="ts">
/**
 * One Diagnostics fact (M6.6): label · value · note on the same three columns
 * in every section's well. The value turns into a filled severity chip only
 * when it is a problem (a refused contract, a cut payload, a root that never
 * registered, a missing capability) — the chip is the value itself, glyph and
 * the same word, so a normal value stays plain text and the colour means
 * something when it appears. A long note wraps instead of being cut. The text
 * and its order are unchanged: Diagnostics is pasted into bug reports.
 */
import CopyButton from './ui/CopyButton.vue';
import StatusChip from './ui/StatusChip.vue';
import type { StatusTone } from './ui/types';

defineProps<{ label: string; value: string; note?: string | null; tone?: StatusTone | null; copy?: string | null }>();
</script>

<template>
  <div class="grid min-h-8 grid-cols-[124px_auto_minmax(0,1fr)] items-center gap-x-2 border-b border-border-subtle py-1" data-wp-diagnostics-row>
    <span class="text-small whitespace-nowrap text-text-muted">{{ label }}</span>
    <span class="flex min-w-0 items-center gap-1.5">
      <StatusChip v-if="tone" :tone="tone" :label="value" />
      <span v-else class="min-w-0 font-mono text-small tabular-nums [overflow-wrap:anywhere]">{{ value }}</span>
      <CopyButton v-if="copy" :value="copy" :label="`Copy ${label}`" />
    </span>
    <span v-if="note" class="min-w-0 py-[3px] text-small text-text-muted">{{ note }}</span>
  </div>
</template>
