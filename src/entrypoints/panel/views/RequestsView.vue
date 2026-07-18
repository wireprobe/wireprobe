<script setup lang="ts">
import { computed } from 'vue';
import { useMirrorStore } from '../stores/mirror';
import { useUiStore } from '../stores/ui';
import { deriveRequestRows, diffRequestRow } from '../viewmodel/requests';

const mirror = useMirrorStore();
const ui = useUiStore();
const rows = computed(() => deriveRequestRows(mirror.events));
const selected = computed(
  () => rows.value.find((row) => row.requestId === ui.selectedRequestId) ?? rows.value[0] ?? null,
);
const diffs = computed(() => (selected.value ? diffRequestRow(selected.value) : []));

const bytes = (value?: number) => {
  if (value === undefined) return '—';
  if (value < 1024) return `${value} B`;
  return `${(value / 1024).toFixed(value < 10 * 1024 ? 1 : 0)} KB`;
};

const status = (row: (typeof rows.value)[number]) => {
  if (!row.terminal) return 'pending';
  if (row.terminal.type === 'request:error') return row.terminal.status ?? 'error';
  return row.terminal.status;
};
</script>

<template>
  <div class="grid min-h-0 flex-1 grid-cols-[minmax(19rem,1fr)_2fr] gap-px bg-zinc-800">
    <section class="overflow-auto bg-zinc-900 p-2">
      <p v-if="rows.length === 0" class="p-2 text-zinc-600">no Livewire requests captured yet</p>
      <button
        v-for="row in rows"
        :key="row.requestId"
        class="mb-1 grid w-full grid-cols-[1fr_auto] gap-x-2 rounded px-2 py-1.5 text-left hover:bg-zinc-800"
        :class="selected?.requestId === row.requestId ? 'bg-zinc-800' : ''"
        @click="ui.selectRequest(row.requestId)"
      >
        <span class="truncate text-zinc-300">{{ row.start?.method ?? '?' }} {{ row.start?.uri ?? '(start evicted)' }}</span>
        <span class="text-xs" :class="row.terminal?.type === 'request:error' ? 'text-rose-400' : 'text-zinc-400'">{{ status(row) }}</span>
        <span class="text-xs text-zinc-600">↑ {{ bytes(row.start?.payloadBytes) }} · ↓ {{ bytes(row.terminal?.responseBytes) }}</span>
        <span class="text-right text-xs text-zinc-600">{{ row.terminal ? `${row.terminal.durationMs.toFixed(1)} ms` : '' }}</span>
        <span v-if="row.warned" class="col-span-2 mt-1 text-[10px] uppercase text-amber-400">large payload</span>
      </button>
    </section>

    <section class="overflow-auto bg-zinc-900 p-3">
      <p v-if="!selected" class="text-zinc-600">select a request</p>
      <template v-else>
        <h2 class="text-sm text-zinc-200">{{ selected.start?.method ?? '?' }} {{ selected.start?.uri ?? '(request start unavailable)' }}</h2>
        <p class="mt-1 text-xs text-zinc-500">status {{ status(selected) }} · ↑ {{ bytes(selected.start?.payloadBytes) }} · ↓ {{ bytes(selected.terminal?.responseBytes) }}</p>
        <p v-if="selected.warned" class="mt-2 rounded border border-amber-800 bg-amber-950/40 p-2 text-xs text-amber-300">One direction meets the 100 KB warning threshold. Sizes reflect the full body even if detail capture was degraded.</p>
        <p v-if="selected.start?.degraded || (selected.terminal?.type === 'request:success' && selected.terminal.degraded)" class="mt-2 rounded bg-zinc-800 p-2 text-xs text-zinc-400">Captured content exceeded the retention cap; only sizes and component identities were kept.</p>
        <p v-if="selected.terminal?.type === 'request:error'" class="mt-2 text-rose-400">{{ selected.terminal.error }}</p>

        <h3 class="mt-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">Components</h3>
        <div v-for="entry in selected.start?.entries ?? []" :key="`${entry.componentId}-${entry.bytes}`" class="mt-2 rounded border border-zinc-800 p-2">
          <p class="text-xs text-violet-300">{{ entry.name ?? 'component' }} #{{ entry.componentId ?? '?' }} · {{ bytes(entry.bytes) }}</p>
          <pre v-if="entry.updates !== undefined" class="mt-2 overflow-auto text-xs text-zinc-400">updates {{ JSON.stringify(entry.updates, null, 2) }}</pre>
          <pre v-if="entry.calls !== undefined" class="mt-2 overflow-auto text-xs text-zinc-400">calls {{ JSON.stringify(entry.calls, null, 2) }}</pre>
          <pre v-if="entry.data !== undefined" class="mt-2 max-h-48 overflow-auto text-xs text-zinc-500">sent {{ JSON.stringify(entry.data, null, 2) }}</pre>
          <template v-for="returned in selected.terminal?.type === 'request:success' ? selected.terminal.entries.filter((item) => item.componentId === entry.componentId) : []" :key="`response-${returned.componentId}`">
            <pre v-if="returned.effects !== undefined" class="mt-2 overflow-auto text-xs text-zinc-400">effects {{ JSON.stringify(returned.effects, null, 2) }}</pre>
            <pre v-if="returned.data !== undefined" class="mt-2 max-h-48 overflow-auto text-xs text-zinc-500">returned {{ JSON.stringify(returned.data, null, 2) }}</pre>
          </template>
        </div>

        <h3 class="mt-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">Diff</h3>
        <p v-if="diffs.length === 0" class="mt-1 text-xs text-zinc-600">no retained state changes to compare</p>
        <div v-for="group in diffs" :key="group.componentId" class="mt-2">
          <p class="text-xs text-violet-300">#{{ group.componentId }}</p>
          <p v-for="change in group.changes" :key="`${change.kind}-${change.path}`" class="text-xs text-zinc-400">
            <span :class="change.kind === 'changed' ? 'text-amber-400' : change.kind === 'added' ? 'text-emerald-400' : 'text-rose-400'">{{ change.kind }}</span>
            {{ change.path || '(root)' }}
          </p>
        </div>

        <h3 class="mt-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">Request headers</h3>
        <p v-for="header in selected.start?.headers ?? []" :key="header.name" class="text-xs text-zinc-400">{{ header.name }}: {{ header.value }}</p>
      </template>
    </section>
  </div>
</template>
