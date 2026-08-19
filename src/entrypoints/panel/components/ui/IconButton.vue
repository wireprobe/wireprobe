<script setup lang="ts">
/** Icon button (M5 §1) — 24px square; `active` is the toggled-on treatment. */
import WpIcon from './WpIcon.vue';
import type { IconName } from './icons';

withDefaults(
  defineProps<{
    icon: IconName;
    label: string;
    active?: boolean;
    disabled?: boolean;
    size?: number;
  }>(),
  { active: false, disabled: false, size: 13 },
);
</script>

<template>
  <button
    type="button"
    :title="label"
    :aria-label="label"
    :aria-pressed="active"
    :disabled="disabled"
    class="wp-focus wp-transition inline-flex h-6 w-6 shrink-0 cursor-default items-center justify-center rounded-control disabled:cursor-not-allowed"
    :class="
      disabled
        ? 'text-text-disabled'
        : active
          ? 'border border-accent bg-accent-subtle text-accent-text'
          : 'text-text-muted hover:bg-surface-hover hover:text-text-primary'
    "
  >
    <WpIcon :name="icon" :size="size" />
  </button>
</template>
