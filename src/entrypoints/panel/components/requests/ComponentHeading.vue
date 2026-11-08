<script setup lang="ts">
/**
 * The one heading every Requests sub-tab opens a component with (M6.5): the
 * component icon, its name and short id, then what this sub-tab says about it
 * (`what`), and its facts on the right. The same row in Overview, Changes,
 * Server and Response, so moving between sub-tabs never changes the frame.
 * Every heading sits on a band: neutral by default, and the faint server band
 * (`tone="server"`) where the facts came from the companion, so blue keeps
 * meaning "from the server" — colour coding, not a different heading.
 */
import { shortId } from '../../viewmodel/format';
import WpIcon from '../ui/WpIcon.vue';

withDefaults(defineProps<{ name: string | null; id?: string | null; what?: string; tone?: 'server' | null }>(), {
  id: null,
  what: undefined,
  tone: null,
});
</script>

<template>
  <div
    class="flex h-6.5 shrink-0 items-center gap-2 border-b border-border-subtle px-3 whitespace-nowrap"
    :class="tone === 'server' ? 'bg-kind-server-tint' : 'bg-surface-inset'"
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
