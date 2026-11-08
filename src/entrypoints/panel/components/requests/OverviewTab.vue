<script setup lang="ts">
/**
 * Overview (M6.5, outcome B modernized): the request at a glance. A short
 * digest leads, so the request's effect reads without scrolling at 1440×400:
 * what changed (by property), the server's line, the response — each linking to
 * the sub-tab with the detail. Then the Request Payload (client tint) and the
 * Response Payload (server tint) side by side when there is room. The morph
 * HTML is counted here and shown once, in Response.
 *
 * Several components in one request (Livewire pools commits; rare in the
 * field): a 24 px list of them, each with its call, and the selected one.
 */
import { computed } from 'vue';
import type { CompanionDataEvent, RequestSuccessEntry } from '../../../../protocol';
import { useUiStore } from '../../stores/ui';
import { bytes, shortId } from '../../viewmodel/format';
import {
  shapeText,
  type ComponentChanges,
  type QuerySummary,
} from '../../viewmodel/request-detail';
import {
  callLines,
  dispatchedEventLines,
  effectTreeEntries,
  updateLines,
  type RequestRow,
} from '../../viewmodel/requests';
import { ms2, signedBytes } from '../../viewmodel/server';
import StateNode from '../StateNode.vue';
import MaskedText from '../ui/MaskedText.vue';
import WpIcon from '../ui/WpIcon.vue';
import type { IconName } from '../ui/icons';
import ComponentHeading from './ComponentHeading.vue';
import type { RequestDetailTab } from '../../stores/ui';

const props = defineProps<{
  row: RequestRow;
  companion: CompanionDataEvent | null;
  changes: ComponentChanges[];
  queries: QuerySummary | null;
  masked: boolean;
}>();
const emit = defineEmits<{ jump: [RequestDetailTab] }>();
const ui = useUiStore();

const entries = computed(() => props.row.start?.entries ?? []);
const index = computed(() => {
  const picked = ui.selectedOverviewComponent;
  const i = picked && picked.request === props.row.requestId ? picked.index : 0;
  return Math.min(i, Math.max(0, entries.value.length - 1));
});
const entry = computed(() => entries.value[index.value] ?? null);

const returned = computed((): RequestSuccessEntry[] =>
  props.row.terminal?.type === 'request:success'
    ? props.row.terminal.entries.filter((e) => e.componentId === entry.value?.componentId)
    : [],
);

/** Commit references, merged across both directions — absent on Livewire 3. */
const commits = computed(() => {
  const ids = new Set(entry.value?.commitIds ?? []);
  for (const r of returned.value) for (const id of r.commitIds ?? []) ids.add(id);
  return [...ids];
});

const updates = computed(() => updateLines(entry.value?.updates, props.masked));
const calls = computed(() => callLines((entry.value?.calls ?? []).filter((c) => c.method !== '$commit'), props.masked));
const events = computed(() => returned.value.flatMap((r) => dispatchedEventLines(r.effects, props.masked)));
const effects = computed(() =>
  returned.value.flatMap((r, i) => effectTreeEntries(r.effects).filter((e) => e.key !== 'html').map((e) => ({ ...e, slot: i }))),
);
const htmlBytes = computed(() => {
  const total = returned.value.reduce((n, r) => n + (typeof r.effects?.['htmlBytes'] === 'number' ? (r.effects['htmlBytes'] as number) : 0), 0);
  return total > 0 ? total : null;
});
const responseBytes = computed(() => (props.row.terminal?.type === 'request:success' ? props.row.terminal.responseBytes : null));

const changed = computed(() => props.changes.find((c) => c.componentId === entry.value?.componentId) ?? null);
const server = computed(() => props.companion?.data.components?.find((c) => c.id === entry.value?.componentId) ?? null);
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
  if (q) parts.push({ text: `${q.count} queries ${ms2(q.timeMs)} ms`, icon: 'query', iconClass: 'text-kind-server' });
  if (q?.nPlusOne) parts.push({ text: `${q.nPlusOne} N+1 suspected`, cls: 'text-status-warning-text' });
  if (q?.repeated) parts.push({ text: `${q.repeated} repeated`, cls: 'text-text-secondary' });
  const net = server.value?.memory?.net_bytes;
  if (net !== undefined) parts.push({ text: signedBytes(net), icon: 'memory', iconClass: 'text-text-muted' });
  return parts;
});

const MAX_DIGEST = 5;
</script>

