<script setup lang="ts">
/**
 * Recursive read-only state row (M2 §5): scalars inline, arrays/records
 * expandable within the serialized depth, badges from metadata, and
 * NON-expandable placeholders for capped/depth/cycle/unsupported stubs
 * (lazy inspection is M3). No editing controls exist in M2.
 */
import { computed } from 'vue';
import type { JsonValue } from '../../../protocol';
import { isSerializedStub, joinPath } from '../../../shared/serialization';
import { useUiStore } from '../stores/ui';

const props = defineProps<{
  componentId: string;
  name: string;
  path: string;
  value: JsonValue;
  badges: Record<string, string>;
  depth: number;
}>();

const ui = useUiStore();

const stub = computed(() => (isSerializedStub(props.value) ? props.value : null));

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
      <span v-if="stub" class="italic text-zinc-500" :title="stub.path">{{ stubLabel }}</span>
      <span v-else-if="isContainer" class="text-zinc-400">{{ containerLabel }}</span>
      <span v-else :class="scalarClass">{{ scalarDisplay }}</span>
    </div>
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
      />
    </template>
  </div>
</template>
