<script setup lang="ts">
/**
 * Live count badge (M5 §1). A ZERO recedes by losing its fill, not by dimming
 * its text — the Connecting state deliberately shows zeroed tabs rather than
 * hiding them, so the numeral must stay readable.
 */
withDefaults(defineProps<{ count: number; active?: boolean }>(), { active: false });
</script>

<template>
  <span
    class="rounded-control px-[5px] py-px text-micro tabular-nums"
    :class="
      count === 0
        ? 'text-text-muted'
        : active
          ? 'bg-accent-subtle text-accent-text'
          : 'bg-surface-raised text-text-muted'
    "
    >{{ count }}</span
  >
</template>
