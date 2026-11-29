<script setup lang="ts">
/** Segmented control (M5 §3/§4) — relative↔absolute time, and the theme
 * choice in Diagnostics. Two or three options; never a substitute for a dropdown. */
defineProps<{ options: { value: string; label: string }[]; modelValue: string; label: string }>();
const emit = defineEmits<{ 'update:modelValue': [string] }>();
</script>

<template>
  <div
    class="wp-focus inline-flex h-5.5 shrink-0 rounded-control border border-border-strong bg-surface-inset p-px"
    role="group"
    :aria-label="label"
  >
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      :aria-pressed="modelValue === option.value"
      class="wp-focus wp-transition flex cursor-default items-center rounded-badge px-[9px] text-small"
      :class="
        modelValue === option.value
          ? 'bg-surface-raised text-text-primary shadow-[0_0_0_1px_var(--color-border-strong)]'
          : 'text-text-secondary hover:text-text-primary'
      "
      @click="emit('update:modelValue', option.value)"
    >
      {{ option.label }}
    </button>
  </div>
</template>
