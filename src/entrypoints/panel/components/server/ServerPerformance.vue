<script setup lang="ts">
/**
 * Performance (M6.3 §1, outcome A): a table, one row per component — it is
 * bounded, and it answers "which component is slow?" first.
 *
 * - `selectable` (the Performance tab): a row is selected and its Details
 *   follow — under the row (`inline`, where it opens and closes like a
 *   disclosure), or beside the list in a short, wide panel (`ServerDetail`
 *   draws them there).
 * - `focus` (a query's Details): only the components the query ran inside,
 *   each with its phases stacked under it (`PhaseTable`, as the Performance
 *   Details and the Requests detail draw them) and a jump to it in the
 *   Performance tab. The stacked block names every phase, so the legend and
 *   the row's own bar are left out there.
 *
 * A parent's total CONTAINS its children's and says so; the panel never adds
 * a column up, and the request's own duration (in the summary) is the only
 * figure presented as a total.
 */
import { computed, nextTick, ref, watch } from 'vue';
import type { CompanionPayload } from '../../../../protocol';
import { useUiStore } from '../../stores/ui';
import {
  ms2,
  performanceNotes,
  performanceRows,
  signedBytes,
  type PerformanceRow,
  type PerformanceSort,
} from '../../viewmodel/server';
import { shortId } from '../../viewmodel/format';
import ComponentHeading from '../ui/ComponentHeading.vue';
import ComponentName from '../ui/ComponentName.vue';
import SegmentedControl from '../ui/SegmentedControl.vue';
import WpIcon from '../ui/WpIcon.vue';
import { NARROW_WIDTH, useContainerWidth } from '../ui/use-container-width';
import { useListNav } from '../ui/use-list-nav';
import PhaseBar from './PhaseBar.vue';
import PhaseTable from './PhaseTable.vue';
import ComponentDetails from './ComponentDetails.vue';

const props = defineProps<{
  data: CompanionPayload;
  rail: boolean;
  /** Only these components, flat, in payload order: the components a
   * selected query ran inside (the Queries tab). Unset: every component. */
  focus?: string[];
  /** A line under the header, relating the selection to these rows. */
  focusNote?: string;
  /** A click selects the row for the Details (the Performance tab). */
  selectable?: boolean;
  /** With `selectable`: the Details open under the selected row. */
  inline?: boolean;
}>();

const ui = useUiStore();
const { width, bind } = useContainerWidth();
/** The rail (a query's Details beside the list) is narrow by design and has
 * its own grid; only a narrow COLUMN falls back to the small one. */
const small = computed(() => !props.rail && width.value < NARROW_WIDTH);
const grid = computed(() =>
  props.focus
    ? // Focused: no Phases column — the stacked block under the row has them.
      props.rail
      ? 'grid-cols-[minmax(0,1fr)_100px_104px]'
      : 'grid-cols-[minmax(0,1fr)_110px_130px]'
    : small.value
    ? // Very narrow: the name keeps a floor, the phase bar gives way first.
      'grid-cols-[minmax(72px,1fr)_minmax(40px,110px)_56px_68px]'
    : props.rail
      ? 'grid-cols-[minmax(0,1fr)_92px_100px_104px]'
      : 'grid-cols-[minmax(0,1fr)_260px_110px_130px]',
);

const collapsed = computed(() => new Set(ui.collapsedServerComponents));
const rows = computed((): PerformanceRow[] => {
  if (props.focus === undefined) return performanceRows(props.data, ui.serverPerfSort, collapsed.value);
  const ids = new Set(props.focus);
  return performanceRows(props.data, 'order')
    .filter((row) => ids.has(row.component.id))
    .map((row) => ({ ...row, depth: 0, children: 0 }));
});
const notes = computed(() => performanceNotes(props.data));
const count = computed(() => props.data.components?.length ?? 0);
const capped = computed(() => notes.value.some((note) => note.code === 'components_capped'));

