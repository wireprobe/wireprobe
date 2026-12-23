<script setup lang="ts">
/**
 * Timeline view (M2 §5; filters and cross-links added in M5 §4; M6.6).
 *
 * One reverse-chronological stream of mixed row kinds on THREE FIXED COLUMNS
 * — time · content · duration — aligned at every nesting depth, because the
 * durations and timestamps are meant to be scanned down the column. The
 * stream is the tab: it reads well as it is, so M6.6 kept its shape and gave
 * it the panel's vocabulary — a kind icon first on every row, a label as a
 * glyph and a word, a fill only for status. The filter chips carry the same
 * glyphs, so the bar is the stream's legend.
 *
 * Every row can be picked — a commit, a call or a dispatched event under it,
 * a morph, a DOM or lifecycle event — and its Details open: beside the
 * stream on a wide pane, under it on a narrow one, in its place on a pane
 * that is narrow and short. A row keeps to one line, so a payload is cut
 * there; the Details hold it whole (real-app use, 2026-11-10). Nothing is
 * picked until the reader picks, or another tab points at a commit (an
 * event's Show in Timeline →), so the stream keeps the full width by default.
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
import ComponentName from '../components/ui/ComponentName.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import FilterChip from '../components/ui/FilterChip.vue';
import type { IconName } from '../components/ui/icons';
import SourceLabel from '../components/ui/SourceLabel.vue';
import TimelineDetails from '../components/timeline/TimelineDetails.vue';
import { useContainerHeight, useContainerWidth } from '../components/ui/use-container-width';
import { useListNav } from '../components/ui/use-list-nav';
import { useNow } from '../components/ui/use-now';
import MaskedText from '../components/ui/MaskedText.vue';
import MaskTag from '../components/ui/MaskTag.vue';
import SearchField from '../components/ui/SearchField.vue';
import SegmentedControl from '../components/ui/SegmentedControl.vue';
import SelectChip from '../components/ui/SelectChip.vue';
import StatusChip from '../components/ui/StatusChip.vue';
import WpButton from '../components/ui/WpButton.vue';
import { panelFrame } from '../components/ui/panel-frame';
import WpIcon from '../components/ui/WpIcon.vue';
import { docsUrl } from '../docs';
import { useMirrorStore } from '../stores/mirror';
import { TIMELINE_KINDS, useUiStore } from '../stores/ui';
import { duration, shortId, timestamp } from '../viewmodel/format';
import { jsonText, navigationPathText } from '../viewmodel/mask';
import {
  actionKey,
  buildTimeline,
  commitKey,
  commitLinkage,
  dispatchKey,
  filterTimelineRows,
  resolveTimelineSelection,
  showsDispatches,
  showsNestedActions,
  timelineKeysInOrder,
  timelineRowKey,
  type TimelineRow,
} from '../viewmodel/timeline';

const mirror = useMirrorStore();
const ui = useUiStore();

/** The row picked is kept in view: centred when the tab opens on it (a commit
 * pointed out from another tab), nudged into view when it changes here. */
const listRoot = ref<HTMLElement | null>(null);
let opened = false;
watch(
  () => ui.selectedTimelineKey,
  async (key) => {
    const block = opened ? 'nearest' : 'center';
    opened = true;
    if (key === null) return;
    await nextTick();
    listRoot.value?.querySelector<HTMLElement>('[data-wp-row][aria-current="true"]')?.scrollIntoView?.({ block });
  },
  { immediate: true },
);
/** Mask values (ADR-0002): details and params render masked, at render only. */
const masked = computed(() => ui.prefs.maskValues);
/** Ticks while a relative time is on screen: the stream's column in relative
 * mode, or the open Details (which always show both forms). */
const now = useNow(() => ui.prefs.timestampMode === 'relative' || ui.selectedTimelineKey !== null);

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

/** The row whose Details are open. Resolved against the whole stream, so a
 * filter never closes the Details of a row the reader picked. */
