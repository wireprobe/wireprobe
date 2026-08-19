<script setup lang="ts">
/**
 * Toggle switch (M5 §1) — 24×14 capsule track, true-circle knob. The only
 * capsule radius in the system; everything else is 2/3/4/6.
 */
const props = withDefaults(
  defineProps<{ modelValue: boolean; label: string; disabled?: boolean }>(),
  { disabled: false },
);
const emit = defineEmits<{ 'update:modelValue': [boolean] }>();
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="modelValue"
    :aria-label="label"
    :title="label"
    :disabled="disabled"
    class="wp-focus wp-transition relative inline-block h-3.5 w-6 shrink-0 cursor-default rounded-[7px] border disabled:cursor-not-allowed"
    :class="[
      modelValue ? 'border-accent bg-accent' : 'border-border-strong bg-surface-inset',
      disabled ? 'border-border-subtle opacity-55' : '',
    ]"
    @click="!props.disabled && emit('update:modelValue', !props.modelValue)"
  >
    <span
      class="wp-transition absolute top-px block h-2.5 w-2.5 rounded-full"
      :class="[
        modelValue ? 'left-[11px] bg-surface-panel' : 'left-px',
        modelValue ? '' : disabled ? 'bg-text-disabled' : 'bg-text-muted',
      ]"
    />
  </button>
</template>
