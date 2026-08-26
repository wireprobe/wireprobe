<script setup lang="ts">
/**
 * The selected component's Livewire state (M3; filtered in the M5.2 follow-up).
 *
 * Extracted so it can sit either in the stacked split above Alpine scopes or
 * alone in the column — it was written twice for those two cases, and a
 * section with a filter in it is not a thing to keep two copies of.
 *
 * The filter matches property names at any depth, because on a real form the
 * values worth finding live inside one `form` object with fifty keys in it.
 * It mirrors the Alpine section's filter exactly: matches are shown where they
 * live, the containers on the way are opened and demoted, and the counts on
 * container rows stay the real ones.
 */
import { computed } from 'vue';
import type { ComponentSnapshot } from '../../../protocol';
import { isSerializedStub, joinPath } from '../../../shared/serialization';
import { useUiStore } from '../stores/ui';
import { filterStateTree } from '../viewmodel/state-filter';
import type { UncommittedMarks } from '../viewmodel/uncommitted';
import StateNode from './StateNode.vue';
import SearchField from './ui/SearchField.vue';
import SectionHeader from './ui/SectionHeader.vue';

const props = defineProps<{
  component: ComponentSnapshot;
  uncommitted: UncommittedMarks | null;
}>();

const ui = useUiStore();

const entries = computed(() => Object.entries(props.component.state));
const filter = computed(() =>
  filterStateTree(props.component.state, ui.stateFilter, isSerializedStub),
);
const visible = computed(() => {
  const active = filter.value;
  if (active === null) return entries.value;
  return entries.value.filter(([key]) => active.visible.has(joinPath('', key)));
});
const meta = computed(
  () => `${entries.value.length} ${entries.value.length === 1 ? 'property' : 'properties'}`,
);
</script>

<template>
  <SectionHeader title="State" :meta="meta">
    <!-- Never a chip: a filled chip in a section header reads as a status
         outcome, and these values have no outcome yet. -->
    <span
      v-if="uncommitted && uncommitted.values > 0"
      class="text-micro text-status-warning-text"
      title="changed here and not sent to the server yet"
      >· {{ uncommitted.values }} uncommitted
      {{ uncommitted.values === 1 ? 'value' : 'values' }}</span
    >
    <span class="ml-auto flex items-center gap-1">
      <SearchField
        v-model="ui.stateFilter"
        placeholder="Filter properties…"
        width="w-40"
      />
    </span>
  </SectionHeader>

  <div class="min-h-0 flex-1 overflow-auto py-1 pl-2">
    <p v-if="entries.length === 0" class="px-1 py-2 text-body text-text-secondary">
      No state captured for this component yet.
    </p>
    <p v-else-if="visible.length === 0" class="px-1 py-2 text-body text-text-secondary">
      No property matches “{{ ui.stateFilter }}”.
    </p>
    <p v-else-if="filter && filter.hidden > 0" class="px-1 pb-1 text-micro text-text-muted">
      {{ filter.hidden }} {{ filter.hidden === 1 ? 'property' : 'properties' }} hidden by the
      filter.
    </p>

    <StateNode
      v-for="[key, value] in visible"
      :key="key"
      :component-id="component.id"
      :name="key"
      :path="joinPath('', key)"
      :value="value"
      :badges="component.badges"
      :depth="0"
      :uncommitted="uncommitted?.counts"
      :filter="filter ?? undefined"
    />
  </div>
</template>
