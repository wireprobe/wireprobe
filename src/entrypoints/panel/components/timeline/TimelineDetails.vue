<script setup lang="ts">
/**
 * The Timeline's Details (M6.6, after real-app use): the row picked in the
 * stream, in full. A row keeps to one line, so a call's params or an event's
 * payload is cut there; here it is a tree in a value box, with the facts the
 * row had no room for and the links that lead out of the Timeline.
 *
 * Same grammar as every other Details in the panel: a head that names the
 * kind selected, a summary line, links in the content, facts as label and
 * value, a captured value as a label over an inset box. Values are masked at
 * render only. Nothing is paired that the runtime did not link: "Open
 * request" exists only where the commit carries its request.
 */
import { computed } from 'vue';
import type { JsonValue } from '../../../../protocol';
import { useMirrorStore } from '../../stores/mirror';
import { useUiStore } from '../../stores/ui';
import { buildEventRows } from '../../viewmodel/events';
import { absoluteTimeMs, duration, relativeTime, shortId } from '../../viewmodel/format';
import {
  actionKey,
  commitKey,
  dispatchKey,
  type ActionRow,
  type CommitLinkage,
  type TimelineSelection,
} from '../../viewmodel/timeline';
import StateNode from '../StateNode.vue';
import CopyButton from '../ui/CopyButton.vue';
import IconButton from '../ui/IconButton.vue';
import type { IconName } from '../ui/icons';
import MaskTag from '../ui/MaskTag.vue';
import SourceLabel from '../ui/SourceLabel.vue';
import StatusChip from '../ui/StatusChip.vue';
import WpIcon from '../ui/WpIcon.vue';

const props = defineProps<{
  selection: TimelineSelection;
  now: number;
  linkage: CommitLinkage;
  /** The stream is hidden behind the Details (a short, narrow pane): the head leads back to it. */
  pushed?: boolean;
}>();
const emit = defineEmits<{ close: []; select: [string] }>();

const ui = useUiStore();
const mirror = useMirrorStore();
const masked = computed(() => ui.prefs.maskValues);

const NO_LINK_REASON =
  'Livewire on this page does not report which request carried a commit, so the panel does not pair them.';

/** The commit a row is, or sits under: its request and its component are the row's. */
const commit = computed(() => {
  const s = props.selection;
  return s.kind === 'commit' || s.kind === 'action' || s.kind === 'dispatch' ? s.commit : null;
});

const head = computed((): { icon: IconName; tone: string; kind: string; name: string } => {
  const s = props.selection;
  switch (s.kind) {
    case 'commit':
      return { icon: 'commit', tone: 'text-text-muted', kind: 'commit', name: s.commit.componentName };
    case 'action':
      return { icon: 'call', tone: 'text-kind-client', kind: 'call', name: s.action.method || '(unknown)' };
    case 'dispatch':
      return { icon: 'event', tone: 'text-kind-event', kind: 'event', name: s.dispatch.name };
    case 'morph':
      return { icon: 'html', tone: 'text-kind-html', kind: 'morph', name: s.row.componentName };
    default:
      return { icon: 'event', tone: 'text-kind-event', kind: 'event', name: s.row.name };
  }
});

const time = computed((): number | null => {
  const s = props.selection;
  if (s.kind === 'commit') return s.commit.startTs;
  if (s.kind === 'action') return s.action.startTs ?? s.action.terminalTs;
  if (s.kind === 'dispatch') return s.dispatch.ts;
  return s.row.ts;
});

const durationMs = computed((): number | null | undefined => {
  const s = props.selection;
  if (s.kind === 'commit') return s.commit.durationMs;
  if (s.kind === 'action') return s.action.durationMs;
  if (s.kind === 'morph') return s.row.durationMs;
  return undefined;
});

const component = computed((): { id: string; name: string } | null => {
  const s = props.selection;
  if (s.kind === 'lifecycle') return null;
  if (s.kind === 'commit' || s.kind === 'dispatch') return { id: s.commit.componentId, name: s.commit.componentName };
  if (s.kind === 'action') return { id: s.action.componentId, name: s.action.componentName };
  return { id: s.row.componentId, name: s.row.componentName };
});
/** A link to Components only while the component is on the page. */
const componentLive = computed(
  () => component.value !== null && mirror.components.some((entry) => entry.id === component.value!.id),
);

