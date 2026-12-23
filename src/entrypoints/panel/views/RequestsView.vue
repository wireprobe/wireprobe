<script setup lang="ts">
/**
 * Requests view (M3; M5 §4; M6.5 outcome B; fresh look, Studio).
 *
 * The list leads with what each request did — its call (or the property an
 * update-only request synced, or the event it answered) and its time, then the
 * component, the query count when a companion is on the page, and the status.
 * The detail opens with a head (kind and time, the call, the status, the
 * endpoint) and a strip of facts — total and server time, queries, sizes —
 * then sub-tabs — Overview (a digest, then the request and response payloads), Changes (the
 * diff by property), Server (timing, effects, a query summary that opens the
 * Server tab) and Response (headers and the HTML, once). The sub-tab last used
 * is kept for the next request selected.
 *
 * Colour carries meaning in three families that never mix: severity (filled
 * status chips), change (diff glyph + word), and where a fact came from
 * (client, server, event, response — icon and text tints only).
 */
import { computed } from 'vue';
import BannerStrip from '../components/ui/BannerStrip.vue';
import ComponentName from '../components/ui/ComponentName.vue';
import CopyButton from '../components/ui/CopyButton.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import SearchField from '../components/ui/SearchField.vue';
import DetailHead, { type DetailFact } from '../components/ui/DetailHead.vue';
import { panelFrame } from '../components/ui/panel-frame';
import ListItem from '../components/ui/ListItem.vue';
import SplitPane from '../components/ui/SplitPane.vue';
import StatusChip from '../components/ui/StatusChip.vue';
import type { StatusTone } from '../components/ui/types';
import MaskedText from '../components/ui/MaskedText.vue';
import WpIcon from '../components/ui/WpIcon.vue';
import EnvBanner from '../components/server/EnvBanner.vue';
import ChangesTab from '../components/requests/ChangesTab.vue';
import OverviewTab from '../components/requests/OverviewTab.vue';
import RequestServerTab from '../components/requests/RequestServerTab.vue';
import SubTabs, { type SubTab } from '../components/ui/SubTabs.vue';
import ResponseTab from '../components/requests/ResponseTab.vue';
import { useMirrorStore } from '../stores/mirror';
import { useUiStore, type RequestDetailTab } from '../stores/ui';
import { absoluteTimeMs, bytes, duration, shortId } from '../viewmodel/format';
import { companionByRequest } from '../viewmodel/companion';
import {
  changeCounts,
  componentChanges,
  querySummary,
  requestIdentity,
  serverKeyForRequest,
} from '../viewmodel/request-detail';
import { deriveRequestRows, isSlow, requestSearchText, type RequestRow } from '../viewmodel/requests';
import { hasNPlusOne, isNonLocalEnv, serverListRows } from '../viewmodel/server';
import { useListNav } from '../components/ui/use-list-nav';

const mirror = useMirrorStore();
const ui = useUiStore();
/** Mask values (ADR-0002): captured values render masked; names, paths and sizes stay. */
const masked = computed(() => ui.prefs.maskValues);

const allRows = computed(() => deriveRequestRows(mirror.events));
const rows = computed(() => {
  const needle = ui.requestSearch.trim().toLowerCase();
  if (needle.length === 0) return allRows.value;
  return allRows.value.filter((row) => requestSearchText(row).toLowerCase().includes(needle));
});
const selected = computed(
  () => rows.value.find((row) => row.requestId === ui.selectedRequestId) ?? rows.value[0] ?? null,
);

const companionPayloads = computed(() => companionByRequest(mirror.events));
const companionOf = (row: RequestRow) => companionPayloads.value.get(row.requestId) ?? null;
const companion = computed(() => (selected.value ? companionOf(selected.value) : null));
const serverRows = computed(() => serverListRows(mirror.events));
const serverKey = computed(() => (selected.value ? serverKeyForRequest(serverRows.value, selected.value.requestId) : null));

const identity = (row: RequestRow) => requestIdentity(row, masked.value);
/** The row's icon and tint by what it did: a call or an update (client), an event answered (event). */
const KIND_ICON = { call: 'call', update: 'update', event: 'event', none: 'call' } as const;
const KIND_LABEL = { call: 'Method call', update: 'Update', event: 'Event answered', none: 'Request' } as const;
const changes = computed(() => (selected.value ? componentChanges(selected.value) : []));
const queries = computed(() => (companion.value ? querySummary(companion.value.data) : null));
const requestEnv = computed(() => companion.value?.data.app?.env);

const nav = useListNav({
  keys: () => rows.value.map((row) => row.requestId),
  active: () => selected.value?.requestId ?? null,
  activate: (requestId) => ui.selectRequest(requestId),
});

