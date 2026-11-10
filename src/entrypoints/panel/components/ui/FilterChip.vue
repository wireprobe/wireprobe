<script setup lang="ts">
/** Filter chip (M5 §4) — selected carries both the accent outline AND a check
 * glyph, so selection never rests on colour alone. `icon` is the glyph of
 * what the chip filters, so a row of chips is the legend of the list under
 * it; `compact` drops the word and keeps check + glyph (the word stays the
 * accessible name and the tooltip). */
import WpIcon from './WpIcon.vue';
import type { IconName } from './icons';

withDefaults(defineProps<{ label: string; selected: boolean; disabled?: boolean; icon?: IconName; compact?: boolean }>(), {
  disabled: false,
  icon: undefined,
  compact: false,
});
const emit = defineEmits<{ toggle: [] }>();
</script>

<template>
  <button
    type="button"
    :aria-pressed="selected"
    :aria-label="label"
    :title="compact ? label : undefined"
    :disabled="disabled"
    class="wp-focus wp-transition inline-flex h-5 shrink-0 cursor-default items-center gap-1 rounded-control border text-small disabled:cursor-not-allowed"
    :class="[
      compact ? 'px-1.5' : 'px-2',
      disabled
        ? 'border-border-subtle text-text-disabled'
        : selected
          ? 'border-accent bg-accent-subtle text-accent-text'
          : 'border-border-strong text-text-secondary hover:bg-surface-hover hover:text-text-primary',
    ]"
    @click="emit('toggle')"
  >
    <WpIcon v-if="selected" name="check" :size="9" />
    <WpIcon v-if="icon" :name="icon" :size="11" />
    <template v-if="!compact || !icon">{{ label }}</template>
  </button>
</template>
