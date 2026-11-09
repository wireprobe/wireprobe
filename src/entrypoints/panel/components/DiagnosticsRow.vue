<script setup lang="ts">
/**
 * One Diagnostics fact (M6.6): label · value · note, inside its section's
 * inset box. The value turns into a filled severity chip only when it is a
 * problem (a refused contract, a cut payload, a root that never registered,
 * a missing capability) — a normal value stays plain text, so the colour
 * means something when it appears. The text and its order are unchanged:
 * Diagnostics is pasted into bug reports.
 */
import CopyButton from './ui/CopyButton.vue';
import StatusChip from './ui/StatusChip.vue';
import type { StatusTone } from './ui/types';

defineProps<{ label: string; value: string; note?: string | null; tone?: StatusTone | null; copy?: string | null }>();
</script>

<template>
  <div class="flex min-h-5.5 items-center gap-2" data-wp-diagnostics-row>
    <span class="w-[130px] shrink-0 text-small text-text-secondary">{{ label }}</span>
    <StatusChip v-if="tone" :tone="tone" :label="value" />
    <span v-else class="shrink-0 font-mono text-small tabular-nums">{{ value }}</span>
    <span v-if="note" class="wp-truncate text-small text-text-muted" :title="note">{{ note }}</span>
    <CopyButton v-if="copy" :value="copy" :label="`Copy ${label}`" class="ml-auto" />
  </div>
</template>