const selection = computed(() => resolveTimelineSelection(allRows.value, ui.selectedTimelineKey));
const isSelected = (key: string): boolean => selection.value?.key === key;
function select(key: string): void {
  ui.selectTimelineRow(key);
}
const nav = useListNav({
  keys: () => timelineKeysInOrder(rows.value, filters.value),
  active: () => selection.value?.key ?? null,
  activate: select,
});
function onListKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && selection.value !== null) {
    ui.selectTimelineRow(null);
    return;
  }
  const target = event.target;
  // Enter or Space on a row picks it; on a link inside a row they are the link's.
  if ((event.key === 'Enter' || event.key === ' ') && target instanceof HTMLElement && target.hasAttribute('data-wp-row')) {
    event.preventDefault();
    target.click();
    return;
  }
  nav.onKeydown(event);
}
const SELECTED = 'bg-surface-selected shadow-[inset_3px_0_0_var(--color-accent)]';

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

/** Each kind's glyph is its row's icon, so the chips are the stream's legend. */
const KIND_ICONS: Record<(typeof TIMELINE_KINDS)[number], IconName> = {
  commits: 'commit',
  actions: 'call',
  morphs: 'html',
  events: 'event',
  dom: 'dom',
  lifecycle: 'flag',
};

/** Width-driven layout: the bar takes two rows below 900 px; below 560 px the chips keep check + glyph and commits their compact chip. */
const { width: rootWidth, bind: bindRootWidth } = useContainerWidth();
const { height: rootHeight, bind: bindRootHeight } = useContainerHeight();
function bindRoot(element: Element | null): void {
  bindRootWidth(element);
  bindRootHeight(element);
}
const twoRows = computed(() => rootWidth.value < 900);
const narrow = computed(() => rootWidth.value < 560);
/** The Details sit beside the stream from 900 px; under it below that; and
 * take its place when the pane is also too short for both. */
const detailsBeside = computed(() => rootWidth.value >= 900);
const SHORT_HEIGHT = 380;
const detailsPushed = computed(() => selection.value !== null && !detailsBeside.value && rootHeight.value < SHORT_HEIGHT);

const rowTime = (row: TimelineRow): number | null => {
  if (row.kind === 'commit') return row.startTs;
  if (row.kind === 'action') return row.startTs ?? row.terminalTs;
  return row.ts;
};
</script>