/** The captured value the row cut short, and what the panel calls it. */
const value = computed((): { label: string; icon: IconName; tone: string; data: JsonValue | undefined; none: string } | null => {
  const s = props.selection;
  if (s.kind === 'action') {
    return { label: 'Params', icon: 'call', tone: 'text-kind-client', data: s.action.params, none: 'No params recorded for this call.' };
  }
  if (s.kind === 'dispatch') {
    return { label: 'Payload', icon: 'event', tone: 'text-kind-event', data: s.dispatch.params, none: 'This event carried no payload.' };
  }
  if (s.kind === 'dom-event') {
    return { label: 'Payload', icon: 'event', tone: 'text-kind-event', data: s.row.detail, none: 'This event carried no payload.' };
  }
  return null;
});
const entries = computed((): (readonly [string, JsonValue])[] => {
  const data = value.value?.data;
  if (data === null || data === undefined) return [];
  if (Array.isArray(data)) return data.map((entry, index) => [String(index), entry] as const);
  if (typeof data === 'object') return Object.entries(data);
  return [[value.value!.label.toLowerCase(), data] as const];
});

/** The same event in the Events tab, where it can be dispatched again — while it is still listed there. */
const eventKey = computed((): string | null => {
  const s = props.selection;
  if (s.kind !== 'dispatch' && s.kind !== 'dom-event') return null;
  const rows = buildEventRows(mirror.events, (id) => mirror.componentName(id));
  const match =
    s.kind === 'dispatch'
      ? rows.find(
          (row) =>
            row.provenance === 'server' &&
            row.commitId === s.commit.commitId &&
            row.name === s.dispatch.name &&
            row.ts === s.dispatch.ts,
        )
      : rows.find((row) => row.provenance === 'dom' && row.name === s.row.name && row.ts === s.row.ts);
  return match !== undefined && match.ts > ui.eventsClearedAt ? match.key : null;
});

const errorTone = (action: ActionRow): string =>
  action.status === 'cancelled' ? 'text-status-cancelled-text' : 'text-status-error-text';
</script>

