<script setup lang="ts">
/**
 * Diagnostics (M2 §5; design pass in M5 §1).
 *
 * Deliberately plain — session facts and the connection lifecycle log, with
 * no new ideas. Raw protocol objects are intentionally NOT rendered: this is
 * a health view, not an inspector.
 *
 * It is also the one place the panel admits a degradation about itself: when
 * web storage is unavailable, UI preferences live in memory only and will not
 * survive a panel reopen. Saying so beats silently forgetting settings.
 */
import { computed } from 'vue';
import CalloutBanner from '../components/ui/CalloutBanner.vue';
import CopyButton from '../components/ui/CopyButton.vue';
import PulseDot from '../components/ui/PulseDot.vue';
import SectionHeader from '../components/ui/SectionHeader.vue';
import { useConnectionStore } from '../stores/connection';
import { useMirrorStore } from '../stores/mirror';
import { useUiStore } from '../stores/ui';
import { absoluteTime, bytes } from '../viewmodel/format';

const connection = useConnectionStore();
const mirror = useMirrorStore();
const ui = useUiStore();

const rows = computed(() => [
  { label: 'session id', value: mirror.sessionId ?? '—', copy: mirror.sessionId },
  {
    label: 'Livewire version',
    value: mirror.livewireVersion === null ? 'not detected' : `v${mirror.livewireVersion}`,
    copy: null,
  },
  { label: 'components', value: String(mirror.components.length), copy: null },
  { label: 'buffered events', value: String(mirror.events.length), copy: null },
  { label: 'buffered size', value: bytes(mirror.eventBytes), copy: null },
  {
    label: 'panel preferences',
    value: ui.prefsPersistent ? 'saved in this browser' : 'in memory only',
    copy: null,
  },
]);
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col overflow-auto bg-surface-panel">
    <SectionHeader title="Session" :meta="`${rows.length} entries`" />
    <div class="px-2.5 py-1">
      <div v-for="row in rows" :key="row.label" class="flex h-5.5 items-center gap-2">
        <span class="w-[130px] shrink-0 text-small text-text-secondary">{{ row.label }}</span>
        <span class="wp-truncate font-mono text-small tabular-nums">{{ row.value }}</span>
        <CopyButton
          v-if="row.copy"
          :value="row.copy"
          :label="`Copy ${row.label}`"
          class="ml-auto"
        />
      </div>
    </div>

    <CalloutBanner v-if="!ui.prefsPersistent" tone="degraded" class="mx-2.5 mb-2">
      Web storage is unavailable in this window, so panel preferences (split positions, filters,
      timestamp format) apply for this session only.
    </CalloutBanner>

    <SectionHeader title="Connection log" :meta="String(connection.lifecycle.length)" />
    <div class="px-2.5 py-1">
      <p v-if="connection.lifecycle.length === 0" class="py-2 text-body text-text-secondary">
        Nothing logged yet — the connection has been quiet.
      </p>
      <div
        v-for="(entry, index) in connection.lifecycle"
        :key="index"
        class="flex h-5.5 items-center gap-2"
      >
        <span class="w-[82px] shrink-0 font-mono text-micro tabular-nums text-text-muted">{{
          absoluteTime(entry.ts)
        }}</span>
        <PulseDot tone="bg-status-neutral-text" :size="6" />
        <span class="wp-truncate text-small text-text-secondary">{{ entry.text }}</span>
      </div>
    </div>
  </div>
</template>
