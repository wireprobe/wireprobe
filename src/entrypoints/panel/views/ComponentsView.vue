<script setup lang="ts">
/**
 * Components view (M3): registry tree in document order on the left,
 * recursive editable state of the selected component on the right.
 * Selection and expansion are panel-local (survive re-sync, pruned when
 * their references disappear). Edits and calls dispatch explicit commands;
 * mirrored values remain agent-authoritative.
 */
import { computed, reactive, watch } from 'vue';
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

interface CallDraft {
  method: string;
  paramsText: string;
  error: string | null;
}

const callDrafts = reactive(new Map<string, CallDraft>());

const rows = computed(() => flattenTree(mirror.components));
const selected = computed(
  () => mirror.components.find((c) => c.id === ui.selectedComponentId) ?? null,
);
const stateEntries = computed(() =>
  selected.value === null ? [] : Object.entries(selected.value.state),
);
const alpineScopes = computed(() => selected.value?.alpine?.scopes ?? []);
const canDispatch = computed(
  () => canDispatchCommands(connection.status, connection.syncing),
);

const activeMethod = computed({
  get: () => selected.value ? callDrafts.get(selected.value.id)?.method ?? '' : '',
  set: (value: string) => {
    if (selected.value) callDraftFor(selected.value.id).method = value;
  },
});

const activeParamsText = computed({
  get: () => selected.value ? callDrafts.get(selected.value.id)?.paramsText ?? '[]' : '[]',
  set: (value: string) => {
    if (selected.value) callDraftFor(selected.value.id).paramsText = value;
  },
});

const activeCallError = computed(() =>
  selected.value ? callDrafts.get(selected.value.id)?.error ?? null : null,
);

const latestRefresh = computed(() => latestCallFor(selected.value?.id, true));
const latestCustomCall = computed(() => latestCallFor(selected.value?.id, false));

watch(
  () => mirror.components.map((component) => component.id),
  (componentIds) => {
    const liveIds = new Set(componentIds);
    for (const componentId of callDrafts.keys()) {
      if (!liveIds.has(componentId)) callDrafts.delete(componentId);
    }
  },
);

function callDraftFor(componentId: string): CallDraft {
  if (!callDrafts.has(componentId)) {
    callDrafts.set(componentId, { method: '', paramsText: '[]', error: null });
  }
  return callDrafts.get(componentId)!;
}

function latestCallFor(componentId: string | undefined, refresh: boolean) {
  if (!componentId) return undefined;
  return [...commands.entries].reverse().find(
    (entry) =>
      entry.componentId === componentId &&
      entry.kind === 'call' &&
      (refresh ? entry.method === '$refresh' : entry.method !== '$refresh'),
  );
}

function refreshComponent(): void {
  if (selected.value) panel.call(selected.value.id, '$refresh', []);
}

function callMethod(): void {
  if (!selected.value) return;
  const componentId = selected.value.id;
  const draft = callDraftFor(componentId);
  if (draft.method.trim() === '') {
    draft.error = 'enter a method name';
    return;
  }
  const parsed = parseCallParams(draft.paramsText);
  if (!parsed.ok) {
    draft.error = parsed.error;
    return;
  }
  if (panel.call(componentId, draft.method.trim(), parsed.value)) {
    draft.error = null;
  }
}

function alpineScopeDepth(index: number): number {
  const scopes = alpineScopes.value;
  let depth = 0;
  let parent = scopes[index]?.parentScope ?? null;
  const seen = new Set<number>();
  while (parent !== null && !seen.has(parent) && scopes[parent]) {
    seen.add(parent);
    depth += 1;
    parent = scopes[parent]!.parentScope;
  }
  return depth;
}