/** The selection belongs to the payload it was made in. */
const selectedId = computed(() =>
  props.selectable && ui.selectedServerComponent?.payload === props.data.id ? ui.selectedServerComponent.id : null,
);
const isSelected = (row: PerformanceRow): boolean => selectedId.value === row.key;

/** The selected row's Details, opened under it. */
const INLINE_DETAILS =
  'mt-2 mr-4 mb-5 ml-[34px] overflow-clip rounded-card border border-border-subtle @max-[480px]:mx-2';

/** Selecting here — inline, a second click closes the row — or, from a
 * focused row, opening it in the Performance tab. */
function choose(row: PerformanceRow): void {
  // From a query's Details the row is a link to the Performance tab: a step
  // of the header's history, so Back returns to the query.
  if (props.focus !== undefined) ui.openServerComponent(props.data.id, row.key);
  else ui.selectServerComponent(props.data.id, props.inline && isSelected(row) ? null : row.key);
}

/** Keyboard (selectable mode): the rows as drawn, folded children left out;
 * the name button is each row's stop. */
const nav = useListNav({
  keys: () => (props.selectable ? rows.value.map((row) => row.key) : []),
  active: () => selectedId.value,
  activate: (key) => ui.selectServerComponent(props.data.id, key),
});
function onKeydown(event: KeyboardEvent): void {
  if (props.selectable) nav.onKeydown(event);
}

const root = ref<HTMLElement | null>(null);
function mountRoot(element: Element | null): void {
  root.value = element as HTMLElement | null;
  bind(element);
}

/** A selection unfolds its ancestors and scrolls the row into view — with
 * the Details that opened under it, inline. */
