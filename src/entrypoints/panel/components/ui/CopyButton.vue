<script setup lang="ts">
/**
 * Copy affordance (M5 §2) — idle · hover · copied (reverts after 1.2s).
 * The write runs synchronously inside the click handler so the execCommand
 * fallback still sits inside the user gesture (see ../clipboard.ts).
 */
import { onBeforeUnmount, ref } from 'vue';
import { copyText } from '../../clipboard';
import WpIcon from './WpIcon.vue';

const props = withDefaults(
  defineProps<{
    value: string;
    label: string;
    size?: number;
    /** Renders a link-style labelled affordance instead of a bare glyph. */
    text?: string;
  }>(),
  { size: 11 },
);

const state = ref<'idle' | 'copied' | 'failed'>('idle');
let revert: ReturnType<typeof setTimeout> | undefined;

onBeforeUnmount(() => clearTimeout(revert));

function copy(): void {
  void copyText(props.value).then((outcome) => {
    state.value = outcome === 'copied' ? 'copied' : 'failed';
    clearTimeout(revert);
    revert = setTimeout(() => (state.value = 'idle'), 1200);
  });
}
</script>

<template>
  <button
    type="button"
    :title="label"
    :aria-label="label"
    class="wp-focus wp-transition inline-flex h-4.5 shrink-0 cursor-default items-center gap-[3px] rounded-control px-1"
    :class="
      state === 'copied'
        ? 'text-status-success-text'
        : state === 'failed'
          ? 'text-status-error-text'
          : text
          ? 'text-text-link hover:underline'
          : 'text-text-muted hover:bg-surface-hover hover:text-text-primary'
    "
    @click="copy"
  >
    <WpIcon :name="state === 'copied' ? 'check' : state === 'failed' ? 'x' : 'copy'" :size="size" />
    <span v-if="state !== 'idle'" class="text-micro">{{
      state === 'copied' ? 'Copied' : 'Copy failed'
    }}</span>
    <span v-else-if="text" class="text-small">{{ text }}</span>
  </button>
</template>
