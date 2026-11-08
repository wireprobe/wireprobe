<script setup lang="ts">
/**
 * Changes (M6.5 R1b, outcome B modernized): the state sent against the state
 * returned, one row per top-level property, changed first. A collection that
 * filled or emptied is one change with its count; its values are in Details,
 * one record open at a time to start, each record opening on click, so a long
 * list never pushes the other changes away. Glyph and word on every change
 * (`~ changed`, `+ added`, `− removed`), never colour alone.
 */
import { computed, ref, watch } from 'vue';
import type { JsonValue } from '../../../../protocol';
import { isSerializedStub } from '../../../../shared/serialization';
import { useUiStore } from '../../stores/ui';
import {
  leafGroups,
  leafLabel,
  shapeText,
  type ComponentChanges,
  type PropertyChange,
} from '../../viewmodel/request-detail';
import type { DiffKind } from '../../viewmodel/requests';
import MaskGlyph from '../ui/MaskGlyph.vue';
import WpIcon from '../ui/WpIcon.vue';
import { useContainerWidth } from '../ui/use-container-width';

const props = defineProps<{ requestId: string; changes: ComponentChanges[]; masked: boolean }>();
const ui = useUiStore();

const GLYPH: Record<DiffKind, string> = { changed: '~', added: '+', removed: '−' };
const TONE: Record<DiffKind, string> = {
  changed: 'text-status-warning-text',
  added: 'text-status-success-text',
  removed: 'text-status-error-text',
};

const { width, bind } = useContainerWidth();
const detailsBeside = computed(() => width.value >= 760);


const selected = computed((): { component: ComponentChanges; change: PropertyChange } | null => {
  const pick = ui.selectedChange;
  for (const component of props.changes) {
    for (const change of component.changed) {
      if (pick && pick.request === props.requestId && pick.component === component.componentId && pick.property === change.property) {
        return { component, change };
      }
    }
  }
  const first = props.changes.find((c) => c.changed.length > 0);
  return first ? { component: first, change: first.changed[0]! } : null;
});

const isScalar = (value: JsonValue | undefined): boolean =>
  value === null || (value !== undefined && typeof value !== 'object');
const valueClass = (value: JsonValue | undefined): string =>
  typeof value === 'string'
    ? 'text-value-string'
    : typeof value === 'number'
      ? 'text-value-number'
      : typeof value === 'boolean'
        ? 'text-value-boolean'
        : value === null
          ? 'italic text-value-null'
          : value !== undefined && isSerializedStub(value)
            ? 'italic text-value-stub'
            : 'text-text-secondary';

const groups = computed(() => (selected.value ? leafGroups(selected.value.change) : []));
const grouped = computed(() => groups.value.length > 0 && groups.value[0]!.key !== null);

