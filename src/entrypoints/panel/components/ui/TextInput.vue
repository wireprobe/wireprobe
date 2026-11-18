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
    /** A form's own field, where there is room for a taller one. */
    roomy?: boolean;
  }>(),
  { placeholder: '', invalid: false, demoted: false, roomy: false },
);
const emit = defineEmits<{ 'update:modelValue': [string]; submit: [] }>();
</script>

<template>
  <input
    :value="modelValue"
    :name="name"
    :placeholder="placeholder"
    :aria-label="label"
    class="wp-focus-inset wp-focus wp-transition w-full min-w-0 rounded-control border bg-surface-inset px-2 font-mono text-small outline-none"
    :class="[
      roomy ? 'h-8' : 'h-6',
      invalid ? 'border-status-error-text' : 'border-border-strong focus:border-border-focus',
      demoted ? 'border-border-subtle text-text-muted' : 'text-text-primary',
    ]"
    @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
    @keyup.enter="emit('submit')"
  />
</template>
