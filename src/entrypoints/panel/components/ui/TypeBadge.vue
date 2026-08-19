<script setup lang="ts">
/**
 * Type badge (M5 §1) — outlined neutral, for CLASS types only (`Collection`,
 * an Eloquent model class). Scalar types are carried by value colour alone;
 * badging them too would double-encode and crowd a dense tree.
 */
defineProps<{ label: string }>();
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center rounded-badge border border-border-subtle px-1 text-micro text-text-secondary"
    >{{ label }}</span
  >
</template>
