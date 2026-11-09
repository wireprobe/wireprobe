<script setup lang="ts">
/**
 * Timeline view (M2 §5; filters and cross-links added in M5 §4).
 *
 * One reverse-chronological stream of mixed row kinds on THREE FIXED COLUMNS
 * — time · content · duration — aligned at every nesting depth, because the
 * durations and timestamps are meant to be scanned down the column.
 *
 * Rows are built from explicit correlation IDs, never from timestamps or
 * array position. Incomplete spans render truthfully: a start without a
 * terminal stays pending with an honest blank duration, and nothing is
 * synthesized. "Open request" appears ONLY where the runtime itself linked
 * the commit to a request; absent that linkage there is no affordance and no
 * timing inference, ever. On a page whose runtime never reports the linkage
 * (Livewire 3 records none), a finished commit says so where the link would
 * be — decided from the events, not the version (M6.5 R6).
 */
import { computed, nextTick, ref, watch } from 'vue';
import EmptyState from '../components/ui/EmptyState.vue';
import FilterChip from '../components/ui/FilterChip.vue';
import CopyButton from '../components/ui/CopyButton.vue';
import IconButton from '../components/ui/IconButton.vue';
import SourceLabel from '../components/ui/SourceLabel.vue';
import { useContainerWidth } from '../components/ui/use-container-width';
import MaskedText from '../components/ui/MaskedText.vue';
import MaskTag from '../components/ui/MaskTag.vue';
import SearchField from '../components/ui/SearchField.vue';
import SegmentedControl from '../components/ui/SegmentedControl.vue';
import SelectChip from '../components/ui/SelectChip.vue';
import StatusChip from '../components/ui/StatusChip.vue';
import WpButton from '../components/ui/WpButton.vue';
import WpIcon from '../components/ui/WpIcon.vue';
import { docsUrl } from '../docs';
import { useMirrorStore } from '../stores/mirror';
import { TIMELINE_KINDS, useUiStore } from '../stores/ui';
import { duration, shortId, timestamp } from '../viewmodel/format';
import { jsonText } from '../viewmodel/mask';
import {
  buildTimeline,
  commitLinkage,
  filterTimelineRows,
  showsDispatches,
  showsNestedActions,
  type TimelineRow,
} from '../viewmodel/timeline';

const mirror = useMirrorStore();
const ui = useUiStore();

/** A commit pointed out from another tab (an event's origin): scrolled into view. */
const listRoot = ref<HTMLElement | null>(null);
watch(
  () => ui.highlightedCommit,
  async (commitId) => {
    if (commitId === null) return;
    await nextTick();
    listRoot.value
      ?.querySelector<HTMLElement>(`[data-wp-commit-row="${CSS.escape(commitId)}"]`)
      ?.scrollIntoView?.({ block: 'center' });
  },
  { immediate: true },
);
/** Mask values (ADR-0002): details and params render masked, at render only. */
const masked = computed(() => ui.prefs.maskValues);
const now = ref(Date.now());

const filters = computed(() => ({
  kinds: ui.prefs.timelineKinds,
  componentId: ui.timelineComponentFilter,
  search: ui.timelineSearch,
  clearedAt: ui.timelineClearedAt,
}));

const allRows = computed(() =>
  buildTimeline(mirror.events, (id) => mirror.componentName(id)),
);
const rows = computed(() => filterTimelineRows(allRows.value, filters.value).reverse());

const componentOptions = computed(() => [
  { value: '', label: 'Component: All' },
  ...mirror.components.map((component) => ({ value: component.id, label: component.name })),
]);

const KIND_LABELS: Record<(typeof TIMELINE_KINDS)[number], string> = {
  commits: 'commits',
  actions: 'actions',
  morphs: 'morphs',
  events: 'events',
  dom: 'DOM',
  lifecycle: 'lifecycle',
};

/** v3 records no commit→request linkage at all, so this is simply never true
 * there — which is the point: absent linkage, no claim. */
const linkage = computed(() => commitLinkage(mirror.events));
const NO_LINK_REASON =
  "Livewire on this page does not report which request carried a commit, so the panel does not pair them — a guess would be wrong exactly when several commits share a request.";

function openRequest(requestId: string): void {
  ui.selectRequest(requestId);
  ui.setTab('requests');
}

function clear(): void {
  const latest = rows.value[0];
  const ts =
    latest === undefined
      ? Date.now()
      : latest.kind === 'commit'
        ? (latest.startTs ?? Date.now())
        : latest.kind === 'action'
          ? (latest.startTs ?? latest.terminalTs ?? Date.now())
          : latest.ts;
  ui.clearTimeline(ts);
}

