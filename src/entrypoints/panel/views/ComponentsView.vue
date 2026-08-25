<script setup lang="ts">
/**
 * Components view (M3; redesigned and deepened in M5 §2/§5).
 *
 * Master-detail: registry tree left, the selected component's live state
 * right, with a call/Alpine rail. Selection, expansion, collapse and the
 * name filter are panel-local — they survive re-sync and are pruned only
 * when their references disappear.
 *
 * Hovering a tree row highlights that component on the actual page: the row
 * hover state and the page overlay are ONE gesture, which is why the row
 * shows the accent crosshair while hovered.
 */
import { computed, reactive, ref, watch } from 'vue';
import { joinPath } from '../../../shared/serialization';
import StateNode from '../components/StateNode.vue';
import CalloutBanner from '../components/ui/CalloutBanner.vue';
import CopyButton from '../components/ui/CopyButton.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import IconButton from '../components/ui/IconButton.vue';
import SearchField from '../components/ui/SearchField.vue';
import SectionHeader from '../components/ui/SectionHeader.vue';
import SplitPane from '../components/ui/SplitPane.vue';
import TextInput from '../components/ui/TextInput.vue';
import WpButton from '../components/ui/WpButton.vue';
import WpIcon from '../components/ui/WpIcon.vue';
import WpToggle from '../components/ui/WpToggle.vue';
import { DOC_ANCHORS, docsUrl } from '../docs';
import { MAX_CONCURRENT } from '../auto-refresh';
import { panel } from '../port';
import { useCommandsStore } from '../stores/commands';
import { useConnectionStore } from '../stores/connection';
import { useMirrorStore } from '../stores/mirror';
import { useUiStore } from '../stores/ui';
import { canDispatchCommands, parseCallParams } from '../viewmodel/editing';
import { deriveUncommitted } from '../viewmodel/uncommitted';
import { bytes, shortId } from '../viewmodel/format';
import { ALPINE_COMPONENT_MAX_BYTES } from '../../../shared/alpine';
import { NARROW_WIDTH, useContainerWidth } from '../components/ui/use-container-width';
import { useListNav } from '../components/ui/use-list-nav';
import { collapseTree, filterTree, flattenTree, hasChildren } from '../viewmodel/tree';

const props = defineProps<{ toggleAutoRefresh: (componentId: string) => void }>();

const mirror = useMirrorStore();
const ui = useUiStore();
const commands = useCommandsStore();
const connection = useConnectionStore();

// The call/Alpine rail stacks under the state inspector once the detail pane
// is too narrow to carry both — a 150px-wide state tree is not a state tree.
const { width: detailWidth, bind: bindDetail } = useContainerWidth();
const stackRail = computed(() => detailWidth.value < NARROW_WIDTH);

interface CallDraft {
  method: string;
  paramsText: string;
  error: string | null;
}
const callDrafts = reactive(new Map<string, CallDraft>());

/**
 * "What was scanned" (M5 follow-up).
 *
 * A short component list is ambiguous: two rows read exactly the same
 * whether the page really has two components or Wireprobe missed three.
 * Only ONE number resolves that, and it is the one the registry did not
 * produce — `wire:id` roots counted straight out of the document. So this
 * strip reports the agent's census verbatim and never recomputes a number
 * from `mirror.components`, which would just be the tree agreeing with
 * itself.
 */
const missingComponentDocs = docsUrl('troubleshooting', DOC_ANCHORS.missingComponent);
const scanExplainerOpen = ref(false);

const unregisteredRoots = computed(() =>
  mirror.scan === null ? 0 : Math.max(0, mirror.scan.domRoots - mirror.scan.registered),
);
const detachedComponents = computed(() =>
  mirror.scan === null ? 0 : Math.max(0, mirror.scan.registered - mirror.scan.domRoots),
);
const scanLine = computed(() => {
  const scan = mirror.scan;
  if (scan === null) return null;
  if (scan.domRoots === 0) return 'Page scan: no wire:id roots found';
  const roots = `Page scan: ${scan.domRoots} wire:id root${scan.domRoots === 1 ? '' : 's'}`;
  if (unregisteredRoots.value > 0) return `${roots} · ${unregisteredRoots.value} not registered`;
  if (detachedComponents.value > 0) {
    return `${roots} · ${detachedComponents.value} no longer in the DOM`;
  }
  return `${roots} · all registered`;
});

