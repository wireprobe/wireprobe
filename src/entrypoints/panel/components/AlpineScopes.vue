<script setup lang="ts">
/**
 * The Alpine scopes section (M5.2 §4).
 *
 * Moved out of the 330px rail and under State at full width, because a scope
 * label is a CSS selector and a selector needs room to be read. On a page
 * composed from Blade partials this forest is the page's own decomposition —
 * one `x-data` per partial, which Livewire cannot see because `@include` is
 * not a component boundary — so it renders as a tree, not a list of cards.
 *
 * The §6 disclosures moved behind the info toggle the page-scan strip already
 * established. They are right, and they are read once; four permanent lines
 * above the data cost more than they give after that.
 */
import { computed, watch } from 'vue';
import type { AlpineScopeForest } from '../../../protocol';
import { ALPINE_COMPONENT_MAX_BYTES } from '../../../shared/alpine';
import { panel } from '../port';
import { useConnectionStore } from '../stores/connection';
import { useUiStore } from '../stores/ui';
import { canDispatchCommands } from '../viewmodel/editing';
import { bytes } from '../viewmodel/format';
import { scopeDepth, scopeRows, wireBindingOf } from '../viewmodel/alpine';
import AlpineScopeRow from './AlpineScopeRow.vue';
import CalloutBanner from './ui/CalloutBanner.vue';
import IconButton from './ui/IconButton.vue';
import SearchField from './ui/SearchField.vue';
import SectionHeader from './ui/SectionHeader.vue';
import WpIcon from './ui/WpIcon.vue';

const props = defineProps<{ componentId: string; forest: AlpineScopeForest }>();

const ui = useUiStore();
const connection = useConnectionStore();

const budget = computed(() => bytes(ALPINE_COMPONENT_MAX_BYTES));
const canDispatch = computed(() => canDispatchCommands(connection.status, connection.syncing));

const rows = computed(() =>
  scopeRows(props.forest, {
    query: ui.alpineFilter,
    isCollapsed: (key) => ui.isScopeCollapsed(key),
  }),
);
const allKeys = computed(() => props.forest.scopes.map((scope) => scope.key));
/** How deep the tree goes. "8 of 9 nested" said almost nothing; the number of
 * LEVELS is the shape a reader is about to scroll through. */
const levels = computed(() =>
  props.forest.scopes.reduce(
    (deepest, scope) => Math.max(deepest, scopeDepth(props.forest.scopes, scope.index) + 1),
    0,
  ),
);
const totalBytes = computed(() =>
  props.forest.scopes.reduce((sum, scope) => sum + scope.size, 0),
);
const omitted = computed(
  () => props.forest.scopes.filter((scope) => scope.data === undefined).length,
);
/** Only a filter hides a scope from the count — a collapsed subtree is folded,
 * not hidden, and saying otherwise reported "3 scopes hidden by the filter"
 * with an empty filter box. */
const filteredAway = computed(() =>
  ui.alpineFilter.trim() === '' ? 0 : props.forest.scopes.length - rows.value.length,
);
/** The boundary fact §3.2 asks for, stated once rather than per scope. */
const boundTo = computed(() => wireBindingOf(props.forest));

const meta = computed(() => {
  const parts = [`${props.forest.count} ${props.forest.count === 1 ? 'scope' : 'scopes'}`];
  if (levels.value > 1) parts.push(`${levels.value} levels`);
  if (props.forest.scopes.length > 0) parts.push(bytes(totalBytes.value));
  return parts.join(' · ');
});

/**
 * Collapse everything past the first, once, on a component with enough scopes
 * that opening all of them is a wall. Watched rather than done on mount so it
 * also applies to the first forest a component ever produces — and applied
 * once per component, so a re-capture never re-closes what the reader opened.
 */
watch(
  () => [props.componentId, props.forest.scopes.length] as const,
  () => ui.applyDefaultScopeCollapse(props.componentId, props.forest),
  { immediate: true },
);
</script>

