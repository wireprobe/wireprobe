<script setup lang="ts">
/**
 * The Server tab's master list (M6.3 decision A): every payload this
 * document produced, newest first, the page load and each `wire:navigate`
 * visit labelled as such. The list
 * follows the newest until a row is picked, then stays (ADR-0008's rule).
 */
import type { ServerListRow } from '../../viewmodel/server';
import type { IconName } from '../ui/icons';
import { ms2 } from '../../viewmodel/server';
import WpIcon from '../ui/WpIcon.vue';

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

/** What a payload's row was, by shape (M6.5). */
const KIND_ICON: Record<ServerListRow['kind'], IconName> = { 'page load': 'pageload', navigation: 'navigation', update: 'exchange' };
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
        <span
          v-if="following"
          class="inline-flex h-4 items-center rounded-badge border border-accent px-[5px] text-micro text-accent-text"
          data-wp-following
          >following newest</span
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
      class="flex h-5.5 shrink-0 items-center gap-2.5 border-b border-border-subtle px-2.5 text-micro font-semibold tracking-[0.06em] text-text-muted uppercase"
    >
      <span class="w-[68px]">Payload</span><span class="flex-1" />
      <span class="w-[46px] text-right">Queries</span><span class="w-[72px] text-right">Server</span>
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
        class="wp-focus flex h-6 min-w-0 flex-1 cursor-default items-center gap-2 pl-2.5 text-left text-small"
        @click="emit('select', row.key)"
      >
        <WpIcon :name="KIND_ICON[row.kind]" :size="12" class="shrink-0 text-text-muted" />
        <span class="w-[68px] shrink-0">
          <span
            v-if="row.kind !== 'update'"
            class="inline-flex h-4 items-center rounded-badge border border-status-neutral-border px-[5px] text-micro whitespace-nowrap text-status-neutral-text"
            data-wp-payload-kind
            >{{ row.kind }}</span
          >
          <span v-else class="font-mono text-text-secondary" data-wp-payload-kind>update</span>
        </span>
        <span class="wp-truncate flex-1 font-mono" :title="row.title">{{ row.title }}</span>
        <span class="flex w-[46px] shrink-0 items-center justify-end gap-1 font-mono">
          <WpIcon
            v-if="row.warn"
            name="warn"
            :size="10"
            class="text-status-warning-text"
            aria-label="N+1 suspected in this payload"
          /><span class="text-kind-server">{{ row.queryCount ?? '—' }}</span></span
        >
        <span class="w-[72px] shrink-0 text-right whitespace-nowrap font-mono text-text-muted">{{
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
