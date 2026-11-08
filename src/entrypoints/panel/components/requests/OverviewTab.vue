<script setup lang="ts">
/**
 * Overview (M6.5, outcome B modernized): the request at a glance, one section
 * per component under the shared heading — as Changes, Server and Response
 * stack theirs. Several components in one request happen when Livewire pools
 * commits (listeners answering one event, say); rare in the field.
 */
import { computed } from 'vue';
import type { CompanionDataEvent } from '../../../../protocol';
import type { ComponentChanges, QuerySummary } from '../../viewmodel/request-detail';
import type { RequestRow } from '../../viewmodel/requests';
import OverviewComponent from './OverviewComponent.vue';
import type { RequestDetailTab } from '../../stores/ui';

const props = defineProps<{
  row: RequestRow;
  companion: CompanionDataEvent | null;
  changes: ComponentChanges[];
  queries: QuerySummary | null;
  masked: boolean;
}>();
const emit = defineEmits<{ jump: [RequestDetailTab] }>();

const entries = computed(() => props.row.start?.entries ?? []);
</script>

<template>
  <div class="min-h-0 flex-1 overflow-auto" data-wp-overview>
    <p v-if="entries.length === 0" class="px-3 py-2 text-small text-text-muted">The request's start was not captured; nothing to show.</p>
    <OverviewComponent
      v-for="(entry, i) in entries"
      :key="`${row.requestId}-c${i}`"
      :row="row"
      :entry="entry"
      :index="i"
      :count="entries.length"
      :companion="companion"
      :changes="changes"
      :queries="entries.length === 1 ? queries : null"
      :masked="masked"
      @jump="emit('jump', $event)"
    />
  </div>
</template>