/** Records open in Details: the first by default, each toggled on click; reset per property. */
const openRecords = ref<Set<string>>(new Set());
watch(
  () => (selected.value ? `${props.requestId}|${selected.value.component.componentId}|${selected.value.change.property}` : ''),
  () => {
    const first = groups.value[0]?.key;
    openRecords.value = new Set(first === undefined || first === null ? [] : [first]);
  },
  { immediate: true },
);
function toggleRecord(key: string): void {
  const next = new Set(openRecords.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  openRecords.value = next;
}
</script>

<template>
  <div :ref="(el) => bind(el as Element | null)" class="flex min-h-0 flex-1" :class="detailsBeside ? '' : 'flex-col overflow-auto'" data-wp-changes>
    <section class="min-w-0" :class="detailsBeside ? 'flex-1 overflow-auto' : 'shrink-0'">
      <p v-if="changes.length === 0" class="px-3 py-2 text-small text-text-muted">
        No state to compare — the capture kept no snapshot for this request.
      </p>
      <template v-for="component in changes" :key="component.componentId">
        <div class="flex h-6.5 items-center gap-2 border-b border-border-subtle px-3 whitespace-nowrap">
          <WpIcon name="diff" :size="13" class="text-text-muted" />
          <span class="wp-truncate font-mono text-body font-semibold">{{ component.name ?? 'component' }}</span>
          <span class="text-micro text-text-muted">· state sent vs returned</span>
          <span class="flex-1" />
          <span class="text-micro text-text-muted">{{ component.changed.length }} changed · {{ component.unchanged.length }} unchanged</span>
        </div>
        <p v-if="component.changed.length === 0" class="px-3 py-2 text-small text-text-muted">
          Nothing changed — the state returned equals the state sent.
        </p>

        <template v-else>
          <div class="grid h-5.5 grid-cols-[16px_64px_minmax(0,0.8fr)_minmax(0,1.6fr)] items-center gap-x-2 border-b border-border-subtle px-3 text-micro font-semibold uppercase tracking-[0.06em] text-text-muted">
            <span /><span>Change</span><span>Property</span><span><span class="text-kind-client">Sent</span> → <span class="text-kind-server">Returned</span></span>
          </div>
          <button
            v-for="change in component.changed"
            :key="change.property"
            type="button"
            class="wp-focus grid h-6 w-full cursor-default grid-cols-[16px_64px_minmax(0,0.8fr)_minmax(0,1.6fr)] items-center gap-x-2 px-3 text-left font-mono text-small"
            :class="selected?.change === change ? 'bg-surface-selected shadow-[inset_2px_0_0_var(--color-accent)]' : 'hover:bg-surface-hover'"
            :aria-current="selected?.change === change ? 'true' : undefined"
            data-wp-change-row
            @click="ui.selectChange(requestId, component.componentId, change.property)"
          >
            <span :class="TONE[change.kind]">{{ GLYPH[change.kind] }}</span>
            <span :class="TONE[change.kind]">{{ change.kind }}</span>
            <span class="wp-truncate text-value-prop">{{ change.property }}</span>
            <span class="wp-truncate">
              <template v-if="change.scalar">
                <MaskGlyph v-if="masked && change.before !== undefined" /><span v-else :class="valueClass(change.before)">{{ shapeText(change.before) }}</span>
                <span class="text-text-muted"> → </span>
                <MaskGlyph v-if="masked && change.after !== undefined" /><span v-else :class="valueClass(change.after)">{{ shapeText(change.after) }}</span>
              </template>
              <template v-else>
                <span class="text-text-secondary">{{ shapeText(change.before) }}</span><span class="text-text-muted"> → </span
                ><span>{{ shapeText(change.after) }}</span
                ><span class="text-text-muted">
                  ·
                  <span v-if="change.added" class="text-status-success-text">+{{ change.added }}</span>
                  <span v-if="change.changed" class="text-status-warning-text"> ~{{ change.changed }}</span>
                  <span v-if="change.removed" class="text-status-error-text"> −{{ change.removed }}</span>
                  values</span
                >
              </template>
            </span>
          </button>
          <template v-if="component.unchanged.length > 0">
            <div class="mt-1 flex h-6.5 items-center gap-2 border-y border-border-subtle px-3">
              <span class="text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">Unchanged</span>
              <span class="text-micro text-text-muted">{{ component.unchanged.length }} properties</span>
            </div>
            <p
              v-for="item in component.unchanged"
              :key="item.property"
              class="grid h-5.5 grid-cols-[16px_64px_minmax(0,0.8fr)_minmax(0,1.6fr)] items-center gap-x-2 px-3 font-mono text-micro"
            >
              <span /><span class="text-text-muted">same</span><span class="wp-truncate text-text-secondary">{{ item.property }}</span>
              <span class="wp-truncate"><MaskGlyph v-if="masked && isScalar(item.value)" /><span v-else :class="valueClass(item.value)">{{ shapeText(item.value) }}</span></span>
            </p>
          </template>
        </template>

      </template>
    </section>

    <aside
      v-if="selected"
      class="flex shrink-0 flex-col"
      :class="detailsBeside ? 'w-[340px] overflow-auto border-l border-border-subtle' : 'border-t border-border-subtle'"
      data-wp-change-details
    >
      <div class="flex h-6.5 items-center gap-2 border-b border-border-subtle px-3">
        <WpIcon name="diff" :size="12" class="text-text-muted" />
        <span class="text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">Details</span>
        <span class="wp-truncate text-micro text-text-muted">property · {{ selected.change.property }}</span>
      </div>
      <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 px-3 py-1.5 text-small">
        <dt class="text-text-muted">Change</dt>
        <dd class="font-mono" :class="TONE[selected.change.kind]">{{ GLYPH[selected.change.kind] }} {{ selected.change.kind }}</dd>
        <dt class="flex items-center gap-1 text-kind-client"><WpIcon name="update" :size="11" />Sent</dt>
        <dd class="wp-truncate font-mono"><MaskGlyph v-if="masked && isScalar(selected.change.before)" /><span v-else :class="valueClass(selected.change.before)">{{ shapeText(selected.change.before) }}</span></dd>
        <dt class="flex items-center gap-1 text-kind-server"><WpIcon name="server" :size="11" />Returned</dt>
        <dd class="wp-truncate font-mono"><MaskGlyph v-if="masked && isScalar(selected.change.after)" /><span v-else :class="valueClass(selected.change.after)">{{ shapeText(selected.change.after) }}</span></dd>
        <template v-if="!selected.change.scalar">
          <dt class="text-text-muted">Values</dt>
          <dd class="font-mono">
            <span class="text-status-success-text">+{{ selected.change.added }} added</span>
            <span class="text-text-muted"> · {{ selected.change.changed }} changed · {{ selected.change.removed }} removed</span>
          </dd>
        </template>
      </dl>
      <template v-if="!selected.change.scalar">
        <template v-for="group in groups" :key="group.key ?? 'all'">
          <button
            v-if="grouped"
            type="button"
            class="wp-focus flex h-6 w-full cursor-default items-center gap-1.5 border-t border-border-subtle px-3 text-left text-micro text-text-muted hover:bg-surface-hover"
            :aria-expanded="openRecords.has(group.key!)"
            :aria-label="`${openRecords.has(group.key!) ? 'Close' : 'Open'} record ${group.key}`"
            data-wp-record-toggle
            @click="toggleRecord(group.key!)"
          >
            <WpIcon :name="openRecords.has(group.key!) ? 'cd' : 'cr'" :size="12" />
            <span class="font-mono text-text-secondary">{{ group.key }}</span>
            <span>{{ group.leaves.length }} {{ group.leaves.length === 1 ? 'value' : 'values' }}</span>
          </button>
          <template v-if="!grouped || openRecords.has(group.key!)">
            <p
              v-for="leaf in group.leaves"
              :key="leaf.path"
              class="flex h-5.5 items-baseline gap-2 px-3 font-mono text-micro"
              data-wp-record-value
            >
              <span class="w-3 text-center" :class="TONE[leaf.kind]">{{ GLYPH[leaf.kind] }}</span>
              <span class="w-12" :class="TONE[leaf.kind]">{{ leaf.kind }}</span>
              <span class="wp-truncate text-value-prop">{{ leafLabel(selected.change, leaf, grouped) }}</span>
              <span class="wp-truncate">
                <MaskGlyph v-if="masked && isScalar(leaf.kind === 'removed' ? leaf.before : leaf.after)" />
                <span v-else :class="valueClass(leaf.kind === 'removed' ? leaf.before : leaf.after)">{{
                  shapeText(leaf.kind === 'removed' ? leaf.before : leaf.after)
                }}</span>
              </span>
            </p>
          </template>
        </template>
      </template>
    </aside>
  </div>
</template>
