<script setup lang="ts">
/**
 * A list's two-line row (fresh look, Studio): a card on the list's soft
 * surface. The first line leads with what happened (`title`) and a number on
 * the right (`aside`); the second says where (`meta`) and how it ended
 * (`metaAside`). The row picked lifts onto the panel surface with a border
 * and the accent bar. Attributes (data-wp-row, tabindex, click) land on the
 * button itself.
 */
import { panelFrame } from './panel-frame';

defineProps<{ active: boolean }>();
</script>

<template>
  <button
    type="button"
    class="wp-focus wp-transition mx-2 my-0.5 grid w-[calc(100%-16px)] cursor-default grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 rounded-card border px-2.5 text-left"
    :class="[
      panelFrame.short ? 'py-1' : 'py-2',
      active
        ? 'border-border-subtle bg-surface-panel shadow-[inset_3px_0_0_var(--color-accent)]'
        : 'border-transparent hover:bg-surface-panel',
    ]"
    :aria-current="active ? 'true' : undefined"
  >
    <span class="wp-truncate min-w-0 font-mono text-body font-semibold" data-wp-item-title><slot name="title" /></span>
    <span class="flex items-center justify-end gap-1 font-mono text-small tabular-nums whitespace-nowrap"><slot name="aside" /></span>
    <span class="wp-truncate min-w-0 font-mono text-small text-text-muted" data-wp-item-meta><slot name="meta" /></span>
    <span class="flex items-center justify-end gap-1 font-mono text-micro tabular-nums whitespace-nowrap"><slot name="meta-aside" /></span>
  </button>
</template>
