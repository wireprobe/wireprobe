<script setup lang="ts">
/** Search field (M5 §2/§3/§4) — inset, 24px, with a clear affordance once it
 * carries a value. Filtering never changes selection; it only changes what is
 * listed. */
import WpIcon from './WpIcon.vue';

const props = withDefaults(
  defineProps<{ modelValue: string; placeholder: string; width?: string }>(),
  { width: 'w-full' },
);
const emit = defineEmits<{ 'update:modelValue': [string] }>();
</script>

<template>
  <div
    class="inline-flex h-7 items-center gap-1.5 rounded-[6px] border border-border-subtle bg-surface-panel px-2.5 focus-within:border-border-focus"
    :class="width"
  >
    <WpIcon name="search" :size="12" class="text-text-muted" />
    <input
      :value="modelValue"
      :placeholder="placeholder"
      :aria-label="placeholder"
      type="search"
      class="min-w-0 flex-1 bg-transparent font-mono text-small text-text-primary outline-none placeholder:font-ui placeholder:text-text-muted"
      @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
    />
    <button
      v-if="props.modelValue !== ''"
      type="button"
      class="wp-focus cursor-default text-text-muted hover:text-text-primary"
      aria-label="Clear filter"
      title="Clear filter"
      @click="emit('update:modelValue', '')"
    >
      <WpIcon name="x" :size="10" />
    </button>
  </div>
</template>
