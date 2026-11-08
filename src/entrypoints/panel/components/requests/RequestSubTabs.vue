<script setup lang="ts">
/**
 * The Requests detail's sub-tabs (M6.5, outcome B modernized): the Server
 * tab's strip, each tab with its icon and a count. Changes counts in the diff
 * colours (`~4 +1`); a tab with nothing to show yet (a pending request) is
 * dimmed with no count. Below 400 px of pane the strip becomes one select
 * that keeps the current tab's icon.
 */
import { computed } from 'vue';
import type { RequestDetailTab } from '../../stores/ui';
import type { IconName } from '../ui/icons';
import WpIcon from '../ui/WpIcon.vue';
import { useContainerWidth } from '../ui/use-container-width';

export interface RequestSubTab {
  id: RequestDetailTab;
  label: string;
  icon: IconName;
  /** A kind tint for the icon (`text-kind-server`), or none. */
  tone?: string;
  count?: string | null;
  diff?: { changed: number; added: number; removed: number };
  /** Nothing to show yet (no response). */
  waiting?: boolean;
}

const props = defineProps<{ tabs: RequestSubTab[]; modelValue: RequestDetailTab }>();
const emit = defineEmits<{ 'update:modelValue': [RequestDetailTab] }>();

const SELECT_BELOW = 400;
const { width, bind } = useContainerWidth();
const narrow = computed(() => width.value < SELECT_BELOW);
const current = computed(() => props.tabs.find((tab) => tab.id === props.modelValue) ?? props.tabs[0]);

function onSelect(event: Event): void {
  emit('update:modelValue', (event.target as HTMLSelectElement).value as RequestDetailTab);
}
</script>

<template>
  <div :ref="(el) => bind(el as Element | null)" class="shrink-0 border-b border-border-subtle" data-wp-request-tabs>
    <div
      v-if="!narrow"
      class="flex h-7 items-stretch gap-4 px-3"
      role="tablist"
      aria-label="Request detail"
    >
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        role="tab"
        class="wp-focus flex cursor-default items-center gap-1.5 text-small whitespace-nowrap"
        :class="
          modelValue === tab.id
            ? 'text-accent-text shadow-[inset_0_-2px_0_var(--color-accent)]'
            : tab.waiting
              ? 'text-text-muted'
              : 'text-text-secondary hover:text-text-primary'
        "
        :aria-selected="modelValue === tab.id"
        :data-wp-request-tab="tab.id"
        @click="emit('update:modelValue', tab.id)"
      >
        <WpIcon :name="tab.icon" :size="13" :class="tab.tone" />
        {{ tab.label }}
        <span v-if="tab.diff" class="flex gap-1 font-mono text-micro" data-wp-change-count>
          <span v-if="tab.diff.changed" class="text-status-warning-text">~{{ tab.diff.changed }}</span>
          <span v-if="tab.diff.added" class="text-status-success-text">+{{ tab.diff.added }}</span>
          <span v-if="tab.diff.removed" class="text-status-error-text">−{{ tab.diff.removed }}</span>
          <span v-if="!tab.diff.changed && !tab.diff.added && !tab.diff.removed" class="text-text-muted">0</span>
        </span>
        <span v-else-if="tab.count !== undefined && tab.count !== null" class="font-mono text-micro text-text-muted">{{
          tab.count
        }}</span>
      </button>
    </div>
    <label v-else class="flex h-7 items-center gap-2 px-2 text-small">
      <WpIcon v-if="current" :name="current.icon" :size="13" :class="current.tone" />
      <span class="sr-only">Request detail</span>
      <select
        class="wp-focus min-w-0 flex-1 rounded-control border border-border-strong bg-surface-panel px-1 text-small text-text-primary"
        :value="modelValue"
        data-wp-request-tab-select
        @change="onSelect"
      >
        <option v-for="tab in tabs" :key="tab.id" :value="tab.id">
          {{ tab.label }}{{ tab.count ? ` · ${tab.count}` : '' }}
        </option>
      </select>
    </label>
  </div>
</template>