<template>
  <section class="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Details" data-wp-timeline-details>
    <!-- The head names the kind selected. -->
    <div class="flex h-6.5 shrink-0 items-center gap-2 border-b border-border-subtle pr-1 pl-3 whitespace-nowrap">
      <IconButton
        v-if="pushed"
        class="-ml-2"
        icon="back"
        label="Back to the stream"
        data-wp-timeline-details-back
        @click="emit('close')"
      />
      <WpIcon :name="head.icon" :size="13" class="shrink-0" :class="head.tone" />
      <span class="text-micro font-semibold tracking-[0.08em] text-text-muted uppercase">Details</span>
      <span class="wp-truncate text-micro text-text-muted" data-wp-timeline-details-what>{{ head.kind }} · {{ head.name }}</span>
      <MaskTag v-if="masked && value !== null" />
      <IconButton
        v-if="!pushed"
        class="ml-auto"
        icon="x"
        label="Close the details"
        data-wp-timeline-details-close
        @click="emit('close')"
      />
    </div>

    <div class="min-h-0 flex-1 overflow-auto">
      <!-- The summary: what it is, how it ended, when, how long. -->
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 pt-2 pb-1.5" data-wp-timeline-details-summary>
        <span
          class="min-w-0 font-mono text-body font-semibold [overflow-wrap:anywhere]"
          :class="selection.kind === 'action' ? 'text-kind-client' : selection.kind === 'commit' || selection.kind === 'morph' ? '' : 'text-kind-event'"
          >{{ head.name }}<span v-if="selection.kind === 'action'" class="text-text-primary">()</span></span
        >
        <CopyButton :value="head.name" :label="`Copy ${selection.kind === 'action' ? 'method' : selection.kind === 'commit' || selection.kind === 'morph' ? 'component' : 'event'} name`" />
        <StatusChip v-if="selection.kind === 'commit'" :tone="selection.commit.status" />
        <StatusChip v-else-if="selection.kind === 'action'" :tone="selection.action.status" />
        <SourceLabel
          v-else-if="selection.kind !== 'morph'"
          :provenance="selection.kind === 'dispatch' ? 'server' : selection.kind === 'dom-event' ? 'dom' : 'lifecycle'"
          long
        />
        <span class="text-micro tabular-nums text-text-muted"
          ><template v-if="time !== null"
            >{{ relativeTime(time, now) }} · <span class="font-mono">{{ absoluteTimeMs(time) }}</span></template
          ><template v-else>start not recorded</template
          ><template v-if="durationMs !== undefined"> · <span class="font-mono">{{ duration(durationMs) || 'no duration yet' }}</span></template></span
        >
      </div>

      <!-- Where this row leads. -->
      <p
        v-if="commit || eventKey || componentLive"
        class="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 pb-2 text-small"
        data-wp-timeline-links
      >
        <button
          v-if="commit?.requestId"
          type="button"
          class="wp-focus flex shrink-0 cursor-default items-center gap-1 text-text-link hover:underline"
          data-wp-timeline-open-request
          @click="ui.openRequest(commit.requestId)"
        >
          Open request <WpIcon name="arrow" :size="11" />
        </button>
        <span
          v-else-if="commit && linkage === 'unreported' && commit.status !== 'pending'"
          class="shrink-0 text-micro text-text-muted"
          :title="NO_LINK_REASON"
          >no request link</span
        >
        <button
          v-if="eventKey"
          type="button"
          class="wp-focus flex shrink-0 cursor-default items-center gap-1 text-text-link hover:underline"
          data-wp-timeline-open-event
          @click="ui.openEvent(eventKey)"
        >
          Open in Events <WpIcon name="arrow" :size="11" />
        </button>
        <button
          v-if="componentLive"
          type="button"
          class="wp-focus flex shrink-0 cursor-default items-center gap-1 text-text-link hover:underline"
          data-wp-timeline-open-component
          @click="ui.openComponent(component!.id)"
        >
          Open in Components <WpIcon name="arrow" :size="11" />
        </button>
      </p>

      <!-- The captured value, whole: a label over a value box. -->
      <div v-if="value" class="px-3 pb-2" data-wp-timeline-value>
        <p class="flex h-4 items-center gap-[5px] text-micro whitespace-nowrap text-text-muted">
          <WpIcon :name="value.icon" :size="11" :class="value.tone" /><span class="text-text-secondary">{{ value.label }}</span>
          <span>· bounded capture — values may be stubbed</span>
        </p>
        <div class="mt-1 rounded-control bg-surface-inset py-1 pl-1">
          <p v-if="entries.length === 0" class="px-1.5 py-1 text-small text-text-secondary">{{ value.none }}</p>
          <StateNode
            v-for="[key, entry] in entries"
            :key="key"
            :component-id="`timeline:${selection.key}`"
            :name="key"
            :path="key"
            :value="entry"
            :badges="{}"
            :depth="0"
            :editable="false"
            :allow-inspect="false"
            :read-inspection-cache="false"
          />
        </div>
      </div>

      <!-- The facts, each named. -->
      <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 px-3 pb-2 text-small" data-wp-timeline-facts>
        <template v-if="component">
          <dt class="text-text-muted">Component</dt>
          <dd class="min-w-0 font-mono [overflow-wrap:anywhere]">
            {{ component.name }} <span class="text-micro text-text-muted">{{ shortId(component.id) }}</span>
            <span v-if="selection.kind === 'dom-event'" class="font-ui text-micro text-text-muted">
              · the event fired inside this component</span
            >
            <span v-else-if="selection.kind === 'dispatch'" class="font-ui text-micro text-text-muted"> · dispatched this event</span>
          </dd>
        </template>
        <template v-if="selection.kind === 'commit'">
          <dt class="text-text-muted">Commit</dt>
          <dd class="flex min-w-0 items-center gap-1 font-mono">
            <span class="wp-truncate">{{ selection.commit.commitId }}</span>
            <CopyButton :value="selection.commit.commitId" label="Copy commit id" />
          </dd>
        </template>
        <template v-else-if="selection.kind === 'action' || selection.kind === 'dispatch'">
          <dt class="text-text-muted">Commit</dt>
          <dd class="min-w-0">
            <button
              v-if="commit"
              type="button"
              class="wp-focus inline-flex cursor-default items-center gap-1 font-mono text-text-link hover:underline"
              title="Show this commit's details"
              data-wp-timeline-to-commit
              @click="emit('select', commitKey(commit.commitId))"
            >
              <WpIcon name="commit" :size="11" />{{ shortId(commit.commitId) }}
            </button>
            <span v-else class="text-text-secondary">unlinked — this action was never attached to a commit</span>
          </dd>
        </template>
        <template v-if="selection.kind === 'action'">
          <dt class="text-text-muted">Action</dt>
          <dd class="font-mono">{{ selection.action.actionId }}</dd>
          <template v-if="selection.action.error">
            <dt class="text-text-muted">{{ selection.action.status === 'cancelled' ? 'Cancelled' : 'Error' }}</dt>
            <dd class="min-w-0 [overflow-wrap:anywhere]" :class="errorTone(selection.action)">{{ selection.action.error }}</dd>
          </template>
        </template>
        <template v-if="selection.kind === 'commit' && selection.commit.error">
          <dt class="text-text-muted">Error</dt>
          <dd class="min-w-0 text-status-error-text [overflow-wrap:anywhere]">{{ selection.commit.error }}</dd>
        </template>
        <template v-if="selection.kind === 'dom-event'">
          <dt class="text-text-muted">Target</dt>
          <dd class="min-w-0 font-mono [overflow-wrap:anywhere]">{{ selection.row.target || '—' }}</dd>
          <template v-if="selection.row.dropped > 0">
            <dt class="text-text-muted">Capture</dt>
            <dd class="text-text-secondary">{{ selection.row.dropped }} excess CustomEvents dropped before this one</dd>
          </template>
        </template>
      </dl>
      <p v-if="selection.kind === 'lifecycle'" class="px-3 pb-2 text-small leading-4 text-text-secondary" data-wp-timeline-lifecycle-note>
        A Livewire or Alpine document event. It belongs to the page, not to a component, and no payload is captured for
        it.
      </p>

      <!-- A commit's calls and the events its response dispatched: each opens its own details. -->
      <template v-if="selection.kind === 'commit'">
        <section v-if="selection.commit.actions.length > 0" data-wp-timeline-commit-calls>
          <div class="flex h-6.5 items-center gap-2 border-y border-border-subtle px-3">
            <WpIcon name="call" :size="13" class="text-kind-client" />
            <span class="text-micro font-semibold tracking-[0.08em] text-text-muted uppercase">Calls</span>
            <span class="font-mono text-micro text-text-muted">{{ selection.commit.actions.length }}</span>
          </div>
          <button
            v-for="action in selection.commit.actions"
            :key="action.actionId"
            type="button"
            class="wp-focus grid h-6 w-full cursor-default grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 px-3 text-left text-small hover:bg-surface-hover"
            :title="`Show the details of ${action.method || 'this call'}()`"
            @click="emit('select', actionKey(action.actionId))"
          >
            <StatusChip :tone="action.status" compact />
            <span class="wp-truncate font-mono"><span class="text-kind-client">{{ action.method || '(unknown)' }}</span>()</span>
            <span class="font-mono text-micro tabular-nums text-text-muted">{{ duration(action.durationMs) }}</span>
          </button>
        </section>
        <section v-if="selection.commit.dispatches.length > 0" data-wp-timeline-commit-events>
          <div class="flex h-6.5 items-center gap-2 border-y border-border-subtle px-3">
            <WpIcon name="event" :size="13" class="text-kind-event" />
            <span class="text-micro font-semibold tracking-[0.08em] text-text-muted uppercase">Dispatched events</span>
            <span class="font-mono text-micro text-text-muted">{{ selection.commit.dispatches.length }}</span>
          </div>
          <button
            v-for="(dispatch, d) in selection.commit.dispatches"
            :key="d"
            type="button"
            class="wp-focus flex h-6 w-full min-w-0 cursor-default items-center gap-2 px-3 text-left text-small hover:bg-surface-hover"
            :title="`Show the details of ${dispatch.name}`"
            @click="emit('select', dispatchKey(selection.commit.commitId, d))"
          >
            <WpIcon name="event" :size="11" class="shrink-0 text-kind-event" />
            <span class="wp-truncate font-mono text-kind-event">{{ dispatch.name }}</span>
            <SourceLabel provenance="server" />
          </button>
        </section>
      </template>
    </div>
  </section>
</template>
