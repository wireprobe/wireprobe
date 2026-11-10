<script setup lang="ts">
/**
 * Components view (M3; redesigned and deepened in M5 §2/§5; M6.6).
 *
 * The panel's one frame: the registry tree as a column list on the left; the
 * selected component on the shared heading band (this tab is the full id's
 * home), its two regions — State and Alpine — on the sub-tab strip so each
 * gets the whole pane, and Call a method in the right column. Calling and
 * watching the state change is one gesture, so the call form sits beside the
 * state it changes rather than behind a tab; in a narrow detail it moves
 * under it. Selection, expansion, collapse and the name filter are
 * panel-local — they survive re-sync and are pruned only when their
 * references disappear.
 *
 * Hovering a tree row highlights that component on the actual page: the row
 * hover state and the page overlay are ONE gesture, which is why the row
 * shows the accent crosshair while hovered.
 */
import { computed, reactive, ref, watch } from 'vue';
import AlpineScopes from '../components/AlpineScopes.vue';
import ComponentState from '../components/ComponentState.vue';
import CopyButton from '../components/ui/CopyButton.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import IconButton from '../components/ui/IconButton.vue';
import SearchField from '../components/ui/SearchField.vue';
import ComponentHeading from '../components/ui/ComponentHeading.vue';
import SubTabs, { type SubTab } from '../components/ui/SubTabs.vue';
import { maskJson } from '../viewmodel/mask';
import SplitPane from '../components/ui/SplitPane.vue';
import TextInput from '../components/ui/TextInput.vue';
import WpButton from '../components/ui/WpButton.vue';
import WpIcon from '../components/ui/WpIcon.vue';
import WpToggle from '../components/ui/WpToggle.vue';
import { DOC_ANCHORS, docsUrl } from '../docs';
import { MAX_CONCURRENT } from '../auto-refresh';
import { highlights, panel } from '../port';
import { useCommandsStore } from '../stores/commands';
import { useConnectionStore } from '../stores/connection';
import { useMirrorStore } from '../stores/mirror';
import { useUiStore, type ComponentDetailTab } from '../stores/ui';
import { canDispatchCommands, parseCallParams } from '../viewmodel/editing';
import { deriveUncommitted } from '../viewmodel/uncommitted';
import { shortId } from '../viewmodel/format';
import { useContainerWidth } from '../components/ui/use-container-width';
import { useListNav } from '../components/ui/use-list-nav';
import { collapseTree, filterTree, flattenTree, hasChildren } from '../viewmodel/tree';

const props = defineProps<{ toggleAutoRefresh: (componentId: string) => void }>();

const mirror = useMirrorStore();
const ui = useUiStore();
const commands = useCommandsStore();
const connection = useConnectionStore();

const { width: detailWidth, bind: bindDetail } = useContainerWidth();
/** Below this the heading's actions take a row of their own under it, words kept. */
const ACTIONS_ROW_BELOW = 1000;
const actionsBelow = computed(() => detailWidth.value < ACTIONS_ROW_BELOW);
/** The right column (Call a method) sits beside the regions from this width; under them below it. */
const COLUMN_BESIDE = 760;
const columnBeside = computed(() => detailWidth.value >= COLUMN_BESIDE);
/** A docked-side detail: "live on this page" gives the heading to the name and the id. */
const narrowDetail = computed(() => detailWidth.value < 600);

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

const canDispatch = computed(() => canDispatchCommands(connection.status, connection.syncing));

/** The detail's views. The frame does not change with the component: without
 * scopes the Alpine tab stays, dimmed and without a count (M6.6 outcome FA). */
const detailTabs = computed((): SubTab<ComponentDetailTab>[] => {
  const component = selected.value;
  if (component === null) return [];
  const tabs: SubTab<ComponentDetailTab>[] = [
    { id: 'state', label: 'State', icon: 'state', count: String(Object.keys(component.state).length) },
  ];
  const scopes = component.alpine?.count ?? 0;
  tabs.push(
    scopes > 0
      ? { id: 'alpine', label: 'Alpine', icon: 'scope', count: String(scopes) }
      : { id: 'alpine', label: 'Alpine', icon: 'scope', waiting: true },
  );
  return tabs;
});
const detailTab = computed((): ComponentDetailTab =>
  detailTabs.value.some((tab) => tab.id === ui.componentDetailTab) ? ui.componentDetailTab : 'state',
);

