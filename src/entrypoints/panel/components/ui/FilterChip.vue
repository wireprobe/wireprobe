<script setup lang="ts">
/** Filter chip (M5 §4) — selected carries both the accent outline AND a check
 * glyph, so selection never rests on colour alone. */
import WpIcon from './WpIcon.vue';

withDefaults(defineProps<{ label: string; selected: boolean; disabled?: boolean }>(), {
  disabled: false,
});
const emit = defineEmits<{ toggle: [] }>();
</script>

<template>
  <button
    type="button"
    :aria-pressed="selected"
    :disabled="disabled"
    class="wp-focus wp-transition inline-flex h-5 shrink-0 cursor-default items-center gap-1 rounded-control border px-2 text-small disabled:cursor-not-allowed"
    :class="
      disabled
        ? 'border-border-subtle text-text-disabled'
        : selected
          ? 'border-accent bg-accent-subtle text-accent-text'
          : 'border-border-strong text-text-secondary hover:bg-surface-hover hover:text-text-primary'
    "
    @click="emit('toggle')"
  >
    <WpIcon v-if="selected" name="check" :size="9" />
    {{ label }}
  </button>
</template>
