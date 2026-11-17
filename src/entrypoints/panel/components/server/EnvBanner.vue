<script setup lang="ts">
/**
 * The environment warning (M6.3 §1): the companion is emitting outside a
 * local environment — for this account, on this page. Named exactly as the
 * server reported it, so it never becomes invisible infrastructure.
 */
import WpIcon from '../ui/WpIcon.vue';

defineProps<{ env: string }>();
</script>

<template>
  <div
    class="flex min-h-6.5 shrink-0 items-center gap-2 border-b border-status-warning-border bg-status-warning-bg px-4 py-1 text-small text-status-warning-text"
    role="status"
    data-wp-env-banner
  >
    <WpIcon name="warn" :size="12" />
    <span class="wp-truncate"
      ><b class="font-semibold">{{ env }}</b> — the server reports a non-local environment</span
    >
  </div>
</template>
