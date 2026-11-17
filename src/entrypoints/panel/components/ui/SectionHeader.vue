<script setup lang="ts">
/** Section header (M5 §1; fresh look) — 26px, a sentence-case title in the body size.
 * `masked` adds the "values masked" tag (M6.3) to a section that shows
 * captured values while the toggle is on. */
import MaskTag from './MaskTag.vue';

defineProps<{ title: string; meta?: string; masked?: boolean }>();
</script>

<template>
  <div
    class="flex h-6.5 shrink-0 items-center gap-2 border-b border-border-subtle px-2.5"
  >
    <span class="text-body font-semibold text-text-primary">{{ title }}</span>
    <span v-if="meta" class="text-micro tabular-nums text-text-muted">{{ meta }}</span>
    <MaskTag v-if="masked" />
    <slot />
  </div>
</template>
