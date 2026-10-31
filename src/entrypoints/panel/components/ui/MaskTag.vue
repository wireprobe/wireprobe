<script setup lang="ts">
/** "values masked" — on the header of every section that shows captured values. */
import WpIcon from './WpIcon.vue';
</script>

<template>
  <span
    class="inline-flex h-4 shrink-0 items-center gap-1 rounded-badge border border-status-warning-border px-[5px] font-ui text-micro font-normal normal-case tracking-normal text-status-warning-text"
    data-wp-mask-tag
  >
    <WpIcon name="eyeoff" :size="10" />values masked
  </span>
</template>
