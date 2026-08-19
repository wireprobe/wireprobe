<script setup lang="ts">
/**
 * Status / activity dot. The 1.6s pulse is one of the two sanctioned motion
 * exceptions (the other is the on-page locate flash) and is used only where
 * something is genuinely still in progress.
 */
withDefaults(defineProps<{ tone: string; pulse?: boolean; size?: number }>(), {
  pulse: false,
  size: 7,
});
</script>

<template>
  <span
    class="inline-block shrink-0 rounded-full"
    :class="[tone, pulse ? 'wp-pulse' : '']"
    :style="{ width: `${size}px`, height: `${size}px` }"
  />
</template>
