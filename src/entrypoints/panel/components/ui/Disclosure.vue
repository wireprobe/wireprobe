<script setup lang="ts">
/**
 * A named disclosure: supporting detail kept one click away (a query's
 * bindings, the method form, the longer explanation of an action).
 *
 * The panel's own chevron and focus ring, never the browser's `<details>`
 * marker. Its open state lives in the UI store by `name`, like every other
 * expansion in the panel, so it holds while the selection moves — open the
 * bindings once and walk the queries — and until the user closes it.
 * `defaultOpen` is where it starts when the user has not chosen.
 *
 * Closed, the body is not rendered.
 */
import { computed } from 'vue';
import { useUiStore } from '../../stores/ui';
import WpIcon from './WpIcon.vue';

const props = withDefaults(
  defineProps<{
    name: string;
    label: string;
    defaultOpen?: boolean;
    /** A secondary explanation: muted and in the regular weight. */
    quiet?: boolean;
  }>(),
  { defaultOpen: false, quiet: false },
);

const ui = useUiStore();
const open = computed(() => ui.isDisclosureOpen(props.name, props.defaultOpen));
</script>

<template>
  <div :data-wp-disclosure="name" :data-wp-open="open ? '' : undefined">
    <button
      type="button"
      class="wp-focus flex w-full min-w-0 cursor-default items-center gap-1.5 rounded-control text-left text-body"
      :class="quiet ? 'min-h-6 text-text-muted hover:text-text-secondary' : 'min-h-8 font-semibold text-text-primary'"
      :aria-expanded="open"
      data-wp-disclosure-toggle
      @click="ui.setDisclosure(name, !open)"
    >
      <WpIcon :name="open ? 'cd' : 'cr'" :size="12" class="-ml-0.5 shrink-0 text-text-muted" />
      <slot name="icon" />
      <span class="min-w-0">{{ label }}</span>
      <span v-if="$slots.meta" class="shrink-0 text-small font-normal whitespace-nowrap text-text-muted"
        ><slot name="meta"
      /></span>
    </button>
    <div v-if="open" data-wp-disclosure-body><slot /></div>
  </div>
</template>