const stateJson = computed(() => {
  if (!selected.value) return '';
  // Copy copies what is shown (M6.3 decision C).
  if (ui.prefs.maskValues) return JSON.stringify(maskJson(selected.value.state), null, 2);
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
  // Through the driver, not the port: it owns the overlay, and anything drawn
  // around it is replaced by its heartbeat within a second.
  if (selected.value) highlights.locate(selected.value.id);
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
      <!-- The toolbar row: the filter and the tree's own controls. -->
      <div class="flex h-8 shrink-0 items-center gap-1 px-2">
        <SearchField
          v-model="ui.componentFilter"
          placeholder="Filter components…"
        />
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
      </div>
      <div class="shrink-0 border-b border-border-subtle">
        <div class="flex h-6 items-center gap-1 px-2.5 text-micro text-text-muted">
          <span class="tabular-nums"
            >{{ filteredRows.length }} component{{ filteredRows.length === 1 ? '' : 's' }}</span
          >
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
        <div v-if="scanLine !== null" class="flex h-6 items-center gap-1 pr-2 pl-2.5 text-micro" data-wp-scan-line>
          <WpIcon v-if="unregisteredRoots > 0" name="warn" :size="11" class="text-status-warning-text" />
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

      <!-- Columns, as every list in the panel (M6.6 outcome A). -->
      <div
        v-if="rows.length > 0"
        class="flex h-5.5 shrink-0 items-center gap-1.5 border-b border-border-subtle pr-2 pl-[44px] text-micro font-semibold tracking-[0.06em] text-text-muted uppercase"
        data-wp-components-columns
      >
        <span class="flex-1">Component</span><span>Id</span>
      </div>
      <div
        class="min-h-0 flex-1 overflow-auto"
        @pointerleave="ui.setHovered(null)"
        @keydown="nav.onKeydown"
      >
        <EmptyState
          v-if="mirror.components.length === 0"
          icon="component"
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
          <WpIcon name="component" :size="12" class="shrink-0 text-text-muted" />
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
        icon="component"
        title="Select a component"
        body="Pick a component on the left to inspect its live state, call its methods, and highlight it on the page."
      />
      <div v-else :ref="(el) => bindDetail(el as Element | null)" class="flex min-h-0 flex-1 flex-col">
        <!-- The shared component heading: the component reads the same here as
             in Requests and Server. This tab is the full id's home. The four
             actions sit in the heading's end slot; when the detail is too
             narrow for them they take a row of their own, words kept. -->
        <ComponentHeading :name="selected.name" data-wp-component-detail-heading>
          <template #facts>
            <CopyButton :value="selected.name" label="Copy component name" />
            <span class="wp-truncate font-mono text-micro text-text-muted" :title="selected.id" data-wp-component-id>{{ selected.id }}</span>
            <CopyButton :value="selected.id" label="Copy component id" />
            <span v-if="!narrowDetail" class="shrink-0 text-micro text-text-muted">· live on this page</span>
            <span
              v-if="selected.descriptor && !actionsBelow"
              class="flex min-w-0 items-center gap-1 font-mono text-micro text-text-muted"
              title="The component's root element"
              data-wp-component-root
              ><WpIcon name="dom" :size="11" class="shrink-0" /><span class="wp-truncate">{{ selected.descriptor }}</span></span
            >
          </template>
          <template v-if="!actionsBelow" #end>
            <span class="flex shrink-0 items-center gap-1" role="group" aria-label="Component actions" data-wp-component-actions>
              <WpButton
                compact
                variant="ghost"
                :disabled="!canDispatch"
                title="Re-render on the server — this SENDS any uncommitted changes"
                @click="refreshComponent"
              >
                <WpIcon name="refresh" :size="13" />Refresh
              </WpButton>
              <WpButton compact variant="ghost" title="Scroll the page to this component and flash it" @click="locate">
                <WpIcon name="locate" :size="13" />Locate
              </WpButton>
              <WpButton
                compact
                :variant="ui.pinnedHighlightId === selected.id ? 'primary' : 'secondary'"
                title="Keep this component outlined on the page"
                @click="ui.togglePinnedHighlight(selected.id)"
              >
                <WpIcon name="corners" :size="13" />Highlight
              </WpButton>
              <WpButton
                compact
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
          </template>
        </ComponentHeading>

        <!-- The actions' own row: the root element on the left, the four actions
             with their words on the right. -->
        <div
          v-if="actionsBelow"
          class="flex min-h-7 shrink-0 items-center gap-x-2 border-b border-border-subtle px-3 py-[3px]"
          data-wp-component-actions-row
        >
          <span
            v-if="selected.descriptor"
            class="flex min-w-0 flex-1 items-center gap-1 font-mono text-micro text-text-muted"
            title="The component's root element"
            data-wp-component-root
            ><WpIcon name="dom" :size="11" class="shrink-0" /><span class="wp-truncate">{{ selected.descriptor }}</span></span
          >
          <span class="ml-auto flex flex-wrap items-center justify-end gap-1" role="group" aria-label="Component actions" data-wp-component-actions>
            <WpButton
              compact
              variant="ghost"
              :disabled="!canDispatch"
              title="Re-render on the server — this SENDS any uncommitted changes"
              @click="refreshComponent"
            >
              <WpIcon name="refresh" :size="13" />Refresh
            </WpButton>
            <WpButton compact variant="ghost" title="Scroll the page to this component and flash it" @click="locate">
              <WpIcon name="locate" :size="13" />Locate
            </WpButton>
            <WpButton
              compact
              :variant="ui.pinnedHighlightId === selected.id ? 'primary' : 'secondary'"
              title="Keep this component outlined on the page"
              @click="ui.togglePinnedHighlight(selected.id)"
            >
              <WpIcon name="corners" :size="13" />Highlight
            </WpButton>
            <WpButton
              compact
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

        <p
          v-if="refusedAtCap"
          class="flex shrink-0 items-start gap-1 border-b border-border-subtle px-3 py-1 text-micro leading-[1.4] text-status-warning-text"
        >
          <WpIcon name="warn" :size="10" class="mt-0.5" />
          At the cap — {{ MAX_CONCURRENT }} components already auto-refreshing. Turn one off first.
        </p>

        <!-- State and Alpine as sub-tabs: each gets the whole pane. Without
             scopes the Alpine tab is dimmed and, opened, says so in one line —
             a normal absence is never an empty-state block (M4 §6f). -->
        <SubTabs
          :tabs="detailTabs"
          :model-value="detailTab"
          label="Component detail"
          name="component"
          @update:model-value="ui.setComponentDetailTab($event)"
        />

        <!-- Stacked, the region keeps a floor: a short pane scrolls the two as
             one instead of squeezing the region under the call form. -->
        <div class="flex min-h-0 flex-1" :class="columnBeside ? '' : 'flex-col overflow-auto'">
          <section v-if="detailTab === 'state'" class="flex min-w-0 flex-1 flex-col" :class="columnBeside ? 'min-h-0' : 'min-h-[132px]'" role="tabpanel">
            <ComponentState :component="selected" :uncommitted="uncommitted">
              <template #toolbar-end>
                <span class="mx-0.5 h-4 w-px bg-border-subtle" />
                <CopyButton
                  :value="stateJson"
                  :label="ui.prefs.maskValues ? 'Copy state JSON as shown, values masked' : 'Copy state JSON'"
                  :text="ui.prefs.maskValues ? 'Copy state JSON — as shown, masked' : 'Copy state JSON'"
                />
              </template>
            </ComponentState>
          </section>
          <section v-else class="flex min-w-0 flex-1 flex-col" :class="columnBeside ? 'min-h-0' : 'min-h-[132px]'" role="tabpanel">
            <AlpineScopes v-if="selected.alpine && selected.alpine.count > 0" :component-id="selected.id" :forest="selected.alpine" />
            <p v-else class="px-3 py-2.5 text-body text-text-secondary" data-wp-no-alpine>
              No x-data scopes inside this component.
            </p>
          </section>

          <!-- Call a method: the right column, beside the state the call
               changes; under it in a narrow detail. Its outcome lines sit under
               the inputs. -->
          <aside
            class="flex shrink-0 flex-col"
            :class="columnBeside ? 'w-[340px] overflow-auto border-l border-border-subtle' : 'border-t border-border-subtle'"
            role="group"
            aria-label="Custom method call"
            data-wp-call-column
          >
            <div class="flex h-6.5 shrink-0 items-center gap-2 border-b border-border-subtle px-3">
              <WpIcon name="call" :size="12" class="text-kind-client" />
              <span class="text-micro font-semibold tracking-[0.08em] text-text-muted uppercase">Call a method</span>
            </div>
            <div class="flex flex-col gap-1.5 px-3 py-2">
              <span class="flex min-w-0 items-end gap-1.5">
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
                <WpButton variant="primary" :disabled="!canDispatch" @click="callMethod">Call</WpButton>
              </span>
              <p class="text-micro text-text-muted">Params: a JSON array — one entry per argument.</p>
              <div class="flex flex-col gap-0.5 empty:hidden" data-wp-call-outcome>
                <p v-if="activeCallError" class="flex items-center gap-1 text-micro text-status-error-text">
                  <WpIcon name="x" :size="10" />{{ activeCallError }}
                </p>
                <p
                  v-else-if="latestCustomCall?.status === 'pending'"
                  class="flex items-center gap-1 text-micro italic text-text-muted"
                >
                  <WpIcon name="clock" :size="10" class="text-status-pending-text" />calling…
                </p>
                <p v-else-if="latestCustomCall?.status === 'error'" class="flex items-center gap-1 text-micro text-status-error-text">
                  <WpIcon name="x" :size="10" />{{ latestCustomCall.error }}
                </p>
                <p
                  v-else-if="latestCustomCall?.status === 'indeterminate'"
                  class="flex items-center gap-1 text-micro text-text-muted"
                >
                  <WpIcon name="quest" :size="10" class="text-status-neutral-text" />unconfirmed — the call may not
                  have run
                </p>
                <p v-if="latestRefresh?.status === 'pending'" class="flex items-center gap-1 text-micro italic text-text-muted">
                  <WpIcon name="clock" :size="10" class="text-status-pending-text" />refreshing…
                </p>
                <p v-else-if="latestRefresh?.status === 'error'" class="flex items-center gap-1 text-micro text-status-error-text">
                  <WpIcon name="x" :size="10" />{{ latestRefresh.error }}
                </p>
                <p
                  v-else-if="latestRefresh?.status === 'indeterminate'"
                  class="flex items-center gap-1 text-micro text-text-muted"
                >
                  <WpIcon name="quest" :size="10" class="text-status-neutral-text" />refresh unconfirmed
                </p>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </template>
  </SplitPane>
</template>