const statusOf = (row: RequestRow): { tone: StatusTone; label: string } => {
  if (!row.terminal) return { tone: 'pending', label: 'pending' };
  if (row.terminal.type === 'request:error') return { tone: 'error', label: String(row.terminal.status ?? 'error') };
  const code = row.terminal.status;
  return { tone: code >= 400 ? 'error' : 'success', label: String(code) };
};
const slow = (row: RequestRow): boolean => isSlow(row, ui.prefs.slowRequestMs);

/** A page that has carried companion data: the observed state, or any payload in the buffer. */
const companionOnPage = computed(() => mirror.companionObserved || companionPayloads.value.size > 0);
const STATUS_TEXT = { success: 'text-status-success-text', error: 'text-status-error-text', pending: 'text-status-pending-text' } as const;
const STATUS_GLYPH = { success: 'check', error: 'x', pending: 'clock' } as const;
const statusText = (row: RequestRow) => STATUS_TEXT[statusOf(row).tone as keyof typeof STATUS_TEXT] ?? 'text-text-muted';
const statusGlyph = (row: RequestRow) => STATUS_GLYPH[statusOf(row).tone as keyof typeof STATUS_GLYPH] ?? 'dot';

/** `32 ms` → value and unit, for the facts strip. */
function splitUnit(text: string): { value: string; unit?: string } {
  const match = /^(.*\d)\s+([a-zA-Z]+)$/.exec(text);
  return match ? { value: match[1]!, unit: match[2]! } : { value: text };
}
const facts = computed((): DetailFact[] => {
  const row = selected.value;
  if (!row) return [];
  const list: DetailFact[] = [];
  const total = row.terminal ? splitUnit(duration(row.terminal.durationMs)) : { value: '—' };
  list.push({ label: 'Total time', ...total, ...(slow(row) ? { tone: 'text-status-warning-text', title: `Slower than ${ui.prefs.slowRequestMs} ms` } : {}) });
  if (companionOnPage.value) {
    const serverMs = companion.value?.data.request?.duration_ms;
    list.push({ label: 'Server', ...(typeof serverMs === 'number' ? splitUnit(duration(serverMs)) : { value: '—' }) });
    const count = companion.value?.data.request?.queries?.count;
    list.push({
      label: 'Queries',
      value: typeof count === 'number' ? String(count) : '—',
      ...(companion.value && hasNPlusOne(companion.value.data) ? { tone: 'text-status-warning-text', title: 'N+1 suspected' } : {}),
    });
  }
  list.push({ label: 'Sent', ...splitUnit(bytes(row.start?.payloadBytes)) });
  const received = row.terminal ? splitUnit(bytes(row.terminal.responseBytes)) : { value: '—' };
  list.push({
    label: 'Received',
    ...received,
    value: `${responseApprox.value ? '≈' : ''}${received.value}`,
    ...(responseApprox.value ? { title: 'Approximate: the companion data could not be located in the response text, so its size was re-measured' } : {}),
  });
  return list;
});

const requestLine = computed(() => `${selected.value?.start?.method ?? '?'} ${selected.value?.start?.uri ?? '(request start unavailable)'}`);
const responseApprox = computed(
  () => selected.value?.terminal?.type === 'request:success' && selected.value.terminal.responseBytesApproximate === true,
);
const degraded = computed(
  () => selected.value?.start?.degraded === true || (selected.value?.terminal?.type === 'request:success' && selected.value.terminal.degraded),
);
const commits = computed(() => {
  const ids = new Set<string>();
  for (const entry of selected.value?.start?.entries ?? []) for (const id of entry.commitIds ?? []) ids.add(id);
  if (selected.value?.terminal?.type === 'request:success') {
    for (const entry of selected.value.terminal.entries) for (const id of entry.commitIds ?? []) ids.add(id);
  }
  return [...ids];
});
const htmlBytes = computed(() => {
  if (selected.value?.terminal?.type !== 'request:success') return null;
  const total = selected.value.terminal.entries.reduce(
    (n, e) => n + (typeof e.effects?.['htmlBytes'] === 'number' ? (e.effects['htmlBytes'] as number) : 0),
    0,
  );
  return total > 0 ? total : null;
});

