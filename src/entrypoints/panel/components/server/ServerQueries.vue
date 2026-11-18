<script setup lang="ts">
/**
 * The Queries table (M6.3 §1, outcome A — "Columns").
 *
 * One line per query shape: SQL · COUNT · DISTINCT · MEAN · SLOWEST ·
 * FIRST SEEN · PHASE · ORIGIN. A row that carries a label or a withheld
 * reason gets a rule line stating why. Below 640px of its own width the
 * table reflows to two lines per row: the SQL, then a facts line.
 *
 * In the Server tab (`selectable`) a row is selected and its Details follow,
 * in one of two places:
 *
 * - `inline`: under the row, which opens and closes like a disclosure. The
 *   rows are always the two-line form here — the list reads top to bottom.
 * - otherwise beside the list (`ServerDetail` draws them, in a short, wide
 *   panel): a click selects and nothing opens here.
 *
 * The panel renders, sorts and labels; it never regroups or recounts — the
 * collector grouped and counted, and only it could keep the numbers exact
 * under its caps. Origin, phase and order describe a shape's FIRST execution
 * and say so. Every cap says it cut, quoting the companion.
 *
 * Shared by the Server tab and the Requests detail (`context`).
 */
import { computed, nextTick, ref, watch } from 'vue';
import type { CompanionAcrossEntry, CompanionPayload, CompanionQueryRow } from '../../../../protocol';
import { useUiStore } from '../../stores/ui';
import { isRefusedPayload, withheldView } from '../../viewmodel/companion';
import {
  acrossKey,
  acrossLabel,
  acrossMatches,
  acrossWithheldText,
  lifecyclePhaseLabel,
  ms2,
  originText,
  queriesUnavailable,
  outsideQueryItems,
  queryGroupItems,
  queryNotes,
  type QueryGroupItem,
  type QuerySortKey,
  type RowLabel,
} from '../../viewmodel/server';
import { shortId } from '../../viewmodel/format';
import ComponentHeading from '../ui/ComponentHeading.vue';
import MaskTag from '../ui/MaskTag.vue';
import SegmentedControl from '../ui/SegmentedControl.vue';
import WpIcon from '../ui/WpIcon.vue';
import { useContainerWidth } from '../ui/use-container-width';
import { useListNav } from '../ui/use-list-nav';
import QueryVariants from './QueryVariants.vue';
import QueryDetails from './QueryDetails.vue';

const props = withDefaults(
  defineProps<{
    data: CompanionPayload;
    context?: 'server' | 'request';
    /** The Server tab: a row is selected and its Details follow; otherwise a
     * row expands its variants in place. */
    selectable?: boolean;
    /** With `selectable`: the Details open under the selected row. */
    inline?: boolean;
  }>(),
  { context: 'server', selectable: false, inline: false },
);

const ui = useUiStore();
const masked = computed(() => ui.prefs.maskValues);

/** The table reflows below this many px of its OWN width. */
const REFLOW_WIDTH = 640;
const { width, bind } = useContainerWidth();
const narrow = computed(() => props.inline || width.value < REFLOW_WIDTH);
const sort = computed(() => ui.serverQuerySort);
/** The last column holds phase and origin; under Order it also holds the
 * execution number, in a cell of its own, so it is wider. */
const gridCols = computed(() => {
  const ordered = sort.value === 'order';
  if (props.context === 'request') {
    return ordered
      ? 'grid-cols-[16px_minmax(0,1fr)_40px_48px_52px_56px_210px]'
      : 'grid-cols-[16px_minmax(0,1fr)_40px_48px_52px_56px_170px]';
  }
  return ordered
    ? 'grid-cols-[16px_minmax(0,1fr)_40px_48px_52px_56px_230px]'
    : 'grid-cols-[16px_minmax(0,1fr)_40px_48px_52px_56px_190px]';
});
const groups = computed(() => queryGroupItems(props.data, sort.value));
/** Rows no component owned: a section of their own, after the components. */
const outside = computed(() => outsideQueryItems(props.data, sort.value));
const listed = computed(() => (outside.value ? [...groups.value, outside.value] : groups.value));