/** Width-driven layout (outcome A): Details beside the stream only when there is room for both. */
const { width: rootWidth, bind: bindRoot } = useContainerWidth();
const DETAILS_WIDTH = 900;
const NARROW_BAR_WIDTH = 760;
const FOLD_KINDS_WIDTH = 420;
const showDetails = computed(() => rootWidth.value === 0 || rootWidth.value >= DETAILS_WIDTH);
const narrowBar = computed(() => rootWidth.value > 0 && rootWidth.value < NARROW_BAR_WIDTH);
const foldKinds = computed(() => rootWidth.value > 0 && rootWidth.value < FOLD_KINDS_WIDTH);
const kindsOpen = ref(false);
const kindsOn = computed(() => TIMELINE_KINDS.filter((kind) => ui.isTimelineKindOn(kind)).length);

/** The commit the Details show: picked here, or pointed at from Events. */
const detailCommit = computed(() => {
  const id = ui.highlightedCommit;
  if (id === null) return null;
  const row = allRows.value.find((r) => r.kind === 'commit' && r.commitId === id);
  return row?.kind === 'commit' ? row : null;
});

const rowTime = (row: TimelineRow): number | null => {
  if (row.kind === 'commit') return row.startTs;
  if (row.kind === 'action') return row.startTs ?? row.terminalTs;
  return row.ts;
};
</script>

