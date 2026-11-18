<script setup lang="ts">
/**
 * The Server tab (M6.3 §1, outcome A — "Columns"; M6.6 outcome FB inside that frame).
 *
 * Waiting until this document carries a companion payload — a store getter
 * on data presence decides, and nothing is withheld. With data it is a
 * master-detail over the document's payloads: newest first, following the
 * newest until one is picked, then staying (ADR-0008). A full page load
 * clears the list with the observed state; a `wire:navigate` swap does not.
 */
import { computed, ref, watch } from 'vue';
import EmptyState from '../components/ui/EmptyState.vue';
import SplitPane from '../components/ui/SplitPane.vue';
import ServerDetail from '../components/server/ServerDetail.vue';
import ServerList from '../components/server/ServerList.vue';
import ServerWaiting from '../components/server/ServerWaiting.vue';
import { useListNav } from '../components/ui/use-list-nav';
import { useMirrorStore } from '../stores/mirror';
import { useUiStore } from '../stores/ui';
import { navigationPathText } from '../viewmodel/mask';
import { selectedServerRow, serverListRows, type ServerListRow } from '../viewmodel/server';
import { deriveRequestRows } from '../viewmodel/requests';
import WpIcon from '../components/ui/WpIcon.vue';
import { PAYLOAD_KIND_ICON as KIND_ICON } from '../components/server/payload-kind';

const mirror = useMirrorStore();
const ui = useUiStore();

/** The list column's width — fixed: the tab adds no pref beyond the mask. */
const listWidth = ref(320);

const rows = computed(() => serverListRows(mirror.events));
/** Requests still in the Requests list, to link an update payload back to its request (M6.5 R4). */
const requestIds = computed(() => new Set(deriveRequestRows(mirror.events).map((row) => row.requestId)));
/** `open` when the update's request is in the Requests list, `gone` once it left; page loads have none. */
function requestLink(row: ServerListRow): 'open' | 'gone' | null {
  const id = row.event.requestId;
  if (row.kind !== 'update' || id === undefined) return null;
  return requestIds.value.has(id) ? 'open' : 'gone';
}
function openRequest(row: ServerListRow): void {
  if (row.event.requestId !== undefined) ui.openRequest(row.event.requestId);
}
const selected = computed(() => selectedServerRow(rows.value, ui.selectedServerKey));
const following = computed(
  () => ui.selectedServerKey === null || !rows.value.some((row) => row.key === ui.selectedServerKey),
);

const title = computed(() => {
  const row = selected.value;
  if (row === null) return '';
  if (row.kind === 'update') return `update · ${row.title}`;
  // A navigation says where the visit landed, when the agent reported it.
  return row.path === undefined ? row.kind : `${row.kind} · ${navigationPathText(row.path, ui.prefs.maskValues)}`;
});

/** Narrow: the list is a page of its own until a row is opened. */
const showList = ref(false);
function pick(key: string): void {
  ui.selectServerPayload(key);
  showList.value = false;
}

// A pick that no longer exists (a full load replaced the list) is dropped,
// so the detail goes back to following.
watch(rows, (next) => {
  if (ui.selectedServerKey !== null && !next.some((row) => row.key === ui.selectedServerKey)) {
    ui.selectServerPayload(null);
  }
});

const nav = useListNav({
  keys: () => rows.value.map((row) => row.key),
  active: () => selected.value?.key ?? null,
  activate: (key) => ui.selectServerPayload(key),
});
</script>

<template>
  <ServerWaiting v-if="!mirror.companionObserved" />
  <SplitPane
    v-else
    label="Server"
    :model-value="listWidth"
    :has-selection="selected !== null && !showList"
    @update:model-value="listWidth = $event"
    @back="showList = true"
  >
    <template #crumb>
      <WpIcon v-if="selected" :name="KIND_ICON[selected.kind]" :size="13" class="shrink-0 text-text-muted" />
      <span class="wp-truncate font-mono text-body font-semibold">{{ title }}</span>
      <span v-if="following" class="ml-auto mr-1 inline-flex shrink-0 items-center gap-1.5 text-micro text-text-secondary"
        ><span class="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />following newest</span
      >
    </template>

    <template #list>
      <ServerList
        :rows="rows"
        :selected-key="selected?.key ?? null"
        :following="following"
        :on-keydown="nav.onKeydown"
        :tab-index-of="nav.tabIndex"
        :request-link="requestLink"
        @select="pick"
        @follow="ui.selectServerPayload(null)"
        @open-request="openRequest"
      />
      <EmptyState
        v-if="rows.length === 0"
        icon="query"
        title="No payloads retained"
        body="A companion response was observed on this page, but its payloads have left the panel's history. The next request adds one here."
      />
    </template>

    <template #detail>
      <EmptyState
        v-if="selected === null"
        icon="query"
        title="No payload to show"
        body="The next page load or Livewire request that carries companion data appears here."
      />
      <ServerDetail
        v-else
        :key="selected.key"
        :data="selected.event.data"
        :ts="selected.event.ts"
        :title="title"
        :kind="selected.kind"
        :request-link="requestLink(selected)"
        @open-request="openRequest(selected)"
      />
    </template>
  </SplitPane>
</template>
