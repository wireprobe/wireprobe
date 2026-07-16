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
};
</script>

<template>
  <div class="min-h-0 flex-1 overflow-auto bg-zinc-900 p-3">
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