<template>
  <div :ref="(el) => bindRoot(el as Element | null)" class="flex min-h-0 flex-1 flex-col bg-surface-panel">
    <!-- Filter bar: one row when wide; two below 900 px (the kinds and Clear,
         then the component, the search and the time format); below 560 px
         the kind chips keep their check and glyph. Nothing scrolls sideways. -->
    <div class="shrink-0 border-b border-border-subtle" data-wp-timeline-filters>
      <div class="flex min-h-10 items-center gap-1.5 px-3" :class="twoRows ? 'flex-wrap py-1.5' : ''">
        <span class="flex items-center gap-1.5" data-wp-timeline-kinds>
          <FilterChip
            v-for="kind in TIMELINE_KINDS"
            :key="kind"
            :label="KIND_LABELS[kind]"
            :icon="KIND_ICONS[kind]"
            :compact="narrow"
            :selected="ui.isTimelineKindOn(kind)"
            @toggle="ui.toggleTimelineKind(kind)"
          />
        </span>
        <template v-if="twoRows">
          <MaskTag v-if="masked" />
          <WpButton class="ml-auto" variant="ghost" @click="clear">Clear</WpButton>
          <span class="flex min-w-0 basis-full items-center gap-1.5">
            <SelectChip
              label="Filter by component"
              width="w-[150px] min-w-[72px] shrink"
              :model-value="ui.timelineComponentFilter ?? ''"
              :options="componentOptions"
              @update:model-value="ui.timelineComponentFilter = $event === '' ? null : $event"
            />
            <SearchField
              v-model="ui.timelineSearch"
              :placeholder="masked ? 'Filter names (values masked)' : 'Filter…'"
              width="min-w-0 flex-1"
            />
            <SegmentedControl
              label="Timestamp format"
              :model-value="ui.prefs.timestampMode"
              :options="[
                { value: 'relative', label: 'relative' },
                { value: 'absolute', label: 'absolute' },
              ]"
              @update:model-value="ui.setTimestampMode($event as 'relative' | 'absolute')"
            />
          </span>
        </template>
        <template v-else>
          <span class="mx-1 h-4 w-px bg-border-subtle" />
          <SelectChip
            label="Filter by component"
            width="w-[150px] min-w-0 shrink"
            :model-value="ui.timelineComponentFilter ?? ''"
            :options="componentOptions"
            @update:model-value="ui.timelineComponentFilter = $event === '' ? null : $event"
          />
          <SearchField
            v-model="ui.timelineSearch"
            :placeholder="masked ? 'Filter names (values masked)' : 'Filter…'"
            width="w-64"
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
        </template>
      </div>
    </div>

    <div class="flex min-h-0 flex-1" :class="detailsBeside ? '' : 'flex-col'">
    <div v-show="!detailsPushed" ref="listRoot" class="wp-reading min-h-0 min-w-0 flex-1 overflow-auto" @keydown="onListKeydown">
      <EmptyState
        v-if="rows.length === 0"
        icon="timeline"
        title="No activity recorded"
        body="Interact with the page to record commits, actions, morphs and events in one stream."
        link-label="How the timeline works"
        :link-href="docsUrl('timeline')"
      />

      <div v-for="(row, index) in rows" :key="index" class="border-b border-border-subtle">
        <!-- A wire:navigate visit: a full-width boundary, never filtered away.
             A full reload clears the stream, so every boundary is a navigation.
             It says where the visit landed, when the agent reported it. -->
        <div v-if="row.kind === 'navigated'" class="flex h-8 items-center gap-2 bg-surface-raised px-4" data-wp-boundary>
          <span class="h-px min-w-4 flex-1 bg-border-subtle" />
          <span class="flex min-w-0 items-center gap-1.5 text-micro tabular-nums whitespace-nowrap text-text-muted"
            ><WpIcon name="navigation" :size="11" class="shrink-0" />navigation
            <template v-if="row.path !== undefined"
              >·
              <span
                class="wp-truncate font-mono text-text-secondary"
                :title="navigationPathText(row.path, masked)"
                data-wp-boundary-path
                >{{ navigationPathText(row.path, masked) }}</span
              ></template
            >
            · {{ timestamp(row.ts, 'absolute', now) }}</span
          >
          <span class="h-px min-w-4 flex-1 bg-border-subtle" />
        </div>

        <template v-else>
          <!-- Three fixed columns (time · content · duration). The content opens
               with the row's kind icon; what follows is the row's own. A short
               panel keeps the reading size and gives up the row's air. -->
          <div
            class="wp-focus wp-transition grid cursor-default grid-cols-[64px_minmax(0,1fr)_76px] items-center gap-3 px-4"
            :class="[
              isSelected(timelineRowKey(row)!) ? SELECTED : 'hover:bg-surface-hover',
              panelFrame.short ? 'min-h-8 py-1' : 'min-h-11 py-2',
            ]"
            role="button"
            :tabindex="nav.tabIndex(timelineRowKey(row)!)"
            :data-wp-commit-row="row.kind === 'commit' ? row.commitId : undefined"
            :data-wp-timeline-row="row.kind"
            :aria-current="isSelected(timelineRowKey(row)!) ? 'true' : undefined"
            data-wp-row
            @click="select(timelineRowKey(row)!)"
          >
            <span class="text-right text-micro tabular-nums text-text-muted">{{
              timestamp(rowTime(row), ui.prefs.timestampMode, now)
            }}</span>

            <span class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <template v-if="row.kind === 'commit'">
                <WpIcon name="commit" :size="12" class="text-text-muted" />
                <StatusChip :tone="row.status" :compact="narrow" />
                <ComponentName class="min-w-[3ch] font-mono text-small" :name="row.componentName" />
                <span class="shrink-0 font-mono text-micro text-text-muted">{{ shortId(row.commitId) }}</span>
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
              </template>

              <template v-else-if="row.kind === 'action'">
                <WpIcon name="call" :size="12" class="text-kind-client" />
                <StatusChip :tone="row.status" :compact="narrow" />
                <span class="wp-truncate font-mono text-small"><span class="text-kind-client">{{ row.method || '(unknown)' }}</span>()</span>
                <ComponentName class="font-mono text-small text-text-secondary" :name="row.componentName" />
                <span class="shrink-0 text-micro text-text-muted" title="This action was never attached to a commit" data-wp-unlinked
                  >unlinked</span
                >
              </template>

              <template v-else-if="row.kind === 'morph'">
                <WpIcon name="html" :size="12" class="text-kind-html" />
                <span class="shrink-0 text-small text-text-muted">morph</span>
                <ComponentName class="font-mono text-small" :name="row.componentName" />
              </template>

              <template v-else-if="row.kind === 'dom-event'">
                <WpIcon name="event" :size="12" class="text-kind-event" />
                <span class="wp-truncate font-mono text-small text-kind-event">{{ row.name }}</span>
                <SourceLabel provenance="dom" />
                <span class="wp-truncate text-micro text-text-muted">{{ row.target }} · {{ row.componentName }}</span>
                <span class="wp-truncate font-mono text-micro text-text-secondary"
                  ><MaskedText :text="jsonText(row.detail, masked)" :masked="masked"
                /></span>
              </template>

              <template v-else-if="row.kind === 'lifecycle'">
                <WpIcon name="event" :size="12" class="text-kind-event" />
                <span class="wp-truncate font-mono text-small text-kind-event">{{ row.name }}</span>
                <SourceLabel provenance="lifecycle" />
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
              class="wp-focus grid h-6.5 cursor-default grid-cols-[64px_minmax(0,1fr)_76px] items-center gap-3 px-4"
              :class="isSelected(actionKey(action.actionId)) ? SELECTED : 'hover:bg-surface-hover'"
              role="button"
              :tabindex="nav.tabIndex(actionKey(action.actionId))"
              :aria-current="isSelected(actionKey(action.actionId)) ? 'true' : undefined"
              data-wp-row
              data-wp-action-row
              @click="select(actionKey(action.actionId))"
            >
              <span />
              <span class="flex min-w-0 items-center gap-2 pl-[22px]">
                <WpIcon name="call" :size="11" class="shrink-0 text-kind-client" />
                <StatusChip :tone="action.status" compact />
                <span class="wp-truncate font-mono text-small"
                  ><span class="text-kind-client">{{ action.method || '(unknown)' }}</span
                  ><MaskedText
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

            <!-- A dispatched event reads as every event does: the icon, the name
                 in the event tint, its source as a glyph and a word. -->
            <div
              v-for="(dispatch, d) in showsDispatches(filters) ? row.dispatches : []"
              :key="`d${d}`"
              class="wp-focus grid h-6.5 cursor-default grid-cols-[64px_minmax(0,1fr)_76px] items-center gap-3 px-4"
              :class="isSelected(dispatchKey(row.commitId, d)) ? SELECTED : 'hover:bg-surface-hover'"
              role="button"
              :tabindex="nav.tabIndex(dispatchKey(row.commitId, d))"
              :aria-current="isSelected(dispatchKey(row.commitId, d)) ? 'true' : undefined"
              data-wp-row
              data-wp-dispatch-row
              @click="select(dispatchKey(row.commitId, d))"
            >
              <span />
              <span class="flex min-w-0 items-center gap-2 pl-[22px]">
                <WpIcon name="event" :size="11" class="shrink-0 text-kind-event" />
                <span class="shrink-0 font-mono text-small text-kind-event">{{ dispatch.name }}</span>
                <SourceLabel provenance="server" />
                <span class="wp-truncate font-mono text-micro text-text-secondary"
                  ><MaskedText :text="jsonText(dispatch.params, masked)" :masked="masked"
                /></span>
              </span>
              <span />
            </div>

            <p
              v-if="row.error"
              class="grid grid-cols-[64px_minmax(0,1fr)_76px] gap-3 px-4 pb-1.5 text-micro text-status-error-text"
            >
              <span /><span class="pl-[22px]">{{ row.error }}</span><span />
            </p>
          </template>

          <!-- Degraded-capture note: calm inset, deliberately NOT a warning. -->
          <p
            v-if="row.kind === 'dom-event' && row.dropped > 0"
            class="grid grid-cols-[64px_minmax(0,1fr)_76px] gap-3 px-4 pb-1.5"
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

    <!-- Details of the row picked: beside the stream, under it, or in its place. -->
    <aside
      v-if="selection"
      class="wp-reading @container flex min-h-0 flex-col"
      :class="
        detailsBeside
          ? 'w-[420px] shrink-0 border-l border-border-subtle'
          : detailsPushed
            ? 'flex-1'
            : 'h-[45%] min-h-[132px] shrink-0 border-t border-border-subtle'
      "
    >
      <TimelineDetails
        :key="selection.key"
        :selection="selection"
        :now="now"
        :linkage="linkage"
        :pushed="detailsPushed"
        @close="ui.selectTimelineRow(null)"
        @select="select"
      />
    </aside>
    </div>
  </div>
</template>
