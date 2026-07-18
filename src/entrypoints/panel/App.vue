<script setup lang="ts">
/**
 * Panel shell (M3): connection status header + Components / Timeline / Requests
 * primary views with a compact Diagnostics view. Version-agnostic — it
 * renders whatever normalized data is available and never branches on the
 * Livewire version for behavior (the header label is display only).
 */
import { computed } from 'vue';
import { panel } from './port';
import { useConnectionStore } from './stores/connection';
import { useMirrorStore } from './stores/mirror';
import { useUiStore, type PanelTab } from './stores/ui';
import ComponentsView from './views/ComponentsView.vue';
import DiagnosticsView from './views/DiagnosticsView.vue';
import RequestsView from './views/RequestsView.vue';
import TimelineView from './views/TimelineView.vue';

const connection = useConnectionStore();
const mirror = useMirrorStore();
const ui = useUiStore();

const statusLabel = computed(() => {
  switch (connection.status) {
    case 'connecting':
      return 'Connecting…';
    case 'connected':
      return mirror.livewireVersion ? `Livewire v${mirror.livewireVersion}` : 'Connected';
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

const tabs: { id: PanelTab; label: string }[] = [
  { id: 'components', label: 'Components' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'requests', label: 'Requests' },
  { id: 'diagnostics', label: 'Diagnostics' },
];
</script>

<template>
  <div class="flex min-h-screen flex-col bg-zinc-900 font-mono text-sm text-zinc-200">
    <header class="flex items-center gap-3 border-b border-zinc-700 px-4 py-2">
      <span class="inline-block h-2.5 w-2.5 rounded-full" :class="statusTone" />
      <span class="font-semibold">Wireprobe</span>
      <nav class="flex gap-1">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          class="rounded px-2 py-0.5 hover:bg-zinc-800"
          :class="ui.activeTab === tab.id ? 'bg-zinc-800 text-violet-300' : 'text-zinc-400'"
          @click="ui.setTab(tab.id)"
        >
          {{ tab.label }}
        </button>
      </nav>
      <span class="ml-auto text-xs text-zinc-500">{{ statusLabel }}</span>
      <button
        v-if="connection.status === 'inaccessible'"
        class="rounded bg-violet-600 px-2 py-0.5 text-xs text-white hover:bg-violet-500"
        @click="panel.retry()"
      >
        Retry
      </button>
    </header>

    <ComponentsView v-if="ui.activeTab === 'components'" />
    <TimelineView v-else-if="ui.activeTab === 'timeline'" />
    <RequestsView v-else-if="ui.activeTab === 'requests'" />
    <DiagnosticsView v-else />
  </div>
</template>
