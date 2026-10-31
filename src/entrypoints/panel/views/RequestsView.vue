<script setup lang="ts">
/**
 * Requests view (M3; redesigned in M5 §4).
 *
 * The former JSON dumps become four labelled reads per component — what the
 * client sent up, what it called, what came back, and what that dispatched —
 * plus the diff as glyph-coded paths. Colour is never the only signal there:
 * `~ changed`, `+ added`, `− removed` each carry a glyph and a word.
 *
 * Those four reads are grouped by DIRECTION, under an indent guide: what the
 * client sent, then what the server returned. Reading a request detail means
 * asking "did I send that, or did it come back?", and a flat row of blocks
 * makes the reader answer it from memory, per block. The diff sits outside
 * both groups on purpose — it is the one read that spans the exchange,
 * comparing the state sent up against the state returned.
 *
 * Redirect, download and the response-HTML excerpt appear ONLY when the
 * runtime actually provided them; a capture made before those existed renders
 * exactly as it always did.
 */
import { computed, ref } from 'vue';
import CalloutBanner from '../components/ui/CalloutBanner.vue';
import CopyButton from '../components/ui/CopyButton.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import SearchField from '../components/ui/SearchField.vue';
import SectionHeader from '../components/ui/SectionHeader.vue';
import SplitPane from '../components/ui/SplitPane.vue';
import StatusChip from '../components/ui/StatusChip.vue';
import type { StatusTone } from '../components/ui/types';
import MaskedText from '../components/ui/MaskedText.vue';
import MaskGlyph from '../components/ui/MaskGlyph.vue';
import WpIcon from '../components/ui/WpIcon.vue';
import { REDACTED_HEADER_VALUE } from '../../../shared/requests/constants';
import { useMirrorStore } from '../stores/mirror';
import { useUiStore } from '../stores/ui';
import { absoluteTimeMs, bytes, duration, shortId } from '../viewmodel/format';
import StateNode from '../components/StateNode.vue';
import EnvBanner from '../components/server/EnvBanner.vue';
import PhaseBar from '../components/server/PhaseBar.vue';
import ServerQueries from '../components/server/ServerQueries.vue';
import {
  isNonLocalEnv,
  ms2,
  PHASE_LABEL,
  phaseSegments,
  signedBytes,
} from '../viewmodel/server';
import { companionByRequest } from '../viewmodel/companion';
import { RAIL_BESIDE_WIDTH, useContainerWidth } from '../components/ui/use-container-width';
import { useListNav } from '../components/ui/use-list-nav';
import {
  callLines,
  deriveRequestRows,
  diffRequestRow,
  dispatchedEventLines,
  effectTreeEntries,
  isSlow,
  requestSearchText,
  updateLines,
  type RequestRow,
} from '../viewmodel/requests';

const mirror = useMirrorStore();
const ui = useUiStore();
/** Mask values (ADR-0002) — every captured value below renders masked; the
 * request line, sizes, names and paths stay. */
const masked = computed(() => ui.prefs.maskValues);
const now = ref(Date.now());

/**
 * Outcome A — reflow by shape. The exchange rail (headers · redirect ·
 * download · response HTML) sits BESIDE the components only while the detail
 * pane can afford it; below RAIL_BESIDE_WIDTH its sections join the single
 * column at full width, so the pane's height carries the overflow instead of
 * its width absorbing three panes. Keyed on the pane, so dragging the split
 * divider re-evaluates it.
 */
const { width: detailWidth, bind: bindDetail } = useContainerWidth();
const railBeside = computed(() => detailWidth.value >= RAIL_BESIDE_WIDTH);

const allRows = computed(() => deriveRequestRows(mirror.events));
const rows = computed(() => {
  const needle = ui.requestSearch.trim().toLowerCase();
  if (needle.length === 0) return allRows.value;
  return allRows.value.filter((row) => requestSearchText(row).toLowerCase().includes(needle));
});

const selected = computed(
  () => rows.value.find((row) => row.requestId === ui.selectedRequestId) ?? rows.value[0] ?? null,
);
const diffs = computed(() => (selected.value ? diffRequestRow(selected.value) : []));

/**
 * The companion payload this request's response carried, if any — matched by
 * the extension's own request id, which is where the agent read it. Absent
 * for every request on a page without the companion, which then renders
 * exactly as it always has.
 */
