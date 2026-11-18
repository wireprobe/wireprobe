<script setup lang="ts" generic="T extends string">
/**
 * A detail's sub-tabs (M6.5 outcome B modernized; shared since M6.6): each tab
 * with its icon and a count, in the side rail's language laid on its side —
 * a soft pill per tab, the current one filled with the selection surface in
 * the accent ink, never an underline. A diff count reads in the diff colours
 * (`~4 +1`); a tab with nothing to show yet is dimmed. Below 400 px of pane
 * the strip becomes one select that keeps the current tab's icon. A short
 * panel keeps the pills and gives up their height.
 *
 * `name` keeps each detail's selectors its own: `data-wp-<name>-tabs` on the
 * strip, `data-wp-<name>-tab="<id>"` on a tab, `data-wp-<name>-tab-select`
 * on the narrow select.
 */
import { computed } from 'vue';
import type { IconName } from './icons';
import { panelFrame } from './panel-frame';
import WpIcon from './WpIcon.vue';
import { useContainerWidth } from './use-container-width';

export interface SubTab<Id extends string = string> {
  id: Id;
  label: string;
  icon: IconName;
  /** A kind tint for the icon (`text-kind-server`), or none. */
  tone?: string;
  count?: string | null;
  diff?: { changed: number; added: number; removed: number };
  /** Nothing to show yet. */
  waiting?: boolean;
}

const props = defineProps<{ tabs: SubTab<T>[]; modelValue: T; label: string; name: string }>();
const emit = defineEmits<{ 'update:modelValue': [T] }>();

const SELECT_BELOW = 400;
const { width, bind } = useContainerWidth();
const narrow = computed(() => width.value < SELECT_BELOW);
const current = computed(() => props.tabs.find((tab) => tab.id === props.modelValue) ?? props.tabs[0]);

const stripAttr = computed(() => ({ [`data-wp-${props.name}-tabs`]: '' }));
const tabAttr = (id: T) => ({ [`data-wp-${props.name}-tab`]: id });
const selectAttr = computed(() => ({ [`data-wp-${props.name}-tab-select`]: '' }));

function onSelect(event: Event): void {
  emit('update:modelValue', (event.target as HTMLSelectElement).value as T);
}
</script>

<template>
  <div :ref="(el) => bind(el as Element | null)" class="shrink-0 border-b border-border-subtle" v-bind="stripAttr">
    <!-- The pills start 8 px in, so their labels sit on the content's 16 px gutter. -->
    <div
      v-if="!narrow"
      class="flex items-center gap-1 px-2"
      :class="panelFrame.short ? 'py-1' : 'py-1.5'"
      role="tablist"
      :aria-label="label"
    >
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        role="tab"
        class="wp-focus wp-transition flex cursor-default items-center gap-1.5 rounded-card px-2 text-body font-medium whitespace-nowrap"
        :class="[
          panelFrame.short ? 'min-h-6' : 'min-h-7.5',
          modelValue === tab.id
            ? 'bg-surface-selected text-accent-text'
            : tab.waiting
              ? 'text-text-muted hover:bg-surface-raised'
              : 'text-text-secondary hover:bg-surface-raised hover:text-text-primary',
        ]"
        :aria-selected="modelValue === tab.id"
        v-bind="tabAttr(tab.id)"
        @click="emit('update:modelValue', tab.id)"
      >
        <!-- The current tab's icon takes the accent ink with its label, as in the rail. -->
        <WpIcon :name="tab.icon" :size="14" :class="modelValue === tab.id ? '' : tab.tone" />
        {{ tab.label }}
        <span v-if="tab.diff" class="flex gap-1 font-mono text-micro" data-wp-change-count>
          <span v-if="tab.diff.changed" class="text-status-warning-text">~{{ tab.diff.changed }}</span>
          <span v-if="tab.diff.added" class="text-status-success-text">+{{ tab.diff.added }}</span>
          <span v-if="tab.diff.removed" class="text-status-error-text">−{{ tab.diff.removed }}</span>
          <span v-if="!tab.diff.changed && !tab.diff.added && !tab.diff.removed" class="text-text-muted">0</span>
        </span>
        <span
          v-else-if="tab.count !== undefined && tab.count !== null"
          class="font-mono text-micro tabular-nums"
          :class="modelValue === tab.id ? 'text-accent-text' : 'text-text-muted'"
          >{{ tab.count }}</span
        >
      </button>
    </div>
    <label v-else class="flex h-8 items-center gap-2 px-3 text-small">
      <WpIcon v-if="current" :name="current.icon" :size="13" :class="current.tone" />
      <span class="sr-only">{{ label }}</span>
      <select
        class="wp-focus min-w-0 flex-1 rounded-control border border-border-strong bg-surface-panel px-1 text-small text-text-primary"
        :value="modelValue"
        v-bind="selectAttr"
        @change="onSelect"
      >
        <option v-for="tab in tabs" :key="tab.id" :value="tab.id">
          {{ tab.label }}{{ tab.count ? ` · ${tab.count}` : '' }}
        </option>
      </select>
    </label>
  </div>
</template>
