<script setup lang="ts">
/**
 * Empty state (M5 §1) — guidance, not apology. Every one says WHAT appears
 * here and HOW to make it appear; a link is rendered only when the doc it
 * points at actually exists.
 */
import WpIcon from './WpIcon.vue';
import type { IconName } from './icons';

defineProps<{
  icon: IconName;
  title: string;
  body: string;
  linkLabel?: string;
  linkHref?: string;
}>();
</script>

<template>
  <div class="flex h-full flex-col items-center justify-center gap-2 px-6 py-8 text-center">
    <WpIcon :name="icon" :size="22" class="text-text-disabled" />
    <p class="text-title font-semibold text-text-primary">{{ title }}</p>
    <p class="max-w-[300px] text-body leading-[1.5] text-text-secondary">{{ body }}</p>
    <a
      v-if="linkLabel && linkHref"
      :href="linkHref"
      target="_blank"
      rel="noreferrer"
      class="wp-focus rounded-badge text-small text-text-link hover:underline"
      >{{ linkLabel }}</a
    >
  </div>
</template>
