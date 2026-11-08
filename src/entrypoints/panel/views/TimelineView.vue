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
import ProvenanceBadge from '../components/ui/ProvenanceBadge.vue';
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

const rowTime = (row: TimelineRow): number | null => {
  if (row.kind === 'commit') return row.startTs;
  if (row.kind === 'action') return row.startTs ?? row.terminalTs;
  return row.ts;
};
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col bg-surface-panel">
    <div class="flex h-8 shrink-0 items-center gap-1.5 border-b border-border-subtle px-2">
      <FilterChip
        v-for="kind in TIMELINE_KINDS"
        :key="kind"
        :label="KIND_LABELS[kind]"
        :selected="ui.isTimelineKindOn(kind)"
        @toggle="ui.toggleTimelineKind(kind)"
      />
      <span class="mx-1 h-4 w-px bg-border-subtle" />
      <SelectChip
        label="Filter by component"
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
    </div>

    <div ref="listRoot" class="min-h-0 flex-1 overflow-auto">
      <EmptyState
        v-if="rows.length === 0"
        icon="clock"
        title="No activity recorded"
        body="Interact with the page to record commits, actions, morphs and events in one stream."
        link-label="How the timeline works"
        :link-href="docsUrl('timeline')"
      />

      <div v-for="(row, index) in rows" :key="index">
        <!-- Navigation marker: a full-width boundary, never filtered away. -->
        <div v-if="row.kind === 'navigated'" class="flex items-center gap-2 px-2 py-1.5">
          <span class="h-px flex-1 bg-border-subtle" />
          <span class="text-micro tabular-nums text-text-muted"
            >page navigated · {{ timestamp(row.ts, 'absolute', now) }}</span
          >
          <span class="h-px flex-1 bg-border-subtle" />
        </div>

        <template v-else>
          <div
            class="wp-transition grid h-5.5 grid-cols-[64px_1fr_76px] items-center gap-2 px-2"
            :class="
              row.kind === 'commit' && row.commitId === ui.highlightedCommit
                ? 'bg-surface-selected shadow-[inset_2px_0_0_var(--color-accent)]'
                : 'hover:bg-surface-hover'
            "
            :data-wp-commit-row="row.kind === 'commit' ? row.commitId : undefined"
          >
            <span class="text-right text-micro tabular-nums text-text-muted">{{
              timestamp(rowTime(row), ui.prefs.timestampMode, now)
            }}</span>

            <span class="flex min-w-0 items-center gap-2">
              <template v-if="row.kind === 'commit'">
                <StatusChip :tone="row.status" />
                <span class="wp-truncate font-mono text-small">{{ row.componentName }}</span>
                <span class="shrink-0 font-mono text-micro text-text-muted">{{
                  shortId(row.commitId)
                }}</span>
                <button
                  v-if="row.requestId"
                  type="button"
                  class="wp-focus inline-flex shrink-0 cursor-default items-center gap-1 rounded-badge text-small text-text-link hover:underline"
                  @click="openRequest(row.requestId)"
                >
                  <WpIcon name="link" :size="11" />open request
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
                <StatusChip :tone="row.status" />
                <span class="wp-truncate font-mono text-small"
                  >{{ row.method || '(unknown)' }}()</span
                >
                <span class="wp-truncate font-mono text-small text-text-secondary">{{
                  row.componentName
                }}</span>
                <span
                  class="inline-flex h-4 shrink-0 items-center rounded-control border border-border-strong px-1.5 text-micro text-text-secondary"
                  title="This action was never attached to a commit"
                  >unlinked</span
                >
              </template>

              <template v-else-if="row.kind === 'morph'">
                <span
                  class="inline-flex h-4.5 shrink-0 items-center rounded-control border border-status-neutral-border px-1.5 text-small text-status-neutral-text"
                  >morph</span
                >
                <span class="wp-truncate font-mono text-small">{{ row.componentName }}</span>
              </template>

              <template v-else-if="row.kind === 'dom-event'">
                <ProvenanceBadge provenance="dom" />
                <span class="wp-truncate font-mono text-small">{{ row.name }}</span>
                <span class="wp-truncate text-micro text-text-muted"
                  >{{ row.target }} · {{ row.componentName }}</span
                >
                <span class="wp-truncate font-mono text-micro text-text-secondary"
                  ><MaskedText :text="jsonText(row.detail, masked)" :masked="masked"
                /></span>
              </template>

              <template v-else-if="row.kind === 'lifecycle'">
                <ProvenanceBadge provenance="lifecycle" />
                <span class="wp-truncate font-mono text-small">{{ row.name }}</span>
              </template>
            </span>

            <span class="text-right font-mono text-micro tabular-nums text-text-muted">{{
              row.kind === 'commit' || row.kind === 'action'
                ? duration(row.durationMs)
                : row.kind === 'morph'
                  ? duration(row.durationMs)
                  : ''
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
                <span class="wp-truncate font-mono text-small"
                  >{{ action.method || '(unknown)'
                  }}<MaskedText
                    :text="action.params === undefined ? '()' : `(${jsonText(action.params, masked).slice(1, -1)})`"
                    :masked="masked"
                /></span>
                <span class="shrink-0 font-mono text-micro text-text-muted">{{
                  shortId(action.actionId)
                }}</span>
                <span
                  v-if="action.error"
                  class="wp-truncate text-micro"
                  :class="
                    action.status === 'cancelled'
                      ? 'text-status-cancelled-text'
                      : 'text-status-error-text'
                  "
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
            >
              <span />
              <span class="wp-truncate pl-[22px] font-mono text-micro text-text-muted"
                >↳ dispatched {{ dispatch.name }}
                <MaskedText :text="jsonText(dispatch.params, masked)" :masked="masked"
              /></span>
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
            <span
              class="rounded-control bg-surface-inset px-1.5 py-0.5 text-micro text-text-secondary"
              >{{ row.dropped }} excess CustomEvents dropped before this row</span
            >
            <span />
          </p>
        </template>
      </div>
    </div>
  </div>
</template>
