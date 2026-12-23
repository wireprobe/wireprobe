<script setup lang="ts">
/**
 * One component's part of the Overview (M6.5): the shared heading, a digest —
 * what changed, the server's line, the response — each linking to the sub-tab
 * with the detail, then its Request Payload (client tint) and Response Payload
 * (server tint) side by side when there is room. Their heads are an icon and
 * micro-caps in the kind's text tint over a hairline, never a fill: a band is
 * a component heading and nothing else. The Overview stacks one of
 * these per component, as Changes does. The morph HTML is counted here and
 * shown once, in Response.
 */
import { computed } from 'vue';
import type { CompanionDataEvent, JsonValue, RequestStartEntry, RequestSuccessEntry } from '../../../../protocol';
import { lazyLoadArgument } from '../../../../shared/requests/lazy-load';
import { isSerializedStub, joinPath } from '../../../../shared/serialization';
import { bytes, shortId } from '../../viewmodel/format';
import { propertyValue, shapeText, type ComponentChanges, type QuerySummary } from '../../viewmodel/request-detail';
import {
  callLines,
  dispatchedEvents,
  effectTreeEntries,
  eventCallName,
  updateEntries,
  type LeafType,
  type RequestRow,
} from '../../viewmodel/requests';
import { ms2, signedBytes } from '../../viewmodel/server';
import StateNode from '../StateNode.vue';
import MaskedText from '../ui/MaskedText.vue';
import WpIcon from '../ui/WpIcon.vue';
import type { IconName } from '../ui/icons';
import ComponentHeading from '../ui/ComponentHeading.vue';
import type { RequestDetailTab } from '../../stores/ui';
import { useContainerWidth } from '../ui/use-container-width';

const props = defineProps<{
  row: RequestRow;
  entry: RequestStartEntry;
  index: number;
  /** How many components the request carried (named on the first heading). */
  count: number;
  companion: CompanionDataEvent | null;
  changes: ComponentChanges[];
  /** The request's query summary — only when this is the request's one component. */
  queries: QuerySummary | null;
  masked: boolean;
}>();
const emit = defineEmits<{ jump: [RequestDetailTab] }>();

const returned = computed((): RequestSuccessEntry[] =>
  props.row.terminal?.type === 'request:success'
    ? props.row.terminal.entries.filter((e) => e.componentId === props.entry.componentId)
    : [],
);

/** Commit references, merged across both directions — absent on Livewire 3. */
const commits = computed(() => {
  const ids = new Set(props.entry.commitIds ?? []);
  for (const r of returned.value) for (const id of r.commitIds ?? []) ids.add(id);
  return [...ids];
});

const updates = computed(() => updateEntries(props.entry.updates, props.masked));
/** An update's value in the state tree's colours, so a property reads the same in State, here and in Changes. */
const VALUE_TONE: Record<LeafType, string> = {
  string: 'text-value-string',
  number: 'text-value-number',
  boolean: 'text-value-boolean',
  null: 'text-value-null',
  stub: 'text-value-stub italic',
  other: 'text-text-secondary',
};
/** Each call as a line; an event delivery reads `on <event> {…}` in the event tint. */
const calls = computed(() =>
  (props.entry.calls ?? [])
    .filter((c) => c.method !== '$commit')
    .map((c) => ({ text: callLines([c], props.masked)[0] ?? '', event: eventCallName(c) !== null })),
);
/**
 * A lazy component's mount parameters, read out of its `__lazyLoad` call: the
 * argument is the snapshot Livewire mounts the component from. In property
 * form, with the type badges the snapshot carries, as State shows a value.
 */
const mount = computed(() => {
  for (const call of props.entry.calls ?? []) {
    const lazy = lazyLoadArgument(call);
    if (lazy === null) continue;
    const params = propertyValue(lazy.forMount) ?? null;
    const entries: { key: string; path: string; value: JsonValue }[] = Array.isArray(params)
      ? params.map((value, i) => ({ key: String(i), path: joinPath('forMount', i), value }))
      : typeof params === 'object' && params !== null && !isSerializedStub(params)
        ? Object.entries(params).map(([key, value]) => ({ key, path: joinPath('forMount', key), value }))
        : [{ key: 'forMount', path: 'forMount', value: params }];
    return { entries, badges: lazy.badges };
  }
  return null;
});
const events = computed(() => returned.value.flatMap((r) => dispatchedEvents(r.effects, props.masked)));
const effects = computed(() =>
  returned.value.flatMap((r, i) => effectTreeEntries(r.effects).filter((e) => e.key !== 'html').map((e) => ({ ...e, slot: i }))),
);
const htmlBytes = computed(() => {
  const total = returned.value.reduce((n, r) => n + (typeof r.effects?.['htmlBytes'] === 'number' ? (r.effects['htmlBytes'] as number) : 0), 0);
  return total > 0 ? total : null;
});
const responseBytes = computed(() => (props.row.terminal?.type === 'request:success' ? props.row.terminal.responseBytes : null));

