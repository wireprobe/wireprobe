<script setup lang="ts">
/**
 * Requests view (M3; M5 §4; redesigned in M6.5 as outcome B, modernized).
 *
 * The list says what each request did — the component and its call (or the
 * property an update-only request synced), status, sizes, the query count when
 * a companion is on the page, time — with severity glyphs beside the value
 * they qualify. The detail takes the Server tab's frame: one summary line,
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
import CalloutBanner from '../components/ui/CalloutBanner.vue';
import CopyButton from '../components/ui/CopyButton.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import SearchField from '../components/ui/SearchField.vue';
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
import { useContainerWidth } from '../components/ui/use-container-width';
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
const KIND_TONE = { call: 'text-kind-client', update: 'text-kind-client', event: 'text-kind-event', none: 'text-text-muted' } as const;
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

/** The list's own width: below 400 px the sizes give way first (they stay in the detail). */
const { width: listWidth, bind: bindList } = useContainerWidth();
const showSizes = computed(() => listWidth.value >= 400);
/** A page that has carried companion data: the observed state, or any payload in the buffer. */
const companionOnPage = computed(() => mirror.companionObserved || companionPayloads.value.size > 0);
/** The Q column exists only on such a page. */
const showQueries = computed(() => companionOnPage.value);
const listGrid = computed(() =>
  [
    '16px',
    'minmax(0,1fr)',
    'minmax(0,1fr)',
    'auto',
    showSizes.value ? 'auto' : null,
    showQueries.value ? '28px' : null,
    '52px',
  ]
    .filter(Boolean)
    .join('_'),
);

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
        <WpIcon :name="KIND_ICON[identity(selected).kind]" :size="12" :class="KIND_TONE[identity(selected).kind]" />
        <span class="wp-truncate font-semibold">{{ identity(selected).component ?? 'request' }}</span>
        <span v-if="identity(selected).label" class="wp-truncate" :class="KIND_TONE[identity(selected).kind]"><MaskedText :text="identity(selected).label!" :masked="masked" /></span>
      </span>
    </template>

    <!-- ---------------------------------------------------------------- -->
    <template #list>
      <div class="shrink-0 p-2">
        <SearchField v-model="ui.requestSearch" placeholder="Filter requests…" />
      </div>
      <div :ref="(el) => bindList(el as Element | null)" class="flex min-h-0 flex-1 flex-col">
        <div
          class="grid h-5.5 shrink-0 items-center gap-2 border-b border-border-subtle px-2 text-micro font-semibold uppercase tracking-[0.06em] text-text-muted"
          :style="{ gridTemplateColumns: listGrid.replaceAll('_', ' ') }"
        >
          <span /><span>Component</span><span>Call</span><span>Status</span>
          <span v-if="showSizes" class="text-right">↑ / ↓</span>
          <span v-if="showQueries" class="text-right">Q</span>
          <span class="text-right">Time</span>
        </div>

        <div class="min-h-0 flex-1 overflow-auto" @keydown="nav.onKeydown">
          <EmptyState
            v-if="rows.length === 0"
            icon="exchange"
            title="No requests yet"
            body="Each update the page sends appears here with what it called, its sizes, timing and per-component detail."
          />
          <button
            v-for="row in rows"
            :key="row.requestId"
            type="button"
            data-wp-row
            :tabindex="nav.tabIndex(row.requestId)"
            class="wp-focus wp-transition grid h-6 w-full cursor-default items-center gap-2 px-2 text-left"
            :style="{ gridTemplateColumns: listGrid.replaceAll('_', ' ') }"
            :class="
              selected?.requestId === row.requestId
                ? 'bg-surface-selected shadow-[inset_2px_0_0_var(--color-accent)] hover:bg-surface-selected-hover'
                : 'hover:bg-surface-hover'
            "
            @click="ui.selectRequest(row.requestId)"
          >
            <WpIcon
              :name="KIND_ICON[identity(row).kind]"
              :size="13"
              :class="KIND_TONE[identity(row).kind]"
              :aria-label="KIND_LABEL[identity(row).kind]"
            />
            <span class="wp-truncate font-mono text-small" data-wp-row-component
              >{{ identity(row).component ?? '(start evicted)'
              }}<span v-if="identity(row).moreComponents" class="text-text-muted"> +{{ identity(row).moreComponents }}</span></span
            >
            <span class="wp-truncate font-mono text-small" :class="KIND_TONE[identity(row).kind]" data-wp-row-call
              ><MaskedText v-if="identity(row).label" :text="identity(row).label!" :masked="masked" /><span v-else class="text-text-muted">—</span
              ><span v-if="identity(row).moreLabels" class="text-text-muted"> +{{ identity(row).moreLabels }}</span></span
            >
            <StatusChip :tone="statusOf(row).tone" :label="statusOf(row).label" :title="`HTTP ${statusOf(row).label}`" />
            <span v-if="showSizes" class="flex items-center justify-end gap-1 text-right font-mono text-micro tabular-nums text-text-muted">
              <WpIcon v-if="row.warned" name="layers" :size="11" class="text-status-warning-text" aria-label="Large payload" />
              {{ bytes(row.start?.payloadBytes) }} / {{ row.terminal ? bytes(row.terminal.responseBytes) : '—' }}
            </span>
            <span v-if="showQueries" class="flex items-center justify-end gap-0.5 text-right font-mono text-micro tabular-nums" data-wp-row-queries>
              <template v-if="companionOf(row)?.data.request?.queries">
                <WpIcon v-if="hasNPlusOne(companionOf(row)!.data)" name="warn" :size="10" class="text-status-warning-text" aria-label="N+1 suspected" />
                <span class="text-kind-server">{{ companionOf(row)!.data.request!.queries!.count }}</span>
              </template>
              <span v-else class="text-text-muted">—</span>
            </span>
            <span
              class="flex items-center justify-end gap-1 text-right font-mono text-micro tabular-nums"
              :class="slow(row) ? 'text-status-warning-text' : 'text-text-muted'"
            >
              <WpIcon v-if="slow(row)" name="slow" :size="11" :aria-label="`Slower than ${ui.prefs.slowRequestMs} ms`" />
              {{ row.terminal ? duration(row.terminal.durationMs) : '—' }}
            </span>
          </button>
        </div>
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
      <template v-else>
        <EnvBanner v-if="isNonLocalEnv(requestEnv)" :env="requestEnv" />
        <div class="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-border-subtle px-3 py-1.5" data-wp-request-summary>
          <span class="flex min-w-0 max-w-full items-center gap-1">
            <span class="wp-truncate min-w-0 font-mono text-body font-semibold" :title="requestLine">{{ requestLine }}</span>
            <CopyButton v-if="selected.start?.uri" :value="selected.start.uri" label="Copy request URI" />
          </span>
          <StatusChip :tone="statusOf(selected).tone" :label="statusOf(selected).label" />
          <span
            v-if="selected.warned"
            class="inline-flex h-4 items-center gap-1 rounded-control border border-status-warning-border bg-status-warning-bg px-1.5 text-micro text-status-warning-text"
            ><WpIcon name="layers" :size="10" />large payload</span
          >
          <span class="font-mono text-micro tabular-nums text-text-muted">
            {{ absoluteTimeMs(selected.ts) }} · ↑ <b class="font-normal text-text-secondary">{{ bytes(selected.start?.payloadBytes) }}</b> · ↓
            <b
              class="font-normal text-text-secondary"
              :title="responseApprox ? 'Approximate: the companion data could not be located in the response text, so its size was re-measured' : undefined"
              >{{ responseApprox ? '≈' : '' }}{{ selected.terminal ? bytes(selected.terminal.responseBytes) : '—' }}</b
            >
            · <b class="font-normal text-text-secondary">{{ selected.terminal ? duration(selected.terminal.durationMs) : '—' }}</b>
            <span v-if="companion" data-wp-companion-cost> · +{{ bytes(companion.bytes) }} companion data</span>
          </span>
          <span v-for="commitId in commits" :key="commitId" class="flex items-center gap-1 font-mono text-micro text-text-link"
            ><WpIcon name="commit" :size="11" />commit {{ shortId(commitId, 8) }}</span
          >
        </div>
        <div v-if="selected.warned || degraded || selected.terminal?.type === 'request:error'" class="flex shrink-0 flex-col gap-1 border-b border-border-subtle px-3 py-1.5">
          <CalloutBanner v-if="selected.warned" tone="warning">
            Large payload — one direction met the 100 KB threshold. Sizes reflect the full body even where detail capture degraded.
          </CalloutBanner>
          <CalloutBanner v-if="degraded" tone="degraded">
            Captured content exceeded the retention cap; only sizes and component identities were kept.
            <span class="text-text-muted">Normal under heavy traffic — not an error.</span>
          </CalloutBanner>
          <CalloutBanner v-if="selected.terminal?.type === 'request:error'" tone="error">{{ selected.terminal.error }}</CalloutBanner>
        </div>

        <!-- Masking is said once, above the sub-tabs, not on every section. -->
        <div
          v-if="masked"
          class="flex h-5.5 shrink-0 items-center gap-2 border-b border-status-warning-border bg-status-warning-bg px-3 text-small whitespace-nowrap text-status-warning-text"
          data-wp-mask-strip
        >
          <WpIcon name="eyeoff" :size="12" />Values masked<span class="text-text-secondary">· names, paths and sizes still shown</span>
        </div>
        <SubTabs :tabs="tabs" :model-value="tab" label="Request detail" name="request" @update:model-value="ui.setRequestDetailTab($event)" />

        <div class="flex min-h-0 flex-1 flex-col" role="tabpanel">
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
      </template>
    </template>
  </SplitPane>
</template>
