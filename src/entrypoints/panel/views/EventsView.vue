<script setup lang="ts">
/**
 * Events view (M5 §3; M6.6) — the catalog + detail + replay surface.
 *
 * It renders from the SAME mirrored history the Timeline reads; there is no
 * second store and no duplicated data. Its one non-negotiable rule: the three
 * provenances (server-driven dispatch, DOM CustomEvent, lifecycle event) are
 * different kinds of fact. They are listed together in time order and are
 * never merged, never colour-blended into one another, and nothing here
 * asserts that any one of them caused any other.
 *
 * The tab is the panel's one frame: a column list under a micro-caps header;
 * a detail that opens on a summary line (the event, its source, when), then
 * the component the event belongs to on the shared heading band — a
 * server-driven event's commit and call as its facts, the links to its
 * request, its Timeline row and the component in the band's end slot — then
 * the payload as a label over a value box. Dispatch again is the detail's one
 * action and sits in the right column, beside the payload it re-fires; in a
 * narrow detail it moves under the payload and the origin's facts and links
 * take a digest line of their own. One region and one action: no sub-tabs.
 *
 * Clear is a panel-local watermark: it hides what is currently listed. The
 * agent's buffer is untouched, so a re-sync re-hides exactly the same rows
 * rather than resurrecting them.
 */
import { computed, ref } from 'vue';
import StateNode from '../components/StateNode.vue';
import CopyButton from '../components/ui/CopyButton.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import ComponentHeading from '../components/ui/ComponentHeading.vue';
import MaskTag from '../components/ui/MaskTag.vue';
import SourceLabel from '../components/ui/SourceLabel.vue';
import SearchField from '../components/ui/SearchField.vue';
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

/** Columns of the catalog: icon · event · source · origin · time. The origin joins from 400 px of list; below that it is in the detail. */
const { width: listWidth, bind: bindList } = useContainerWidth();
const showOrigin = computed(() => listWidth.value >= 400);
const listGrid = computed(() => (showOrigin.value ? '14px minmax(0,1.2fr) 62px minmax(0,1fr) 48px' : '14px minmax(0,1fr) 62px 48px'));

/** Filters that can empty a non-empty catalog. */
const filtered = computed(
  () =>
    allRows.value.length > 0 &&
    (ui.eventSearch !== '' || ui.eventSourceFilter !== null || ui.eventComponentFilter !== null),
);

/**
 * The right column sits beside the payload from 760 px of detail. Below that
 * it moves under the payload, and the origin's facts and links leave the
 * heading for one digest line.
 */
const { width: detailWidth, bind: bindDetail } = useContainerWidth();
const COLUMN_BESIDE = 760;
const columnBeside = computed(() => detailWidth.value >= COLUMN_BESIDE);

/** What the heading says the component is to this event: only a server-driven event was dispatched by it. */
const originWhat = computed(() => (selected.value?.provenance === 'server' ? 'dispatched this event' : 'the event was observed inside it'));
/** Where the event was aimed, as recorded: the DOM target, or a dispatch's to / ref / el. */
const targetFacts = computed((): string[] => {
  const row = selected.value;
  if (!row) return [];
  if (row.provenance === 'dom') return row.origin ? [row.origin] : [];
  return [
    ...(row.targetName !== undefined ? [`to ${row.targetName}`] : []),
    ...(row.targetRef !== undefined ? [`ref ${row.targetRef}`] : []),
    ...(row.targetEl !== undefined ? [`el ${row.targetEl}`] : []),
  ];
});

