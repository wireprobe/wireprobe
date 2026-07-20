<script setup lang="ts">
/**
 * Recursive state row (M3): mirrored scalar leaves are explicitly editable;
 * depth/size stubs can be fetched into a panel-local in-place cache.
 */
import { computed, ref } from 'vue';
import { ALPINE_WIRE_MARKER, type JsonValue } from '../../../protocol';
import { isInspectableStub, isSerializedStub, joinPath } from '../../../shared/serialization';
import { panel } from '../port';
import { useCommandsStore } from '../stores/commands';
import { useConnectionStore } from '../stores/connection';
import { useUiStore } from '../stores/ui';
import { canDispatchCommands, isEditableLeaf, parseScalarEdit } from '../viewmodel/editing';

const props = withDefaults(defineProps<{
  componentId: string;
  name: string;
  path: string;
  value: JsonValue;
  badges: Record<string, string>;
  depth: number;
  editable?: boolean;
  allowInspect?: boolean;
  readInspectionCache?: boolean;
}>(), { editable: true, allowInspect: true, readInspectionCache: true });

const ui = useUiStore();
const commands = useCommandsStore();
const connection = useConnectionStore();
const editing = ref(false);
const draft = ref('');
const validationError = ref<string | null>(null);

const stub = computed(() => (isSerializedStub(props.value) ? props.value : null));
const alpineWire = computed(() => {
  if (typeof props.value !== 'object' || props.value === null || Array.isArray(props.value)) {
    return null;
  }
  const record = props.value as Record<string, JsonValue>;
  return record[ALPINE_WIRE_MARKER] === 'wire' && typeof record['componentId'] === 'string'
    ? record['componentId']
    : null;
});

const stubLabel = computed(() => {
  const s = stub.value;
  if (!s) return '';
  switch (s.reason) {
    case 'size':
      return `[${s.type} capped — ${s.size} bytes]`;
    case 'depth':
      return `[${s.type} beyond depth limit]`;
    case 'cycle':
      return '[circular reference]';
    default:
      return s.preview !== undefined ? s.preview : `[${s.type}]`;
  }
});

const isContainer = computed(
  () =>
    stub.value === null &&
    alpineWire.value === null &&
    typeof props.value === 'object' &&
    props.value !== null,
);

const entries = computed((): { key: string; segment: string | number; child: JsonValue }[] => {
  if (!isContainer.value) return [];
  if (Array.isArray(props.value)) {
    return props.value.map((child, index) => ({ key: String(index), segment: index, child }));
  }
  return Object.entries(props.value as Record<string, JsonValue>).map(([key, child]) => ({
    key,
    segment: key,
    child,
  }));
});

const containerLabel = computed(() => {
  if (Array.isArray(props.value)) return `Array(${entries.value.length})`;
  return entries.value.length === 0 ? '{}' : `Object{${entries.value.length}}`;
});

const expanded = computed(() => ui.isExpanded(props.componentId, props.path));

const badge = computed(() => props.badges[props.path] ?? null);

const scalarClass = computed(() => {
  switch (typeof props.value) {
    case 'string':
      return 'text-emerald-400';
    case 'number':
      return 'text-sky-400';
    case 'boolean':
      return 'text-amber-400';
    default:
      return 'text-zinc-500'; // null
  }
});

const scalarDisplay = computed(() =>
  typeof props.value === 'string' ? JSON.stringify(props.value) : String(props.value),
);

const canDispatch = computed(
  () => canDispatchCommands(connection.status, connection.syncing),
);
const isEditableScalar = computed(
  () => props.editable && isEditableLeaf(props.value),
);
const setCommand = computed(() => commands.latestFor(props.componentId, 'set', props.path));
const inspectCommand = computed(() => commands.latestFor(props.componentId, 'inspect', props.path));
const cached = computed(() =>
  props.readInspectionCache
    ? commands.inspectedValue(props.componentId, props.path)
    : undefined,
);
const inspectable = computed(() => props.allowInspect && isInspectableStub(props.value));
const cachedTooLarge = computed(
  () => cached.value !== undefined && isSerializedStub(cached.value) && cached.value.reason === 'size',
);
const cachedSize = computed(() =>
  cachedTooLarge.value && isSerializedStub(cached.value) ? cached.value.size : 0,
);

function beginEdit(): void {
  if (!isEditableScalar.value || typeof props.value === 'boolean') return;
  draft.value = String(props.value);
  validationError.value = null;
  editing.value = true;
}

function confirmEdit(): void {
  if (typeof props.value !== 'string' && typeof props.value !== 'number') return;
  const parsed = parseScalarEdit(props.value, draft.value);
  if (!parsed.ok) {
    validationError.value = parsed.error;
    return;
  }
  if (panel.set(props.componentId, props.path, parsed.value)) {
    editing.value = false;
    validationError.value = null;
  }
}

