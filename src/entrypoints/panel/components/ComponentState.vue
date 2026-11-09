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
import { panel } from '../port';
import { useConnectionStore } from '../stores/connection';
import { useUiStore } from '../stores/ui';
import { canDispatchCommands } from '../viewmodel/editing';
import { filterStateTree } from '../viewmodel/state-filter';
import type { UncommittedMarks } from '../viewmodel/uncommitted';
import StateNode from './StateNode.vue';
import ValidationLines from './ValidationLines.vue';
import EnvBanner from './server/EnvBanner.vue';
import { useMirrorStore } from '../stores/mirror';
import { attachValidation, latestValidation } from '../viewmodel/validation';
import { isNonLocalEnv } from '../viewmodel/server';
import IconButton from './ui/IconButton.vue';
import SearchField from './ui/SearchField.vue';
import MaskTag from './ui/MaskTag.vue';

const props = defineProps<{
  component: ComponentSnapshot;
  uncommitted: UncommittedMarks | null;
}>();

const ui = useUiStore();
const connection = useConnectionStore();
const mirror = useMirrorStore();

/**
 * Validation errors from the newest companion payload that reported this
 * component (decision H). No companion, no section — not an empty shell.
 */
const validation = computed(() => {
  if (!mirror.companionObserved) return null;
  const latest = latestValidation(mirror.events, props.component.id);
  if (latest === null || latest.entries.length === 0) return null;
  return {
    ...attachValidation(props.component.state, latest.entries, latest.truncated),
    count: latest.entries.length,
  };
});
const serverEnv = computed(() => mirror.companion?.app?.env);

const canDispatch = computed(() => canDispatchCommands(connection.status, connection.syncing));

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
  <EnvBanner v-if="validation && isNonLocalEnv(serverEnv)" :env="serverEnv" />
  <!-- The State tab's toolbar (M6.6): the tab names the view, so the row
       carries only its facts and its controls. -->
  <div
    class="flex min-h-7 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-border-subtle px-3 py-1"
    data-wp-state-toolbar
  >
    <span class="text-micro tabular-nums text-text-muted">{{ meta }}</span>
    <MaskTag v-if="ui.prefs.maskValues" />
    <span
      v-if="validation"
      class="shrink-0 text-micro text-status-error-text"
      title="Validation errors the companion reported for this component's last request"
      data-wp-validation-count
      >· {{ validation.count }} validation
      {{ validation.count === 1 ? 'error' : 'errors' }}{{ validation.truncated ? ' listed' : '' }}</span
    >
    <!-- Never a chip: a filled chip in a section header reads as a status
         outcome, and these values have no outcome yet. -->
    <span
      v-if="uncommitted && uncommitted.values > 0"
      class="text-micro text-status-warning-text"
      title="changed here and not sent to the server yet"
      >· {{ uncommitted.values }} uncommitted
      {{ uncommitted.values === 1 ? 'value' : 'values' }}</span
    >
    <span
      v-if="ui.prefs.maskValues"
      class="wp-truncate text-micro font-normal text-text-muted"
      data-wp-edit-off
      >editing is off while values are masked</span
    >
    <span class="ml-auto flex items-center gap-1">
      <SearchField
        v-model="ui.stateFilter"
        :placeholder="ui.prefs.maskValues ? 'Filter names (values masked)' : 'Filter properties…'"
        width="w-40"
      />
      <!-- Not the header's Refresh: that one COMMITS, and committing sends the
           uncommitted values a reader came here to look at (M5.1 finding 3).
           This one only reads, so it sits beside the filter, where the Alpine
           section's Re-read already is (ADR-0007 §2). -->
      <IconButton
        icon="refresh"
        label="Re-read state now — reads the page, sends nothing"
        :disabled="!canDispatch"
        @click="panel.recapture(component.id)"
      />
      <IconButton
        icon="info"
        :active="ui.stateExplainerOpen"
        label="What keeps these values current"
        @click="ui.toggleStateExplainer()"
      />
      <slot name="toolbar-end" />
    </span>
  </div>

  <div class="min-h-0 flex-1 overflow-auto py-1 pl-2">
    <!-- What freshness DEPENDS ON — never a claim about the value on screen.
         A missed trigger cannot be detected from here, so an indicator would
         be a guess dressed as a fact (ADR-0007 §3). -->
    <div
      v-if="ui.stateExplainerOpen"
      class="mb-2 mr-2 rounded-card border border-border-subtle px-2 py-1.5"
    >
      <p class="text-small leading-[1.45] text-text-secondary">
        These are current client values, read locally through
        <span class="font-mono">$wire</span> — never from the server, and never by
        sending anything to it.
      </p>
      <p class="mt-1.5 text-small leading-[1.45] text-text-secondary">
        They are re-read after a commit, after an interaction inside this component
        that its own markup declares, and when the value itself changes — this
        component's state is subscribed to while you have it selected, so a widget
        behind <span class="font-mono">wire:ignore</span> writing through
        <span class="font-mono">$wire.set</span> is seen without a request.
      </p>
      <p class="mt-1.5 text-small leading-[1.45] text-text-secondary">
        The subscription needs Alpine, which Livewire ships; without it the first
        two triggers are what you have. Press Re-read to read this component again
        at any time — it sends nothing.
      </p>
    </div>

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

    <!-- Keys that name no property (a computed name, a custom key), under
         their own key, at the top — never dropped. -->
    <div
      v-if="validation && validation.unmatched.length > 0"
      class="mb-1 mr-2 px-1"
      data-wp-validation-unmatched
    >
      <p class="text-micro text-text-muted">validation · keys with no matching property</p>
      <ValidationLines :entries="validation.unmatched" :masked="ui.prefs.maskValues" show-key />
    </div>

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
      :validation="validation?.byPath"
      :filter="filter ?? undefined"
    />
  </div>
</template>