watch(
  selectedId,
  async (id) => {
    if (id === null) return;
    const byId = new Map((props.data.components ?? []).map((c) => [c.id, c]));
    const seen = new Set<string>();
    for (let parent = byId.get(id)?.parent; parent !== undefined && !seen.has(parent); parent = byId.get(parent)?.parent) {
      seen.add(parent);
      if (collapsed.value.has(parent)) ui.toggleServerComponent(parent);
    }
    await nextTick();
    if (props.inline) root.value?.querySelector<HTMLElement>('[data-wp-component-details]')?.scrollIntoView?.({ block: 'nearest' });
    root.value
      ?.querySelector<HTMLElement>(`[data-wp-perf-key="${CSS.escape(id)}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  },
  { immediate: true },
);

const LEGEND: { label: string; swatch: string }[] = [
  { label: 'Mount / Hydrate', swatch: 'wp-phase-mount' },
  { label: 'Updates', swatch: 'wp-phase-update' },
  { label: 'Actions', swatch: 'wp-phase-call' },
  { label: 'Render', swatch: 'wp-phase-render' },
  { label: 'View', swatch: 'wp-view-swatch' },
  { label: 'Dehydrate', swatch: 'wp-phase-dehydrate' },
];

const validationCount = (row: PerformanceRow): number => row.component.validation?.length ?? 0;
</script>

<template>
  <section :ref="(el) => mountRoot(el as Element | null)" class="@container min-w-0"
    :data-wp-performance="focus ? undefined : ''"
    :data-wp-performance-focus="focus ? '' : undefined"
    @keydown="onKeydown"
  >
    <div
      class="flex h-6.5 shrink-0 items-center gap-2 border-b border-border-subtle px-4 whitespace-nowrap"
    >
      <WpIcon name="timing" :size="13" class="shrink-0 text-kind-server" />
      <span class="text-body font-semibold text-text-primary"
        >Performance</span
      >
      <span v-if="focus" class="wp-truncate text-micro tabular-nums text-text-muted"
        >{{ rows.length }} of {{ count }} {{ count === 1 ? 'component' : 'components' }} · ran this
        query</span
      >
      <span v-else class="wp-truncate text-micro tabular-nums text-text-muted"
        >{{ count }} {{ count === 1 ? 'component' : 'components' }}{{ capped ? ' listed' : '' }}</span
      >
      <span v-if="!focus" class="ml-auto flex shrink-0 items-center gap-2">
        <span v-if="!small" class="text-small text-text-muted">Sort</span>
        <SegmentedControl
          label="Sort components"
          :model-value="ui.serverPerfSort"
          :options="[
            { value: 'total', label: 'Total' },
            { value: 'order', label: 'Order' },
          ]"
          @update:model-value="ui.setServerPerfSort($event as PerformanceSort)"
        />
      </span>
    </div>

    <p
      v-if="focusNote"
      class="border-b border-border-subtle px-4 py-1.5 text-small leading-4 text-text-secondary"
      data-wp-focus-note
    >
      {{ focusNote }}
    </p>

    <div
      v-if="!focus"
      class="flex flex-col gap-[3px] border-b border-border-subtle px-4 pt-[5px] pb-1.5"
      data-wp-legend
    >
      <span class="flex flex-wrap gap-x-2.5 gap-y-0.5 text-micro text-text-secondary">
        <span v-for="item in LEGEND" :key="item.label" class="inline-flex items-center gap-1"
          ><i class="inline-block h-2 w-2.5" :class="item.swatch" />{{ item.label }}</span
        >
      </span>
      <span class="text-micro leading-[14px] text-text-muted"
        >Phases are measured boundary to boundary and add up to the total; View is measured
        directly and sits inside Render.</span
      >
    </div>

    <p
      v-for="(note, index) in notes"
      :key="`${note.code}-${index}`"
      class="mx-3 my-1.5 flex gap-1.5 rounded-control bg-surface-inset px-2 py-[3px] text-micro leading-[14px] text-text-muted"
      data-wp-companion-note
    >
      <WpIcon name="info" :size="11" class="mt-px" />
      <span>{{ note.reason }}</span>
    </p>

    <p v-if="count === 0" class="px-4 py-2 text-body text-text-secondary">
      No components reported for this request.
    </p>

    <!-- Focused (a query's Details): each component on the shared heading,
         its phases stacked under it. -->
    <template v-else-if="focus">
      <section v-for="row in rows" :key="row.key" :data-wp-perf-key="row.key" data-wp-perf-row>
        <ComponentHeading :name="row.component.name ?? null" :id="row.component.id">
          <template #end>
            <span class="flex items-center gap-1 text-micro text-text-muted"
              ><WpIcon name="memory" :size="11" />Net memory change
              <span class="font-mono text-text-secondary">{{ row.netBytes === null ? '—' : signedBytes(row.netBytes) }}</span></span
            >
            <button
              type="button"
              class="wp-focus flex cursor-default items-center gap-1 text-small text-text-link hover:underline"
              :title="`Open ${row.component.name ?? 'component'} in the Performance tab`"
              data-wp-perf-select
              @click.stop="choose(row)"
            >
              Performance <WpIcon name="arrow" :size="11" />
            </button>
          </template>
        </ComponentHeading>
        <div class="max-w-[440px] px-4 pt-1 pb-1.5">
          <p v-if="row.includesChildren" class="text-micro text-text-muted">incl. children</p>
          <PhaseTable
            :timings="row.component.timings"
            :includes-children="row.includesChildren"
            :queries="row.component.queries"
          />
          <p v-if="validationCount(row) > 0" class="text-micro text-text-muted">
            {{ validationCount(row) }} validation
            {{ validationCount(row) === 1 ? 'entry' : 'entries' }} — shown in the Component detail
          </p>
        </div>
      </section>
    </template>

    <template v-else>
      <div
        class="grid items-center gap-x-2 border-b border-border-subtle px-4 text-micro text-text-muted"
        :class="[grid, small || rail ? 'min-h-5.5 py-1 leading-3' : 'h-5.5 whitespace-nowrap']"
      >
        <span>Component</span><span>Phases</span>
        <span class="text-right">Total (ms){{ !focus && ui.serverPerfSort === 'total' && !small ? ' ↓' : '' }}</span>
        <span class="text-right">Net memory change</span>
      </div>

      <template v-for="row in rows" :key="row.key">
        <div
          class="grid min-h-10 items-center gap-x-2 px-4 py-1.5 text-small whitespace-nowrap"
          :class="[
            grid,
            isSelected(row)
              ? 'bg-surface-selected shadow-[inset_2px_0_0_var(--color-accent)]'
              : selectable
                ? 'hover:bg-surface-hover'
                : '',
          ]"
          :data-wp-perf-key="row.key"
          data-wp-perf-row
          @click="selectable && choose(row)"
        >
          <span class="flex h-6 min-w-0 items-center gap-1.5 font-mono">
            <span
              v-for="level in row.depth"
              :key="level"
              class="mr-1 h-full w-3.5 shrink-0 self-stretch border-r border-border-subtle"
            />
            <button
              v-if="row.children > 0"
              type="button"
              class="wp-focus flex w-3 shrink-0 cursor-default items-center justify-center rounded-badge text-text-muted hover:text-text-primary"
              :aria-expanded="!collapsed.has(row.key)"
              :aria-label="`${collapsed.has(row.key) ? 'Show' : 'Hide'} the children of ${row.component.name ?? 'component'}`"
              @click.stop="ui.toggleServerComponent(row.key)"
            >
              <WpIcon :name="collapsed.has(row.key) ? 'cr' : 'cd'" :size="12" />
            </button>
            <span v-else-if="row.depth === 0" class="w-3 shrink-0" />
            <button
              v-if="selectable || focus"
              type="button"
              class="wp-focus flex min-w-0 cursor-default items-center gap-1.5 text-left"
              :class="focus ? 'text-text-link hover:underline' : ''"
              :aria-current="isSelected(row) ? 'true' : undefined"
              :aria-expanded="inline ? isSelected(row) : undefined"
              :data-wp-row="selectable ? '' : undefined"
              :tabindex="selectable ? nav.tabIndex(row.key) : undefined"
              :title="
                focus
                  ? `Open ${row.component.name ?? 'component'} in the Performance tab`
                  : `${row.component.name ?? 'component'} — show its details`
              "
              data-wp-perf-select
              @click.stop="choose(row)"
            >
              <WpIcon v-if="focus" name="arrow" :size="11" class="shrink-0" />
              <WpIcon v-else name="component" :size="12" class="shrink-0 text-text-muted" />
              <ComponentName :name="row.component.name ?? 'component'" />
              <!-- The id gives way before the name does. -->
              <span
                v-if="row.children > 0"
                class="wp-truncate min-w-0 shrink-[4] font-ui text-micro text-text-muted"
                >{{ row.children }} {{ row.children === 1 ? 'child' : 'children' }}</span
              >
              <span v-else class="wp-truncate min-w-0 shrink-[4] text-micro text-text-muted">{{
                shortId(row.component.id)
              }}</span>
            </button>
            <ComponentName v-else :name="row.component.name ?? 'component'" />
          </span>

          <PhaseBar v-if="row.segments.length > 0" :segments="row.segments" />
          <span v-else class="wp-truncate text-micro text-text-muted" data-wp-timings-unavailable
            >timings unavailable — not reported by the companion for this component</span
          >

          <span class="flex items-baseline justify-end gap-1.5 font-mono">
            <em
              v-if="row.includesChildren && row.totalMs !== null"
              class="font-ui text-micro text-text-muted not-italic"
              >incl. children</em
            >
            <template v-if="row.totalMs !== null">{{ ms2(row.totalMs) }}</template>
            <span v-else class="text-text-muted">—</span>
          </span>
          <span class="text-right font-mono text-text-secondary">{{
            row.netBytes === null ? '—' : signedBytes(row.netBytes)
          }}</span>

        </div>
        <ComponentDetails v-if="inline && isSelected(row)" :data="data" inline :class="INLINE_DETAILS" />
      </template>
    </template>
  </section>
</template>