<template>
  <SectionHeader title="Alpine scopes" :meta="meta" :masked="ui.prefs.maskValues">
    <!-- Shut the section to its header and give every pixel back to State —
         the "not looking at Alpine right now" state, one click away. -->
    <button
      type="button"
      class="wp-focus flex h-4.5 w-4 shrink-0 cursor-default items-center justify-center rounded-badge text-text-muted hover:text-text-primary"
      :aria-expanded="!ui.prefs.alpineCollapsed"
      :aria-label="ui.prefs.alpineCollapsed ? 'Show Alpine scopes' : 'Hide Alpine scopes'"
      :title="ui.prefs.alpineCollapsed ? 'Show Alpine scopes' : 'Hide Alpine scopes'"
      @click="ui.setAlpineCollapsed(!ui.prefs.alpineCollapsed)"
    >
      <WpIcon :name="ui.prefs.alpineCollapsed ? 'cr' : 'cd'" :size="12" />
    </button>
    <span v-if="!ui.prefs.alpineCollapsed" class="ml-auto flex items-center gap-1">
      <SearchField
        v-model="ui.alpineFilter"
        :placeholder="ui.prefs.maskValues ? 'Filter scopes and keys (values masked)' : 'Filter scopes and keys…'"
        width="w-40"
      />
      <IconButton
        icon="expand"
        label="Expand all scopes"
        @click="ui.expandAllScopes(allKeys)"
      />
      <IconButton
        icon="collapse"
        label="Collapse all scopes"
        @click="ui.collapseAllScopes(allKeys)"
      />
      <!-- Alpine has no `$refresh`, so this is the ONLY way to see a scope a
           timer changed with no interaction and no Livewire traffic. -->
      <IconButton
        icon="refresh"
        label="Re-read Alpine scopes now"
        :disabled="!canDispatch"
        @click="panel.recapture(componentId)"
      />
      <IconButton
        icon="info"
        :active="ui.alpineExplainerOpen"
        label="How Alpine scopes are captured"
        @click="ui.toggleAlpineExplainer()"
      />
    </span>
  </SectionHeader>

  <div v-if="!ui.prefs.alpineCollapsed" class="min-h-0 flex-1 overflow-auto px-2.5 py-1">
    <div
      v-if="ui.alpineExplainerOpen"
      class="mb-2 rounded-card border border-border-subtle px-2 py-1.5"
    >
      <p class="text-small leading-[1.45] text-text-secondary">
        Read-only — the <span class="font-mono">x-data</span> scopes inside this component.
        Values are read through property access, so <span class="font-mono">x-data</span>
        getters run during capture, and so does a getter along the path when you press
        Inspect.
      </p>
      <p class="mt-1.5 text-small leading-[1.45] text-text-secondary">
        Scopes are captured when you select this component, and re-captured while it
        stays selected — on the Livewire lifecycle and on observed interactions. A
        purely programmatic change appears at the next trigger, or when you press
        Re-read.
      </p>
    </div>

    <p v-if="boundTo" class="px-1 pb-1 font-mono text-micro text-text-muted">
      every scope here is bound to Livewire #{{ boundTo }}
    </p>

    <CalloutBanner v-if="forest.degraded === 'count'" tone="degraded" class="mb-1">
      Scope data and labels were omitted to stay within the capture budget.
    </CalloutBanner>
    <!-- Structure is never the thing that gets cut: over budget, the
         per-property cap tightens first and only oversized values become
         stubs — and a stub can now be opened. -->
    <CalloutBanner
      v-else-if="omitted === 0 && forest.valueCapBytes !== undefined"
      tone="degraded"
      class="mb-1"
    >
      Values over {{ bytes(forest.valueCapBytes) }} were capped to fit the {{ budget }}
      per-component budget. Every key, type and scalar is here — press Inspect on a capped
      value to fetch it in full.
    </CalloutBanner>
    <CalloutBanner v-else-if="omitted > 0" tone="degraded" class="mb-1">
      {{ forest.scopes.length - omitted }} of {{ forest.scopes.length }} scopes kept their
      values. The {{ omitted }} largest gave theirs up to fit the {{ budget }} per-component
      budget — in a nested forest those repeat their ancestors' keys, so little unique data
      is lost.
    </CalloutBanner>

    <p v-if="rows.length === 0" class="px-1 py-2 text-body text-text-secondary">
      No scope matches “{{ ui.alpineFilter }}”.
    </p>
    <p
      v-else-if="filteredAway > 0"
      class="px-1 pb-1 text-micro text-text-muted"
    >
      {{ filteredAway }} {{ filteredAway === 1 ? 'scope' : 'scopes' }} hidden by the filter.
    </p>

    <AlpineScopeRow
      v-for="row in rows"
      :key="row.scope.key"
      :component-id="componentId"
      :scope="row.scope"
      :scopes="forest.scopes"
      :depth="row.depth"
      :structural="row.structural"
      :entries="row.entries"
      :key-count="row.keyCount"
      :key-filter="row.keyFilter"
      :has-children="row.hasChildren"
      :parent-name="row.parentName"
      :filtered-out="row.filteredOut"
      :budget="budget"
    />
  </div>
</template>
