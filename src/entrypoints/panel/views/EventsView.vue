<script setup lang="ts">
/**
 * Events view (M5 §3) — the catalog + detail + replay surface.
 *
 * It renders from the SAME mirrored history the Timeline reads; there is no
 * second store and no duplicated data. Its one non-negotiable rule: the three
 * provenances (server-driven dispatch, DOM CustomEvent, lifecycle event) are
 * different kinds of fact. They are listed together in time order and are
 * never merged, never colour-blended into one another, and nothing here
 * asserts that any one of them caused any other.
 *
 * Clear is a panel-local watermark: it hides what is currently listed. The
 * agent's buffer is untouched, so a re-sync re-hides exactly the same rows
 * rather than resurrecting them.
 */
import { computed, ref } from 'vue';
import StateNode from '../components/StateNode.vue';
import CopyButton from '../components/ui/CopyButton.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import IconButton from '../components/ui/IconButton.vue';
import SourceLabel from '../components/ui/SourceLabel.vue';
import SearchField from '../components/ui/SearchField.vue';
import SectionHeader from '../components/ui/SectionHeader.vue';
import SelectChip from '../components/ui/SelectChip.vue';
import SplitPane from '../components/ui/SplitPane.vue';
import WpButton from '../components/ui/WpButton.vue';
import WpIcon from '../components/ui/WpIcon.vue';
import WpToggle from '../components/ui/WpToggle.vue';
import { useListNav } from '../components/ui/use-list-nav';
import { useContainerWidth } from '../components/ui/use-container-width';
import { docsUrl } from '../docs';
import { panel } from '../port';
import { useCommandsStore } from '../stores/commands';
import { useConnectionStore } from '../stores/connection';
import { useMirrorStore } from '../stores/mirror';
import { useUiStore } from '../stores/ui';
import { canDispatchCommands } from '../viewmodel/editing';
import { absoluteTimeMs, relativeTime, timestamp } from '../viewmodel/format';
import { buildEventRows, eventOrigin, filterEventRows, newestFirst, type EventRow } from '../viewmodel/events';
import { deriveRequestRows } from '../viewmodel/requests';
import { shortId } from '../viewmodel/format';

const mirror = useMirrorStore();
const ui = useUiStore();
const commands = useCommandsStore();
const connection = useConnectionStore();

/** Recomputed on every render tick that matters; relative times are labels,
 * not a live clock, so a re-render is what refreshes them. */
const now = ref(Date.now());

const allRows = computed(() => buildEventRows(mirror.events, (id) => mirror.componentName(id)));

const rows = computed(() =>
  newestFirst(
    filterEventRows(allRows.value, {
      search: ui.eventSearch,
      source: ui.eventSourceFilter,
      componentId: ui.eventComponentFilter,
      showLifecycle: ui.prefs.showLifecycleEvents,
      clearedAt: ui.eventsClearedAt,
    }),
  ),
);

/** Selection follows focus: arrowing the catalog reads each event's payload
 * and replay state in turn, the same as clicking down the list. */
const nav = useListNav({
  keys: () => rows.value.map((row) => row.key),
  active: () => ui.selectedEventKey,
  activate: (key) => ui.selectEvent(key),
});

/** The selected event's origin (server-driven only), and whether its request is still listed. */
const origin = computed(() => (selected.value ? eventOrigin(selected.value, mirror.events) : null));
const listedRequests = computed(() => new Set(deriveRequestRows(mirror.events).map((row) => row.requestId)));
const requestListed = (requestId: string): boolean => listedRequests.value.has(requestId);

const selected = computed<EventRow | null>(
  () => rows.value.find((row) => row.key === ui.selectedEventKey) ?? null,
);

const componentOptions = computed(() => [
  { value: '', label: 'Component: All' },
  ...mirror.components.map((component) => ({ value: component.id, label: component.name })),
]);

const canDispatch = computed(() => canDispatchCommands(connection.status, connection.syncing));

const replayCommand = computed(() =>
  selected.value === null ? undefined : commands.latestDispatch(selected.value.name),
);

function clear(): void {
  const latest = rows.value[0]?.ts ?? Date.now();
  ui.clearEvents(latest);
}

function replay(): void {
  const row = selected.value;
  if (row === null || !row.replay.replayable) return;
  panel.dispatch(row.name, row.payload, {
    ...(row.componentId !== null ? { componentId: row.componentId } : {}),
    ...(row.self !== undefined ? { self: row.self } : {}),
    ...(row.targetName !== undefined ? { targetName: row.targetName } : {}),
  });
  now.value = Date.now();
}