function alpinePath(scopeIndex: number, key: string): string {
  return joinPath(joinPath('__alpine', scopeIndex), key);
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
        <div class="mb-3 space-y-3 border-b border-zinc-800 pb-3">
          <section
            aria-label="Component refresh"
            class="flex items-center justify-between gap-3 rounded border border-sky-900/70 bg-sky-950/30 p-3"
          >
            <div>
              <h3 class="text-xs font-semibold text-sky-300">Refresh component</h3>
              <p class="mt-0.5 text-[11px] text-zinc-500">Run <code>$refresh</code> without invoking a custom method.</p>
              <p v-if="latestRefresh?.status === 'pending'" class="mt-1 text-xs text-sky-400">refresh pending</p>
              <p v-else-if="latestRefresh?.status === 'error'" class="mt-1 text-xs text-rose-400">{{ latestRefresh.error }}</p>
              <p v-else-if="latestRefresh?.status === 'indeterminate'" class="mt-1 text-xs text-amber-400">refresh outcome indeterminate</p>
            </div>
            <button
              class="shrink-0 rounded border border-sky-700 bg-sky-900/60 px-3 py-1.5 text-xs font-semibold text-sky-100 hover:bg-sky-800/70 disabled:cursor-not-allowed disabled:opacity-40"
              :disabled="!canDispatch"
              @click="refreshComponent"
            >Refresh</button>
          </section>

          <section aria-label="Custom method call" class="border-t border-zinc-800 pt-3">
            <div class="flex items-baseline justify-between gap-2">
              <h3 class="text-xs font-semibold text-violet-300">Call a custom method</h3>
              <span class="text-[11px] text-zinc-600">{{ selected.name }} #{{ selected.id.slice(0, 6) }}</span>
            </div>
            <div class="mt-2 grid grid-cols-[minmax(8rem,1fr)_minmax(10rem,1fr)_auto] items-end gap-2">
              <label class="grid gap-1 text-[11px] text-zinc-500">
                <span>Method</span>
                <input
                  v-model="activeMethod"
                  name="method"
                  class="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-200"
                  placeholder="method name"
                  :disabled="!canDispatch"
                />
              </label>
              <label class="grid gap-1 text-[11px] text-zinc-500">
                <span>Parameters (JSON array)</span>
                <input
                  v-model="activeParamsText"
                  name="params"
                  class="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-200"
                  placeholder="[]"
                  :disabled="!canDispatch"
                  @keyup.enter="callMethod"
                />
              </label>
              <button
                class="rounded bg-violet-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-600 disabled:cursor-not-allowed disabled:opacity-40"
                :disabled="!canDispatch"
                @click="callMethod"
              >Call</button>
            </div>
            <p v-if="activeCallError" class="mt-2 text-xs text-rose-400">{{ activeCallError }}</p>
            <p v-else-if="latestCustomCall?.status === 'pending'" class="mt-2 text-xs text-sky-400">command pending</p>
            <p v-else-if="latestCustomCall?.status === 'error'" class="mt-2 text-xs text-rose-400">{{ latestCustomCall.error }}</p>
            <p v-else-if="latestCustomCall?.status === 'indeterminate'" class="mt-2 text-xs text-amber-400">command outcome indeterminate</p>
          </section>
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

        <section v-if="selected.alpine && selected.alpine.count > 0" class="mt-5 border-t border-zinc-800 pt-3">
          <h3 class="text-xs font-semibold uppercase tracking-wide text-violet-400">
            Alpine scopes <span class="text-zinc-600">({{ selected.alpine.count }})</span>
          </h3>
          <p class="mt-1 max-w-3xl text-[11px] leading-4 text-zinc-500">
            Read-only values are captured through property access, so x-data getters run during capture.
            Freshness follows Livewire lifecycle and observed interactions; purely programmatic changes appear at the next trigger.
          </p>
          <p v-if="selected.alpine.degraded === 'count'" class="mt-2 text-xs text-amber-400">
            Scope data and labels were omitted to stay within the capture budget.
          </p>
          <article
            v-for="scope in alpineScopes"
            :key="scope.index"
            class="mt-2 rounded border border-zinc-800 p-2"
            :style="{ marginLeft: `${alpineScopeDepth(scope.index) * 1.25}rem` }"
          >
            <p class="text-xs text-violet-300">
              {{ scope.parentScope === null ? '' : '└ ' }}{{ scope.label }}
              <span class="text-zinc-600">scope {{ scope.index }} · {{ scope.size }} bytes</span>
            </p>
            <p v-if="scope.data === undefined" class="mt-1 text-xs text-amber-400">
              data omitted to stay within the component capture budget
            </p>
            <StateNode
              v-for="[key, value] in Object.entries(scope.data ?? {})"
              :key="key"
              :component-id="selected.id"
              :name="key"
              :path="alpinePath(scope.index, key)"
              :value="value"
              :badges="{}"
              :depth="0"
              :editable="false"
              :allow-inspect="false"
              :read-inspection-cache="false"
            />
            <p v-if="scope.unreadKeys" class="mt-1 text-xs text-amber-400">
              {{ scope.unreadKeys }} properties not captured (time budget)
            </p>
          </article>
        </section>
      </template>
    </section>
  </div>
</template>
