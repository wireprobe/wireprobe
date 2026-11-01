<script setup lang="ts">
/**
 * The Queries table (M6.3 §1, outcome A — "Columns").
 *
 * One 24px line per query shape: SQL · COUNT · DISTINCT · MEAN · SLOWEST ·
 * FIRST SEEN · PHASE · ORIGIN. A row that carries a label or a withheld
 * reason gets one 22px rule line stating why. Below 640px of its own width
 * the table reflows to two lines per row: the SQL, then a facts line.
 *
 * The panel renders, sorts and labels; it never regroups or recounts — the
 * collector grouped and counted, and only it could keep the numbers exact
 * under its caps. Origin, phase and order describe a shape's FIRST execution
 * and say so. Every cap says it cut, quoting the companion.
 *
 * Shared by the Server tab and the Requests detail (`context`).
 */
import { computed, nextTick, ref } from 'vue';
import type {
  CompanionAcrossEntry,
  CompanionBinding,
  CompanionPayload,
  CompanionQueryRow,
} from '../../../../protocol';
import { useUiStore } from '../../stores/ui';
import {
  bindingsWithheldText,
  isRefusedPayload,
  withheldView,
} from '../../viewmodel/companion';
import {
  acrossLabel,
  acrossMatches,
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
import MaskGlyph from '../ui/MaskGlyph.vue';
import MaskTag from '../ui/MaskTag.vue';
import SegmentedControl from '../ui/SegmentedControl.vue';
import WpIcon from '../ui/WpIcon.vue';
import { useContainerWidth } from '../ui/use-container-width';

const props = withDefaults(
  defineProps<{ data: CompanionPayload; context?: 'server' | 'request' }>(),
  { context: 'server' },
);

const ui = useUiStore();
const masked = computed(() => ui.prefs.maskValues);

/** The table reflows below this many px of its OWN width. */
const REFLOW_WIDTH = 640;
const { width, bind } = useContainerWidth();
const narrow = computed(() => width.value < REFLOW_WIDTH);
const gridCols = computed(() =>
  props.context === 'request'
    ? 'grid-cols-[16px_minmax(0,1fr)_40px_48px_52px_56px_170px]'
    : 'grid-cols-[16px_minmax(0,1fr)_40px_48px_52px_56px_190px]',
);

const sort = computed(() => ui.serverQuerySort);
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
const showAllVariants = ref(new Set<string>());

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

function mountRoot(element: Element | null): void {
  root.value = element as HTMLElement | null;
  bind(element);
}

// --- cell text -------------------------------------------------------------

const tableOf = (row: CompanionQueryRow): string => ('table' in row ? (row.table ?? '') : '');
const mean = (row: CompanionQueryRow): string => ms2(row.time_ms / row.count);

function acrossWithheldText(entry: CompanionAcrossEntry): string | null {
  if (entry.withheld === undefined || entry.table === undefined) return null;
  if (entry.withheld === 'credentials') {
    return `withheld by the companion — framework credential table ${entry.table}`;
  }
  if (entry.withheld === 'app_rule') return `withheld by application rule — table ${entry.table}`;
  return `withheld — table ${entry.table}`;
}

const bindingClass = (value: CompanionBinding): string => {
  if (value === null) return 'italic text-value-null';
  switch (typeof value) {
    case 'number':
      return 'text-value-number';
    case 'boolean':
      return 'text-value-boolean';
    default:
      return 'text-value-string';
  }
};
const bindingText = (value: CompanionBinding): string =>
  typeof value === 'string' ? JSON.stringify(value) : String(value);

const chipClass = (label: RowLabel): string =>
  label.kind === 'n+1'
    ? 'border-status-warning-border bg-status-warning-bg text-status-warning-text'
    : 'border-status-neutral-border bg-status-neutral-bg text-status-neutral-text';

/** Listed variants before the rest fold into one line. */
const VARIANTS_SHOWN = 6;

function variantFold(rowKey: string, row: CompanionQueryRow): { from: number; to: number; once: boolean } | null {
  if (row.withheld !== undefined || showAllVariants.value.has(rowKey)) return null;
  const variants = row.variants;
  if (variants.length <= VARIANTS_SHOWN + 1) return null;
  const rest = variants.slice(VARIANTS_SHOWN);
  return { from: VARIANTS_SHOWN + 1, to: variants.length, once: rest.every((v) => v.count === 1) };
}

/** Why a row has no component: the companion's attribution rule, with
 * examples offered as examples. */
const OUTSIDE_WHY =
  'not attributed to a component — ran while no component was running, such as in middleware, the controller, the layout or the session';

function sortLabel(value: string): void {
  ui.setServerQuerySort(value as QuerySortKey);
}
</script>

<template>
  <section :ref="(el) => mountRoot(el as Element | null)" class="min-w-0" data-wp-queries>
    <!-- Header: what the block is, its totals, and its one grouping rule. -->
    <div
      class="flex h-6.5 shrink-0 items-center gap-2 border-b border-border-subtle px-3 whitespace-nowrap"
    >
      <span class="text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">{{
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
      class="flex min-h-5.5 items-center border-b border-border-subtle px-3 text-micro text-text-muted"
    >
      grouped by SQL text with quoted strings blanked
    </div>

    <!-- The collector disabled itself: a calm statement, not an error. -->
    <div v-if="unavailable" class="px-3 py-2">
      <p class="flex gap-1.5 rounded-control bg-surface-inset px-2 py-[3px] text-micro leading-[14px] text-text-muted">
        <WpIcon name="info" :size="11" class="mt-px" />
        <span
          >Timings and effects are still reported. The companion says:
          {{ unavailable.reason }}.</span
        >
      </p>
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
        class="px-3 py-2 text-body text-text-secondary"
      >
        No queries reported for this request.
      </p>

      <template v-else>
        <!-- Across components: the rollup, above the per-component list. -->
        <div class="border-b border-border-subtle pb-0.5" data-wp-across>
          <component
            :is="across.length > 0 ? 'button' : 'div'"
            :type="across.length > 0 ? 'button' : undefined"
            class="flex h-5.5 w-full items-center gap-2 px-3 text-left text-micro text-text-muted whitespace-nowrap"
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
            <span class="font-semibold uppercase tracking-[0.08em]">Across components</span>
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
                class="wp-focus grid h-6 w-full cursor-default items-center gap-x-2 px-3 text-left font-mono text-small whitespace-nowrap"
                :class="[
                  narrow
                    ? 'grid-cols-[16px_minmax(0,1fr)]'
                    : 'grid-cols-[16px_minmax(0,1fr)_92px_40px_48px_56px]',
                  openAcross.has(index) ? 'bg-surface-selected' : 'hover:bg-surface-hover',
                ]"
                :aria-expanded="openAcross.has(index)"
                data-wp-across-entry
                @click="openAcross = flip(openAcross, index)"
              >
                <WpIcon
                  :name="entry.sql === undefined ? 'lock' : openAcross.has(index) ? 'cd' : 'cr'"
                  :size="12"
                  class="text-text-muted"
                />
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
                class="-mt-0.5 flex gap-2 pr-3 pb-1 pl-[34px] text-micro text-text-muted whitespace-nowrap"
              >
                <span
                  ><b class="font-normal text-text-primary">{{ entry.components }}</b> components ·
                  <b class="font-normal text-text-primary">{{ entry.count }}</b>× ·
                  <b class="font-normal text-text-primary">{{ entry.distinct }}</b> distinct ·
                  <b class="font-normal text-text-primary">{{ ms2(entry.time_ms) }}</b> ms</span
                >
              </p>
              <p
                v-if="acrossLabel(entry) || acrossWithheldText(entry)"
                class="-mt-[3px] flex h-5.5 items-center gap-1.5 pr-3 pl-9 text-small text-text-secondary whitespace-nowrap"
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
                  <span class="wp-truncate">— {{ acrossLabel(entry)!.why }}</span>
                </template>
                <template v-if="acrossWithheldText(entry)">
                  <span
                    class="inline-flex h-4 shrink-0 items-center gap-[3px] rounded-badge border border-status-neutral-border px-[5px] text-micro text-status-neutral-text"
                    ><WpIcon name="lock" :size="9" />withheld</span
                  >
                  <span class="wp-truncate">{{ acrossWithheldText(entry) }}</span>
                </template>
              </p>

              <!-- Opened: the components it ran in, matched by its key against
                   the rows already here — never recounted. -->
              <div
                v-if="openAcross.has(index)"
                class="mr-3 mb-1 ml-10 border-l border-border-subtle pl-2"
                data-wp-across-matches
              >
                <div
                  class="grid h-5 items-center gap-x-2 text-micro font-semibold tracking-[0.06em] text-text-muted uppercase"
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
                    <span class="shrink-0 text-text-muted">{{ match.row.phase ?? '—' }}</span>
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
            class="wp-focus flex h-5.5 w-full cursor-default items-center gap-2 px-3 text-left text-micro text-text-muted whitespace-nowrap hover:text-text-secondary"
            :title="section.kind === 'outside' ? OUTSIDE_WHY : undefined"
            :aria-expanded="!hidden(section.kind)"
            :data-wp-section-toggle="section.kind"
            @click="ui.toggleQuerySection(section.kind)"
          >
            <WpIcon :name="hidden(section.kind) ? 'cr' : 'cd'" :size="12" class="-ml-0.5 shrink-0" />
            <span class="font-semibold uppercase tracking-[0.08em]">{{
              section.kind === 'outside' ? 'Outside components' : 'By component'
            }}</span>
            <span class="tabular-nums">{{ sectionMeta(section) }}</span>
            <span
              v-if="section.kind === 'outside' && section.groups[0]!.truncated"
              class="inline-flex h-4 items-center rounded-badge border border-status-neutral-border px-[5px] text-micro text-status-neutral-text"
              title="The companion cut this list to its cap — the rows shown are the ones it kept"
              >truncated</span
            >
            <span v-if="section.kind === 'outside' && !narrow" class="wp-truncate">· {{ OUTSIDE_WHY }}</span>
          </button>
          <p
            v-if="section.kind === 'outside' && narrow"
            class="-mt-1 px-3 pb-1 text-micro leading-[14px] text-text-muted"
          >
            {{ OUTSIDE_WHY }}
          </p>
          <template v-if="!hidden(section.kind)">
            <div
              v-if="!narrow && section.rows > 0"
              class="grid h-5.5 items-center gap-x-2 border-b border-border-subtle px-3 text-micro font-semibold tracking-[0.06em] text-text-muted uppercase whitespace-nowrap"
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
              <button
                v-if="section.kind === 'components'"
                type="button"
                class="wp-focus flex h-6 w-full cursor-default items-center gap-2 border-t border-border-subtle bg-surface-raised px-3 text-left whitespace-nowrap"
                :aria-expanded="group.rows.length > 0 && !collapsedGroups.has(group.key)"
                :disabled="group.rows.length === 0"
                data-wp-query-group
                @click="collapsedGroups = flip(collapsedGroups, group.key)"
              >
                <WpIcon
                  :name="group.rows.length > 0 && !collapsedGroups.has(group.key) ? 'cd' : 'cr'"
                  :size="12"
                  class="text-text-muted"
                />
                <span class="wp-truncate font-mono text-small font-semibold">{{ group.name }}</span>
                <span v-if="group.componentId" class="font-mono text-micro text-text-muted">{{
                  shortId(group.componentId)
                }}</span>
                <span class="text-micro text-text-muted">{{
                  group.rows.length === 0
                    ? 'ran no queries'
                    : `${group.rows.length} ${group.rows.length === 1 ? 'row' : 'rows'}${group.truncated ? ' listed' : ''}`
                }}</span>
                <span
                  v-if="group.truncated"
                  class="inline-flex h-4 items-center rounded-badge border border-status-neutral-border px-[5px] text-micro text-status-neutral-text"
                  title="The companion cut a list in this component to its cap — the rows shown are the ones it kept"
                  >truncated</span
                >
              </button>

              <template v-if="!collapsedGroups.has(group.key)">
                <template v-for="item in group.rows" :key="item.key">
                  <button
                    type="button"
                    class="wp-focus grid w-full cursor-default items-center gap-x-2 px-3 text-left font-mono text-small whitespace-nowrap"
                    :class="[
                      narrow ? 'grid-cols-[16px_minmax(0,1fr)] gap-y-px pt-1' : `${gridCols} h-6`,
                      openRows.has(item.key) ? 'bg-surface-selected' : 'hover:bg-surface-hover',
                    ]"
                    :aria-expanded="openRows.has(item.key)"
                    :data-wp-row-key="item.key"
                    data-wp-query-row
                    @click="openRows = flip(openRows, item.key)"
                  >
                    <WpIcon
                      :name="item.row.withheld !== undefined ? 'lock' : openRows.has(item.key) ? 'cd' : 'cr'"
                      :size="12"
                      class="text-text-muted"
                    />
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
                        <span class="w-[58px] shrink-0 text-text-muted"
                          >{{ sort === 'order' ? `#${item.row.first_seq} ` : ''
                          }}{{ item.row.phase ?? (sort === 'order' ? 'no phase' : '—') }}</span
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
                      class="col-start-2 wp-truncate pb-1 font-ui text-micro text-text-muted"
                      data-wp-facts-line
                      ><b class="font-normal text-text-primary">{{ item.row.count }}</b>× ·
                      <b class="font-normal text-text-primary">{{ item.row.distinct }}</b> distinct ·
                      <template v-if="item.row.count > 1"
                        >mean <b class="font-normal text-text-primary">{{ mean(item.row) }}</b> · slowest
                        <b class="font-normal text-text-primary">{{ ms2(item.row.max_ms) }}</b> ms</template
                      ><template v-else
                        ><b class="font-normal text-text-primary">{{ ms2(item.row.time_ms) }}</b> ms</template
                      >
                      ·
                      <template v-if="sort === 'order'">#{{ item.row.first_seq }} · </template>
                      <template v-if="originText(item.row.origin) || item.row.phase"
                        >first seen
                        <span class="text-text-secondary"
                          >{{ item.row.phase ?? 'no phase'
                          }}{{ originText(item.row.origin) ? ` · ${originText(item.row.origin)}` : '' }}</span
                        ></template
                      ><template v-else>no origin recorded</template></span
                    >
                  </button>

                  <p
                    v-if="item.label || item.row.withheld !== undefined"
                    class="-mt-[3px] flex h-5.5 items-center gap-1.5 pr-3 text-small text-text-secondary whitespace-nowrap"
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
                      <span class="wp-truncate">— {{ item.label.why }}</span>
                    </template>
                    <template v-if="withheldView(item.row)">
                      <span
                        class="inline-flex h-4 shrink-0 items-center gap-[3px] rounded-badge border border-status-neutral-border px-[5px] text-micro text-status-neutral-text"
                        ><WpIcon name="lock" :size="9" />withheld</span
                      >
                      <span class="wp-truncate">{{ withheldView(item.row)!.text }}</span>
                    </template>
                  </p>

                  <!-- Opened: the variants, each with its own count and time. -->
                  <div
                    v-if="openRows.has(item.key)"
                    class="mr-3 mb-1.5 border-l border-border-subtle pl-2"
                    :class="narrow ? 'ml-[34px]' : 'ml-10'"
                    data-wp-variants
                  >
                    <div
                      class="grid h-5 grid-cols-[minmax(0,1fr)_44px_64px] items-center gap-x-2.5 text-micro font-semibold tracking-[0.06em] text-text-muted uppercase"
                    >
                      <span>Variants · bindings</span><span class="text-right">Count</span
                      ><span class="text-right">Time</span>
                    </div>

                    <div
                      v-if="item.row.withheld !== undefined"
                      class="grid h-5.5 grid-cols-[minmax(0,1fr)_44px_64px] items-center gap-x-2.5 font-mono text-small"
                    >
                      <span class="wp-truncate font-ui italic text-value-stub">{{
                        bindingsWithheldText(item.row)
                      }}</span>
                      <span class="text-right">{{ item.row.count }}</span>
                      <span class="text-right text-text-secondary">{{ ms2(item.row.time_ms) }} ms</span>
                    </div>

                    <template v-else>
                      <template
                        v-for="(variant, v) in variantFold(item.key, item.row)
                          ? item.row.variants.slice(0, 6)
                          : item.row.variants"
                        :key="v"
                      >
                        <div
                          class="grid h-5.5 grid-cols-[minmax(0,1fr)_44px_64px] items-center gap-x-2.5 font-mono text-small"
                          data-wp-variant
                        >
                          <span class="flex min-w-0 items-center gap-1.5">
                            <MaskGlyph v-if="masked" />
                            <span v-else class="wp-truncate"
                              ><template v-for="(binding, b) in variant.bindings" :key="b"
                                ><span v-if="b > 0" class="text-text-muted">, </span
                                ><span :class="bindingClass(binding)">{{ bindingText(binding) }}</span></template
                              ><span v-if="variant.bindings.length === 0" class="text-text-muted"
                                >no bindings</span
                              ><span v-if="variant.truncated" class="italic text-value-stub">
                                [bindings cut by the companion]</span
                              ></span
                            >
                            <span
                              v-if="variant.count >= 2"
                              class="inline-flex h-4 shrink-0 items-center gap-[3px] rounded-control border border-status-neutral-border bg-status-neutral-bg px-[5px] font-ui text-micro text-status-neutral-text"
                              ><WpIcon name="repeat" :size="9" />identical query ran {{ variant.count }}×</span
                            >
                          </span>
                          <span class="text-right">{{ variant.count }}</span>
                          <span class="text-right text-text-secondary">{{ ms2(variant.time_ms) }} ms</span>
                        </div>
                        <p
                          v-if="variant.sample !== undefined"
                          class="pt-0.5 pb-1 font-mono text-micro leading-[14px] [overflow-wrap:anywhere] text-text-secondary"
                        >
                          <span class="font-ui text-text-muted">sample · the statement as it ran · </span
                          ><MaskGlyph v-if="masked" /><template v-else>{{ variant.sample }}</template>
                        </p>
                      </template>
                      <button
                        v-if="variantFold(item.key, item.row)"
                        type="button"
                        class="wp-focus flex h-5.5 cursor-default items-center text-small text-text-muted hover:text-text-primary"
                        @click="showAllVariants = flip(showAllVariants, item.key)"
                      >
                        … {{ item.row.variants.length - 6 }} more variants listed
                        ({{ variantFold(item.key, item.row)!.from }} –
                        {{ variantFold(item.key, item.row)!.to }}){{
                          variantFold(item.key, item.row)!.once ? ', each ran once' : ''
                        }}
                      </button>
                      <p
                        v-if="item.row.variants_truncated"
                        class="my-1 flex gap-1.5 rounded-control bg-surface-inset px-2 py-[3px] text-micro leading-[14px] text-text-muted"
                      >
                        <WpIcon name="info" :size="11" class="mt-px" />
                        <span
                          >{{ item.row.variants.length }} of {{ item.row.distinct }} variants listed —
                          list capped at {{ item.row.variants.length }}, the most executed kept. Counts
                          and times above stay exact ({{ item.row.count }} runs,
                          {{ item.row.distinct }} different values).</span
                        >
                      </p>
                    </template>

                    <p class="flex min-h-5 items-center text-micro text-text-muted [overflow-wrap:anywhere]">
                      <template v-if="item.row.origin"
                        >first seen at {{ item.row.origin.file
                        }}{{ item.row.origin.line !== undefined ? `:${item.row.origin.line}` : ' · no line recorded' }}</template
                      ><template v-else>no origin recorded</template
                      ><template v-if="item.row.phase"> · in {{ item.row.phase }}</template
                      ><template v-if="item.row.connection"> · connection {{ item.row.connection }}</template>
                    </p>
                  </div>
                </template>
              </template>
            </template>
          </template>
        </div>
      </template>
    </template>
  </section>
</template>