interface QuerySection {
  kind: 'components' | 'outside';
  groups: QueryGroupItem[];
  rows: number;
}
const rowCount = (list: QueryGroupItem[]): number => list.reduce((sum, group) => sum + group.rows.length, 0);
const sections = computed<QuerySection[]>(() => {
  const out: QuerySection[] = [];
  if (groups.value.length > 0) out.push({ kind: 'components', groups: groups.value, rows: rowCount(groups.value) });
  if (outside.value) out.push({ kind: 'outside', groups: [outside.value], rows: outside.value.rows.length });
  return out;
});

function sectionMeta(section: QuerySection): string {
  const rows = `${section.rows} ${section.rows === 1 ? 'row' : 'rows'}`;
  if (section.kind === 'outside') return `${rows}${section.groups[0]!.truncated ? ' listed' : ''}`;
  const n = section.groups.length;
  return `${n} ${n === 1 ? 'component' : 'components'} · ${rows}`;
}
const across = computed(() => props.data.request?.queries?.across ?? []);
const notes = computed(() => queryNotes(props.data));
const unavailable = computed(() => queriesUnavailable(props.data));
const refused = computed(() => isRefusedPayload(props.data));
const totals = computed(() => props.data.request?.queries);
const anyRows = computed(() => listed.value.some((group) => group.rows.length > 0));
const componentCount = computed(() => props.data.components?.length ?? 0);

const headerMeta = computed(() => {
  if (unavailable.value) return 'unavailable';
  const t = totals.value;
  if (t === undefined) return null;
  return `${t.count} · ${ms2(t.time_ms)} ms`;
});

// --- presentation state (per mounted block) --------------------------------

const openRows = ref(new Set<string>());
const openAcross = ref(new Set<number>());
const collapsedGroups = ref(new Set<string>());

/** The selection belongs to the payload it was made in. */
const selectedKey = computed(() =>
  props.selectable && ui.selectedServerQuery?.payload === props.data.id ? ui.selectedServerQuery.key : null,
);
const select = (key: string): void => ui.selectServerQuery(props.data.id, key);
/** A click on a row: inline it opens or closes the row; beside, it selects. */
const pick = (key: string): void =>
  ui.selectServerQuery(props.data.id, props.inline && selectedKey.value === key ? null : key);
const isOpen = (key: string): boolean => (props.selectable ? selectedKey.value === key : openRows.value.has(key));
/** Whether a click opens something under the row — what the chevron and
 * `aria-expanded` state. Beside, the row is only current. */
const discloses = computed(() => !props.selectable || props.inline);
/** The selected row's Details, opened under it: a card on the row's text column. */
const INLINE_DETAILS =
  'mt-2 mr-4 mb-5 ml-[34px] overflow-clip rounded-card border border-border-subtle @max-[480px]:mx-2';

const flip = (set: Set<string | number>, key: string | number): Set<never> => {
  const next = new Set(set);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next as Set<never>;
};

const hidden = (section: string): boolean => ui.collapsedQuerySections.includes(section);

const root = ref<HTMLElement | null>(null);

/** Jump from a cross-component line to the row it matched, opened. */
async function jumpTo(groupKey: string, rowKey: string): Promise<void> {
  ui.showQuerySection('components');
  const groupsNext = new Set(collapsedGroups.value);
  groupsNext.delete(groupKey);
  collapsedGroups.value = groupsNext;
  openRows.value = new Set(openRows.value).add(rowKey);
  await nextTick();
  const target = root.value?.querySelector<HTMLElement>(`[data-wp-row-key="${rowKey}"]`);
  target?.scrollIntoView?.({ block: 'nearest' });
  target?.focus();
}

/** A selection — made here, or elsewhere (a jump from Details, or from the
 * Performance tab, which mounts this list fresh) — opens its group and
 * scrolls the row into view. Inline, the Details that opened under the row
 * come into view with it: the row at the top when they are taller than the
 * pane, so arrowing down a docked panel reads each row's Details in turn. */
