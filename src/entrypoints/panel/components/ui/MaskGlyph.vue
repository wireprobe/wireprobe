<script setup lang="ts">
/**
 * The mask glyph (ADR-0002): three bullets in a fixed box. It copies as
 * `•••` and never reads as `—` (empty) or `null`.
 */
import { MASK_GLYPH } from '../../viewmodel/mask';

defineProps<{ error?: boolean }>();
</script>

<template>
  <span class="wp-mask" :class="error ? 'wp-mask-error' : ''" title="Value masked">{{ MASK_GLYPH }}</span>
</template>