/** Columns of the catalog: icon · event · source · origin · time. */
const LIST_GRID = 'grid-cols-[12px_minmax(0,1.2fr)_76px_minmax(0,1fr)_48px]';

/** Filters that can empty a non-empty catalog. */
const filtered = computed(
  () =>
    allRows.value.length > 0 &&
    (ui.eventSearch !== '' || ui.eventSourceFilter !== null || ui.eventComponentFilter !== null),
);

/** A narrow detail keeps the action bar to one line; the explainer moves behind ⓘ. */
const { width: detailWidth, bind: bindDetail } = useContainerWidth();
const narrowDetail = computed(() => detailWidth.value > 0 && detailWidth.value < 560);

const DISPATCH_EXPLAINER =
  "Re-fires this event with the captured payload, through Livewire's own dispatch API. The outcome reads pending → dispatched / failed / unconfirmed on this line; anything the server does about it arrives as ordinary commit and request traffic.";

const payloadEntries = computed(() => {
  const payload = selected.value?.payload;
  if (payload === null || payload === undefined) return [];
  if (Array.isArray(payload)) return payload.map((value, index) => [String(index), value] as const);
  if (typeof payload === 'object') return Object.entries(payload);
  return [['payload', payload] as const];
});
</script>

<template>
  <SplitPane
    label="Events"
    :model-value="ui.prefs.splitEvents"
    :has-selection="selected !== null"
    @update:model-value="ui.setSplit('splitEvents', $event)"
    @back="ui.selectEvent(null)"
  >
    <template #crumb>
      <span class="flex min-w-0 items-center gap-1.5 font-mono text-body text-kind-event"
        ><WpIcon name="event" :size="12" class="shrink-0" /><span class="wp-truncate">{{ selected?.name }}</span></span
      >
    </template>

    <!-- ---------------------------------------------------------------- -->
    <template #list>
      <div class="flex shrink-0 items-center gap-2 p-2">
        <SearchField
          v-model="ui.eventSearch"
          :placeholder="ui.prefs.maskValues ? 'Filter names (values masked)' : 'Filter events…'"
        />
        <WpButton variant="ghost" @click="clear">Clear</WpButton>
      </div>
      <div
        class="flex h-6.5 shrink-0 items-center gap-1.5 border-b border-border-subtle px-2 text-micro text-text-muted"
      >
        <SelectChip
          label="Filter by source"
          :model-value="ui.eventSourceFilter ?? ''"
          :options="[
            { value: '', label: 'Source: All' },
            { value: 'server', label: 'Server-driven' },
            { value: 'dom', label: 'DOM CustomEvent' },
            { value: 'lifecycle', label: 'Lifecycle' },
          ]"
          @update:model-value="
            ui.eventSourceFilter = $event === '' ? null : ($event as 'server' | 'dom' | 'lifecycle')
          "
        />
        <SelectChip
          label="Filter by component"
          :model-value="ui.eventComponentFilter ?? ''"
          :options="componentOptions"
          @update:model-value="ui.eventComponentFilter = $event === '' ? null : $event"
        />
        <span class="ml-auto flex items-center gap-1.5">
          <span>Lifecycle</span>
          <WpToggle
            :model-value="ui.prefs.showLifecycleEvents"
            label="Show lifecycle events"
            @update:model-value="ui.setShowLifecycleEvents($event)"
          />
          <span class="tabular-nums">{{ rows.length }}</span>
        </span>
      </div>

      <!-- Columns, as every list in the panel (M6.6 outcome A). -->
      <div
        v-if="rows.length > 0"
        class="grid h-5.5 shrink-0 items-center gap-x-2 border-b border-border-subtle px-2 text-micro font-semibold tracking-[0.06em] text-text-muted uppercase"
        :class="LIST_GRID"
        data-wp-events-columns
      >
        <span /><span>Event</span><span>Source</span><span>Origin</span><span class="text-right">Time</span>
      </div>

      <div class="min-h-0 flex-1 overflow-auto" @keydown="nav.onKeydown">
        <EmptyState
          v-if="rows.length === 0 && !filtered"
          icon="event"
          title="No events captured"
          body="Dispatched events, DOM CustomEvents and lifecycle events land here as they fire. Interact with the page to see them."
          link-label="Capture & privacy"
          :link-href="docsUrl('privacy')"
        />
        <p v-else-if="rows.length === 0" class="px-2 py-3 text-body text-text-secondary" data-wp-events-no-match>
          No event matches the filters.
        </p>
        <button
          v-for="row in rows"
          :key="row.key"
          type="button"
          data-wp-row
          :tabindex="nav.tabIndex(row.key)"
          class="wp-focus wp-transition grid h-6 w-full cursor-default items-center gap-x-2 px-2 text-left"
          :class="[
            LIST_GRID,
            row.key === ui.selectedEventKey
              ? 'bg-surface-selected shadow-[inset_2px_0_0_var(--color-accent)] hover:bg-surface-selected-hover'
              : 'hover:bg-surface-hover',
          ]"
          @click="ui.selectEvent(row.key)"
        >
          <WpIcon name="event" :size="12" class="text-kind-event" />
          <span class="wp-truncate font-mono text-small text-kind-event">{{ row.name }}</span>
          <SourceLabel :provenance="row.provenance" />
          <span class="wp-truncate text-micro text-text-muted">{{ row.origin ?? '' }}</span>
          <span class="text-right text-micro tabular-nums whitespace-nowrap text-text-muted">{{
            timestamp(row.ts, ui.prefs.timestampMode, now)
          }}</span>
        </button>
      </div>
    </template>

    <!-- ---------------------------------------------------------------- -->
    <template #detail>
      <EmptyState
        v-if="!selected"
        icon="event"
        title="Select an event"
        body="Pick an event to see where it came from, its captured payload, and whether it can be dispatched again."
      />
      <div v-else :ref="(el) => bindDetail(el as Element | null)" class="flex min-h-0 flex-1 flex-col">
        <!-- The summary line: what the event is, its source, when. -->
        <div
          class="flex min-h-[34px] shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-border-subtle px-3 py-[7px]"
          data-wp-event-summary
        >
          <span class="flex min-w-0 items-center gap-1.5 font-mono text-body font-semibold text-kind-event"
            ><WpIcon name="event" :size="13" class="shrink-0" /><span class="wp-truncate">{{ selected.name }}</span></span
          >
          <CopyButton :value="selected.name" label="Copy event name" />
          <SourceLabel :provenance="selected.provenance" long />
          <span class="text-micro text-text-muted tabular-nums"
            >{{ relativeTime(selected.ts, now) }} · <span class="font-mono">{{ absoluteTimeMs(selected.ts) }}</span></span
          >
        </div>

        <!-- Digest lines: where it came from, and what dispatched it. -->
        <div
          v-if="selected.componentName || selected.targetName || selected.targetRef || selected.targetEl || origin"
          class="shrink-0 border-b border-border-subtle px-3 py-1"
          data-wp-event-digest
        >
          <p
            v-if="selected.componentName || selected.targetName || selected.targetRef || selected.targetEl"
            class="grid min-h-5.5 grid-cols-[16px_104px_minmax(0,1fr)] items-center gap-x-1.5 text-small"
          >
            <WpIcon name="component" :size="12" class="text-text-muted" />
            <span class="text-micro font-semibold tracking-[0.08em] text-text-muted uppercase">Origin</span>
            <span class="flex min-w-0 flex-wrap items-center gap-x-2">
              <button
                v-if="selected.componentName"
                type="button"
                class="wp-focus wp-truncate rounded-badge font-mono text-small text-text-link hover:underline"
                @click="selected.componentId && (ui.select(selected.componentId), ui.setTab('components'))"
              >
                {{ selected.componentName }}
              </button>
              <span v-if="selected.targetName" class="font-mono text-small text-text-secondary"
                >to {{ selected.targetName }}</span
              >
              <span v-if="selected.targetRef" class="font-mono text-small text-text-secondary"
                >ref {{ selected.targetRef }}</span
              >
              <span v-if="selected.targetEl" class="font-mono text-small text-text-secondary"
                >el {{ selected.targetEl }}</span
              >
            </span>
          </p>
          <!-- The commit whose response dispatched it, and its request where the
               runtime linked them. Its listeners are not paired (no runtime record). -->
          <p
            v-if="origin"
            class="grid min-h-5.5 grid-cols-[16px_104px_minmax(0,1fr)_auto] items-center gap-x-1.5 text-small"
            data-wp-event-origin
          >
            <WpIcon name="commit" :size="12" class="text-text-muted" />
            <span class="text-micro font-semibold tracking-[0.08em] text-text-muted uppercase">Dispatched by</span>
            <span class="flex min-w-0 flex-wrap items-center gap-x-2 text-text-secondary">
              <span class="font-mono text-text-muted">commit {{ shortId(origin.commitId) }}</span>
              <span v-if="origin.call" class="flex items-center gap-1 font-mono text-kind-client"
                ><WpIcon name="call" :size="11" />{{ origin.call }}()</span
              >
              <span class="text-text-muted">·</span>
              <button
                v-if="origin.requestId && requestListed(origin.requestId)"
                type="button"
                class="wp-focus flex cursor-default items-center gap-1 text-small text-text-link hover:underline"
                data-wp-event-open-request
                @click="ui.openRequest(origin.requestId)"
              >
                Open request <WpIcon name="arrow" :size="11" />
              </button>
              <span v-else-if="origin.requestId" class="text-micro text-text-muted">request no longer in the list</span>
              <span
                v-else-if="origin.linkage === 'unreported'"
                class="text-micro text-text-muted"
                title="Livewire on this page does not report which request carried a commit, so the panel does not pair them."
                data-wp-event-no-request-link
                >no request link</span
              >
            </span>
            <button
              type="button"
              class="wp-focus flex cursor-default items-center gap-1 text-small whitespace-nowrap text-text-link hover:underline"
              data-wp-event-show-in-timeline
              @click="ui.showInTimeline(origin.commitId)"
            >
              Show in Timeline <WpIcon name="arrow" :size="11" />
            </button>
          </p>
        </div>

        <SectionHeader title="Payload" meta="bounded capture — values may be stubbed" :masked="ui.prefs.maskValues" />
        <div class="min-h-0 flex-1 overflow-auto py-1 pl-2">
          <p v-if="payloadEntries.length === 0" class="px-1 py-2 text-body text-text-secondary">
            This event carried no payload.
          </p>
          <StateNode
            v-for="[key, value] in payloadEntries"
            :key="key"
            :component-id="selected.key"
            :name="key"
            :path="key"
            :value="value"
            :badges="{}"
            :depth="0"
            :editable="false"
            :allow-inspect="false"
            :read-inspection-cache="false"
          />
        </div>

        <!-- The action stays at hand at the foot of the detail, at every width
             (outcome A): it used to be a 300 px rail that starved the payload. -->
        <div
          class="flex shrink-0 items-start gap-2.5 border-t border-border-subtle bg-surface-raised px-3 py-2"
          role="group"
          aria-label="Dispatch again"
          data-wp-dispatch-bar
        >
          <WpButton
            variant="primary"
            :disabled="!selected.replay.replayable || !canDispatch"
            @click="replay"
            >Dispatch again</WpButton
          >
          <div class="min-w-0 flex-1 pt-[3px]">
            <p v-if="!selected.replay.replayable" class="text-micro leading-[1.45] text-text-secondary">
              Unavailable — {{ selected.replay.reason }}.
            </p>
            <template v-else>
              <p
                v-if="replayCommand?.status === 'pending'"
                class="flex items-center gap-1 text-micro italic text-text-muted"
              >
                <WpIcon name="clock" :size="10" class="text-status-pending-text" />dispatching…
              </p>
              <p
                v-else-if="replayCommand?.status === 'resolved'"
                class="flex items-center gap-1 text-micro text-status-success-text"
              >
                <WpIcon name="check" :size="10" />dispatched
              </p>
              <p
                v-else-if="replayCommand?.status === 'error'"
                class="flex items-center gap-1 text-micro text-status-error-text"
              >
                <WpIcon name="x" :size="10" />{{ replayCommand.error }}
              </p>
              <p
                v-else-if="replayCommand?.status === 'indeterminate'"
                class="flex items-center gap-1 text-micro text-text-muted"
              >
                <WpIcon name="quest" :size="10" class="text-status-neutral-text" />unconfirmed — the dispatch
                may not have run
              </p>
              <p v-if="!narrowDetail" class="text-micro leading-[1.45] text-text-secondary">{{ DISPATCH_EXPLAINER }}</p>
            </template>
          </div>
          <IconButton
            v-if="narrowDetail && selected.replay.replayable"
            icon="info"
            :label="DISPATCH_EXPLAINER"
            :title="DISPATCH_EXPLAINER"
          />
        </div>
      </div>
    </template>
  </SplitPane>
</template>
