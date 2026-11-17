<script setup lang="ts">
/**
 * The Mask values switch (M6.3 outcome A): a labelled switch in the header's
 * right cluster, accent-toned while on, an icon button when the bar is narrow.
 *
 * The line that it is not a security boundary lives in its popover — shown
 * on hover and focus, and once right after masking is turned on, because
 * that is the moment someone might start trusting it.
 */
import { computed, onBeforeUnmount, ref } from 'vue';
import { useUiStore } from '../stores/ui';
import WpIcon from './ui/WpIcon.vue';

defineProps<{ compact: boolean }>();

const ui = useUiStore();
const on = computed(() => ui.prefs.maskValues);
const hovered = ref(false);
const focused = ref(false);
const announced = ref(false);
let announceTimer: ReturnType<typeof setTimeout> | undefined;

const open = computed(() => hovered.value || focused.value || announced.value);

function toggle(): void {
  const next = !on.value;
  ui.setMaskValues(next);
  clearTimeout(announceTimer);
  announced.value = next;
  if (next) announceTimer = setTimeout(() => (announced.value = false), 4000);
}

onBeforeUnmount(() => clearTimeout(announceTimer));
</script>

<template>
  <span
    class="relative flex shrink-0"
    @mouseenter="hovered = true"
    @mouseleave="hovered = false"
  >
    <button
      v-if="!compact"
      type="button"
      class="wp-focus wp-transition inline-flex h-6.5 cursor-default items-center gap-1.5 whitespace-nowrap rounded-control px-2 text-small"
      :class="
        on
          ? 'bg-surface-selected text-accent-text'
          : 'text-text-muted hover:bg-surface-raised hover:text-text-primary'
      "
      :aria-pressed="on"
      aria-describedby="wp-mask-popover"
      data-wp-mask-toggle
      @click="toggle"
      @focus="focused = true"
      @blur="focused = false"
    >
      <WpIcon :name="on ? 'eyeoff' : 'eye'" :size="14" />
      {{ on ? 'Values masked' : 'Mask values' }}
    </button>
    <button
      v-else
      type="button"
      class="wp-focus wp-transition flex h-6.5 w-6.5 cursor-default items-center justify-center rounded-control"
      :class="
        on
          ? 'bg-surface-selected text-accent-text'
          : 'text-text-muted hover:bg-surface-raised hover:text-text-primary'
      "
      :aria-pressed="on"
      :aria-label="on ? 'Values masked (on)' : 'Mask values (off)'"
      aria-describedby="wp-mask-popover"
      data-wp-mask-toggle
      @click="toggle"
      @focus="focused = true"
      @blur="focused = false"
    >
      <WpIcon :name="on ? 'eyeoff' : 'eye'" :size="14" />
    </button>

    <span
      v-show="open"
      id="wp-mask-popover"
      role="tooltip"
      class="absolute top-[calc(100%+6px)] right-0 z-20 w-[380px] max-w-[calc(100vw-16px)] rounded-popover border border-border-strong bg-surface-raised px-3 py-2.5 text-body leading-[17px] text-text-secondary shadow-popover"
      data-wp-mask-popover
    >
      <span class="mb-1 block font-semibold text-text-primary">Masking hides values on screen only</span>
      It is not a security boundary: the values are still in the Network tab and the console.
      While masked, state can't be edited, copy copies what is shown, and search matches only
      what is shown.
    </span>
  </span>
</template>
