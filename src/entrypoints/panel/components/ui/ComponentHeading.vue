<script setup lang="ts">
/**
 * The one heading a component opens with, wherever the panel shows one (M6.5,
 * shared since M6.6): the component icon, its name and short id, then what
 * this view says about it (`what`), and its facts on the right. The same row
 * in every tab, so moving between views never changes how a component reads.
 * Every heading sits on the same band (`surface-band`), so a heading always
 * stands apart from the value boxes under it.
 *
 * `expanded` makes the whole band the toggle of the block under it (a group
 * that collapses): the root becomes a button with a chevron and reports
 * `toggle`. Without it the heading is not interactive.
 */
import { shortId } from '../../viewmodel/format';
import ComponentName from './ComponentName.vue';
import WpIcon from './WpIcon.vue';

const props = withDefaults(
  defineProps<{ name: string | null; id?: string | null; what?: string; expanded?: boolean; disabled?: boolean }>(),
  { id: null, what: undefined, expanded: undefined, disabled: false },
);
const emit = defineEmits<{ toggle: [] }>();
const collapsible = props.expanded !== undefined;
</script>

<template>
  <component
    :is="collapsible ? 'button' : 'div'"
    :type="collapsible ? 'button' : undefined"
    class="flex h-6.5 w-full shrink-0 items-center gap-2 border-b border-border-subtle bg-surface-band px-4 text-left whitespace-nowrap"
    :class="collapsible ? 'wp-focus cursor-default' : ''"
    :aria-expanded="collapsible ? expanded : undefined"
    :disabled="collapsible ? disabled : undefined"
    data-wp-component-heading
    @click="collapsible && emit('toggle')"
  >
    <WpIcon v-if="collapsible" :name="expanded ? 'cd' : 'cr'" :size="12" class="-ml-0.5 text-text-muted" />
    <WpIcon name="component" :size="13" class="text-text-muted" />
    <ComponentName class="font-mono text-body font-semibold" :name="name ?? 'component'" />
    <span v-if="id" class="font-mono text-micro text-text-muted">{{ shortId(id) }}</span>
    <!-- What the view says gives way long before the name does. -->
    <span v-if="what" class="wp-truncate shrink-[100] text-micro text-text-muted">· {{ what }}</span>
    <slot name="facts" />
    <span class="flex-1" />
    <slot name="end" />
  </component>
</template>
