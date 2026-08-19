<script setup lang="ts">
/**
 * Callout banner (M5 §1). `degraded` is deliberately NOT a warning tone:
 * capture-budget and retention notices are frequent and normal, so they get
 * the calm inset treatment and stay clearly distinct from a failure.
 */
import WpIcon from './WpIcon.vue';
import type { IconName } from './icons';

export type CalloutTone = 'info' | 'warning' | 'error' | 'degraded';

defineProps<{ tone: CalloutTone }>();

const GLYPH: Record<CalloutTone, IconName> = {
  info: 'info',
  warning: 'warn',
  error: 'x',
  degraded: 'info',
};

const SHELL: Record<CalloutTone, string> = {
  info: 'bg-status-pending-bg border border-status-pending-border',
  warning: 'bg-status-warning-bg border border-status-warning-border',
  error: 'bg-status-error-bg border border-status-error-border',
  degraded: 'bg-surface-inset',
};

const ICON: Record<CalloutTone, string> = {
  info: 'text-status-pending-text',
  warning: 'text-status-warning-text',
  error: 'text-status-error-text',
  degraded: 'text-text-muted',
};

const BODY: Record<CalloutTone, string> = {
  info: 'text-text-primary',
  warning: 'text-text-primary',
  error: 'text-text-primary',
  degraded: 'text-text-secondary',
};
</script>

<template>
  <div class="flex gap-2 rounded-card px-2.5 py-[7px]" :class="SHELL[tone]">
    <WpIcon :name="GLYPH[tone]" :size="13" class="mt-px" :class="ICON[tone]" />
    <span class="text-small leading-[1.45]" :class="BODY[tone]"><slot /></span>
  </div>
</template>