const companionPayloads = computed(() => companionByRequest(mirror.events));
const companionData = computed(() =>
  selected.value ? companionPayloads.value.get(selected.value.requestId) ?? null : null,
);

/** This request's payload entry for one component, matched by id. */
function serverComponent(componentId: string | undefined) {
  if (componentId === undefined) return null;
  return companionData.value?.data.components?.find((c) => c.id === componentId) ?? null;
}

/** The strip's scale: the largest total in this payload, so strips compare. */
const serverScale = computed(() =>
  Math.max(0, ...(companionData.value?.data.components ?? []).map((c) => c.timings?.total_ms ?? 0)),
);

const requestEnv = computed(() => companionData.value?.data.app?.env);

/** `≈` only when the payload's share could not be measured exactly. */
const responseApprox = computed(
  () =>
    selected.value?.terminal?.type === 'request:success' &&
    selected.value.terminal.responseBytesApproximate === true,
);

/**
 * Selection follows focus. The active row is the one the detail pane is
 * actually showing, not `ui.selectedRequestId` — with nothing selected the
 * pane already falls back to the newest request, and the cursor has to start
 * from the row the user can see is open.
 */
const nav = useListNav({
  keys: () => rows.value.map((row) => row.requestId),
  active: () => selected.value?.requestId ?? null,
  activate: (requestId) => ui.selectRequest(requestId),
});

const statusOf = (row: RequestRow): { tone: StatusTone; label: string } => {
  if (!row.terminal) return { tone: 'pending', label: '—' };
  if (row.terminal.type === 'request:error') {
    return { tone: 'error', label: String(row.terminal.status ?? 'error') };
  }
  const code = row.terminal.status;
  return { tone: code >= 400 ? 'error' : 'success', label: String(code) };
};

const slow = (row: RequestRow): boolean => isSlow(row, ui.prefs.slowRequestMs);

/** One string for the line AND its tooltip, so what the ellipsis cuts is
 * exactly what hovering gives back. */
const requestLine = computed(() => {
  const start = selected.value?.start;
  return `${start?.method ?? '?'} ${start?.uri ?? '(request start unavailable)'}`;
});

const degraded = computed(
  () =>
    selected.value?.start?.degraded === true ||
    (selected.value?.terminal?.type === 'request:success' && selected.value.terminal.degraded),
);

/**
 * Whether the header's notice rail has anything to say. An empty rail still
 * reserved its 320px, and the URI — the one thing in that header worth the
 * width — paid for it on every request that had nothing to warn about.
 */
const headerNotices = computed(
  () =>
    selected.value !== null &&
    (selected.value.warned ||
      degraded.value ||
      selected.value.terminal?.type === 'request:error'),
);

/** Dispatched events across every returned entry for one component. */
function dispatchedFor(row: RequestRow, componentId: string | undefined): string[] {
  return returnedFor(row, componentId).flatMap((returned) =>
    dispatchedEventLines(returned.effects, masked.value),
  );
}

/** Response entries for one request-start entry, matched by component id. */
function returnedFor(row: RequestRow, componentId: string | undefined) {
  if (row.terminal?.type !== 'request:success') return [];
  return row.terminal.entries.filter((entry) => entry.componentId === componentId);
}

/**
 * Commit references for one component, merged across BOTH directions — v4
 * records the documented linkage on the request and the response entries, and
 * either alone is enough to show it. v3 records none, so this stays empty and
 * the row makes no claim.
 */
function commitRefs(row: RequestRow, entry: { componentId?: string; commitIds?: string[] }): string[] {
  const ids = new Set(entry.commitIds ?? []);
  for (const returned of returnedFor(row, entry.componentId)) {
    for (const commitId of returned.commitIds ?? []) ids.add(commitId);
  }
  return [...ids];
}

const htmlExcerptEntry = computed(() => {
  if (selected.value?.terminal?.type !== 'request:success') return null;
  return selected.value.terminal.entries.find((entry) => entry.htmlExcerpt !== undefined) ?? null;
});

const htmlTotalBytes = computed(() => {
  const effects = htmlExcerptEntry.value?.effects;
  const total = effects?.['htmlBytes'];
  return typeof total === 'number' ? total : 0;
});

/** The banner must claim truncation only when truncation happened — a
 * fragment that fitted whole says so, at its real size. */