const changed = computed(() => props.changes.find((c) => c.componentId === props.entry.componentId) ?? null);
const server = computed(() => props.companion?.data.components?.find((c) => c.id === props.entry.componentId) ?? null);
const biggestPhase = computed(() => {
  const t = server.value?.timings;
  if (!t) return null;
  const phases: [string, number | undefined][] = [
    ['Mount', t.mount_ms], ['Hydrate', t.hydrate_ms], ['Updates', t.update_ms], ['Actions', t.call_ms], ['Render', t.render_ms], ['Dehydrate', t.dehydrate_ms],
  ];
  const [name, ms] = phases.filter((p): p is [string, number] => p[1] !== undefined).sort((a, b) => b[1] - a[1])[0] ?? [];
  return name === undefined ? null : `${name} ${ms2(ms!)}`;
});

/** The Server digest line, fact by fact: each present only when the payload carries it. */
const serverParts = computed(() => {
  const parts: { text: string; cls?: string; icon?: IconName; iconClass?: string }[] = [];
  const total = server.value?.timings?.total_ms;
  if (total !== undefined) parts.push({ text: `${ms2(total)} ms`, cls: 'text-kind-server' });
  if (biggestPhase.value) parts.push({ text: biggestPhase.value, cls: 'text-text-muted' });
  const q = props.queries;
  if (q) {
    parts.push({ text: `${q.count} queries ${ms2(q.timeMs)} ms`, icon: 'query', iconClass: 'text-kind-server' });
    if (q.nPlusOne) parts.push({ text: `${q.nPlusOne} N+1 suspected`, cls: 'text-status-warning-text' });
    if (q.repeated) parts.push({ text: `${q.repeated} repeated`, cls: 'text-text-secondary' });
  } else if (server.value?.queries && server.value.queries.length > 0) {
    // One of several components: its own queries, not the request's.
    const own = server.value.queries;
    const count = own.reduce((n, r) => n + r.count, 0);
    const time = own.reduce((n, r) => n + r.time_ms, 0);
    parts.push({ text: `${count} queries ${ms2(time)} ms`, icon: 'query', iconClass: 'text-kind-server' });
  }
  const net = server.value?.memory?.net_bytes;
  if (net !== undefined) parts.push({ text: signedBytes(net), icon: 'memory', iconClass: 'text-text-muted' });
  // Server effects (the companion's: jobs, mail, notifications), counted by type —
  // the request's when it carried one component, else this component's own.
  const effects =
    props.count === 1
      ? (props.companion?.data.components ?? []).flatMap((c) => c.effects ?? [])
      : (server.value?.effects ?? []);
  const byType = new Map<string, number>();
  for (const effect of effects) byType.set(effect.type, (byType.get(effect.type) ?? 0) + 1);
  for (const [type, n] of byType) {
    parts.push({ text: effectCount(type, n), icon: EFFECT_ICON[type] ?? 'server', iconClass: 'text-kind-server' });
  }
  return parts;
});

const EFFECT_ICON: Record<string, IconName> = { job: 'job', mail: 'mail', notification: 'notify' };
const effectCount = (type: string, n: number): string =>
  type === 'job' ? `${n} ${n === 1 ? 'job' : 'jobs'}` : type === 'notification' ? `${n} ${n === 1 ? 'notification' : 'notifications'}` : `${n} ${type}`;

const MAX_DIGEST = 5;

/** A narrow detail: the heading's count note gives way (the Overview tab's count says it) and the server line wraps instead of cutting. */
const { width, bind } = useContainerWidth();
const narrow = computed(() => width.value > 0 && width.value < 560);
</script>

