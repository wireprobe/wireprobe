<script setup lang="ts">
/**
 * Filter dropdown rendered as a chip. A native `<select>` on purpose: it is
 * keyboard-accessible and screen-reader-correct for free, and a devtools
 * panel has no business reimplementing a listbox.
 */
withDefaults(
  defineProps<{
    label: string;
    modelValue: string;
    options: { value: string; label: string }[];
    /** Width classes; the default keeps the select at its content's width. */
    width?: string;
  }>(),
  { width: 'w-auto shrink-0' },
);
const emit = defineEmits<{ 'update:modelValue': [string] }>();
</script>

<template>
  <select
    :value="modelValue"
    :aria-label="label"
    :title="label"
    class="wp-focus wp-transition h-5 cursor-default rounded-control border border-border-strong bg-surface-panel px-1.5 text-small text-text-secondary outline-none hover:bg-surface-hover hover:text-text-primary"
    :class="width"
    @change="emit('update:modelValue', ($event.target as HTMLSelectElement).value)"
  >
    <option v-for="option in options" :key="option.value" :value="option.value">
      {{ option.label }}
    </option>
  </select>
</template>