/** The empty tree is where the ambiguity hurts most, so it answers the
 * question outright instead of leaving "found nothing" to interpretation. */
const emptyBody = computed(() => {
  const scan = mirror.scan;
  if (scan === null) {
    return 'When this page runs Livewire, its components appear here with live state. Just enabled it? Reload the page.';
  }
  if (scan.domRoots === 0) {
    return 'Wireprobe scanned the page and found no wire:id roots, so nothing on it is a Livewire component — Blade and Alpine-only markup never appears here. Just enabled Livewire? Reload the page.';
  }
  return `This page has ${scan.domRoots} wire:id root${scan.domRoots === 1 ? '' : 's'}, but none of them registered with Wireprobe. That is a bug — please report it.`;
});

const allRows = computed(() => flattenTree(mirror.components));
const filteredRows = computed(() => filterTree(allRows.value, ui.componentFilter));
const rows = computed(() =>
  collapseTree(filteredRows.value, (id) => ui.isComponentCollapsed(id)),
);

/**
 * Keyboard navigation over the visible tree rows — the collapsed and filtered
 * ones are not there to be walked to. Selection follows focus, so arrowing
 * down the tree reads each component's state in turn, exactly as clicking
 * each row would.
 */
const nav = useListNav({
  keys: () => rows.value.map((row) => row.component.id),
  active: () => ui.selectedComponentId,
  activate: (id) => ui.select(id),
});

const selected = computed(
  () => mirror.components.find((c) => c.id === ui.selectedComponentId) ?? null,
);
const stateEntries = computed(() =>
  selected.value === null ? [] : Object.entries(selected.value.state),
);
/**
 * Values that differ from the last committed state (M5.1 §2). Derived, not
 * stored: the mirror already holds both sides, so nothing here can drift out
 * of step with what the rows render.
 */
const uncommitted = computed(() =>
  selected.value === null
    ? null
    : deriveUncommitted(selected.value.state, mirror.committedFor(selected.value.id)),
);

const alpineScopes = computed(() => selected.value?.alpine?.scopes ?? []);
/** How many scopes gave up their values, and the budget that forced it. */
const alpineOmitted = computed(
  () => alpineScopes.value.filter((scope) => scope.data === undefined).length,
);
const alpineBudget = computed(() => bytes(ALPINE_COMPONENT_MAX_BYTES));
const canDispatch = computed(() => canDispatchCommands(connection.status, connection.syncing));

const stateJson = computed(() => {
  if (!selected.value) return '';
  try {
    return JSON.stringify(selected.value.state, null, 2);
  } catch {
    return '';
  }
});

const activeMethod = computed({
  get: () => (selected.value ? (callDrafts.get(selected.value.id)?.method ?? '') : ''),
  set: (value: string) => {
    if (selected.value) callDraftFor(selected.value.id).method = value;
  },
});
const activeParamsText = computed({
  get: () => (selected.value ? (callDrafts.get(selected.value.id)?.paramsText ?? '[]') : '[]'),
  set: (value: string) => {
    if (selected.value) callDraftFor(selected.value.id).paramsText = value;
  },
});
const activeCallError = computed(() =>
  selected.value ? (callDrafts.get(selected.value.id)?.error ?? null) : null,
);

const latestRefresh = computed(() => latestCallFor(selected.value?.id, true));
const latestCustomCall = computed(() => latestCallFor(selected.value?.id, false));

const isAutoRefreshing = computed(
  () => selected.value !== null && ui.autoRefreshing.includes(selected.value.id),
);
const refusedAtCap = computed(
  () => selected.value !== null && ui.autoRefreshRefusedFor === selected.value.id,
);

watch(
  () => mirror.components.map((component) => component.id),
  (componentIds) => {
    const liveIds = new Set(componentIds);
    for (const componentId of callDrafts.keys()) {
      if (!liveIds.has(componentId)) callDrafts.delete(componentId);
    }
  },
);

function callDraftFor(componentId: string): CallDraft {
  if (!callDrafts.has(componentId)) {
    callDrafts.set(componentId, { method: '', paramsText: '[]', error: null });
  }
  return callDrafts.get(componentId)!;
}

function latestCallFor(componentId: string | undefined, refresh: boolean) {
  if (!componentId) return undefined;
  return [...commands.entries].reverse().find(
    (entry) =>
      entry.componentId === componentId &&
      entry.kind === 'call' &&
      (refresh ? entry.method === '$refresh' : entry.method !== '$refresh'),
  );
}