<template>
  <section :ref="(el) => bind(el as Element | null)" data-wp-overview-component-block>
    <ComponentHeading :name="entry.name ?? null" :id="entry.componentId ?? null" what="request at a glance" data-wp-overview-component>
      <template #facts>
        <span class="font-mono text-micro text-text-muted">{{ bytes(entry.bytes) }} sent</span>
        <span v-for="commitId in commits" :key="commitId" class="flex items-center gap-1 font-mono text-micro text-text-link"
          ><WpIcon name="commit" :size="11" />commit {{ shortId(commitId, 8) }}</span
        >
      </template>
      <template v-if="index === 0 && !narrow" #end>
        <span class="text-micro text-text-muted">{{ count === 1 ? 'one component in this request' : `${count} components in this request` }}</span>
      </template>
    </ComponentHeading>

    <!-- The digest: what this component's part of the request did, before the detail. -->
    <div v-if="row.terminal?.type === 'request:success'" class="border-b border-border-subtle px-4 py-1" data-wp-digest>
      <p class="flex min-h-5.5 items-center gap-2 text-small" data-wp-digest-changed>
        <WpIcon name="diff" :size="13" class="text-text-muted" />
        <span class="w-16 shrink-0 text-small text-text-muted">Changed</span>
        <span v-if="!changed || changed.changed.length === 0" class="text-text-muted">nothing — the state returned equals the state sent</span>
        <span v-else class="wp-truncate min-w-0 font-mono">
          <template v-for="(c, i) in changed.changed.slice(0, MAX_DIGEST)" :key="c.property"
            ><span v-if="i > 0" class="text-text-muted"> · </span
            ><span :class="c.kind === 'added' ? 'text-status-success-text' : c.kind === 'removed' ? 'text-status-error-text' : 'text-status-warning-text'">{{
              c.kind === 'added' ? '+' : c.kind === 'removed' ? '−' : '~'
            }}</span>
            {{ c.property }}<span v-if="!c.scalar" class="text-text-muted">{{ ' ' + shapeText(c.after) }}</span></template
          ><span v-if="changed.changed.length > MAX_DIGEST" class="text-text-muted"> · +{{ changed.changed.length - MAX_DIGEST }} more</span>
        </span>
        <span class="flex-1" />
        <button v-if="changed && changed.changed.length > 0" type="button" class="wp-focus shrink-0 cursor-default text-small whitespace-nowrap text-text-link hover:underline" @click="emit('jump', 'changes')">Changes →</button>
      </p>
      <p v-if="serverParts.length > 0" class="flex min-h-5.5 items-center gap-2 text-small" data-wp-digest-server>
        <WpIcon name="timing" :size="13" class="text-kind-server" />
        <span class="w-16 shrink-0 text-small text-text-muted">Server</span>
        <!-- Only the facts the payload has, joined: no separator before the first. -->
        <span class="min-w-0 font-mono" :class="narrow ? 'py-[3px] leading-4' : 'wp-truncate'">
          <template v-for="(part, p) in serverParts" :key="p"
            ><span v-if="p > 0" class="text-text-muted"> · </span
            ><WpIcon v-if="part.icon" :name="part.icon" :size="11" class="mr-1 inline" :class="part.iconClass" /><span :class="part.cls">{{
              part.text
            }}</span></template
          >
        </span>
        <span class="flex-1" />
        <button type="button" class="wp-focus shrink-0 cursor-default text-small whitespace-nowrap text-text-link hover:underline" @click="emit('jump', 'server')">Server →</button>
      </p>
      <p v-if="htmlBytes !== null" class="flex min-h-5.5 items-center gap-2 text-small" data-wp-digest-response>
        <WpIcon name="html" :size="13" class="text-kind-html" />
        <span class="w-16 shrink-0 text-small text-text-muted">Response</span>
        <span class="wp-truncate min-w-0 font-mono"
          ><span class="text-kind-html">{{ bytes(htmlBytes) }} HTML</span
          ><span v-if="responseBytes" class="text-text-muted"> · {{ Math.round((htmlBytes / responseBytes) * 100) }} % of the response</span></span
        >
        <span class="flex-1" />
        <button type="button" class="wp-focus shrink-0 cursor-default text-small whitespace-nowrap text-text-link hover:underline" @click="emit('jump', 'response')">Response →</button>
      </p>
    </div>

    <!-- The two payloads, side by side when there is room. -->
    <div class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4 px-4 py-5">
      <section class="min-w-0 rounded-card bg-surface-raised p-4" data-wp-sent>
        <p class="flex h-5.5 items-center gap-1.5 text-emphasis font-semibold text-text-primary" data-wp-payload-head>
          <WpIcon name="exchange" :size="12" class="text-kind-client" />Sent
        </p>
        <p class="mt-4 flex items-center gap-1.5 text-micro text-text-muted"><WpIcon name="update" :size="11" class="text-kind-client" />Updates</p>
        <div class="mt-2 font-mono text-emphasis">
          <p v-if="updates.length === 0" class="font-ui text-small text-text-muted">No property updates sent.</p>
          <p v-for="(update, i) in updates" :key="i" class="whitespace-pre-wrap [overflow-wrap:anywhere]" data-wp-update-line>
            <span class="text-value-prop">{{ update.path }}</span><span class="text-text-muted">{{ ' = ' }}</span
            ><span :class="VALUE_TONE[update.type]"><MaskedText :text="update.value" :masked="masked" /></span>
          </p>
        </div>
        <p class="mt-4 flex items-center gap-1.5 text-micro text-text-muted"><WpIcon name="call" :size="11" class="text-kind-client" />Calls</p>
        <div class="mt-2 font-mono text-emphasis">
          <p v-if="calls.length === 0" class="font-ui text-small text-text-muted">No method calls sent.</p>
          <p v-for="(call, i) in calls" :key="i" class="flex items-center gap-1 whitespace-pre-wrap [overflow-wrap:anywhere]" :class="call.event ? 'text-kind-event' : 'text-kind-client'" data-wp-call-line>
            <WpIcon v-if="call.event" name="event" :size="11" class="shrink-0" /><MaskedText :text="call.text" :masked="masked" />
          </p>
        </div>
        <!-- A lazy component's call carries what it is mounted with: shown as values, not as the encoded argument. -->
        <template v-if="mount">
          <p
            class="mt-4 flex items-center gap-1.5 text-micro text-text-muted"
            title="Read from the argument of __lazyLoad: the snapshot Livewire mounts the lazy component from"
            data-wp-mount-head
          >
            <WpIcon name="component" :size="11" class="text-kind-client" />Mount parameters
          </p>
          <div class="mt-2" data-wp-mount-params>
            <p v-if="mount.entries.length === 0" class="px-1 text-small text-text-muted">Mounted with no parameters.</p>
            <StateNode
              v-for="param in mount.entries"
              :key="param.path"
              :component-id="`${row.requestId}:${index}:mount`"
              :name="param.key"
              :path="param.path"
              :value="param.value"
              :badges="mount.badges"
              :depth="0"
              :editable="false"
              :allow-inspect="false"
              :read-inspection-cache="false"
            />
          </div>
        </template>
      </section>
      <section class="min-w-0 rounded-card bg-surface-raised p-4" data-wp-returned>
        <p class="flex h-5.5 items-center gap-1.5 text-emphasis font-semibold text-text-primary" data-wp-payload-head>
          <WpIcon name="server" :size="12" class="text-kind-server" />Returned
        </p>
        <template v-if="row.terminal?.type === 'request:success'">
          <p class="mt-4 flex items-center gap-1.5 text-micro text-text-muted"><WpIcon name="event" :size="11" class="text-kind-event" />Dispatched events</p>
          <div class="mt-2 font-mono text-emphasis">
            <p v-if="events.length === 0" class="font-ui text-small text-text-muted">No events dispatched.</p>
            <p v-for="(event, i) in events" :key="i" class="whitespace-pre-wrap [overflow-wrap:anywhere] text-text-secondary" data-wp-dispatched-line>
              <span class="text-kind-event">{{ event.name }}</span
              ><template v-if="event.params !== null">{{ ' ' }}<MaskedText :text="event.params" :masked="masked" /></template>
            </p>
          </div>
          <p class="mt-4 flex items-center gap-1.5 text-micro text-text-muted"><WpIcon name="server" :size="11" class="text-kind-server" />Livewire effects</p>
          <div class="mt-2">
            <p v-if="effects.length === 0 && htmlBytes === null" class="px-1 text-small text-text-muted">No Livewire effects returned.</p>
            <StateNode
              v-for="effect in effects"
              :key="`${effect.slot}-${effect.key}`"
              :component-id="`${row.requestId}:${index}:${effect.slot}`"
              :name="effect.key"
              :path="effect.key"
              :value="effect.value"
              :badges="{}"
              :depth="0"
              :editable="false"
              :allow-inspect="false"
              :read-inspection-cache="false"
            />
            <!-- The html effect: a row on the state rows' two columns, its size for a value. -->
            <p v-if="htmlBytes !== null" class="flex min-h-7.5 items-center gap-1.5 py-[5px] pr-2 font-mono text-small" data-wp-html-effect>
              <span class="flex min-w-0 shrink-0 grow-0 basis-[clamp(140px,27%,240px)] items-center gap-1.5">
                <WpIcon name="html" :size="12" class="shrink-0 text-kind-html" /><span class="text-value-prop">html</span>
              </span>
              <span class="text-text-secondary">{{ bytes(htmlBytes) }}</span>
              <button type="button" class="wp-focus cursor-default font-ui text-small text-text-link hover:underline" @click="emit('jump', 'response')">in Response →</button>
            </p>
          </div>
        </template>
        <p v-else class="mt-1.5 text-small text-text-muted">{{ row.terminal ? 'the request failed — no state returned' : 'no response yet' }}</p>
      </section>
    </div>
  </section>
</template>
