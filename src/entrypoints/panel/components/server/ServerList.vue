<script setup lang="ts">
/**
 * The Server tab's master list (M6.3 decision A): every payload this
 * document produced, newest first, the page load and each `wire:navigate`
 * visit labelled as such. The list
 * follows the newest until a row is picked, then stays (ADR-0008's rule).
 * Two-line rows (fresh look, Studio): what the payload carried and its server
 * time, then its kind (icon and word) and its queries; one treatment for
 * every kind, no pills. A component name is mono; the count a page load
 * carries is UI text.
 */
import { computed } from 'vue';
import { useUiStore } from '../../stores/ui';
import { navigationPathText } from '../../viewmodel/mask';
import type { ServerListRow } from '../../viewmodel/server';
import { ms2 } from '../../viewmodel/server';
import ComponentName from '../ui/ComponentName.vue';
import { panelFrame } from '../ui/panel-frame';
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

const ui = useUiStore();
const masked = computed(() => ui.prefs.maskValues);

const emit = defineEmits<{ select: [string]; follow: []; 'open-request': [ServerListRow] }>();
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col" data-wp-server-list>
    <div class="flex shrink-0 items-center gap-2 px-4 pt-3 pb-1.5 text-micro text-text-muted whitespace-nowrap">
      <span class="wp-truncate uppercase tracking-[0.06em]"
        >{{ rows.length }} {{ rows.length === 1 ? 'payload' : 'payloads' }} · this page</span
      >
      <span class="ml-auto flex shrink-0 items-center gap-1.5">
        <span v-if="following" class="inline-flex items-center gap-1.5 text-text-secondary" data-wp-following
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
    <div class="min-h-0 flex-1 overflow-auto pb-2" @keydown="onKeydown?.($event)">
      <div
        v-for="row in rows"
        :key="row.key"
        class="wp-transition mx-2 my-0.5 flex items-stretch rounded-card border"
        :class="
          selectedKey === row.key
            ? 'border-border-subtle bg-surface-panel shadow-[inset_3px_0_0_var(--color-accent)]'
            : 'border-transparent hover:bg-surface-panel'
        "
      >
        <button
          type="button"
          data-wp-row
          :tabindex="tabIndexOf ? tabIndexOf(row.key) : 0"
          class="wp-focus grid min-w-0 flex-1 cursor-default grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 rounded-card pl-2.5 text-left"
          :class="panelFrame.short ? 'py-1' : 'py-2'"
          :aria-current="selectedKey === row.key ? 'true' : undefined"
          @click="emit('select', row.key)"
        >
          <!-- An update is named by a component: the name gives way, the count of the others does not. -->
          <span
            v-if="row.component"
            class="flex min-w-0 items-center font-mono text-body font-semibold"
            :title="row.title"
            data-wp-payload-title
            ><ComponentName :name="row.component.name" /><span v-if="row.component.more" class="shrink-0 whitespace-pre"> +{{ row.component.more }}</span></span
          >
          <span
            v-else
            class="wp-truncate text-body font-semibold"
            :class="row.kind === 'update' ? 'font-mono' : ''"
            :title="row.title"
            data-wp-payload-title
            >{{ row.title }}</span
          >
          <span class="text-right font-mono text-small whitespace-nowrap text-text-secondary">{{
            row.durationMs === null ? '—' : `${ms2(row.durationMs)} ms`
          }}</span>
          <span class="flex min-w-0 items-center gap-1.5 text-small text-text-muted">
            <WpIcon :name="KIND_ICON[row.kind]" :size="11" />
            <span class="whitespace-nowrap" data-wp-payload-kind>{{ row.kind }}</span>
            <!-- A navigation: where the visit landed, giving way before the kind does. -->
            <span
              v-if="row.path !== undefined"
              class="wp-truncate font-mono text-micro"
              :title="navigationPathText(row.path, masked)"
              data-wp-payload-path
              >{{ navigationPathText(row.path, masked) }}</span
            >
          </span>
          <span class="flex items-center justify-end gap-1 font-mono text-micro text-text-muted">
            <WpIcon
              v-if="row.warn"
              name="warn"
              :size="10"
              class="text-status-warning-text"
              aria-label="N+1 suspected in this payload"
            />{{ row.queryCount ?? '—' }} q</span
          >
        </button>
        <button
          v-if="requestLink?.(row) === 'open'"
          type="button"
          class="wp-focus my-1 mr-1 flex w-6 shrink-0 cursor-default items-center justify-center rounded-control text-text-link hover:bg-surface-raised"
          aria-label="Open request in the Requests tab"
          title="Open request"
          data-wp-open-request
          @click="emit('open-request', row)"
        >
          <WpIcon name="arrow" :size="12" />
        </button>
        <span v-else class="w-2.5 shrink-0" />
      </div>
      <p v-if="rows.length === 1" class="px-4 py-2.5 text-small leading-4 text-text-muted">
        Each Livewire request or <code class="font-mono">wire:navigate</code> visit adds a row here. A
        full page reload clears the list.
      </p>
    </div>
  </div>
</template>
