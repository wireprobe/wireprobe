<script setup lang="ts">
/**
 * A banner as one full-bleed strip above the content it qualifies (M6.6): the
 * same treatment the environment warning has, for a warning, an error, an
 * info notice and the calm `degraded` note. A tone is always a fill here —
 * the strip is severity, never a label. Notices inside a scroll stay inset
 * boxes (`CalloutBanner`).
 */
import WpIcon from './WpIcon.vue';
import type { IconName } from './icons';
import type { CalloutTone } from './types';

defineProps<{ tone: CalloutTone; icon?: IconName }>();

const GLYPH: Record<CalloutTone, IconName> = { info: 'info', warning: 'warn', error: 'x', degraded: 'info' };
const SHELL: Record<CalloutTone, string> = {
  info: 'border-status-pending-border bg-status-pending-bg text-text-primary',
  warning: 'border-status-warning-border bg-status-warning-bg text-text-primary',
  error: 'border-status-error-border bg-status-error-bg text-text-primary',
  degraded: 'border-border-subtle bg-surface-inset text-text-secondary',
};
const ICON: Record<CalloutTone, string> = {
  info: 'text-status-pending-text',
  warning: 'text-status-warning-text',
  error: 'text-status-error-text',
  degraded: 'text-text-muted',
};
</script>

<template>
  <div class="flex min-h-6 shrink-0 items-start gap-2 border-b px-4 py-1 text-small leading-4" :class="SHELL[tone]" role="status" data-wp-banner>
    <WpIcon :name="icon ?? GLYPH[tone]" :size="12" class="mt-0.5" :class="ICON[tone]" />
    <span class="min-w-0"><slot /></span>
  </div>
</template>