watch(selectedKey, async (key) => {
  if (key === null) return;
  ui.showQuerySection(key.startsWith('x') ? 'across' : key.startsWith('request:') ? 'outside' : 'components');
  const group = key.includes(':') ? key.slice(0, key.indexOf(':')) : null;
  if (group !== null && collapsedGroups.value.has(group)) {
    const next = new Set(collapsedGroups.value);
    next.delete(group);
    collapsedGroups.value = next;
  }
  await nextTick();
  if (props.inline) root.value?.querySelector<HTMLElement>('[data-wp-query-details]')?.scrollIntoView?.({ block: 'nearest' });
  root.value?.querySelector<HTMLElement>(`[data-wp-row-key="${key}"]`)?.scrollIntoView?.({ block: 'nearest' });
}, { immediate: true });

/**
 * Keyboard (selectable mode): one tab stop, Up/Down/PageUp/PageDown/Home/End
 * move the selection, and the Details follow — under the row, or beside the
 * list. Enter and Space are the row's click. The keys are the rows the
 * template renders, in its order: across entries, then each shown section's
 * open groups — the Nth `[data-wp-row]` is the Nth key.
 */
const navKeys = computed((): string[] => {
  if (!props.selectable) return [];
  const keys: string[] = [];
  if (!hidden('across')) across.value.forEach((_, index) => keys.push(acrossKey(index)));
  for (const section of sections.value) {
    if (hidden(section.kind)) continue;
    for (const group of section.groups) {
      if (!collapsedGroups.value.has(group.key)) for (const item of group.rows) keys.push(item.key);
    }
  }
  return keys;
});
const nav = useListNav({ keys: () => navKeys.value, active: () => selectedKey.value, activate: select });
const rowTab = (key: string): number | undefined => (props.selectable ? nav.tabIndex(key) : undefined);
function onKeydown(event: KeyboardEvent): void {
  if (props.selectable) nav.onKeydown(event);
}

function mountRoot(element: Element | null): void {
  root.value = element as HTMLElement | null;
  bind(element);
}

// --- cell text -------------------------------------------------------------

const tableOf = (row: CompanionQueryRow): string => ('table' in row ? (row.table ?? '') : '');
const mean = (row: CompanionQueryRow): string => ms2(row.time_ms / row.count);

/** Why a row was withheld, under it — only where a row expands its variants.
 * Where it is selected, the lock says it and the Details give the reason. */
const withheldLine = (entry: CompanionAcrossEntry): string | null =>
  props.selectable ? null : acrossWithheldText(entry);
const rowWithheldLine = (row: CompanionQueryRow): string | null =>
  props.selectable ? null : (withheldView(row)?.text ?? null);

const chipClass = (label: RowLabel): string =>
  label.kind === 'n+1'
    ? 'border-status-warning-border bg-status-warning-bg text-status-warning-text'
    : 'border-status-neutral-border bg-status-neutral-bg text-status-neutral-text';

/** Why a row has no component: the companion's attribution rule, with
 * examples offered as examples. */
const OUTSIDE_WHY =
  'not attributed to a component — ran while no component was running, such as in middleware, the controller, the layout or the session';

function sortLabel(value: string): void {
  ui.setServerQuerySort(value as QuerySortKey);
}
</script>

