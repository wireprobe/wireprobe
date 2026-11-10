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
 * glyphs, so the bar is the stream's legend. There is no Details column:
 * nothing in a row is hidden that a column would reveal, and a commit's
 * detail lives in Requests, one link away. A row is selected only when
 * another tab pointed at it (an event's Show in Timeline →).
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
import type { IconName } from '../components/ui/icons';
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
const { width: rootWidth, bind: bindRoot } = useContainerWidth();
const twoRows = computed(() => rootWidth.value < 900);
const narrow = computed(() => rootWidth.value < 560);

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
      <div class="flex min-h-8 items-center gap-1.5 px-2" :class="twoRows ? 'flex-wrap py-1' : ''">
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

    <div ref="listRoot" class="min-h-0 min-w-0 flex-1 overflow-auto">
      <EmptyState
        v-if="rows.length === 0"
        icon="timeline"
        title="No activity recorded"
        body="Interact with the page to record commits, actions, morphs and events in one stream."
        link-label="How the timeline works"
        :link-href="docsUrl('timeline')"
      />

      <div v-for="(row, index) in rows" :key="index">
        <!-- A wire:navigate visit: a full-width boundary, never filtered away.
             A full reload clears the stream, so every boundary is a navigation. -->
        <div v-if="row.kind === 'navigated'" class="flex h-6.5 items-center gap-2 px-2" data-wp-boundary>
          <span class="h-px flex-1 bg-border-subtle" />
          <span class="flex items-center gap-1.5 text-micro tabular-nums text-text-muted"
            ><WpIcon name="navigation" :size="11" />navigation · {{ timestamp(row.ts, 'absolute', now) }}</span
          >
          <span class="h-px flex-1 bg-border-subtle" />
        </div>

        <template v-else>
          <!-- Three fixed columns (time · content · duration). The content opens
               with the row's kind icon; what follows is the row's own. -->
          <div
            class="wp-transition grid h-5.5 grid-cols-[64px_minmax(0,1fr)_76px] items-center gap-2 px-2"
            :class="
              row.kind === 'commit' && row.commitId === ui.highlightedCommit
                ? 'bg-surface-selected shadow-[inset_2px_0_0_var(--color-accent)]'
                : 'hover:bg-surface-hover'
            "
            :data-wp-commit-row="row.kind === 'commit' ? row.commitId : undefined"
            :aria-current="row.kind === 'commit' && row.commitId === ui.highlightedCommit ? 'true' : undefined"
          >
            <span class="text-right text-micro tabular-nums text-text-muted">{{
              timestamp(rowTime(row), ui.prefs.timestampMode, now)
            }}</span>

            <span class="flex min-w-0 items-center gap-2">
              <template v-if="row.kind === 'commit'">
                <WpIcon name="commit" :size="12" class="text-text-muted" />
                <StatusChip :tone="row.status" :compact="narrow" />
                <span class="wp-truncate min-w-[3ch] font-mono text-small">{{ row.componentName }}</span>
                <span class="shrink-0 font-mono text-micro text-text-muted">{{ shortId(row.commitId) }}</span>
                <button
                  v-if="row.requestId"
                  type="button"
                  class="wp-focus inline-flex shrink-0 cursor-default items-center gap-1 rounded-badge text-small whitespace-nowrap text-text-link hover:underline"
                  data-wp-open-request
                  @click="openRequest(row.requestId)"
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
                <span class="wp-truncate font-mono text-small text-text-secondary">{{ row.componentName }}</span>
                <span class="shrink-0 text-micro text-text-muted" title="This action was never attached to a commit" data-wp-unlinked
                  >unlinked</span
                >
              </template>

              <template v-else-if="row.kind === 'morph'">
                <WpIcon name="html" :size="12" class="text-kind-html" />
                <span class="shrink-0 text-small text-text-muted">morph</span>
                <span class="wp-truncate font-mono text-small">{{ row.componentName }}</span>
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
              class="grid h-5 grid-cols-[64px_minmax(0,1fr)_76px] items-center gap-2 px-2 hover:bg-surface-hover"
              data-wp-action-row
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
              class="grid h-5 grid-cols-[64px_minmax(0,1fr)_76px] items-center gap-2 px-2"
              data-wp-dispatch-row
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
              class="grid grid-cols-[64px_minmax(0,1fr)_76px] gap-2 px-2 pb-1 text-micro text-status-error-text"
            >
              <span /><span class="pl-[22px]">{{ row.error }}</span><span />
            </p>
          </template>

          <!-- Degraded-capture note: calm inset, deliberately NOT a warning. -->
          <p
            v-if="row.kind === 'dom-event' && row.dropped > 0"
            class="grid grid-cols-[64px_minmax(0,1fr)_76px] gap-2 px-2 pb-1"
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
  </div>
</template>
