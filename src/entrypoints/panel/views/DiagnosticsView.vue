<script setup lang="ts">
/**
 * Compact diagnostics (M2 §5): the connection lifecycle log and mirror
 * counters. Raw protocol objects are intentionally NOT rendered — this is
 * a health view, not an inspector.
 */
import { useConnectionStore } from '../stores/connection';
import { useMirrorStore } from '../stores/mirror';

const connection = useConnectionStore();
const mirror = useMirrorStore();

function formatTs(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, { hour12: false });
}
</script>

<template>
  <div class="min-h-0 flex-1 overflow-auto bg-zinc-900 p-3">
    <section class="mb-4 flex gap-6 text-zinc-400">
      <span>session <span class="text-zinc-200">{{ mirror.sessionId?.slice(0, 8) ?? '—' }}</span></span>
      <span>components <span class="text-zinc-200">{{ mirror.components.length }}</span></span>
      <span>buffered events <span class="text-zinc-200">{{ mirror.events.length }}</span></span>
    </section>
    <h2 class="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">
      Connection log
    </h2>
    <ul class="space-y-0.5">
      <li v-for="(entry, i) in connection.lifecycle" :key="i" class="text-zinc-400">
        <span class="text-zinc-600">{{ formatTs(entry.ts) }}</span>
        {{ entry.text }}
      </li>
      <li v-if="connection.lifecycle.length === 0" class="text-zinc-600">—</li>
    </ul>
  </div>
</template>
