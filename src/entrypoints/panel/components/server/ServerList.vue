<script setup lang="ts">
/**
 * The Server tab's master list (M6.3 decision A): every payload this
 * document produced, newest first, the page load and each `wire:navigate`
 * visit labelled as such. The list
 * follows the newest until a row is picked, then stays (ADR-0008's rule).
 * Columns (M6.6 outcome FB): the payload — kind icon and word, then what it
 * carried — its queries, the server time; one treatment for every kind, no
 * pills. A component name is mono; the count a page load carries is UI text.
 */
import type { ServerListRow } from '../../viewmodel/server';
import { ms2 } from '../../viewmodel/server';
import WpIcon from '../ui/WpIcon.vue';
import { PAYLOAD_KIND_ICON as KIND_ICON } from './payload-kind';

defineProps<{
  rows: ServerListRow[];
  selectedKey: string | null;
  /** Nothing picked: the detail tracks the newest payload. */
  following: boolean;
  /** Keyboard handler from the owning view's list navigation. */
  onKeydown?: (event: KeyboardEvent) => void;
  tabIndexOf?: (key: string) => number;
  /** An update's request: in the Requests list (`open`), gone from it, or none. */
  requestLink?: (row: ServerListRow) => 'open' | 'gone' | null;
}>();

const emit = defineEmits<{ select: [string]; follow: []; 'open-request': [ServerListRow] }>();

/** Icon · kind · what it carried · queries · server time. */
const COLUMNS = 'grid-cols-[14px_58px_minmax(0,1fr)_48px_62px]';
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col" data-wp-server-list>
    <div
      class="flex h-6.5 shrink-0 items-center gap-2 border-b border-border-subtle px-2.5 text-small text-text-muted whitespace-nowrap"
    >
      <span class="wp-truncate"
        >{{ rows.length }} {{ rows.length === 1 ? 'payload' : 'payloads' }} · this page</span
      >
      <span class="ml-auto flex shrink-0 items-center gap-1.5">
        <span v-if="following" class="inline-flex items-center gap-1.5 text-micro text-text-secondary" data-wp-following
          ><span class="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />following newest</span
        >
        <template v-else>
          <WpIcon name="pin" :size="12" class="text-text-muted" />
          <span class="text-text-secondary">Pinned</span>
          <button
            type="button"
            class="wp-focus cursor-default text-small text-text-link hover:underline"
            data-wp-jump-newest
            @click="emit('follow')"
          >
            Jump to newest
          </button>
        </template>
      </span>
    </div>
    <div
      class="grid h-5.5 shrink-0 items-center gap-x-1.5 border-b border-border-subtle pr-7 pl-2 text-micro font-semibold tracking-[0.06em] whitespace-nowrap text-text-muted uppercase"
      :class="COLUMNS"
    >
      <span /><span>Payload</span><span /><span class="text-right">Queries</span><span class="text-right">Server</span>
    </div>
    <div class="min-h-0 flex-1 overflow-auto" @keydown="onKeydown?.($event)">
      <div
        v-for="row in rows"
        :key="row.key"
        class="wp-transition flex h-6 items-center pr-1"
        :class="
          selectedKey === row.key
            ? 'bg-surface-selected shadow-[inset_2px_0_0_var(--color-accent)] hover:bg-surface-selected-hover'
            : 'hover:bg-surface-hover'
        "
      >
      <button
        type="button"
        data-wp-row
        :tabindex="tabIndexOf ? tabIndexOf(row.key) : 0"
        class="wp-focus grid h-6 min-w-0 flex-1 cursor-default items-center gap-x-1.5 pl-2 text-left text-small"
        :class="COLUMNS"
        @click="emit('select', row.key)"
      >
        <WpIcon :name="KIND_ICON[row.kind]" :size="12" class="text-text-muted" />
        <span class="whitespace-nowrap text-text-secondary" data-wp-payload-kind>{{ row.kind }}</span>
        <span
          class="wp-truncate"
          :class="row.kind === 'update' ? 'font-mono' : 'text-text-secondary'"
          :title="row.title"
          data-wp-payload-title
          >{{ row.title }}</span
        >
        <span class="flex items-center justify-end gap-1 font-mono">
          <WpIcon
            v-if="row.warn"
            name="warn"
            :size="10"
            class="text-status-warning-text"
            aria-label="N+1 suspected in this payload"
          /><span class="text-kind-server">{{ row.queryCount ?? '—' }}</span></span
        >
        <span class="text-right whitespace-nowrap font-mono text-text-muted">{{
          row.durationMs === null ? '—' : `${ms2(row.durationMs)} ms`
        }}</span>
      </button>
      <button
        v-if="requestLink?.(row) === 'open'"
        type="button"
        class="wp-focus flex h-5 w-5 shrink-0 cursor-default items-center justify-center rounded-control text-text-link hover:bg-surface-hover"
        aria-label="Open request in the Requests tab"
        title="Open request"
        data-wp-open-request
        @click="emit('open-request', row)"
      >
        <WpIcon name="arrow" :size="11" />
      </button>
      <span v-else class="w-5 shrink-0" />
      </div>
      <p v-if="rows.length === 1" class="p-2.5 text-small leading-4 text-text-muted">
        Each Livewire request or <code class="font-mono">wire:navigate</code> visit adds a row here. A
        full page reload clears the list.
      </p>
    </div>
  </div>
</template>
