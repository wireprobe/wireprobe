<script setup lang="ts">
/**
 * Timeline view (M2 §5): commit rows grouped by explicit correlation ID —
 * status, duration when terminal, dispatched events per commit, morph
 * spans by component, navigation markers. Newest first. Incomplete spans
 * render as they are; nothing is synthesized. History is bounded by the
 * mirrored buffer.
 */
import { computed } from 'vue';
import { useMirrorStore } from '../stores/mirror';
import { buildTimeline } from '../viewmodel/timeline';

const mirror = useMirrorStore();

const rows = computed(() =>
  buildTimeline(mirror.events, (id) => mirror.componentName(id)).reverse(),
);

function formatTs(ts: number | null): string {
  if (ts === null) return '—';
  return new Date(ts).toLocaleTimeString(undefined, { hour12: false });
}

function formatDuration(ms: number | null): string {
  return ms === null ? '' : `${ms.toFixed(1)} ms`;
}

const statusClass: Record<string, string> = {
  pending: 'bg-sky-950 text-sky-400',
  success: 'bg-emerald-950 text-emerald-400',
  error: 'bg-red-950 text-red-400',
  skipped: 'bg-amber-950 text-amber-400',
  cancelled: 'bg-orange-950 text-orange-400',
};
</script>

<template>
  <div class="min-h-0 flex-1 overflow-auto bg-zinc-900 p-3">
    <p class="mb-3 max-w-3xl text-[11px] leading-4 text-zinc-500">
      DOM rows are CustomEvents observed inside Livewire component subtrees; native events are omitted.
      Only names declared by x-on/@/wire attributes are observable. Rows are interleaved by time and do not assert causality.
    </p>
    <p v-if="rows.length === 0" class="text-zinc-600">no activity yet</p>
    <ul class="space-y-1">
      <li v-for="(row, i) in rows" :key="i">
        <div v-if="row.kind === 'navigated'" class="flex items-center gap-2 py-1 text-zinc-500">
          <span class="h-px flex-1 bg-zinc-800" />
          <span class="text-xs">page navigated · {{ formatTs(row.ts) }}</span>
          <span class="h-px flex-1 bg-zinc-800" />
        </div>

        <div
          v-else-if="row.kind === 'morph'"
          class="flex items-baseline gap-2 rounded px-2 py-1 hover:bg-zinc-800/50"
        >
          <span class="text-zinc-600">{{ formatTs(row.ts) }}</span>
          <span class="rounded bg-violet-950 px-1.5 text-xs text-violet-400">morph</span>
          <span class="text-zinc-300">{{ row.componentName }}</span>
          <span class="ml-auto text-zinc-500">{{ formatDuration(row.durationMs) }}</span>
        </div>

        <div
          v-else-if="row.kind === 'dom-event'"
          class="rounded px-2 py-1 hover:bg-zinc-800/50"
        >
          <div class="flex items-baseline gap-2">
            <span class="text-zinc-600">{{ formatTs(row.ts) }}</span>
            <span class="rounded bg-fuchsia-950 px-1.5 text-xs text-fuchsia-400">DOM CustomEvent</span>
            <span class="text-amber-300">{{ row.name }}</span>
            <span class="text-zinc-500">{{ row.target }} · {{ row.componentName }}</span>
          </div>
          <p class="pl-16 text-xs text-zinc-500">{{ JSON.stringify(row.detail) }}</p>
          <p v-if="row.dropped > 0" class="pl-16 text-xs text-amber-400">
            {{ row.dropped }} excess CustomEvents dropped before this row
          </p>
        </div>

        <div
          v-else-if="row.kind === 'action'"
          class="rounded border-l-2 border-orange-900 px-2 py-1 hover:bg-zinc-800/50"
        >
          <div class="flex items-baseline gap-2">
            <span class="text-zinc-600">{{ formatTs(row.startTs ?? row.terminalTs) }}</span>
            <span class="rounded px-1.5 text-xs" :class="statusClass[row.status]">{{ row.status }}</span>
            <span class="text-orange-300">action {{ row.method || '(unknown)' }}</span>
            <span class="text-zinc-500">{{ row.componentName }}</span>
            <span class="text-xs text-zinc-600">#{{ row.actionId.slice(0, 6) }} · unlinked</span>
            <span class="ml-auto text-zinc-500">{{ formatDuration(row.durationMs) }}</span>
          </div>
          <p v-if="row.params !== undefined" class="pl-16 text-xs text-zinc-500">params {{ JSON.stringify(row.params) }}</p>
          <p v-if="row.error" class="pl-16 text-xs" :class="row.status === 'cancelled' ? 'text-orange-400' : 'text-red-400'">{{ row.error }}</p>
        </div>

        <div v-else class="rounded px-2 py-1 hover:bg-zinc-800/50">
          <div class="flex items-baseline gap-2">
            <span class="text-zinc-600">{{ formatTs(row.startTs) }}</span>
            <span class="rounded px-1.5 text-xs" :class="statusClass[row.status]">
              {{ row.status }}
            </span>
            <span class="text-zinc-300">{{ row.componentName }}</span>
            <span class="text-xs text-zinc-600">commit {{ row.commitId.slice(0, 6) }}</span>
            <span class="ml-auto text-zinc-500">{{ formatDuration(row.durationMs) }}</span>
          </div>
          <p v-if="row.error" class="pl-16 text-xs text-red-400">{{ row.error }}</p>
          <div
            v-for="action in row.actions"
            :key="action.actionId"
            class="ml-8 mt-1 border-l border-zinc-700 pl-2 text-xs"
          >
            <div class="flex items-baseline gap-2">
              <span class="rounded px-1.5 text-[10px]" :class="statusClass[action.status]">{{ action.status }}</span>
              <span class="text-orange-300">action {{ action.method || '(unknown)' }}</span>
              <span class="text-zinc-600">#{{ action.actionId.slice(0, 6) }}</span>
              <span class="ml-auto text-zinc-500">{{ formatDuration(action.durationMs) }}</span>
            </div>
            <p v-if="action.params !== undefined" class="text-zinc-500">params {{ JSON.stringify(action.params) }}</p>
            <p v-if="action.error" :class="action.status === 'cancelled' ? 'text-orange-400' : 'text-red-400'">{{ action.error }}</p>
          </div>
          <p
            v-for="(dispatch, d) in row.dispatches"
            :key="d"
            class="pl-16 text-xs text-zinc-400"
          >
            ↳ dispatched <span class="text-amber-300">{{ dispatch.name }}</span>
            <span class="text-zinc-500"> {{ JSON.stringify(dispatch.params) }}</span>
          </p>
        </div>
      </li>
    </ul>
  </div>
</template>