function refreshComponent(): void {
  if (selected.value) panel.call(selected.value.id, '$refresh', []);
}

function locate(): void {
  if (selected.value) panel.highlight(selected.value.id, true);
}

function callMethod(): void {
  if (!selected.value) return;
  const componentId = selected.value.id;
  const draft = callDraftFor(componentId);
  if (draft.method.trim() === '') {
    draft.error = 'Enter a method name';
    return;
  }
  const parsed = parseCallParams(draft.paramsText);
  if (!parsed.ok) {
    draft.error = parsed.error;
    return;
  }
  if (panel.call(componentId, draft.method.trim(), parsed.value)) draft.error = null;
}

function alpineScopeDepth(index: number): number {
  const scopes = alpineScopes.value;
  let depth = 0;
  let parent = scopes[index]?.parentScope ?? null;
  const seen = new Set<number>();
  while (parent !== null && !seen.has(parent) && scopes[parent]) {
    seen.add(parent);
    depth += 1;
    parent = scopes[parent]!.parentScope;
  }
  return depth;
}

const alpinePath = (scopeIndex: number, key: string): string =>
  joinPath(joinPath('__alpine', scopeIndex), key);
</script>

<template>
  <SplitPane
    label="Components"
    :model-value="ui.prefs.splitComponents"
    :has-selection="selected !== null"
    @update:model-value="ui.setSplit('splitComponents', $event)"
    @back="ui.select(null)"
  >
    <template #crumb>
      <span class="wp-truncate font-mono text-body">{{ selected?.name }}</span>
      <span class="ml-auto font-mono text-micro text-text-muted">{{
        selected ? shortId(selected.id) : ''
      }}</span>
    </template>

    <!-- ---------------------------------------------------------------- -->
    <template #list>
      <div class="shrink-0 p-2">
        <SearchField
          v-model="ui.componentFilter"
          placeholder="Filter components…"
        />
      </div>
      <div class="shrink-0 border-b border-border-subtle">
        <div class="flex h-6.5 items-center gap-1 px-2 text-micro text-text-muted">
          <span class="tabular-nums"
            >{{ filteredRows.length }} component{{ filteredRows.length === 1 ? '' : 's' }}</span
          >
          <IconButton
            icon="expand"
            label="Expand all components"
            @click="ui.expandAllComponents()"
          />
          <IconButton
            icon="collapse"
            label="Collapse all components"
            @click="ui.collapseAllComponents(mirror.components.map((c) => c.id))"
          />
          <span class="ml-auto flex items-center gap-1.5">
            <span>Highlight all</span>
            <WpToggle
              :model-value="ui.highlightAll"
              label="Highlight all components on the page"
              @update:model-value="ui.setHighlightAll($event)"
            />
          </span>
        </div>

        <!-- What was scanned — directly under the count it corroborates, because
             the doubt it answers ("is that all of them?") arrives while reading
             that count. At the foot of the pane it sat below the eye line. -->
        <div v-if="scanLine !== null" class="flex h-6.5 items-center gap-1 px-2 text-micro">
          <span
            class="wp-truncate flex-1 tabular-nums"
            :class="unregisteredRoots > 0 ? 'text-status-warning-text' : 'text-text-muted'"
            :title="scanLine"
            >{{ scanLine }}</span
          >
          <IconButton
            icon="info"
            :active="scanExplainerOpen"
            label="What Wireprobe scanned"
            @click="scanExplainerOpen = !scanExplainerOpen"
          />
        </div>
        <div
          v-if="scanExplainerOpen && scanLine !== null"
          class="border-t border-border-subtle px-2 py-2"
        >
          <p class="text-small leading-[1.45] text-text-secondary">
            One row per <span class="font-mono">wire:id</span> root — the marker Livewire
            renders for each of its own components. Blade and Alpine-only markup has none,
            component libraries built on Blade included, so it never appears here.
          </p>
          <p
            v-if="unregisteredRoots > 0"
            class="mt-1.5 text-small leading-[1.45] text-text-secondary"
          >
            A root that never registered means Wireprobe missed a component — please report it.
          </p>
          <a
            :href="missingComponentDocs"
            target="_blank"
            rel="noreferrer"
            class="wp-focus mt-1.5 inline-block rounded-badge text-small text-text-link hover:underline"
            >Troubleshooting</a
          >
        </div>
      </div>

      <div
        class="min-h-0 flex-1 overflow-auto"
        @pointerleave="ui.setHovered(null)"
        @keydown="nav.onKeydown"
      >
        <EmptyState
          v-if="mirror.components.length === 0"
          icon="corners"
          title="No Livewire components found"
          :body="emptyBody"
          :link-label="unregisteredRoots > 0 ? 'Troubleshooting' : 'Getting started'"
          :link-href="unregisteredRoots > 0 ? missingComponentDocs : docsUrl('gettingStarted')"
        />
        <p
          v-else-if="rows.length === 0"
          class="px-2 py-3 text-body text-text-secondary"
        >
          No component matches “{{ ui.componentFilter }}”.
        </p>
        <button
          v-for="(row, index) in rows"
          :key="row.component.id"
          type="button"
          data-wp-row
          :tabindex="nav.tabIndex(row.component.id)"
          class="wp-focus wp-transition flex h-6 w-full cursor-default items-center gap-1.5 px-2 text-left font-mono text-small"
          :class="
            row.component.id === ui.selectedComponentId
              ? 'bg-surface-selected text-text-primary shadow-[inset_2px_0_0_var(--color-accent)] hover:bg-surface-selected-hover'
              : 'text-text-primary hover:bg-surface-hover'
          "
          :style="{ paddingLeft: `${8 + row.depth * 14}px` }"
          :aria-current="row.component.id === ui.selectedComponentId ? 'true' : undefined"
          @click="ui.select(row.component.id)"
          @pointerenter="ui.setHovered(row.component.id)"
          @focus="ui.setHovered(row.component.id)"
        >
          <span
            v-if="hasChildren(filteredRows, filteredRows.indexOf(row))"
            class="flex w-3 shrink-0 items-center justify-center text-text-muted"
            role="presentation"
            @click.stop="ui.toggleComponentCollapsed(row.component.id)"
          >
            <WpIcon :name="ui.isComponentCollapsed(row.component.id) ? 'cr' : 'cd'" :size="12" />
          </span>
          <span v-else class="w-3 shrink-0" />
          <span class="wp-truncate">{{ row.component.name }}</span>
          <WpIcon
            v-if="ui.hoveredComponentId === row.component.id"
            name="locate"
            :size="11"
            class="text-accent"
          />
          <span class="ml-auto shrink-0 text-micro text-text-muted">{{
            shortId(row.component.id)
          }}</span>
        </button>
      </div>
    </template>

    <!-- ---------------------------------------------------------------- -->
    <template #detail>
      <EmptyState
        v-if="!selected"
        icon="corners"
        title="Select a component"
        body="Pick a component on the left to inspect its live state, call its methods, and highlight it on the page."
      />
      <template v-else>
        <div class="shrink-0 border-b border-border-subtle px-2.5 py-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="wp-truncate font-mono text-emphasis font-semibold">{{ selected.name }}</span>
            <CopyButton :value="selected.name" label="Copy component name" />
            <span
              v-if="selected.descriptor"
              class="rounded-badge bg-surface-inset px-1.5 font-mono text-micro text-text-secondary"
              >{{ selected.descriptor }}</span
            >

            <span
              class="ml-auto flex flex-wrap items-center gap-1"
              role="group"
              aria-label="Component actions"
            >
              <WpButton
                variant="ghost"
                :disabled="!canDispatch"
                title="Re-render on the server — this SENDS any uncommitted changes"
                @click="refreshComponent"
              >
                <WpIcon name="refresh" :size="13" />Refresh
              </WpButton>
              <WpButton variant="ghost" @click="locate">
                <WpIcon name="locate" :size="13" />Locate
              </WpButton>
              <WpButton
                :variant="ui.pinnedHighlightId === selected.id ? 'primary' : 'secondary'"
                @click="ui.togglePinnedHighlight(selected.id)"
              >
                <WpIcon name="corners" :size="13" />Highlight
              </WpButton>
              <WpButton
                :variant="isAutoRefreshing ? 'primary' : 'secondary'"
                :disabled="!canDispatch"
                title="Refresh on a timer — every tick SENDS any uncommitted changes"
                @click="props.toggleAutoRefresh(selected.id)"
              >
                <span
                  v-if="isAutoRefreshing"
                  class="wp-pulse inline-block h-1.5 w-1.5 rounded-full bg-on-accent"
                />
                Auto-refresh
              </WpButton>
            </span>
          </div>

          <div class="mt-1 flex flex-wrap items-center gap-2">
            <span class="wp-truncate font-mono text-micro text-text-muted">{{ selected.id }}</span>
            <CopyButton :value="selected.id" label="Copy component id" />
            <CopyButton :value="stateJson" label="Copy state JSON" text="Copy state JSON" />
          </div>

          <p
            v-if="refusedAtCap"
            class="mt-1.5 flex items-start gap-1 text-micro leading-[1.4] text-status-warning-text"
          >
            <WpIcon name="warn" :size="10" class="mt-0.5" />
            At the cap — {{ MAX_CONCURRENT }} components already auto-refreshing. Turn one off
            first.
          </p>
        </div>

        <div
          :ref="(el) => bindDetail(el as Element | null)"
          class="flex min-h-0 flex-1"
          :class="stackRail ? 'flex-col overflow-auto' : ''"
        >
          <section class="flex min-h-0 min-w-0 flex-1 flex-col">
            <SectionHeader
              title="State"
              :meta="`${stateEntries.length} ${stateEntries.length === 1 ? 'property' : 'properties'}`"
            >
              <!-- Never a chip: a filled chip in a section header reads as a
                   status outcome, and these values have no outcome yet. -->
              <span
                v-if="uncommitted && uncommitted.values > 0"
                class="text-micro text-status-warning-text"
                title="changed here and not sent to the server yet"
                >· {{ uncommitted.values }} uncommitted
                {{ uncommitted.values === 1 ? 'value' : 'values' }}</span
              >
            </SectionHeader>
            <div class="min-h-0 flex-1 overflow-auto py-1 pl-2">
              <p v-if="stateEntries.length === 0" class="px-1 py-2 text-body text-text-secondary">
                No state captured for this component yet.
              </p>
              <StateNode
                v-for="[key, value] in stateEntries"
                :key="key"
                :component-id="selected.id"
                :name="key"
                :path="joinPath('', key)"
                :value="value"
                :badges="selected.badges"
                :depth="0"
                :uncommitted="uncommitted?.counts"
              />
            </div>
          </section>

          <aside
            class="flex flex-col"
            :class="
              stackRail
                ? 'w-full shrink-0 border-t border-border-subtle'
                : 'w-[330px] shrink-0 border-l border-border-subtle'
            "
          >
            <SectionHeader title="Call a method" />
            <div class="shrink-0 px-2.5 py-2" role="group" aria-label="Custom method call">
              <div class="flex items-end gap-1.5">
                <TextInput
                  v-model="activeMethod"
                  name="method"
                  label="Method name"
                  placeholder="save"
                  :demoted="!canDispatch"
                />
                <TextInput
                  v-model="activeParamsText"
                  name="params"
                  label="Parameters, a JSON array"
                  placeholder="[]"
                  :invalid="activeCallError !== null"
                  :demoted="!canDispatch"
                  @submit="callMethod"
                />
                <WpButton variant="primary" :disabled="!canDispatch" @click="callMethod"
                  >Call</WpButton
                >
              </div>
              <p class="mt-1.5 text-micro text-text-muted">
                Params: a JSON array — one entry per argument.
              </p>
              <p
                v-if="activeCallError"
                class="mt-1 flex items-center gap-1 text-micro text-status-error-text"
              >
                <WpIcon name="x" :size="10" />{{ activeCallError }}
              </p>
              <p
                v-else-if="latestCustomCall?.status === 'pending'"
                class="mt-1 flex items-center gap-1 text-micro italic text-text-muted"
              >
                <WpIcon name="clock" :size="10" class="text-status-pending-text" />calling…
              </p>
              <p
                v-else-if="latestCustomCall?.status === 'error'"
                class="mt-1 flex items-center gap-1 text-micro text-status-error-text"
              >
                <WpIcon name="x" :size="10" />{{ latestCustomCall.error }}
              </p>
              <p
                v-else-if="latestCustomCall?.status === 'indeterminate'"
                class="mt-1 flex items-center gap-1 text-micro text-text-muted"
              >
                <WpIcon name="quest" :size="10" class="text-status-neutral-text" />unconfirmed — the
                call may not have run
              </p>

              <p
                v-if="latestRefresh?.status === 'pending'"
                class="mt-1 flex items-center gap-1 text-micro italic text-text-muted"
              >
                <WpIcon name="clock" :size="10" class="text-status-pending-text" />refreshing…
              </p>
              <p
                v-else-if="latestRefresh?.status === 'error'"
                class="mt-1 flex items-center gap-1 text-micro text-status-error-text"
              >
                <WpIcon name="x" :size="10" />{{ latestRefresh.error }}
              </p>
              <p
                v-else-if="latestRefresh?.status === 'indeterminate'"
                class="mt-1 flex items-center gap-1 text-micro text-text-muted"
              >
                <WpIcon name="quest" :size="10" class="text-status-neutral-text" />refresh
                unconfirmed
              </p>
            </div>

            <template v-if="selected.alpine && selected.alpine.count > 0">
              <SectionHeader title="Alpine scopes" :meta="String(selected.alpine.count)" />
              <div class="min-h-0 flex-1 overflow-auto px-2.5 py-2">
                <p class="text-micro leading-[1.5] text-text-muted">
                  Read-only — x-data scopes captured inside this component. Values are read through
                  property access, so x-data getters run during capture. Freshness follows the
                  Livewire lifecycle and observed interactions; purely programmatic changes appear
                  at the next trigger.
                </p>
                <CalloutBanner
                  v-if="selected.alpine.degraded === 'count'"
                  tone="degraded"
                  class="mt-2"
                >
                  Scope data and labels were omitted to stay within the capture budget.
                </CalloutBanner>
                <!-- Structure is never the thing that gets cut: over budget,
                     the per-property cap tightens first and only the oversized
                     values become stubs. -->
                <CalloutBanner
                  v-else-if="alpineOmitted === 0 && selected.alpine.valueCapBytes !== undefined"
                  tone="degraded"
                  class="mt-2"
                >
                  Values over {{ bytes(selected.alpine.valueCapBytes) }} were capped to fit the
                  {{ alpineBudget }} per-component budget. Every key, type and scalar is here —
                  only the large collections are shown as their type and size.
                </CalloutBanner>
                <!-- Which scopes went, and why those: the largest are dropped
                     first, and nested scopes repeat their ancestors' keys, so
                     the biggest is usually the most redundant rather than the
                     most informative. -->
                <CalloutBanner
                  v-else-if="alpineOmitted > 0"
                  tone="degraded"
                  class="mt-2"
                >
                  {{ alpineScopes.length - alpineOmitted }} of {{ alpineScopes.length }} scopes kept
                  their values. The {{ alpineOmitted }} largest gave theirs up to fit the
                  {{ alpineBudget }} per-component budget — in a nested forest those repeat their
                  ancestors' keys, so little unique data is lost.
                </CalloutBanner>
                <article
                  v-for="scope in alpineScopes"
                  :key="scope.index"
                  class="mt-2 rounded-card border border-border-subtle bg-surface-raised p-2"
                  :style="{ marginLeft: `${alpineScopeDepth(scope.index) * 12}px` }"
                >
                  <p class="flex items-baseline gap-2 font-mono text-small text-text-primary">
                    <span class="wp-truncate">{{ scope.label }}</span>
                    <span class="text-micro text-text-muted">scope {{ scope.index }}</span>
                    <span class="ml-auto text-micro tabular-nums text-text-muted">{{
                      bytes(scope.size)
                    }}</span>
                  </p>
                  <p
                    v-if="scope.data === undefined"
                    class="mt-1 rounded-control bg-surface-inset px-1.5 py-1 text-micro text-text-secondary"
                  >
                    Values omitted — {{ bytes(scope.size) }} of the {{ alpineBudget }} budget.
                  </p>
                  <StateNode
                    v-for="[key, value] in Object.entries(scope.data ?? {})"
                    :key="key"
                    :component-id="selected.id"
                    :name="key"
                    :path="alpinePath(scope.index, key)"
                    :value="value"
                    :badges="{}"
                    :depth="0"
                    :editable="false"
                    :allow-inspect="false"
                    :read-inspection-cache="false"
                  />
                  <!-- What this scope ADDS is its content; what it inherits is
                       its parent's, shown there and not restated here. -->
                  <p
                    v-if="scope.inheritedKeys"
                    class="mt-1 text-micro text-text-muted"
                  >
                    + {{ scope.inheritedKeys }} inherited from scope {{ scope.parentScope }}
                  </p>
                  <p
                    v-if="scope.unreadKeys"
                    class="mt-1 rounded-control bg-surface-inset px-1.5 py-1 text-micro text-text-secondary"
                  >
                    {{ scope.unreadKeys }} properties not captured (time budget).
                  </p>
                </article>
              </div>
            </template>
          </aside>
        </div>
      </template>
    </template>
  </SplitPane>
</template>
