<script setup lang="ts">
/**
 * Status chip (M5 §1) — 18px, status fill + 1px status border, glyph + label.
 * Colour is NEVER the only signal: every status carries its own glyph, so the
 * eight statuses stay distinguishable at 11px and for colour-blind readers.
 * `compact` collapses to an 18×18 glyph-only chip for dense nested rows; the
 * label then lives in the tooltip.
 */
import { computed } from 'vue';
import WpIcon from './WpIcon.vue';
import type { IconName } from './icons';

export type StatusTone =
  | 'success' | 'error' | 'warning' | 'pending'
  | 'skipped' | 'cancelled' | 'neutral' | 'unsupported';

const props = withDefaults(
  defineProps<{ tone: StatusTone; label?: string; compact?: boolean; title?: string }>(),
  { compact: false },
);

const GLYPH: Record<StatusTone, IconName> = {
  success: 'check',
  error: 'x',
  warning: 'warn',
  pending: 'clock',
  skipped: 'skip',
  cancelled: 'stop',
  neutral: 'dot',
  unsupported: 'quest',
};

const TONE_CLASS: Record<StatusTone, string> = {
  success: 'bg-status-success-bg border-status-success-border text-status-success-text',
  error: 'bg-status-error-bg border-status-error-border text-status-error-text',
  warning: 'bg-status-warning-bg border-status-warning-border text-status-warning-text',
  pending: 'bg-status-pending-bg border-status-pending-border text-status-pending-text',
  skipped: 'bg-status-skipped-bg border-status-skipped-border text-status-skipped-text',
  cancelled: 'bg-status-cancelled-bg border-status-cancelled-border text-status-cancelled-text',
  neutral: 'bg-status-neutral-bg border-status-neutral-border text-status-neutral-text',
  unsupported: 'bg-status-unsupported-bg border-status-unsupported-border text-status-unsupported-text',
};

const text = computed(() => props.label ?? props.tone);
const hint = computed(() => props.title ?? text.value);
</script>

<template>
  <span
    class="inline-flex h-4.5 shrink-0 items-center gap-1 rounded-control border text-small"
    :class="[TONE_CLASS[tone], compact ? 'w-4.5 justify-center' : 'pl-[5px] pr-[7px]']"
    :title="hint"
  >
    <WpIcon :name="GLYPH[tone]" :size="10" />
    <template v-if="!compact">{{ text }}</template>
  </span>
</template>