const htmlExcerptBytes = computed(() => {
  const excerpt = htmlExcerptEntry.value?.htmlExcerpt;
  return excerpt === undefined ? 0 : new TextEncoder().encode(excerpt).length;
});
const htmlTruncated = computed(() => htmlExcerptBytes.value < htmlTotalBytes.value);
/** What Copy hands over is exactly what the pane shows — the captured
 * excerpt, never the response, which was never here to give. */
const htmlExcerptText = computed(() => htmlExcerptEntry.value?.htmlExcerpt ?? '');

const redirects = computed(() => {
  if (selected.value?.terminal?.type !== 'request:success') return [];
  return selected.value.terminal.entries
    .filter((entry) => entry.redirect !== undefined)
    .map((entry) => ({
      url: entry.redirect!,
      viaNavigate: entry.redirectUsingNavigate === true,
    }));
});

const downloads = computed(() => {
  if (selected.value?.terminal?.type !== 'request:success') return [];
  return selected.value.terminal.entries
    .filter((entry) => entry.download !== undefined)
    .map((entry) => entry.download!);
});

const DIFF_GLYPH = { changed: '~', added: '+', removed: '−' } as const;
const DIFF_CLASS = {
  changed: 'text-status-warning-text',
  added: 'text-status-success-text',
  removed: 'text-status-error-text',
} as const;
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
      <span class="wp-truncate font-mono text-body">{{ selected?.start?.uri }}</span>
    </template>

    <!-- ---------------------------------------------------------------- -->
    <template #list>
      <div class="shrink-0 p-2">
        <SearchField v-model="ui.requestSearch" placeholder="Filter requests…" />
      </div>
      <div
        class="grid h-5.5 shrink-0 grid-cols-[1fr_auto_auto_auto] items-center gap-2 border-b border-border-subtle px-2 text-micro font-semibold uppercase tracking-[0.08em] text-text-muted"
      >
        <span>Request</span><span>Status</span><span class="text-right">Size</span
        ><span class="text-right">Time</span>
      </div>

      <div class="min-h-0 flex-1 overflow-auto" @keydown="nav.onKeydown">
        <EmptyState
          v-if="rows.length === 0"
          icon="layers"
          title="No requests yet"
          body="Each update the page sends appears here with payload sizes, timing and per-component detail."
        />
        <button
          v-for="row in rows"
          :key="row.requestId"
          type="button"
          data-wp-row
          :tabindex="nav.tabIndex(row.requestId)"
          class="wp-focus wp-transition grid h-6 w-full cursor-default grid-cols-[1fr_auto_auto_auto] items-center gap-2 px-2 text-left"
          :class="
            selected?.requestId === row.requestId
              ? 'bg-surface-selected shadow-[inset_2px_0_0_var(--color-accent)] hover:bg-surface-selected-hover'
              : 'hover:bg-surface-hover'
          "
          @click="ui.selectRequest(row.requestId)"
        >
          <span class="wp-truncate font-mono text-small">
            <span class="text-text-secondary">{{ row.start?.method ?? '?' }}</span>
            {{ row.start?.uri ?? '(start evicted)' }}
          </span>
          <StatusChip
            :tone="statusOf(row).tone"
            :label="statusOf(row).label"
            :title="`HTTP ${statusOf(row).label}`"
          />
          <span class="flex items-center gap-1 text-right font-mono text-micro tabular-nums text-text-muted">
            <WpIcon
              v-if="row.warned"
              name="layers"
              :size="11"
              class="text-status-warning-text"
              aria-label="Large payload"
            />
            ↑{{ bytes(row.start?.payloadBytes) }} ↓{{ bytes(row.terminal?.responseBytes) }}
          </span>
          <span
            class="flex items-center justify-end gap-1 text-right font-mono text-micro tabular-nums"
            :class="slow(row) ? 'text-status-warning-text' : 'text-text-muted'"
          >
            <WpIcon
              v-if="slow(row)"
              name="warn"
              :size="11"
              :aria-label="`Slower than ${ui.prefs.slowRequestMs} ms`"
            />
            {{ row.terminal ? duration(row.terminal.durationMs) : '…' }}
          </span>
        </button>
      </div>
    </template>

    <!-- ---------------------------------------------------------------- -->
    <template #detail>
      <EmptyState
        v-if="!selected"
        icon="layers"
        title="Select a request"
        body="Pick a request to see what each component sent, what came back, and how they differ."
      />
      <template v-else>
        <EnvBanner v-if="isNonLocalEnv(requestEnv)" :env="requestEnv" />
        <div class="flex shrink-0 items-start gap-3 border-b border-border-subtle px-2.5 py-2">
          <div class="min-w-0 flex-1">
            <!-- The URI gets the whole line: it is the one thing here that
                 can be too long, and the only one worth the width. -->
            <p class="flex items-center gap-2">
              <span
                class="wp-truncate min-w-0 flex-1 font-mono text-body font-semibold"
                :title="requestLine"
                >{{ requestLine }}</span
              >
              <CopyButton
                v-if="selected.start?.uri"
                :value="selected.start.uri"
                label="Copy request URI"
              />
            </p>
            <p
              class="mt-0.5 flex items-center gap-2 font-mono text-micro tabular-nums text-text-muted"
            >
              <StatusChip :tone="statusOf(selected).tone" :label="statusOf(selected).label" />
              <span
                >{{ absoluteTimeMs(selected.ts) }} · ↑ {{ bytes(selected.start?.payloadBytes) }} · ↓
                <span
                  :title="
                    responseApprox
                      ? 'Approximate: the companion data could not be located in the response text, so its size was re-measured'
                      : undefined
                  "
                  >{{ responseApprox ? '≈' : '' }}{{ bytes(selected.terminal?.responseBytes) }}</span
                >
                ·
                {{ selected.terminal ? duration(selected.terminal.durationMs) : 'pending' }}</span
              >
              <!-- The payload's own cost, beside the response it rode and never
                   inside it: the response size above excludes it. -->
              <span v-if="companionData" data-wp-companion-cost
                >+{{ bytes(companionData.bytes) }} companion data</span
              >
            </p>
          </div>
          <div v-if="headerNotices" class="flex w-[320px] shrink-0 flex-col gap-1">
            <CalloutBanner v-if="selected.warned" tone="warning">
              Large payload — one direction met the 100 KB threshold. Sizes reflect the full body
              even where detail capture degraded.
            </CalloutBanner>
            <CalloutBanner v-if="degraded" tone="degraded">
              Captured content exceeded the retention cap; only sizes and component identities were
              kept. <span class="text-text-muted">Normal under heavy traffic — not an error.</span>
            </CalloutBanner>
            <CalloutBanner v-if="selected.terminal?.type === 'request:error'" tone="error">
              {{ selected.terminal.error }}
            </CalloutBanner>
          </div>
        </div>

        <div
          :ref="(el) => bindDetail(el as Element | null)"
          class="flex min-h-0 flex-1"
          :class="railBeside ? '' : 'flex-col overflow-auto'"
        >
          <!-- Beside: the section is a flex child that scrolls itself.
               Stacked: it must size to its CONTENT, or it stretches and
               reopens the very gap the reflow exists to close. -->
          <section
            class="flex min-w-0 flex-col"
            :class="railBeside ? 'min-h-0 flex-1' : 'shrink-0'"
          >
            <SectionHeader
              title="Components in this request"
              :meta="String(selected.start?.entries.length ?? 0)"
              :masked="masked"
            />
            <div class="px-2.5 py-2" :class="railBeside ? 'min-h-0 flex-1 overflow-auto' : ''">
              <!-- Positional keys: entry lists are immutable snapshots per
                   selected request (componentId can be missing or repeat). -->
              <article
                v-for="(entry, entryIndex) in selected.start?.entries ?? []"
                :key="`${selected.requestId}-${entryIndex}`"
                class="mb-3"
              >
                <p class="flex items-baseline gap-2 font-mono text-small">
                  <span class="font-semibold">{{ entry.name ?? 'component' }}</span>
                  <span class="text-micro text-text-muted">{{
                    entry.componentId ? shortId(entry.componentId) : '—'
                  }}</span>
                  <span class="text-micro tabular-nums text-text-muted">{{ bytes(entry.bytes) }}</span>
                  <span
                    v-for="commitId in commitRefs(selected, entry)"
                    :key="commitId"
                    class="text-micro text-text-link"
                    >commit {{ shortId(commitId, 8) }}</span
                  >
                </p>

                <p
                  class="mt-2 text-micro font-semibold uppercase tracking-[0.08em] text-text-secondary"
                >
                  Sent · client → server
                </p>
                <!-- The BOUNDED blocks share one auto-fit row: 2-up when wide,
                     then 1-up. A ~190px cell can no longer happen, at any pane
                     width. -->
                <div
                  class="mt-1 ml-1 grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-1.5 border-l border-border-subtle pl-2"
                >
                  <div>
                    <p class="text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">
                      Updates
                    </p>
                    <div class="mt-1 rounded-control bg-surface-inset p-1.5 font-mono text-micro">
                      <p v-if="updateLines(entry.updates, masked).length === 0" class="text-text-muted">—</p>
                      <p
                        v-for="(line, i) in updateLines(entry.updates, masked)"
                        :key="i"
                        class="wp-truncate text-text-secondary"
                      >
                        <MaskedText :text="line" :masked="masked" />
                      </p>
                    </div>
                  </div>
                  <div>
                    <p class="text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">
                      Calls · method + params
                    </p>
                    <div class="mt-1 rounded-control bg-surface-inset p-1.5 font-mono text-micro">
                      <p v-if="callLines(entry.calls, masked).length === 0" class="text-text-muted">—</p>
                      <p
                        v-for="(line, i) in callLines(entry.calls, masked)"
                        :key="i"
                        class="wp-truncate text-text-secondary"
                      >
                        <MaskedText :text="line" :masked="masked" />
                      </p>
                    </div>
                  </div>
                </div>

                <p
                  class="mt-2 text-micro font-semibold uppercase tracking-[0.08em] text-text-secondary"
                >
                  Returned · server → client
                </p>
                <div class="mt-1 ml-1 border-l border-border-subtle pl-2">
                  <div>
                    <p class="text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">
                      Dispatched events
                    </p>
                    <div class="mt-1 rounded-control bg-surface-inset p-1.5 font-mono text-micro">
                      <p
                        v-if="dispatchedFor(selected, entry.componentId).length === 0"
                        class="text-text-muted"
                      >
                        —
                      </p>
                      <p
                        v-for="(line, i) in dispatchedFor(selected, entry.componentId)"
                        :key="i"
                        class="wp-truncate text-text-secondary"
                      >
                        <MaskedText :text="line" :masked="masked" />
                      </p>
                    </div>
                  </div>

                  <!-- Effects is the inspector tree and therefore UNBOUNDED: it
                       takes full width and sits last, so growing it on click only
                       ever pushes downward, never sideways into a neighbour. -->
                  <div
                    v-for="(returned, r) in returnedFor(selected, entry.componentId)"
                    :key="`fx-${r}`"
                    class="mt-1.5"
                  >
                    <p class="text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">
                      Effects
                    </p>
                    <div class="mt-1 rounded-control bg-surface-inset py-1 pl-1">
                      <p
                        v-if="effectTreeEntries(returned.effects).length === 0"
                        class="px-1 font-mono text-micro text-text-muted"
                      >
                        —
                      </p>
                      <StateNode
                        v-for="effect in effectTreeEntries(returned.effects)"
                        :key="effect.key"
                        :component-id="`${selected.requestId}:${entryIndex}:${r}`"
                        :name="effect.key"
                        :path="effect.key"
                        :value="effect.value"
                        :badges="{}"
                        :depth="0"
                        :editable="false"
                        :allow-inspect="false"
                        :read-inspection-cache="false"
                      />
                    </div>
                  </div>
                </div>

                <!-- The server's side of this component, as the companion
                     measured it: one timing strip and its effects. -->
                <template v-if="serverComponent(entry.componentId)">
                  <p
                    class="mt-2 text-micro font-semibold uppercase tracking-[0.08em] text-text-muted"
                  >
                    Server timing ·
                    <span class="font-normal normal-case tracking-normal"
                      >as the companion measured it</span
                    >
                  </p>
                  <div
                    class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-micro text-text-muted"
                    data-wp-timing-strip
                  >
                    <span
                      v-if="serverComponent(entry.componentId)!.timings"
                      class="w-[260px] max-w-full"
                      ><PhaseBar
                        :segments="phaseSegments(serverComponent(entry.componentId)!.timings, serverScale)"
                    /></span>
                    <span v-else>timings unavailable — not reported by the companion for this component</span>
                    <span class="wp-truncate">
                      <template
                        v-for="(segment, i) in phaseSegments(serverComponent(entry.componentId)!.timings, serverScale)"
                        :key="segment.phase"
                        ><template v-if="i > 0"> · </template>{{ PHASE_LABEL[segment.phase] }}
                        <b class="font-mono font-normal text-text-secondary">{{ ms2(segment.ms) }}</b
                        ><template
                          v-if="segment.phase === 'render' && serverComponent(entry.componentId)!.timings?.view_ms !== undefined"
                        >
                          (View
                          <b class="font-mono font-normal text-text-secondary">{{
                            ms2(serverComponent(entry.componentId)!.timings!.view_ms!)
                          }}</b>
                          inside)</template
                        ></template
                      >
                    </span>
                    <span
                      v-if="serverComponent(entry.componentId)!.timings?.total_ms !== undefined"
                      class="font-mono text-small text-text-primary"
                      >{{ ms2(serverComponent(entry.componentId)!.timings!.total_ms!) }} ms</span
                    >
                    <span v-if="serverComponent(entry.componentId)!.memory?.net_bytes !== undefined"
                      >net memory change
                      <b class="font-mono font-normal text-text-secondary">{{
                        signedBytes(serverComponent(entry.componentId)!.memory!.net_bytes!)
                      }}</b></span
                    >
                  </div>
                  <p
                    class="mt-2 text-micro font-semibold uppercase tracking-[0.08em] text-text-muted"
                  >
                    Server effects
                  </p>
                  <p
                    v-if="(serverComponent(entry.componentId)!.effects ?? []).length === 0"
                    class="mt-1 text-small text-text-muted"
                  >
                    No jobs, mail or notifications reported.
                  </p>
                  <p
                    v-for="(effect, e) in serverComponent(entry.componentId)!.effects ?? []"
                    :key="`se${e}`"
                    class="mt-1 flex h-5.5 items-center gap-2 text-small whitespace-nowrap"
                  >
                    <span
                      class="inline-flex h-4 w-[82px] shrink-0 items-center justify-center rounded-badge border border-status-neutral-border text-micro text-status-neutral-text"
                      >{{ effect.type }}</span
                    >
                    <span class="wp-truncate font-mono">{{ effect.name }}</span>
                    <template v-if="effect.queue !== undefined">
                      <span class="text-micro text-text-muted">queue</span>
                      <span class="font-mono text-text-secondary">{{ effect.queue }}</span>
                    </template>
                  </p>
                </template>
              </article>

              <!-- Deliberately outside both direction groups: this is the one
                   read that spans the exchange. -->
              <template v-if="diffs.length > 0">
                <p
                  class="text-micro font-semibold uppercase tracking-[0.08em] text-text-secondary"
                  title="What the server returned, compared with the state the client sent up"
                >
                  Diff · sent vs returned
                </p>
                <div v-for="group in diffs" :key="group.componentId" class="mt-1">
                  <p class="font-mono text-micro text-text-muted">{{ shortId(group.componentId) }}</p>
                  <p
                    v-for="change in group.changes"
                    :key="`${change.kind}-${change.path}`"
                    class="flex items-baseline gap-2 font-mono text-micro"
                    :class="DIFF_CLASS[change.kind]"
                  >
                    <span class="w-3 text-center">{{ DIFF_GLYPH[change.kind] }}</span>
                    <span class="w-14">{{ change.kind }}</span>
                    <span class="wp-truncate text-text-secondary">{{ change.path || '(root)' }}</span>
                  </p>
                </div>
              </template>

              <!-- Server data, when the response carried any: after the
                   client exchange, because it describes the server's side. -->
              <div v-if="companionData" class="-mx-2.5 mt-3 border-t border-border-subtle">
                <ServerQueries :data="companionData.data" context="request" />
              </div>
              <!-- A document that has carried companion data, but not on this
                   response: said where the block would be. A document that
                   never carried any shows nothing (M6.1 §1's state rule). -->
              <p
                v-else-if="mirror.companionObserved"
                class="mt-3 text-small text-text-muted"
                data-wp-no-companion-data
              >
                no companion data for this request
              </p>
            </div>
          </section>

          <aside
            class="flex shrink-0 flex-col"
            :class="
              railBeside
                ? 'w-[340px] border-l border-border-subtle'
                : 'w-full border-t border-border-subtle'
            "
          >
            <div :class="railBeside ? 'min-h-0 flex-1 overflow-auto' : ''">
              <SectionHeader
                title="Request headers"
                :meta="String(selected.start?.headers.length ?? 0)"
                :masked="masked"
              />
              <!-- Two-up once there is room; the rail's 340px keeps it 1-up. -->
              <div
                class="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-x-4 px-2.5 py-1.5"
              >
                <p
                  v-if="(selected.start?.headers.length ?? 0) === 0"
                  class="text-micro text-text-muted"
                >
                  No headers retained.
                </p>
                <p
                  v-for="(header, headerIndex) in selected.start?.headers ?? []"
                  :key="`${selected.requestId}-h${headerIndex}`"
                  class="flex gap-1.5 font-mono text-micro"
                >
                  <span class="shrink-0 text-text-secondary">{{ header.name }}:</span>
                  <!-- The capture's own redaction marker is structure, not a
                       value, and stays visible while masked. -->
                  <MaskGlyph v-if="masked && header.value !== REDACTED_HEADER_VALUE" />
                  <span v-else class="wp-truncate text-text-primary">{{ header.value }}</span>
                </p>
              </div>

              <template v-if="redirects.length > 0 || downloads.length > 0">
                <SectionHeader title="Response effects" :masked="masked" />
                <div class="flex flex-col gap-1 px-2.5 py-1.5">
                  <CalloutBanner v-for="(redirect, i) in redirects" :key="`r${i}`" tone="info">
                    A redirect was returned:
                    <MaskGlyph v-if="masked" />
                    <span v-else class="font-mono">{{ redirect.url }}</span>
                    <span v-if="redirect.viaNavigate" class="text-text-muted"> · via navigate</span>
                  </CalloutBanner>
                  <CalloutBanner v-for="(download, i) in downloads" :key="`d${i}`" tone="info">
                    A file download was returned:
                    <MaskGlyph v-if="masked && download.name !== undefined" />
                    <span v-else class="font-mono">{{ download.name ?? '(unnamed)' }}</span>
                    <span v-if="download.contentType" class="text-text-muted">
                      · {{ download.contentType }}</span
                    >
                  </CalloutBanner>
                </div>
              </template>

              <template v-if="htmlExcerptEntry?.htmlExcerpt">
                <!-- The label names the excerpt whenever the capture was
                     bounded: a paste that ends mid-tag should not have been
                     offered as "the response HTML". -->
                <SectionHeader title="Response HTML" :masked="masked">
                  <!-- Masked, the excerpt is not shown, so there is nothing
                       of it to copy (copy copies what is shown). -->
                  <CopyButton
                    v-if="!masked"
                    :value="htmlExcerptText"
                    :label="htmlTruncated ? 'Copy the captured HTML excerpt' : 'Copy the response HTML'"
                    class="ml-auto"
                  />
                </SectionHeader>
                <div class="px-2.5 py-1.5">
                  <p
                    class="rounded-control bg-surface-inset px-1.5 py-1 text-micro text-text-secondary"
                  >
                    <template v-if="htmlTruncated"
                      >showing the first {{ bytes(htmlExcerptBytes) }} of
                      {{ bytes(htmlTotalBytes) }}</template
                    >
                    <template v-else>complete response HTML · {{ bytes(htmlTotalBytes) }}</template>
                  </p>
                  <!-- Markup, so it soft-wraps: a horizontal scrollbar on a
                       fragment you are trying to read is not a reading surface. -->
                  <!-- Masked: replaced WHOLE by a fixed-height block — the
                       markup carries rendered values, and its height would
                       hint at them. The size line above stays. -->
                  <div
                    v-if="masked"
                    class="wp-mask-block mt-1 flex flex-col items-center gap-1 rounded-control border border-border-strong px-2 py-3.5 text-small text-text-muted"
                    data-wp-html-masked
                  >
                    <MaskGlyph />
                    <span v-if="htmlTruncated"
                      >Response HTML masked — {{ bytes(htmlExcerptBytes) }} excerpt of
                      {{ bytes(htmlTotalBytes) }}</span
                    >
                    <span v-else>Response HTML masked — {{ bytes(htmlTotalBytes) }}</span>
                  </div>
                  <pre
                    v-else
                    class="mt-1 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-control bg-surface-inset px-2 py-1.5 font-mono text-micro leading-[1.55] text-text-secondary"
                    :class="railBeside ? 'max-h-64' : ''"
                    >{{ htmlExcerptEntry.htmlExcerpt }}</pre
                  >
                </div>
              </template>
            </div>
          </aside>
        </div>
      </template>
    </template>
  </SplitPane>
</template>
