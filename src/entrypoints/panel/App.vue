<script setup lang="ts">
import { computed } from 'vue';
import { panel } from './port';
import { useConnectionStore } from './stores/connection';
import { useMirrorStore } from './stores/mirror';

const connection = useConnectionStore();
const mirror = useMirrorStore();

const statusLabel = computed(() => {
  switch (connection.status) {
    case 'connecting':
      return 'Connecting…';
    case 'connected':
      return mirror.livewireVersion ? `Livewire v${mirror.livewireVersion} detected` : 'Connected';
    case 'no-livewire':
      return 'No Livewire on this page';
    case 'unsupported':
      return 'Livewire v2 or older — unsupported';
    case 'inaccessible':
      return 'Page inaccessible or not connected — open or reload a supported page';
    case 'disconnected':
      return 'Disconnected — reconnecting…';
  }
  return connection.status;
});

const statusTone = computed(() => {
  switch (connection.status) {
    case 'connected':
      return 'bg-emerald-500';
    case 'inaccessible':
    case 'unsupported':
      return 'bg-amber-500';
    case 'no-livewire':
      return 'bg-zinc-500';
    default:
      return 'bg-sky-500';
  }
});

function formatTs(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, { hour12: false });
}
</script>

<template>
  <div class="min-h-screen bg-zinc-900 font-mono text-sm text-zinc-200">
    <header class="flex items-center gap-3 border-b border-zinc-700 px-4 py-2">
      <span class="inline-block h-2.5 w-2.5 rounded-full" :class="statusTone" />
      <span class="font-semibold">Wireprobe</span>
      <span class="text-zinc-400">{{ statusLabel }}</span>
      <span v-if="mirror.sessionId" class="ml-auto text-xs text-zinc-500">
        session {{ mirror.sessionId.slice(0, 8) }}
      </span>
      <button
        v-if="connection.status === 'inaccessible'"
        class="ml-auto rounded bg-violet-600 px-2 py-0.5 text-xs text-white hover:bg-violet-500"
        @click="panel.retry()"
      >
        Retry
      </button>
    </header>

    <main class="grid gap-4 p-4">
      <section>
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
      </section>

      <section>
        <h2 class="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">
          Event log <span class="text-zinc-600">({{ mirror.events.length }})</span>
        </h2>
        <ul class="space-y-0.5">
          <li v-for="(event, i) in mirror.events" :key="i" class="text-zinc-300">
            <span class="text-zinc-600">{{ formatTs(event.ts) + ' ' }}</span>
            <span class="text-violet-400">{{ event.type }}</span>
            <span v-if="event.type === 'livewire:detected'" class="text-zinc-400">
              v{{ event.version }}
            </span>
          </li>
          <li v-if="mirror.events.length === 0" class="text-zinc-600">no events yet</li>
        </ul>
      </section>
    </main>
  </div>
</template>
