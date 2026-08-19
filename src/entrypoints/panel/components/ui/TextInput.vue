<script setup lang="ts">
/** Monospace text input (M5 §2) — identifiers and JSON only, never prose. */
withDefaults(
  defineProps<{
    modelValue: string;
    placeholder?: string;
    label: string;
    /** Stable hook for tests and for browser autofill suppression. */
    name?: string;
    invalid?: boolean;
    demoted?: boolean;
  }>(),
  { placeholder: '', invalid: false, demoted: false },
);
const emit = defineEmits<{ 'update:modelValue': [string]; submit: [] }>();
</script>

<template>
  <input
    :value="modelValue"
    :name="name"
    :placeholder="placeholder"
    :aria-label="label"
    class="wp-focus-inset wp-focus wp-transition h-6 w-full min-w-0 rounded-control border bg-surface-inset px-2 font-mono text-small outline-none"
    :class="[
      invalid ? 'border-status-error-text' : 'border-border-strong focus:border-border-focus',
      demoted ? 'border-border-subtle text-text-muted' : 'text-text-primary',
    ]"
    @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
    @keyup.enter="emit('submit')"
  />
</template>
