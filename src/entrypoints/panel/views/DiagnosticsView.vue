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

/**
 * Newest first, like every other list in the panel — the entry you are
 * waiting for is the one that just arrived, and on a long-lived panel it
 * would otherwise be off the bottom of a scrolled log.
 *
 * The store stays append-only; the reversal is presentation. Each row keeps
 * its INSERTION index as its key: the log is only ever appended to, so that
 * index never changes for an entry, while a position key in a reversed list
 * would shift under every row on each new line.
 */
const logEntries = computed(() =>
  connection.lifecycle.map((entry, index) => ({ ...entry, index })).reverse(),
);

/**
 * The exact Livewire version is NOT obtainable here, and the row says so
 * rather than implying `v4` is all there is to know.
 *
 * Verified against both pinned runtimes (3.8.2 and 4.3.3): `window.Livewire`
 * exposes no version property, `window.livewireScriptConfig` carries none,
 * and the asset URL's `?id=` is a build hash, not a release. Reading that
 * hash would mean parsing Livewire's own script tag — an undocumented
 * internal that changes between minor releases (hard constraint #3) — and
 * fetching the asset to read a banner would be a network request the
 * extension is not allowed to make (constraint #5).
 *
 * The exact version is a server-side fact. It reaches the panel when the
 * companion package publishes it, and this row renders it the moment it does.
 */
const livewireVersion = computed(() => {
  switch (mirror.livewireVersion) {
    case null:
      return { value: 'not detected', note: null };
    case 'legacy':
      return { value: 'v2 or older', note: 'unsupported — detection only' };
    default:
      return {
        value: `v${mirror.livewireVersion}`,
        note: 'major only — Livewire publishes no version to the browser',
      };
  }
});

const rows = computed(() => [
  { label: 'session id', value: mirror.sessionId ?? '—', note: null, copy: mirror.sessionId },
  {
    label: 'Livewire version',
    value: livewireVersion.value.value,
    note: livewireVersion.value.note,
    copy: null,
  },
  {
    // Alpine, unlike Livewire, does publish its exact version — so this row
    // needs no apology beside it.
    label: 'Alpine version',
    value: mirror.alpineVersion ?? 'not detected',
    note: null,
    copy: null,
  },
  { label: 'components', value: String(mirror.components.length), note: null, copy: null },
  {
    // The page-side census, so a bug report can state what the DOM held
    // rather than only what the panel drew.
    label: 'page scan',
    value:
      mirror.scan === null ? '—' : `${mirror.scan.domRoots} / ${mirror.scan.registered}`,
    note: mirror.scan === null ? null : 'wire:id roots / registered',
    copy: null,
  },
  { label: 'buffered events', value: String(mirror.events.length), note: null, copy: null },
  { label: 'buffered size', value: bytes(mirror.eventBytes), note: null, copy: null },
  {
    label: 'panel preferences',
    value: ui.prefsPersistent ? 'saved in this browser' : 'in memory only',
    note: null,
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
        <span class="shrink-0 font-mono text-small tabular-nums">{{ row.value }}</span>
        <span v-if="row.note" class="wp-truncate text-small text-text-muted">{{ row.note }}</span>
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
      <div v-for="entry in logEntries" :key="entry.index" class="flex h-5.5 items-center gap-2">
        <span class="w-[82px] shrink-0 font-mono text-micro tabular-nums text-text-muted">{{
          absoluteTime(entry.ts)
        }}</span>
        <PulseDot tone="bg-status-neutral-text" :size="6" />
        <span
          class="wp-truncate text-small text-text-secondary"
          :class="entry.hint ? 'cursor-help' : ''"
          :title="entry.hint"
          >{{ entry.text }}</span
        >
      </div>
    </div>
  </div>
</template>