function cancelEdit(): void {
  editing.value = false;
  validationError.value = null;
}

function toggleBoolean(): void {
  if (typeof props.value === 'boolean') {
    panel.set(props.componentId, props.path, !props.value);
  }
}
</script>

<template>
  <div>
    <div class="flex items-baseline gap-1.5 py-0.5" :style="{ paddingLeft: `${depth * 1.25}rem` }">
      <button
        v-if="isContainer && entries.length > 0"
        class="w-3 text-zinc-500 hover:text-zinc-300"
        @click="ui.toggleExpanded(componentId, path)"
      >
        {{ expanded ? '▾' : '▸' }}
      </button>
      <span v-else class="w-3" />
      <span class="text-violet-300">{{ name }}</span>
      <span
        v-if="badge"
        class="rounded bg-violet-950 px-1 text-[10px] uppercase tracking-wide text-violet-400"
      >
        {{ badge }}
      </span>
      <span class="text-zinc-600">:</span>
      <span v-if="alpineWire" class="text-violet-400">bound to Livewire #{{ alpineWire }}</span>
      <span v-else-if="stub" class="italic text-zinc-500" :title="stub.path">{{ stubLabel }}</span>
      <span v-else-if="isContainer" class="text-zinc-400">{{ containerLabel }}</span>
      <span v-else :class="scalarClass">{{ scalarDisplay }}</span>
      <button
        v-if="inspectable"
        class="rounded bg-zinc-800 px-1.5 text-[10px] text-violet-300 disabled:opacity-40"
        :disabled="!canDispatch || inspectCommand?.status === 'pending'"
        @click="panel.inspect(componentId, path)"
      >
        {{ inspectCommand?.status === 'pending' ? 'inspecting…' : 'inspect' }}
      </button>
      <button
        v-if="isEditableScalar && typeof value !== 'boolean' && !editing"
        class="text-[10px] text-zinc-500 hover:text-violet-300 disabled:opacity-40"
        :disabled="!canDispatch || setCommand?.status === 'pending'"
        @click="beginEdit"
      >edit</button>
      <button
        v-if="isEditableScalar && typeof value === 'boolean'"
        class="text-[10px] text-zinc-500 hover:text-violet-300 disabled:opacity-40"
        :disabled="!canDispatch || setCommand?.status === 'pending'"
        @click="toggleBoolean"
      >toggle</button>
      <span v-if="setCommand?.status === 'pending'" class="text-[10px] text-sky-400">pending</span>
      <span v-else-if="setCommand?.status === 'indeterminate'" class="text-[10px] text-amber-400">indeterminate</span>
    </div>
    <div v-if="editing" class="flex gap-1 py-1" :style="{ paddingLeft: `${(depth + 1) * 1.25}rem` }">
      <input
        v-model="draft"
        class="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-zinc-200"
        :disabled="!canDispatch"
        @keyup.enter="confirmEdit"
        @keyup.esc="cancelEdit"
      />
      <button class="rounded bg-violet-700 px-2 text-xs text-white" :disabled="!canDispatch" @click="confirmEdit">set</button>
    </div>
    <p v-if="validationError" class="text-xs text-rose-400" :style="{ paddingLeft: `${(depth + 1) * 1.25}rem` }">{{ validationError }}</p>
    <p v-if="setCommand?.status === 'error'" class="text-xs text-rose-400" :style="{ paddingLeft: `${(depth + 1) * 1.25}rem` }">{{ setCommand.error }}</p>
    <p v-if="inspectCommand?.status === 'error'" class="text-xs text-rose-400" :style="{ paddingLeft: `${(depth + 1) * 1.25}rem` }">{{ inspectCommand.error }}</p>
    <p v-if="cachedTooLarge" class="text-xs text-amber-400" :style="{ paddingLeft: `${(depth + 1) * 1.25}rem` }">too large to inspect — {{ cachedSize }} bytes</p>
    <StateNode
      v-else-if="cached !== undefined"
      :component-id="componentId"
      name="inspected"
      :path="path"
      :value="cached"
      :badges="badges"
      :depth="depth + 1"
      :editable="false"
      :allow-inspect="true"
      :read-inspection-cache="false"
    />
    <template v-if="isContainer && expanded">
      <StateNode
        v-for="entry in entries"
        :key="entry.key"
        :component-id="componentId"
        :name="entry.key"
        :path="joinPath(path, entry.segment)"
        :value="entry.child"
        :badges="badges"
        :depth="depth + 1"
        :editable="editable"
        :allow-inspect="allowInspect"
      />
    </template>
  </div>
</template>