function openInComponents(): void {
  const id = selected.value?.componentId;
  if (!id) return;
  ui.select(id);
  ui.setTab('components');
}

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
      <!-- The toolbar row: the filter and the list's own controls. -->
      <div class="flex h-8 shrink-0 items-center gap-2 px-2">
        <SearchField
          v-model="ui.eventSearch"
          :placeholder="ui.prefs.maskValues ? 'Filter names (values masked)' : 'Filter events…'"
        />
        <span class="shrink-0 text-micro tabular-nums whitespace-nowrap text-text-muted" data-wp-events-count
          >{{ rows.length }} {{ rows.length === 1 ? 'event' : 'events' }}</span
        >
        <WpButton variant="ghost" @click="clear">Clear</WpButton>
      </div>
      <div class="flex h-6.5 shrink-0 items-center gap-1.5 border-b border-border-subtle px-2 text-micro text-text-muted">
        <SelectChip
          label="Filter by source"
          width="w-24 min-w-0 shrink"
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
          width="w-[126px] min-w-0 shrink"
          :model-value="ui.eventComponentFilter ?? ''"
          :options="componentOptions"
          @update:model-value="ui.eventComponentFilter = $event === '' ? null : $event"
        />
        <span class="ml-auto flex shrink-0 items-center gap-1.5">
          <span>Lifecycle</span>
          <WpToggle
            :model-value="ui.prefs.showLifecycleEvents"
            label="Show lifecycle events"
            @update:model-value="ui.setShowLifecycleEvents($event)"
          />
        </span>
      </div>

      <div :ref="(el) => bindList(el as Element | null)" class="flex min-h-0 flex-1 flex-col">
        <!-- Columns, as every list in the panel. -->
        <div
          class="grid h-5.5 shrink-0 items-center gap-x-2 border-b border-border-subtle px-2 text-micro font-semibold tracking-[0.06em] text-text-muted uppercase"
          :style="{ gridTemplateColumns: listGrid }"
          data-wp-events-columns
        >
          <span /><span>Event</span><span>Source</span><span v-if="showOrigin">Origin</span><span class="text-right">Time</span>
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
            :style="{ gridTemplateColumns: listGrid }"
            :class="
              row.key === ui.selectedEventKey
                ? 'bg-surface-selected shadow-[inset_2px_0_0_var(--color-accent)] hover:bg-surface-selected-hover'
                : 'hover:bg-surface-hover'
            "
            @click="ui.selectEvent(row.key)"
          >
            <WpIcon name="event" :size="13" class="text-kind-event" />
            <span class="wp-truncate font-mono text-small text-kind-event">{{ row.name }}</span>
            <SourceLabel :provenance="row.provenance" />
            <span v-if="showOrigin" class="wp-truncate text-micro text-text-muted" data-wp-row-origin>{{ row.origin ?? '' }}</span>
            <span class="text-right text-micro tabular-nums whitespace-nowrap text-text-muted">{{
              timestamp(row.ts, ui.prefs.timestampMode, now)
            }}</span>
          </button>
        </div>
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

        <!-- The component the event belongs to, on the shared heading. A
             server-driven event names the commit whose response dispatched it,
             and its request where the runtime linked them; its listeners are
             not paired (no runtime record). A lifecycle event has no component. -->
        <div v-if="selected.componentId !== null" class="shrink-0" data-wp-event-origin>
          <ComponentHeading
            :name="selected.componentName"
            :id="selected.componentId"
            :what="columnBeside ? originWhat : undefined"
            data-wp-event-origin-heading
          >
            <template v-if="columnBeside" #facts>
              <span v-if="origin" class="flex shrink-0 items-center gap-1 font-mono text-micro text-text-muted"
                ><WpIcon name="commit" :size="11" />commit {{ shortId(origin.commitId) }}</span
              >
              <span v-if="origin?.call" class="flex shrink-0 items-center gap-1 font-mono text-micro text-kind-client"
                ><WpIcon name="call" :size="11" />{{ origin.call }}()</span
              >
              <span v-for="fact in targetFacts" :key="fact" class="wp-truncate font-mono text-micro text-text-muted">{{ fact }}</span>
            </template>
            <template #end>
              <template v-if="columnBeside && origin">
                <button
                  v-if="origin.requestId && requestListed(origin.requestId)"
                  type="button"
                  class="wp-focus flex shrink-0 cursor-default items-center gap-1 text-small text-text-link hover:underline"
                  data-wp-event-open-request
                  @click="ui.openRequest(origin.requestId)"
                >
                  Open request <WpIcon name="arrow" :size="11" />
                </button>
                <span v-else-if="origin.requestId" class="shrink-0 text-micro text-text-muted">request no longer in the list</span>
                <span
                  v-else-if="origin.linkage === 'unreported'"
                  class="shrink-0 text-micro text-text-muted"
                  title="Livewire on this page does not report which request carried a commit, so the panel does not pair them."
                  data-wp-event-no-request-link
                  >no request link</span
                >
                <button
                  type="button"
                  class="wp-focus flex shrink-0 cursor-default items-center gap-1 text-small text-text-link hover:underline"
                  data-wp-event-show-in-timeline
                  @click="ui.showInTimeline(origin.commitId)"
                >
                  Show in Timeline <WpIcon name="arrow" :size="11" />
                </button>
              </template>
              <button
                v-if="selected.componentName"
                type="button"
                class="wp-focus flex shrink-0 cursor-default items-center gap-1 text-small text-text-link hover:underline"
                data-wp-event-open-component
                @click="openInComponents"
              >
                Open in Components <WpIcon name="arrow" :size="11" />
              </button>
            </template>
          </ComponentHeading>

          <!-- A narrow detail: the facts and links the heading gave up, on one digest line. -->
          <p
            v-if="!columnBeside && (origin || targetFacts.length > 0)"
            class="grid min-h-6.5 items-center gap-x-2 border-b border-border-subtle px-3 py-1 text-small"
            :class="origin ? 'grid-cols-[13px_auto_minmax(0,1fr)_auto]' : 'grid-cols-[13px_auto_minmax(0,1fr)]'"
            data-wp-event-digest
          >
            <WpIcon :name="origin ? 'commit' : 'dom'" :size="12" class="text-text-muted" />
            <span class="text-micro font-semibold tracking-[0.08em] whitespace-nowrap text-text-muted uppercase">{{
              origin ? 'Dispatched by' : 'Target'
            }}</span>
            <span class="flex min-w-0 flex-wrap items-center gap-x-2">
              <template v-if="origin">
                <span class="font-mono text-text-secondary">commit {{ shortId(origin.commitId) }}</span>
                <span v-if="origin.call" class="flex items-center gap-1 font-mono text-kind-client"
                  ><WpIcon name="call" :size="11" />{{ origin.call }}()</span
                >
              </template>
              <span v-for="fact in targetFacts" :key="fact" class="font-mono text-text-secondary">{{ fact }}</span>
              <template v-if="origin">
                <button
                  v-if="origin.requestId && requestListed(origin.requestId)"
                  type="button"
                  class="wp-focus flex cursor-default items-center gap-1 text-small text-text-link hover:underline"
                  data-wp-event-open-request
                  @click="ui.openRequest(origin.requestId)"
                >
                  Open request <WpIcon name="arrow" :size="11" />
                </button>
                <span v-else-if="origin.requestId" class="text-micro text-text-muted">· request no longer in the list</span>
                <span
                  v-else-if="origin.linkage === 'unreported'"
                  class="text-micro text-text-muted"
                  title="Livewire on this page does not report which request carried a commit, so the panel does not pair them."
                  data-wp-event-no-request-link
                  >· no request link</span
                >
              </template>
            </span>
            <button
              v-if="origin"
              type="button"
              class="wp-focus flex cursor-default items-center gap-1 text-small whitespace-nowrap text-text-link hover:underline"
              data-wp-event-show-in-timeline
              @click="ui.showInTimeline(origin.commitId)"
            >
              Show in Timeline <WpIcon name="arrow" :size="11" />
            </button>
          </p>
        </div>

        <!-- Stacked, the payload keeps a floor: a short pane scrolls the two
             as one instead of squeezing the payload under the action. -->
        <div class="flex min-h-0 flex-1" :class="columnBeside ? '' : 'flex-col overflow-auto'">
          <!-- The payload: a label over a value box holding the tree. -->
          <section class="min-w-0 flex-1 px-3 py-2" :class="columnBeside ? 'min-h-0 overflow-auto' : 'min-h-[96px] shrink-0 basis-auto'" data-wp-event-payload>
            <p class="flex min-h-4 flex-wrap items-center gap-x-1.5 text-micro text-text-muted">
              <WpIcon name="event" :size="11" class="text-kind-event" />
              <span class="text-text-secondary">Payload</span>
              <MaskTag v-if="ui.prefs.maskValues" />
              <span>· bounded capture — values may be stubbed</span>
            </p>
            <div class="mt-1 rounded-control bg-surface-inset py-1 pl-1">
              <p v-if="payloadEntries.length === 0" class="px-1.5 py-1 text-small text-text-secondary">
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
          </section>

          <!-- The detail's one action, in the right column: beside the payload
               it re-fires, under it in a narrow detail. -->
          <aside
            class="flex shrink-0 flex-col"
            :class="columnBeside ? 'w-[340px] overflow-auto border-l border-border-subtle' : 'border-t border-border-subtle'"
            role="group"
            aria-label="Dispatch again"
            data-wp-dispatch-column
          >
            <div class="flex h-6.5 shrink-0 items-center gap-2 border-b border-border-subtle px-3">
              <WpIcon name="event" :size="12" class="text-kind-event" />
              <span class="text-micro font-semibold tracking-[0.08em] text-text-muted uppercase">Dispatch again</span>
            </div>
            <div class="flex flex-col items-start gap-2 px-3 py-2">
              <WpButton
                variant="primary"
                :disabled="!selected.replay.replayable || !canDispatch"
                @click="replay"
                >Dispatch again</WpButton
              >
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
                <p class="text-micro leading-[1.45] text-text-secondary">{{ DISPATCH_EXPLAINER }}</p>
              </template>
            </div>
          </aside>
        </div>
      </div>
    </template>
  </SplitPane>
</template>
