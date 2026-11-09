<script setup lang="ts">
/**
 * The one heading a component opens with, wherever the panel shows one (M6.5,
 * shared since M6.6): the component icon, its name and short id, then what
 * this view says about it (`what`), and its facts on the right. The same row
 * in every tab, so moving between views never changes how a component reads.
 * Every heading sits on the same band (`surface-band`), so a heading always
 * stands apart from the value boxes under it.
 */
import { shortId } from '../../viewmodel/format';
import WpIcon from './WpIcon.vue';

withDefaults(defineProps<{ name: string | null; id?: string | null; what?: string }>(), {
  id: null,
  what: undefined,
});
</script>

<template>
  <div
    class="flex h-6.5 shrink-0 items-center gap-2 border-b border-border-subtle bg-surface-band px-3 whitespace-nowrap"
    data-wp-component-heading
  >
    <WpIcon name="component" :size="13" class="text-text-muted" />
    <span class="wp-truncate font-mono text-body font-semibold">{{ name ?? 'component' }}</span>
    <span v-if="id" class="font-mono text-micro text-text-muted">{{ shortId(id) }}</span>
    <span v-if="what" class="wp-truncate text-micro text-text-muted">· {{ what }}</span>
    <slot name="facts" />
    <span class="flex-1" />
    <slot name="end" />
  </div>
</template>
