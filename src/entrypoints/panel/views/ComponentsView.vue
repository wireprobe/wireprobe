<script setup lang="ts">
/**
 * Components view (M3): registry tree in document order on the left,
 * recursive editable state of the selected component on the right.
 * Selection and expansion are panel-local (survive re-sync, pruned when
 * their references disappear). Edits and calls dispatch explicit commands;
 * mirrored values remain agent-authoritative.
 */
import { computed, ref } from 'vue';
import { joinPath } from '../../../shared/serialization';
import StateNode from '../components/StateNode.vue';
import { panel } from '../port';
import { useCommandsStore } from '../stores/commands';
import { useConnectionStore } from '../stores/connection';
import { useMirrorStore } from '../stores/mirror';
import { useUiStore } from '../stores/ui';
import { flattenTree } from '../viewmodel/tree';
import { canDispatchCommands, parseCallParams } from '../viewmodel/editing';

const mirror = useMirrorStore();
const ui = useUiStore();
const commands = useCommandsStore();
const connection = useConnectionStore();
const method = ref('');
const paramsText = ref('[]');
const callError = ref<string | null>(null);

const rows = computed(() => flattenTree(mirror.components));
const selected = computed(
  () => mirror.components.find((c) => c.id === ui.selectedComponentId) ?? null,
);
const stateEntries = computed(() =>
  selected.value === null ? [] : Object.entries(selected.value.state),
);
const canDispatch = computed(
  () => canDispatchCommands(connection.status, connection.syncing),
);
const latestCall = computed(() =>
  selected.value ? commands.latestFor(selected.value.id, 'call') : undefined,
);

function callMethod(): void {
  if (!selected.value || method.value.trim() === '') {
    callError.value = 'enter a method name';
    return;
  }
  const parsed = parseCallParams(paramsText.value);
  if (!parsed.ok) {
    callError.value = parsed.error;
    return;
  }
  if (panel.call(selected.value.id, method.value.trim(), parsed.value)) {
    callError.value = null;
  }
}
</script>

<template>
  <div class="grid min-h-0 flex-1 grid-cols-[minmax(14rem,1fr)_2fr] gap-px bg-zinc-800">
    <section class="overflow-auto bg-zinc-900 p-2">
      <p v-if="rows.length === 0" class="p-2 text-zinc-600">no components detected yet</p>
      <button
        v-for="row in rows"
        :key="row.component.id"
        class="block w-full rounded px-2 py-1 text-left hover:bg-zinc-800"
        :class="row.component.id === ui.selectedComponentId ? 'bg-zinc-800 text-violet-300' : 'text-zinc-300'"
        :style="{ paddingLeft: `${0.5 + row.depth * 1}rem` }"
        @click="ui.select(row.component.id)"
      >
        <span class="text-zinc-600">{{ row.depth > 0 ? '└ ' : '' }}</span>{{ row.component.name }}
        <span class="ml-1 text-xs text-zinc-600">#{{ row.component.id.slice(0, 6) }}</span>
      </button>
    </section>

    <section class="overflow-auto bg-zinc-900 p-3">
      <p v-if="!selected" class="text-zinc-600">select a component to inspect its state</p>
      <template v-else>
        <h2 class="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">
          {{ selected.name }} <span class="text-zinc-600">#{{ selected.id }}</span>
        </h2>
        <div class="mb-3 grid grid-cols-[auto_1fr_1fr_auto] gap-1 border-b border-zinc-800 pb-3">
          <button
            class="rounded bg-zinc-800 px-2 py-1 text-xs text-violet-300 disabled:opacity-40"
            :disabled="!canDispatch"
            @click="panel.call(selected.id, '$refresh', [])"
          >refresh</button>
          <input v-model="method" class="rounded border border-zinc-700 bg-zinc-950 px-2 py-1" placeholder="method" :disabled="!canDispatch" />
          <input v-model="paramsText" class="rounded border border-zinc-700 bg-zinc-950 px-2 py-1" placeholder="JSON params array" :disabled="!canDispatch" @keyup.enter="callMethod" />
          <button class="rounded bg-violet-700 px-2 py-1 text-xs text-white disabled:opacity-40" :disabled="!canDispatch" @click="callMethod">call</button>
          <p v-if="callError" class="col-span-4 text-xs text-rose-400">{{ callError }}</p>
          <p v-else-if="latestCall?.status === 'pending'" class="col-span-4 text-xs text-sky-400">command pending</p>
          <p v-else-if="latestCall?.status === 'error'" class="col-span-4 text-xs text-rose-400">{{ latestCall.error }}</p>
          <p v-else-if="latestCall?.status === 'indeterminate'" class="col-span-4 text-xs text-amber-400">command outcome indeterminate</p>
        </div>
        <p v-if="stateEntries.length === 0" class="text-zinc-600">no captured state</p>
        <StateNode
          v-for="[key, value] in stateEntries"
          :key="key"
          :component-id="selected.id"
          :name="key"
          :path="joinPath('', key)"
          :value="value"
          :badges="selected.badges"
          :depth="0"
        />
      </template>
    </section>
  </div>
</template>