<template>
  <section
    :ref="(el) => mountRoot(el as Element | null)"
    class="@container min-w-0"
    data-wp-queries
    @keydown="onKeydown"
  >
    <!-- Header: what the block is, its totals, and its one grouping rule. -->
    <div
      class="flex h-6.5 shrink-0 items-center gap-2 border-b border-border-subtle px-4 whitespace-nowrap"
    >
      <WpIcon name="query" :size="13" class="shrink-0 text-kind-server" />
      <span class="text-body font-semibold text-text-primary">{{
        context === 'request' ? 'Queries · server' : 'Queries'
      }}</span>
      <span v-if="headerMeta" class="text-micro tabular-nums text-text-muted">{{ headerMeta }}</span>
      <span v-if="!narrow && !unavailable" class="wp-truncate text-micro text-text-muted"
        >· grouped by SQL text with quoted strings blanked</span
      >
      <MaskTag v-if="masked && !unavailable" />
      <span class="ml-auto flex shrink-0 items-center gap-2">
        <span v-if="!narrow" class="text-small text-text-muted">Sort</span>
        <SegmentedControl
          label="Sort queries"
          :model-value="sort"
          :options="[
            { value: 'time', label: 'Time' },
            { value: 'count', label: 'Count' },
            { value: 'order', label: 'Order' },
          ]"
          @update:model-value="sortLabel"
        />
      </span>
    </div>
    <div
      v-if="narrow && !unavailable"
      class="flex min-h-5.5 items-center border-b border-border-subtle px-4 text-micro text-text-muted"
    >
      grouped by SQL text with quoted strings blanked
    </div>

    <!-- The collector disabled itself: a calm statement, not an error. -->
    <div v-if="unavailable" class="px-4 py-2">
      <p class="flex gap-1.5 rounded-control bg-surface-inset px-2 py-[3px] text-micro leading-[14px] text-text-muted">
        <WpIcon name="info" :size="11" class="mt-px" />
        <span
          >Timings and effects are still reported. The companion says:
          {{ unavailable.reason }}.</span
        >
      </p>
      <QueryDetails v-if="inline && selectedKey" :data="data" :rail="false" inline :class="INLINE_DETAILS" />
    </div>

    <template v-else>
      <p
        v-for="(note, index) in notes"
        :key="`${note.code}-${index}`"
        class="mx-3 my-1.5 flex gap-1.5 rounded-control bg-surface-inset px-2 py-[3px] text-micro leading-[14px] text-text-muted"
        data-wp-companion-note
      >
        <WpIcon name="info" :size="11" class="mt-px" />
        <span>Companion note: {{ note.reason }}</span>
      </p>

      <p
        v-if="!anyRows && across.length === 0 && !refused"
        class="px-4 py-2 text-body text-text-secondary"
      >
        No queries reported for this request.
      </p>

      <template v-else>
        <!-- Across components: the rollup, above the per-component list. -->
        <div class="border-b border-border-subtle pb-0.5" data-wp-across>
          <component
            :is="across.length > 0 ? 'button' : 'div'"
            :type="across.length > 0 ? 'button' : undefined"
            class="flex h-5.5 w-full items-center gap-2 px-4 text-left text-micro text-text-muted whitespace-nowrap"
            :class="across.length > 0 ? 'wp-focus cursor-default hover:text-text-secondary' : ''"
            :aria-expanded="across.length > 0 ? !hidden('across') : undefined"
            data-wp-section-toggle="across"
            @click="across.length > 0 && ui.toggleQuerySection('across')"
          >
            <WpIcon
              v-if="across.length > 0"
              :name="hidden('across') ? 'cr' : 'cd'"
              :size="12"
              class="-ml-0.5 shrink-0"
            />
            <span class="font-semibold">Across components</span>
            <span v-if="across.length > 0" class="wp-truncate"
              >{{ across.length }} · statements that ran in more than one component</span
            >
            <span v-else-if="componentCount <= 1" class="wp-truncate"
              >none — a single component ran in this request</span
            >
            <span v-else class="wp-truncate">none — no statement ran in more than one component</span>
          </component>
          <template v-if="!hidden('across')">
            <p
              v-if="data.request?.queries?.across_truncated"
              class="mx-3 mb-1 flex gap-1.5 rounded-control bg-surface-inset px-2 py-[3px] text-micro leading-[14px] text-text-muted"
            >
              <WpIcon name="info" :size="11" class="mt-px" />
              <span
                >List capped at {{ across.length }} — entries past {{ across.length }} are cut, the
                largest kept.</span
              >
            </p>

            <template v-for="(entry, index) in across" :key="`x${index}`">
              <button
                type="button"
                class="wp-focus grid w-full cursor-default items-center gap-x-2 px-4 text-left font-mono text-small whitespace-nowrap"
                :class="[
                  narrow
                    ? 'min-h-8.5 grid-cols-[16px_minmax(0,1fr)] py-[7px]'
                    : 'min-h-8 grid-cols-[16px_minmax(0,1fr)_92px_40px_48px_56px] py-1',
                  (selectable ? selectedKey === acrossKey(index) : openAcross.has(index))
                    ? 'bg-surface-selected'
                    : 'hover:bg-surface-hover',
                  selectable && selectedKey === acrossKey(index) ? 'shadow-[inset_2px_0_0_var(--color-accent)]' : '',
                ]"
                :aria-expanded="!discloses ? undefined : selectable ? selectedKey === acrossKey(index) : openAcross.has(index)"
                :aria-current="selectable && selectedKey === acrossKey(index) ? 'true' : undefined"
                :data-wp-row-key="acrossKey(index)"
                :data-wp-row="selectable ? '' : undefined"
                :tabindex="rowTab(acrossKey(index))"
                data-wp-across-entry
                @click="selectable ? pick(acrossKey(index)) : (openAcross = flip(openAcross, index))"
              >
                <!-- A chevron only where a click opens something under the row. -->
                <WpIcon
                  v-if="entry.sql === undefined || discloses"
                  :name="entry.sql === undefined ? 'lock' : (selectable ? selectedKey === acrossKey(index) : openAcross.has(index)) ? 'cd' : 'cr'"
                  :size="12"
                  class="text-text-muted"
                />
                <span v-else />
                <span v-if="entry.sql !== undefined" class="wp-truncate" :title="entry.sql">{{
                  entry.sql
                }}</span>
                <span v-else class="wp-truncate font-ui italic text-value-stub"
                  >statement withheld · table <span class="font-mono not-italic">{{ entry.table }}</span></span
                >
                <template v-if="!narrow">
                  <span class="wp-truncate text-text-secondary">{{ entry.components }} components</span>
                  <span class="text-right">{{ entry.count }}</span>
                  <span class="text-right">{{ entry.distinct }}</span>
                  <span class="text-right text-text-secondary">{{ ms2(entry.time_ms) }} ms</span>
                </template>
              </button>
              <p
                v-if="narrow"
                class="-mt-0.5 flex gap-2 pr-3 pb-1 pl-[34px] font-mono text-micro text-text-muted whitespace-nowrap"
              >
                <span
                  ><b class="font-normal text-text-primary">{{ entry.components }}</b> components ·
                  <b class="font-normal text-text-primary">{{ entry.count }}</b>× ·
                  <b class="font-normal text-text-primary">{{ entry.distinct }}</b> distinct ·
                  <b class="font-normal text-text-primary">{{ ms2(entry.time_ms) }}</b> ms</span
                >
              </p>
              <p
                v-if="acrossLabel(entry) || withheldLine(entry)"
                class="-mt-[3px] flex min-h-5.5 items-baseline gap-1.5 pr-3 pb-1.5 pl-9 text-small text-text-secondary"
                data-wp-rule-line
              >
                <template v-if="acrossLabel(entry)">
                  <span
                    class="inline-flex h-4 shrink-0 items-center gap-[3px] rounded-control border px-[5px] text-micro"
                    :class="chipClass(acrossLabel(entry)!)"
                    ><WpIcon :name="acrossLabel(entry)!.kind === 'n+1' ? 'warn' : 'repeat'" :size="9" />{{
                      acrossLabel(entry)!.chip
                    }}</span
                  >
                  <span class="min-w-0 [overflow-wrap:anywhere]">— {{ acrossLabel(entry)!.why }}</span>
                </template>
                <template v-if="withheldLine(entry)">
                  <WpIcon name="lock" :size="11" class="shrink-0 text-text-muted" data-wp-withheld />
                  <span class="min-w-0 [overflow-wrap:anywhere]">{{ withheldLine(entry) }}</span>
                </template>
              </p>

              <QueryDetails v-if="inline && selectedKey === acrossKey(index)" :data="data" :rail="false" inline :class="INLINE_DETAILS" />

              <!-- Opened: the components it ran in, matched by its key against
                   the rows already here — never recounted. -->
              <div
                v-if="!selectable && openAcross.has(index)"
                class="mr-3 mb-1 ml-10 border-l border-border-subtle pl-2"
                data-wp-across-matches
              >
                <div
                  class="grid h-5 items-center gap-x-2 text-micro text-text-muted"
                  :class="narrow ? 'grid-cols-[minmax(0,1fr)_40px_48px]' : 'grid-cols-[minmax(0,1fr)_40px_48px_200px]'"
                >
                  <span class="wp-truncate">Ran in · {{ entry.components }} components</span>
                  <span class="text-right">Count</span><span class="text-right">Distinct</span>
                  <span v-if="!narrow" class="wp-truncate">First seen · phase · origin</span>
                </div>
                <div
                  v-for="match in acrossMatches(data, entry)"
                  :key="match.rowKey"
                  class="grid h-5.5 items-center gap-x-2 font-mono text-small"
                  :class="narrow ? 'grid-cols-[minmax(0,1fr)_40px_48px]' : 'grid-cols-[minmax(0,1fr)_40px_48px_200px]'"
                >
                  <button
                    type="button"
                    class="wp-focus flex min-w-0 cursor-default items-center gap-1.5 text-left text-text-link hover:underline"
                    :title="`Go to ${match.name}'s row`"
                    @click="jumpTo(match.groupKey, match.rowKey)"
                  >
                    <WpIcon name="arrow" :size="11" />
                    <span class="wp-truncate">{{ match.name }}</span>
                    <span class="shrink-0 text-micro text-text-muted no-underline"
                      >{{ shortId(match.componentId)
                      }}{{ match.parentName ? ` · in ${match.parentName}` : '' }}</span
                    >
                  </button>
                  <span class="text-right">{{ match.row.count }}</span>
                  <span class="text-right">{{ match.row.distinct }}</span>
                  <span v-if="!narrow" class="flex min-w-0 gap-1 text-text-secondary">
                    <span class="shrink-0 text-text-muted">{{ match.row.phase ? lifecyclePhaseLabel(match.row.phase) : '—' }}</span>
                    <span
                      v-if="originText(match.row.origin)"
                      dir="rtl"
                      class="wp-truncate text-left"
                      :title="originText(match.row.origin)!"
                      ><bdi dir="ltr">{{ originText(match.row.origin) }}</bdi></span
                    >
                    <span v-else class="text-text-muted">no origin recorded</span>
                  </span>
                </div>
                <p
                  v-if="acrossMatches(data, entry).length < entry.components"
                  class="flex h-5.5 items-center text-micro text-text-muted"
                >
                  {{ acrossMatches(data, entry).length }} of {{ entry.components }} listed in this
                  payload — the rest were cut to a cap
                </p>
              </div>
            </template>
          </template>
        </div>

        <!-- By component, then Outside components: peers of "Across
             components", each with its own header and column header. -->
        <div
          v-for="section in sections"
          :key="section.kind"
          :class="section.kind === 'outside' ? 'mt-1 border-t border-border-subtle' : ''"
          :data-wp-by-component="section.kind === 'components' ? '' : undefined"
          :data-wp-outside="section.kind === 'outside' ? '' : undefined"
        >
          <button
            type="button"
            class="wp-focus flex h-5.5 w-full cursor-default items-center gap-2 px-4 text-left text-micro text-text-muted whitespace-nowrap hover:text-text-secondary"
            :title="section.kind === 'outside' ? OUTSIDE_WHY : undefined"
            :aria-expanded="!hidden(section.kind)"
            :data-wp-section-toggle="section.kind"
            @click="ui.toggleQuerySection(section.kind)"
          >
            <WpIcon :name="hidden(section.kind) ? 'cr' : 'cd'" :size="12" class="-ml-0.5 shrink-0" />
            <span class="font-semibold">{{
              section.kind === 'outside' ? 'Outside components' : 'By component'
            }}</span>
            <span class="tabular-nums">{{ sectionMeta(section) }}</span>
            <span
              v-if="section.kind === 'outside' && section.groups[0]!.truncated"
              class="inline-flex shrink-0 items-center gap-1 text-status-warning-text"
              title="The companion cut this list to its cap — the rows shown are the ones it kept"
              data-wp-truncated
              ><WpIcon name="warn" :size="10" />truncated</span
            >
            <span v-if="section.kind === 'outside' && !narrow" class="wp-truncate">· {{ OUTSIDE_WHY }}</span>
          </button>
          <p
            v-if="section.kind === 'outside' && narrow"
            class="-mt-1 px-4 pb-1 text-micro leading-[14px] text-text-muted"
          >
            {{ OUTSIDE_WHY }}
          </p>
          <template v-if="!hidden(section.kind)">
            <div
              v-if="!narrow && section.rows > 0"
              class="grid h-5.5 items-center gap-x-2 border-b border-border-subtle px-4 text-micro text-text-muted whitespace-nowrap"
              :class="gridCols"
            >
              <span /><span>SQL</span><span class="text-right">Count</span
              ><span class="text-right">Distinct</span><span class="text-right">Mean</span
              ><span class="text-right">Slowest</span>
              <span class="wp-truncate">{{
                sort === 'order' ? 'First seen · # · phase · origin' : 'First seen · phase · origin'
              }}</span>
            </div>

            <template v-for="group in section.groups" :key="group.key">
              <!-- Each component's queries open on the shared component heading;
                   the band is the group's toggle. -->
              <ComponentHeading
                v-if="section.kind === 'components'"
                :name="group.name"
                :id="group.componentId ?? null"
                :what="group.rows.length === 0 ? 'ran no queries' : 'queries it ran'"
                :expanded="group.rows.length > 0 && !collapsedGroups.has(group.key)"
                :disabled="group.rows.length === 0"
                data-wp-query-group
                @toggle="collapsedGroups = flip(collapsedGroups, group.key)"
              >
                <template v-if="group.rows.length > 0" #end>
                  <span
                    v-if="group.truncated"
                    class="inline-flex shrink-0 items-center gap-1 text-micro text-status-warning-text"
                    title="The companion cut a list in this component to its cap — the rows shown are the ones it kept"
                    data-wp-truncated
                    ><WpIcon name="warn" :size="10" />truncated</span
                  >
                  <span class="shrink-0 text-micro text-text-muted" data-wp-group-rows
                    >{{ group.rows.length }} {{ group.rows.length === 1 ? 'row' : 'rows' }}{{ group.truncated ? ' listed' : '' }}</span
                  >
                </template>
              </ComponentHeading>

              <template v-if="!collapsedGroups.has(group.key)">
                <template v-for="item in group.rows" :key="item.key">
                  <button
                    type="button"
                    class="wp-focus grid w-full cursor-default items-center gap-x-2 px-4 text-left font-mono text-small whitespace-nowrap"
                    :class="[
                      narrow ? 'min-h-8.5 grid-cols-[16px_minmax(0,1fr)] gap-y-px py-[7px]' : `${gridCols} min-h-8 py-1`,
                      isOpen(item.key) ? 'bg-surface-selected' : 'hover:bg-surface-hover',
                      selectable && isOpen(item.key) ? 'shadow-[inset_2px_0_0_var(--color-accent)]' : '',
                    ]"
                    :aria-expanded="discloses ? isOpen(item.key) : undefined"
                    :aria-current="selectable && isOpen(item.key) ? 'true' : undefined"
                    :data-wp-row-key="item.key"
                    :data-wp-row="selectable ? '' : undefined"
                    :tabindex="rowTab(item.key)"
                    data-wp-query-row
                    @click="selectable ? pick(item.key) : (openRows = flip(openRows, item.key))"
                  >
                    <WpIcon
                      v-if="item.row.withheld !== undefined || discloses"
                      :name="item.row.withheld !== undefined ? 'lock' : isOpen(item.key) ? 'cd' : 'cr'"
                      :size="12"
                      class="text-text-muted"
                    />
                    <span v-else />
                    <span v-if="item.row.sql !== undefined" class="wp-truncate" :title="item.row.sql">{{
                      item.row.sql
                    }}</span>
                    <span v-else class="wp-truncate font-ui italic text-value-stub"
                      >statement withheld · table
                      <span class="font-mono not-italic">{{ tableOf(item.row) }}</span></span
                    >
                    <template v-if="!narrow">
                      <span class="text-right" :class="sort === 'count' ? 'font-semibold' : ''">{{
                        item.row.count
                      }}</span>
                      <span class="text-right">{{ item.row.distinct }}</span>
                      <span class="text-right text-text-secondary">{{ mean(item.row) }}</span>
                      <span class="text-right text-text-secondary">{{ ms2(item.row.max_ms) }}</span>
                      <span class="flex min-w-0 items-center gap-1.5 text-text-secondary">
                        <span
                          v-if="sort === 'order'"
                          class="w-[30px] shrink-0 overflow-hidden text-right text-text-muted"
                          data-wp-first-seq
                          >#{{ item.row.first_seq }}</span
                        >
                        <span class="w-[62px] shrink-0 overflow-hidden text-ellipsis text-text-muted" data-wp-phase
                          >{{ item.row.phase ? lifecyclePhaseLabel(item.row.phase) : sort === 'order' ? 'no phase' : '—' }}</span
                        >
                        <span
                          v-if="originText(item.row.origin)"
                          dir="rtl"
                          class="wp-truncate text-left"
                          :title="`first seen at ${originText(item.row.origin)}`"
                          ><bdi dir="ltr">{{ originText(item.row.origin) }}</bdi></span
                        >
                        <span v-else class="wp-truncate text-text-muted">no origin recorded</span>
                      </span>
                    </template>
                    <!-- Narrow: the facts line under the SQL. -->
                    <span
                      v-else
                      class="col-start-2 wp-truncate pb-1 text-micro text-text-muted"
                      data-wp-facts-line
                      ><b class="font-normal text-text-primary">{{ item.row.count }}</b>× ·
                      <b class="font-normal text-text-primary">{{ item.row.distinct }}</b> distinct ·
                      <template v-if="item.row.count > 1"
                        >total <b class="font-normal text-text-primary">{{ ms2(item.row.time_ms) }}</b> ms · mean <b class="font-normal text-text-primary">{{ mean(item.row) }}</b> · slowest
                        <b class="font-normal text-text-primary">{{ ms2(item.row.max_ms) }}</b> ms</template
                      ><template v-else
                        ><b class="font-normal text-text-primary">{{ ms2(item.row.time_ms) }}</b> ms</template
                      >
                      ·
                      <template v-if="sort === 'order'"><span data-wp-first-seq>#{{ item.row.first_seq }}</span> · </template>
                      <template v-if="originText(item.row.origin) || item.row.phase"
                        >first seen
                        <span class="text-text-secondary"
                          ><span data-wp-phase>{{ item.row.phase ? lifecyclePhaseLabel(item.row.phase) : 'no phase' }}</span>{{ originText(item.row.origin) ? ` · ${originText(item.row.origin)}` : '' }}</span
                        ></template
                      ><template v-else><template v-if="sort === 'order'"><span data-wp-phase>no phase</span> · </template>no origin recorded</template></span
                    >
                  </button>

                  <p
                    v-if="item.label || rowWithheldLine(item.row)"
                    class="-mt-[3px] flex min-h-5.5 items-baseline gap-1.5 pr-3 pb-1.5 text-small text-text-secondary"
                    :class="narrow ? 'pl-[34px]' : 'pl-9'"
                    data-wp-rule-line
                  >
                    <template v-if="item.label">
                      <span
                        class="inline-flex h-4 shrink-0 items-center gap-[3px] rounded-control border px-[5px] text-micro"
                        :class="chipClass(item.label)"
                        :data-wp-label="item.label.kind"
                        ><WpIcon :name="item.label.kind === 'n+1' ? 'warn' : 'repeat'" :size="9" />{{
                          item.label.chip
                        }}</span
                      >
                      <span class="min-w-0 [overflow-wrap:anywhere]">— {{ item.label.why }}</span>
                    </template>
                    <template v-if="rowWithheldLine(item.row)">
                      <WpIcon name="lock" :size="11" class="shrink-0 text-text-muted" data-wp-withheld />
                      <span class="min-w-0 [overflow-wrap:anywhere]">{{ rowWithheldLine(item.row) }}</span>
                    </template>
                  </p>

                  <QueryDetails v-if="inline && isOpen(item.key)" :data="data" :rail="false" inline :class="INLINE_DETAILS" />

                  <!-- Opened: the variants, each with its own count and time. -->
                  <QueryVariants
                    v-if="!selectable && openRows.has(item.key)"
                    class="mr-3 mb-1.5 border-l border-border-subtle pl-2"
                    :class="narrow ? 'ml-[34px]' : 'ml-10'"
                    :row="item.row"
                    :masked="masked"
                  />
                </template>
              </template>
            </template>
          </template>
        </div>
      </template>
    </template>
  </section>
</template>
