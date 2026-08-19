<script setup lang="ts">
/** One icon from the sprite. Sized in px so it never inherits a text scale. */
import type { IconName } from './icons';

withDefaults(defineProps<{ name: IconName; size?: number }>(), { size: 16 });
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    aria-hidden="true"
    focusable="false"
    class="shrink-0"
  >
    <use :href="`#i-${name}`" />
  </svg>
</template>