<template>
  <div class="flex min-h-0 flex-1" data-wp-overview>
    <!-- Several components: a list of them, each with its call. -->
    <div v-if="entries.length > 1" class="w-[220px] shrink-0 overflow-auto border-r border-border-subtle" data-wp-overview-components>
      <button
        v-for="(e, i) in entries"
        :key="`${row.requestId}-c${i}`"
        type="button"
        class="wp-focus flex h-6 w-full cursor-default items-center gap-1.5 px-2 text-left font-mono text-small"
        :class="i === index ? 'bg-surface-selected shadow-[inset_2px_0_0_var(--color-accent)]' : 'hover:bg-surface-hover'"
        :aria-current="i === index ? 'true' : undefined"
        @click="ui.selectOverviewComponent(row.requestId, i)"
      >
        <WpIcon name="component" :size="13" class="text-text-muted" />
        <span class="wp-truncate">{{ e.name ?? 'component' }}</span>
        <span class="flex-1" />
        <span class="wp-truncate text-micro text-kind-client">{{ (e.calls ?? []).find((c) => c.method !== '$commit')?.method ?? '' }}</span>
      </button>
    </div>

    <div class="min-w-0 flex-1 overflow-auto">
      <ComponentHeading v-if="entry" :name="entry.name ?? null" :id="entry.componentId ?? null" what="request at a glance" data-wp-overview-component>
        <template #facts>
          <span class="font-mono text-micro text-text-muted">{{ bytes(entry.bytes) }} sent</span>
          <span v-for="commitId in commits" :key="commitId" class="flex items-center gap-1 font-mono text-micro text-text-link"
            ><WpIcon name="commit" :size="11" />commit {{ shortId(commitId, 8) }}</span
          >
        </template>
        <template #end>
          <span class="text-micro text-text-muted">{{
            entries.length === 1 ? 'one component in this request' : `${entries.length} components in this request`
          }}</span>
        </template>
      </ComponentHeading>

      <!-- The digest: what this request did, before the detail. -->
      <div v-if="row.terminal?.type === 'request:success'" class="border-b border-border-subtle px-3 py-1" data-wp-digest>
        <p class="flex min-h-5.5 items-center gap-2 text-small" data-wp-digest-changed>
          <WpIcon name="diff" :size="13" class="text-text-muted" />
          <span class="w-16 shrink-0 text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">Changed</span>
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
        <p v-if="server || queries" class="flex min-h-5.5 items-center gap-2 text-small" data-wp-digest-server>
          <WpIcon name="timing" :size="13" class="text-kind-server" />
          <span class="w-16 shrink-0 text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">Server</span>
          <!-- Only the facts the payload has, joined: no separator before the first. -->
          <span class="wp-truncate min-w-0 font-mono">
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
          <span class="w-16 shrink-0 text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">Response</span>
          <span class="wp-truncate min-w-0 font-mono"
            ><span class="text-kind-html">{{ bytes(htmlBytes) }} HTML</span
            ><span v-if="responseBytes" class="text-text-muted"> · {{ Math.round((htmlBytes / responseBytes) * 100) }} % of the response</span></span
          >
          <span class="flex-1" />
          <button type="button" class="wp-focus shrink-0 cursor-default text-small whitespace-nowrap text-text-link hover:underline" @click="emit('jump', 'response')">Response →</button>
        </p>
      </div>

      <!-- Sent and Returned, side by side when there is room. -->
      <div v-if="entry" class="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-x-4 px-3 py-2">
        <section data-wp-sent>
          <p class="-mx-1 flex h-5.5 items-center gap-1.5 rounded-control bg-kind-client-tint px-1 text-micro font-semibold uppercase tracking-[0.08em] text-kind-client">
            <WpIcon name="exchange" :size="12" />Request Payload
          </p>
          <p class="mt-1.5 flex items-center gap-1.5 text-micro text-text-muted"><WpIcon name="update" :size="11" class="text-kind-client" />Updates</p>
          <div class="mt-1 rounded-control bg-surface-inset p-1.5 font-mono text-micro">
            <p v-if="updates.length === 0" class="text-text-muted">—</p>
            <p v-for="(line, i) in updates" :key="i" class="wp-truncate text-text-secondary"><MaskedText :text="line" :masked="masked" /></p>
          </div>
          <p class="mt-1.5 flex items-center gap-1.5 text-micro text-text-muted"><WpIcon name="call" :size="11" class="text-kind-client" />Calls</p>
          <div class="mt-1 rounded-control bg-surface-inset p-1.5 font-mono text-micro">
            <p v-if="calls.length === 0" class="text-text-muted">—</p>
            <p v-for="(line, i) in calls" :key="i" class="wp-truncate text-kind-client"><MaskedText :text="line" :masked="masked" /></p>
          </div>
        </section>
        <section data-wp-returned>
          <p class="-mx-1 flex h-5.5 items-center gap-1.5 rounded-control bg-kind-server-tint px-1 text-micro font-semibold uppercase tracking-[0.08em] text-kind-server">
            <WpIcon name="server" :size="12" />Response Payload
          </p>
          <template v-if="row.terminal?.type === 'request:success'">
            <p class="mt-1.5 flex items-center gap-1.5 text-micro text-text-muted"><WpIcon name="event" :size="11" class="text-kind-event" />Dispatched events</p>
            <div class="mt-1 rounded-control bg-surface-inset p-1.5 font-mono text-micro">
              <p v-if="events.length === 0" class="text-text-muted">—</p>
              <p v-for="(line, i) in events" :key="i" class="wp-truncate text-text-secondary"><MaskedText :text="line" :masked="masked" /></p>
            </div>
            <p class="mt-1.5 flex items-center gap-1.5 text-micro text-text-muted"><WpIcon name="server" :size="11" class="text-kind-server" />Effects</p>
            <div class="mt-1 rounded-control bg-surface-inset py-1 pl-1">
              <p v-if="effects.length === 0 && htmlBytes === null" class="px-1 font-mono text-micro text-text-muted">—</p>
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
              <p v-if="htmlBytes !== null" class="flex h-5.5 items-center gap-1.5 px-1 font-mono text-micro" data-wp-html-effect>
                <WpIcon name="html" :size="11" class="text-kind-html" />
                <span class="text-value-prop">html</span> : <span class="text-text-secondary">{{ bytes(htmlBytes) }}</span>
                <button type="button" class="wp-focus cursor-default font-ui text-small text-text-link hover:underline" @click="emit('jump', 'response')">in Response →</button>
              </p>
            </div>
          </template>
          <p v-else class="mt-1.5 text-small text-text-muted">{{ row.terminal ? 'the request failed — no state returned' : 'no response yet' }}</p>
        </section>
      </div>
    </div>
  </div>
</template>