<template>
  <div :ref="(el) => bindRoot(el as Element | null)" class="flex min-h-0 flex-1 flex-col bg-surface-panel">
    <!-- Filter bar: one row when wide, two when narrow; at the narrowest the
         six kind chips fold into one Kinds menu. Nothing scrolls sideways. -->
    <div
      class="flex shrink-0 flex-wrap items-center gap-x-1.5 gap-y-1 border-b border-border-subtle px-2 py-1"
      :class="narrowBar ? '' : 'h-8 flex-nowrap'"
      data-wp-timeline-filters
    >
      <span v-if="!foldKinds" class="flex items-center gap-1.5" :class="narrowBar ? 'basis-full' : ''">
        <FilterChip
          v-for="kind in TIMELINE_KINDS"
          :key="kind"
          :label="KIND_LABELS[kind]"
          :selected="ui.isTimelineKindOn(kind)"
          @toggle="ui.toggleTimelineKind(kind)"
        />
      </span>
      <span v-else class="relative">
        <button
          type="button"
          class="wp-focus flex h-5 cursor-default items-center gap-1 rounded-control border border-border-strong px-2 text-small text-text-secondary"
          :aria-expanded="kindsOpen"
          data-wp-timeline-kinds
          @click="kindsOpen = !kindsOpen"
        >
          Kinds · {{ kindsOn }} of {{ TIMELINE_KINDS.length }}
          <WpIcon :name="kindsOpen ? 'cd' : 'cr'" :size="11" />
        </button>
        <span
          v-if="kindsOpen"
          class="absolute top-6 left-0 z-10 flex flex-col items-start gap-1 rounded-popover border border-border-subtle bg-surface-panel p-1.5 shadow-popover"
        >
          <FilterChip
            v-for="kind in TIMELINE_KINDS"
            :key="kind"
            :label="KIND_LABELS[kind]"
            :selected="ui.isTimelineKindOn(kind)"
            @toggle="ui.toggleTimelineKind(kind)"
          />
        </span>
      </span>
      <span v-if="!narrowBar" class="mx-1 h-4 w-px bg-border-subtle" />
      <SelectChip
        label="Filter by component"
        :model-value="ui.timelineComponentFilter ?? ''"
        :options="componentOptions"
        @update:model-value="ui.timelineComponentFilter = $event === '' ? null : $event"
      />
      <SearchField
        v-model="ui.timelineSearch"
        :placeholder="masked ? 'Filter names (values masked)' : 'Filter…'"
        :width="narrowBar ? 'w-32' : 'w-64'"
      />
      <MaskTag v-if="masked" />
      <span class="ml-auto flex items-center gap-1.5">
        <SegmentedControl
          label="Timestamp format"
          :model-value="ui.prefs.timestampMode"
          :options="[
            { value: 'relative', label: 'relative' },
            { value: 'absolute', label: 'absolute' },
          ]"
          @update:model-value="ui.setTimestampMode($event as 'relative' | 'absolute')"
        />
        <WpButton variant="ghost" @click="clear">Clear</WpButton>
      </span>
    </div>

    <div class="flex min-h-0 flex-1">
      <div ref="listRoot" class="min-h-0 min-w-0 flex-1 overflow-auto">
        <EmptyState
          v-if="rows.length === 0"
          icon="clock"
          title="No activity recorded"
          body="Interact with the page to record commits, actions, morphs and events in one stream."
          link-label="How the timeline works"
          :link-href="docsUrl('timeline')"
        />

        <div v-for="(row, index) in rows" :key="index">
          <!-- A wire:navigate visit: a full-width boundary, never filtered away.
               A full reload clears the stream, so every boundary is a navigation. -->
          <div v-if="row.kind === 'navigated'" class="flex items-center gap-2 px-2 py-1.5" data-wp-boundary>
            <span class="h-px flex-1 bg-border-subtle" />
            <span class="flex items-center gap-1 text-micro tabular-nums text-text-muted"
              ><WpIcon name="navigation" :size="11" />navigation · {{ timestamp(row.ts, 'absolute', now) }}</span
            >
            <span class="h-px flex-1 bg-border-subtle" />
          </div>

          <template v-else>
            <!-- Three fixed columns (time · content · duration); the content opens
                 with a kind-icon column and a fixed slot, so names line up. -->
            <div
              class="wp-transition grid h-5.5 grid-cols-[64px_1fr_76px] items-center gap-2 px-2"
              :class="[
                row.kind === 'commit' && row.commitId === ui.highlightedCommit
                  ? 'bg-surface-selected shadow-[inset_2px_0_0_var(--color-accent)]'
                  : 'hover:bg-surface-hover',
                row.kind === 'commit' ? 'wp-focus cursor-default' : '',
              ]"
              :data-wp-commit-row="row.kind === 'commit' ? row.commitId : undefined"
              :tabindex="row.kind === 'commit' ? 0 : undefined"
              :aria-current="row.kind === 'commit' && row.commitId === ui.highlightedCommit ? 'true' : undefined"
              @click="row.kind === 'commit' && ui.selectTimelineCommit(row.commitId)"
              @keydown.enter="row.kind === 'commit' && ui.selectTimelineCommit(row.commitId)"
            >
              <span class="text-right text-micro tabular-nums text-text-muted">{{
                timestamp(rowTime(row), ui.prefs.timestampMode, now)
              }}</span>

              <span class="grid min-w-0 grid-cols-[14px_72px_minmax(0,1fr)] items-center gap-x-2">
                <template v-if="row.kind === 'commit'">
                  <WpIcon name="commit" :size="12" class="text-text-muted" />
                  <span class="flex"><StatusChip :tone="row.status" /></span>
                  <span class="flex min-w-0 items-center gap-2">
                    <span class="wp-truncate min-w-[3ch] font-mono text-small">{{ row.componentName }}</span>
                    <!-- The id gives way before the name does. -->
                    <span class="wp-truncate min-w-0 shrink-[4] font-mono text-micro text-text-muted">{{ shortId(row.commitId) }}</span>
                    <button
                      v-if="row.requestId"
                      type="button"
                      class="wp-focus inline-flex shrink-0 cursor-default items-center gap-1 rounded-badge text-small whitespace-nowrap text-text-link hover:underline"
                      data-wp-open-request
                      @click.stop="openRequest(row.requestId)"
                    >
                      Open request <WpIcon name="arrow" :size="11" />
                    </button>
                    <span
                      v-else-if="linkage === 'unreported' && row.status !== 'pending'"
                      class="shrink-0 text-micro text-text-muted"
                      :title="NO_LINK_REASON"
                      data-wp-no-request-link
                      >no request link</span
                    >
                  </span>
                </template>

                <template v-else-if="row.kind === 'action'">
                  <WpIcon name="call" :size="12" class="text-kind-client" />
                  <span class="flex"><StatusChip :tone="row.status" /></span>
                  <span class="flex min-w-0 items-center gap-2">
                    <span class="wp-truncate font-mono text-small text-kind-client">{{ row.method || '(unknown)' }}()</span>
                    <span class="wp-truncate font-mono text-small text-text-secondary">{{ row.componentName }}</span>
                    <span class="shrink-0 text-micro text-text-muted" title="This action was never attached to a commit"
                      >unlinked</span
                    >
                  </span>
                </template>

                <template v-else-if="row.kind === 'morph'">
                  <WpIcon name="html" :size="12" class="text-kind-html" />
                  <span class="text-small text-text-muted">morph</span>
                  <span class="wp-truncate font-mono text-small">{{ row.componentName }}</span>
                </template>

                <template v-else-if="row.kind === 'dom-event'">
                  <WpIcon name="event" :size="12" class="text-kind-event" />
                  <SourceLabel provenance="dom" />
                  <span class="flex min-w-0 items-center gap-2">
                    <span class="wp-truncate font-mono text-small text-kind-event">{{ row.name }}</span>
                    <span class="wp-truncate text-micro text-text-muted">{{ row.target }} · {{ row.componentName }}</span>
                    <span class="wp-truncate font-mono text-micro text-text-secondary"
                      ><MaskedText :text="jsonText(row.detail, masked)" :masked="masked"
                    /></span>
                  </span>
                </template>

                <template v-else-if="row.kind === 'lifecycle'">
                  <WpIcon name="event" :size="12" class="text-kind-event" />
                  <SourceLabel provenance="lifecycle" />
                  <span class="wp-truncate font-mono text-small text-kind-event">{{ row.name }}</span>
                </template>
              </span>

              <span class="text-right font-mono text-micro tabular-nums text-text-muted">{{
                row.kind === 'commit' || row.kind === 'action' || row.kind === 'morph' ? duration(row.durationMs) : ''
              }}</span>
            </div>

            <!-- Commit children: nested actions and dispatched events, on the
                 SAME three columns so durations stay in one line down the page. -->
            <template v-if="row.kind === 'commit'">
              <div
                v-for="action in showsNestedActions(filters) ? row.actions : []"
                :key="action.actionId"
                class="grid h-5 grid-cols-[64px_1fr_76px] items-center gap-2 px-2 hover:bg-surface-hover"
              >
                <span />
                <span class="flex min-w-0 items-center gap-2 pl-[22px]">
                  <StatusChip :tone="action.status" compact />
                  <WpIcon name="call" :size="11" class="shrink-0 text-kind-client" />
                  <span class="wp-truncate font-mono text-small text-kind-client"
                    >{{ action.method || '(unknown)'
                    }}<MaskedText
                      :text="action.params === undefined ? '()' : `(${jsonText(action.params, masked).slice(1, -1)})`"
                      :masked="masked"
                  /></span>
                  <span class="shrink-0 font-mono text-micro text-text-muted">{{ shortId(action.actionId) }}</span>
                  <span
                    v-if="action.error"
                    class="wp-truncate text-micro"
                    :class="action.status === 'cancelled' ? 'text-status-cancelled-text' : 'text-status-error-text'"
                    >{{ action.error }}</span
                  >
                </span>
                <span class="text-right font-mono text-micro tabular-nums text-text-muted">{{
                  duration(action.durationMs)
                }}</span>
              </div>

              <div
                v-for="(dispatch, d) in showsDispatches(filters) ? row.dispatches : []"
                :key="`d${d}`"
                class="grid h-5 grid-cols-[64px_1fr_76px] items-center gap-2 px-2"
                data-wp-dispatch-row
              >
                <span />
                <span class="flex min-w-0 items-center gap-1.5 pl-[22px]">
                  <WpIcon name="event" :size="11" class="shrink-0 text-kind-event" />
                  <span class="shrink-0 text-micro text-text-muted">dispatched</span>
                  <span class="shrink-0 font-mono text-small text-kind-event">{{ dispatch.name }}</span>
                  <span class="wp-truncate font-mono text-micro text-text-muted"
                    ><MaskedText :text="jsonText(dispatch.params, masked)" :masked="masked"
                  /></span>
                </span>
                <span />
              </div>

              <p
                v-if="row.error"
                class="grid grid-cols-[64px_1fr_76px] gap-2 px-2 pb-1 text-micro text-status-error-text"
              >
                <span /><span class="pl-[22px]">{{ row.error }}</span><span />
              </p>
            </template>

            <!-- Degraded-capture note: calm inset, deliberately NOT a warning. -->
            <p
              v-if="row.kind === 'dom-event' && row.dropped > 0"
              class="grid grid-cols-[64px_1fr_76px] gap-2 px-2 pb-1"
            >
              <span />
              <span class="rounded-control bg-surface-inset px-1.5 py-0.5 text-micro text-text-secondary"
                >{{ row.dropped }} excess CustomEvents dropped before this row</span
              >
              <span />
            </p>
          </template>
        </div>
      </div>

      <!-- Details, on demand (outcome A): a picked commit, or the one Events
           pointed at. It shows what the stream cuts off and adds no link the
           stream does not already carry. Wide panes only. -->
      <aside
        v-if="detailCommit && showDetails"
        class="flex min-h-0 w-[420px] shrink-0 flex-col overflow-auto border-l border-border-subtle"
        data-wp-timeline-details
      >
        <div class="flex h-6.5 shrink-0 items-center gap-2 border-b border-border-subtle px-3">
          <span class="text-micro font-semibold tracking-[0.08em] text-text-muted uppercase">Details</span>
          <span class="text-micro text-text-muted">commit</span>
          <span class="flex-1" />
          <IconButton icon="x" label="Close the details" @click="ui.selectTimelineCommit(null)" />
        </div>
        <div class="flex flex-wrap items-center gap-2 border-b border-border-subtle px-3 py-2">
          <WpIcon name="commit" :size="13" class="text-text-muted" />
          <span class="font-mono text-body font-semibold">commit {{ shortId(detailCommit.commitId) }}</span>
          <StatusChip :tone="detailCommit.status" />
          <span class="font-mono text-micro text-text-muted"
            >{{ duration(detailCommit.durationMs) }}<template v-if="detailCommit.startTs !== null">
              · {{ timestamp(detailCommit.startTs, 'relative', now) }} ·
              {{ timestamp(detailCommit.startTs, 'absolute', now) }}</template
            ></span
          >
        </div>
        <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 px-3 py-2 text-small">
          <dt class="text-text-muted">Commit</dt>
          <dd class="flex min-w-0 items-center gap-1 font-mono [overflow-wrap:anywhere]">
            {{ detailCommit.commitId }} <CopyButton :value="detailCommit.commitId" label="Copy commit id" />
          </dd>
          <dt class="text-text-muted">Component</dt>
          <dd class="min-w-0 font-mono">
            {{ detailCommit.componentName }}
            <span class="text-micro text-text-muted">{{ shortId(detailCommit.componentId) }}</span>
          </dd>
          <dt class="text-text-muted">Request</dt>
          <dd class="min-w-0">
            <button
              v-if="detailCommit.requestId"
              type="button"
              class="wp-focus inline-flex cursor-default items-center gap-1 text-small text-text-link hover:underline"
              @click="openRequest(detailCommit.requestId)"
            >
              Open request <WpIcon name="arrow" :size="11" />
            </button>
            <span v-else-if="linkage === 'unreported'" class="text-small text-text-secondary"
              >no request link — Livewire on this page does not report which request carried a commit.</span
            >
            <span v-else class="text-small text-text-muted">—</span>
          </dd>
          <template v-if="detailCommit.error">
            <dt class="text-text-muted">Error</dt>
            <dd class="min-w-0 text-status-error-text">{{ detailCommit.error }}</dd>
          </template>
        </dl>
        <template v-if="detailCommit.actions.length > 0">
          <p class="flex items-center gap-1.5 px-3 pt-1 text-micro text-text-muted">
            <WpIcon name="call" :size="11" class="text-kind-client" />Calls
            <span class="font-mono">{{ detailCommit.actions.length }}</span>
          </p>
          <div class="mx-3 mt-1 mb-2 flex flex-col gap-1">
            <div
              v-for="action in detailCommit.actions"
              :key="action.actionId"
              class="flex items-start gap-2 rounded-card bg-surface-inset px-2 py-1 font-mono text-small"
            >
              <StatusChip :tone="action.status" compact />
              <span class="min-w-0 text-kind-client [overflow-wrap:anywhere]"
                >{{ action.method || '(unknown)'
                }}<MaskedText
                  :text="action.params === undefined ? '()' : `(${jsonText(action.params, masked).slice(1, -1)})`"
                  :masked="masked"
              /></span>
            </div>
          </div>
        </template>
        <template v-if="detailCommit.dispatches.length > 0">
          <p class="flex items-center gap-1.5 px-3 pt-1 text-micro text-text-muted">
            <WpIcon name="event" :size="11" class="text-kind-event" />Dispatched events
            <span class="font-mono">{{ detailCommit.dispatches.length }}</span>
          </p>
          <div class="mx-3 mt-1 mb-2 flex flex-col gap-1">
            <div
              v-for="(dispatch, d) in detailCommit.dispatches"
              :key="d"
              class="rounded-card bg-surface-inset px-2 py-1 font-mono text-small [overflow-wrap:anywhere]"
            >
              <span class="text-kind-event">{{ dispatch.name }}</span>
              <span class="ml-1.5 text-text-secondary"><MaskedText :text="jsonText(dispatch.params, masked)" :masked="masked" /></span>
            </div>
          </div>
        </template>
      </aside>
    </div>
  </div>
</template>
