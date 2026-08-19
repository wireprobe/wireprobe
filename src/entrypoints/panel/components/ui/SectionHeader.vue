<script setup lang="ts">
/** Section header (M5 §1) — 26px, micro caps. The only uppercase in the UI. */
defineProps<{ title: string; meta?: string }>();
</script>

<template>
  <div
    class="flex h-6.5 shrink-0 items-center gap-2 border-b border-border-subtle px-2.5"
  >
    <span class="text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">{{ title }}</span>
    <span v-if="meta" class="text-micro tabular-nums text-text-muted">{{ meta }}</span>
    <slot />
  </div>
</template>