const tabs = computed((): SubTab<RequestDetailTab>[] => {
  const row = selected.value;
  const waiting = !row?.terminal || row.terminal.type !== 'request:success';
  const list: SubTab<RequestDetailTab>[] = [
    { id: 'overview', label: 'Overview', icon: 'exchange', count: String(row?.start?.entries.length ?? 0) },
    { id: 'changes', label: 'Changes', icon: 'diff', waiting, ...(waiting ? {} : { diff: changeCounts(changes.value) }) },
  ];
  if (companionOnPage.value) {
    list.push({
      id: 'server',
      label: 'Server',
      icon: 'query',
      tone: 'text-kind-server',
      waiting,
      count: waiting ? null : queries.value ? `${queries.value.count} q` : '—',
    });
  }
  list.push({
    id: 'response',
    label: 'Response',
    icon: 'html',
    tone: 'text-kind-html',
    waiting,
    count: waiting ? null : htmlBytes.value !== null ? bytes(htmlBytes.value) : '—',
  });
  return list;
});
/** The sub-tab last used, when this request has it; Overview otherwise. */
const tab = computed((): RequestDetailTab => (tabs.value.some((t) => t.id === ui.requestDetailTab) ? ui.requestDetailTab : 'overview'));
</script>

<template>
  <SplitPane
    label="Requests"
    :model-value="ui.prefs.splitRequests"
    :has-selection="selected !== null"
    @update:model-value="ui.setSplit('splitRequests', $event)"
    @back="ui.selectRequest(null)"
  >
    <template #crumb>
      <span v-if="selected" class="flex min-w-0 items-center gap-1.5 font-mono text-body">
        <span class="wp-truncate font-semibold">{{ identity(selected).component ?? 'request' }}</span>
        <span v-if="identity(selected).label" class="wp-truncate text-text-muted"><MaskedText :text="identity(selected).label!" :masked="masked" /></span>
      </span>
    </template>

    <!-- ---------------------------------------------------------------- -->
    <template #list>
      <div class="shrink-0 px-3 pt-3 pb-1">
        <SearchField v-model="ui.requestSearch" placeholder="Filter requests…" />
      </div>
      <div class="flex shrink-0 items-center justify-between px-4 pt-2.5 pb-1.5 text-micro uppercase tracking-[0.06em] text-text-muted">
        <span>Latest requests</span><span class="tabular-nums">{{ rows.length }} total</span>
      </div>
      <div class="min-h-0 flex-1 overflow-auto pb-2" @keydown="nav.onKeydown">
        <EmptyState
          v-if="rows.length === 0"
          icon="exchange"
          :title="allRows.length === 0 ? 'No requests yet' : 'No matching requests'"
          :body="
            allRows.length === 0
              ? 'Each update the page sends appears here with what it called, its sizes, timing and per-component detail.'
              : `Nothing matches “${ui.requestSearch}”.`
          "
        />
        <ListItem
          v-for="row in rows"
          :key="row.requestId"
          :active="selected?.requestId === row.requestId"
          data-wp-row
          :tabindex="nav.tabIndex(row.requestId)"
          @click="ui.selectRequest(row.requestId)"
        >
          <template #title>
            <span class="inline-flex min-w-0 items-center gap-1.5">
              <WpIcon
                :name="KIND_ICON[identity(row).kind]"
                :size="12"
                class="shrink-0 text-text-muted"
                :aria-label="KIND_LABEL[identity(row).kind]"
              />
              <span class="wp-truncate" data-wp-row-call
                ><MaskedText v-if="identity(row).label" :text="identity(row).label!" :masked="masked" /><span v-else class="font-normal text-text-muted">request</span
                ><span v-if="identity(row).moreLabels" class="font-normal text-text-muted"> +{{ identity(row).moreLabels }}</span></span
              >
            </span>
          </template>
          <template #aside>
            <span class="flex items-center gap-1" :class="slow(row) ? 'text-status-warning-text' : 'text-text-secondary'">
              <WpIcon v-if="slow(row)" name="slow" :size="11" :aria-label="`Slower than ${ui.prefs.slowRequestMs} ms`" />
              {{ row.terminal ? duration(row.terminal.durationMs) : '—' }}
            </span>
          </template>
          <template #meta>
            <!-- The name gives way; the count of the others and the queries do not. -->
            <span class="flex min-w-0 items-center"
              ><span class="flex min-w-0 items-center" data-wp-row-component
                ><ComponentName v-if="identity(row).component" :name="identity(row).component!" /><template v-else
                  >(start evicted)</template
                ><span v-if="identity(row).moreComponents" class="shrink-0 whitespace-pre"> +{{ identity(row).moreComponents }}</span></span
              ><span v-if="companionOf(row)?.data.request?.queries" class="ml-1.5 inline-flex shrink-0 items-center gap-0.5" data-wp-row-queries
              >·
              <WpIcon v-if="hasNPlusOne(companionOf(row)!.data)" name="warn" :size="10" class="text-status-warning-text" aria-label="N+1 suspected" />{{
                companionOf(row)!.data.request!.queries!.count
              }}
              q</span
            ></span>
          </template>
          <template #meta-aside>
            <WpIcon v-if="row.warned" name="layers" :size="11" class="text-status-warning-text" aria-label="Large payload" />
            <span class="inline-flex items-center gap-0.5" :class="statusText(row)" :title="`HTTP ${statusOf(row).label}`"
              ><WpIcon :name="statusGlyph(row)" :size="10" />{{ statusOf(row).label }}</span
            >
          </template>
        </ListItem>
      </div>
    </template>

    <!-- ---------------------------------------------------------------- -->
    <template #detail>
      <EmptyState
        v-if="!selected"
        icon="exchange"
        title="Select a request"
        body="Pick a request to see what it sent, what changed, what the server did and what came back."
      />
      <div v-else class="@container flex min-h-0 flex-1 flex-col" :class="panelFrame.short ? '' : 'wp-reading'">
        <EnvBanner v-if="isNonLocalEnv(requestEnv)" :env="requestEnv" />
        <DetailHead
          :eyebrow="`${KIND_LABEL[identity(selected).kind]} · ${absoluteTimeMs(selected.ts)}`"
          :icon="KIND_ICON[identity(selected).kind]"
          :facts="facts"
          data-wp-request-summary
        >
          <template #title>
            <MaskedText v-if="identity(selected).label" :text="identity(selected).label!" :masked="masked" /><template v-else>{{
              identity(selected).component ?? 'request'
            }}</template>
          </template>
          <template #badges>
            <StatusChip :tone="statusOf(selected).tone" :label="statusOf(selected).label" />
            <span
              v-if="selected.warned"
              class="inline-flex h-4.5 items-center gap-1 rounded-control border border-status-warning-border bg-status-warning-bg px-1.5 text-micro text-status-warning-text"
              ><WpIcon name="layers" :size="10" />large payload</span
            >
          </template>
          <template #eyebrow-end>
            <span v-for="commitId in commits" :key="commitId" class="flex items-center gap-1 font-mono text-micro text-text-link"
              ><WpIcon name="commit" :size="11" />commit {{ shortId(commitId, 8) }}</span
            >
          </template>
          <template #sub>
            <span v-if="identity(selected).component" class="flex items-center gap-1 font-mono text-text-secondary"
              ><WpIcon name="component" :size="12" class="text-text-muted" />{{ identity(selected).component
              }}<span v-if="identity(selected).moreComponents" class="text-text-muted"> +{{ identity(selected).moreComponents }}</span></span
            >
            <span class="flex min-w-0 max-w-full items-center gap-1">
              <span class="wp-truncate min-w-0 font-mono" :title="requestLine">{{ requestLine }}</span>
              <CopyButton v-if="selected.start?.uri" :value="selected.start.uri" label="Copy request URI" />
            </span>
            <span v-if="companion" class="font-mono" data-wp-companion-cost>+{{ bytes(companion.bytes) }} companion data</span>
          </template>
        </DetailHead>
        <!-- One strip per notice, full-bleed under the head. -->
        <BannerStrip v-if="selected.warned" tone="warning" icon="layers">
          Large payload — one direction met the 100 KB threshold. Sizes reflect the full body even where detail capture degraded.
        </BannerStrip>
        <BannerStrip v-if="degraded" tone="degraded">
          Captured content exceeded the retention cap; only sizes and component identities were kept.
          <span class="text-text-muted">Normal under heavy traffic — not an error.</span>
        </BannerStrip>
        <BannerStrip v-if="selected.terminal?.type === 'request:error'" tone="error">{{ selected.terminal.error }}</BannerStrip>

        <!-- Masking is said once, above the sub-tabs, not on every section. -->
        <div
          v-if="masked"
          class="flex h-6 shrink-0 items-center gap-2 border-y border-border-subtle bg-surface-selected px-4 text-small whitespace-nowrap text-accent-text"
          data-wp-mask-strip
        >
          <WpIcon name="eyeoff" :size="12" />Values masked<span class="text-text-muted">· names, paths and sizes still shown</span>
        </div>
        <SubTabs :tabs="tabs" :model-value="tab" label="Request detail" name="request" @update:model-value="ui.setRequestDetailTab($event)" />

        <div class="wp-reading flex min-h-0 flex-1 flex-col" role="tabpanel">
          <OverviewTab
            v-if="tab === 'overview'"
            :key="selected.requestId"
            :row="selected"
            :companion="companion"
            :changes="changes"
            :queries="queries"
            :masked="masked"
            @jump="ui.setRequestDetailTab($event)"
          />
          <ChangesTab v-else-if="tab === 'changes'" :request-id="selected.requestId" :changes="changes" :masked="masked" />
          <RequestServerTab v-else-if="tab === 'server'" :companion="companion" :queries="queries" :server-key="serverKey" />
          <ResponseTab v-else :row="selected" :masked="masked" />
        </div>
      </div>
    </template>
  </SplitPane>
</template>
