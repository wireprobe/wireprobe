<script setup lang="ts">
/**
 * Details of the selected query: the statement whole, why it is labelled or
 * withheld, then three named disclosures — where it came from, its bindings
 * and samples, and the timing of the component(s) whose lifecycle it ran
 * inside. A query's time is already part of that component's phase time; the
 * note says so, and never adds the two.
 *
 * Drawn in one of two places (`ServerDetail` decides):
 *
 * - `inline`, under the selected row in the list. The row above already names
 *   the query and carries its label, so there is no heading and the label is
 *   not repeated. Supporting detail starts closed, except the bindings of a
 *   row labelled N+1 or repeated — they are the evidence for the label.
 * - beside the list (`rail`), in a short, wide panel, where a block under the
 *   row would open below the fold. It has a column and a scroll of its own,
 *   so it carries a heading and everything starts open.
 *
 * A disclosure the user opened or closed stays that way from row to row.
 *
 * A cross-component entry lists the components it ran in, each a jump to
 * its row. A row outside every component has no component to show: its time
 * belongs to the request alone.
 */
import { computed } from 'vue';
import type { CompanionPayload, CompanionQueryRow } from '../../../../protocol';
import { useUiStore } from '../../stores/ui';
import { statementWithheldWhy, withheldView } from '../../viewmodel/companion';
import { shortId } from '../../viewmodel/format';
import {
  acrossLabel,
  acrossMatches,
  acrossWithheldText,
  lifecyclePhaseLabel,
  ms2,
  originText,
  resolveQuerySelection,
  runPositions,
  selectionComponentIds,
  type RowLabel,
} from '../../viewmodel/server';
import ComponentName from '../ui/ComponentName.vue';
import Disclosure from '../ui/Disclosure.vue';
import MaskTag from '../ui/MaskTag.vue';
import WpIcon from '../ui/WpIcon.vue';
import QueryVariants from './QueryVariants.vue';
import ServerPerformance from './ServerPerformance.vue';

const props = withDefaults(defineProps<{ data: CompanionPayload; rail: boolean; inline?: boolean }>(), { inline: false });

const ui = useUiStore();
const masked = computed(() => ui.prefs.maskValues);

const selection = computed(() =>
  ui.selectedServerQuery?.payload === props.data.id
    ? resolveQuerySelection(props.data, ui.selectedServerQuery.key)
    : null,
);
const componentIds = computed(() => (selection.value ? selectionComponentIds(props.data, selection.value) : []));

const runs = (count: number): string => `${count} ${count === 1 ? 'run' : 'runs'}`;
const mean = (row: CompanionQueryRow): string => ms2(row.time_ms / row.count);
const tableOf = (row: CompanionQueryRow): string => ('table' in row ? (row.table ?? '') : '');

const chipClass = (label: RowLabel): string =>
  label.kind === 'n+1'
    ? 'border-status-warning-border bg-status-warning-bg text-status-warning-text'
    : 'border-status-neutral-border bg-status-neutral-bg text-status-neutral-text';

/** Relates the selection to the Performance rows below it — part of, never added to. */
const focusNote = computed((): string | undefined => {
  const s = selection.value;
  if (s === null) return undefined;
  if (s.kind === 'across') {
    return `${runs(s.entry.count)} · ${ms2(s.entry.time_ms)} ms in total across ${s.entry.components} components — each component's share is counted inside its own total.`;
  }
  const id = s.group.componentId;
  if (id === null) return undefined;
  const component = props.data.components?.find((c) => c.id === id);
  const total = component?.timings?.total_ms;
  const head = `${runs(s.row.count)} · ${ms2(s.row.time_ms)} ms in total`;
  if (total === undefined) return `${head} — this component's timings were not reported.`;
  const withChildren = (props.data.components ?? []).some((c) => c.parent === id);
  return `${head}, counted inside ${s.group.name}'s ${ms2(total)} ms total${withChildren ? ', which includes its children' : ''}.`;
});

const outsideTiming = computed((): string | null => {
  const s = selection.value;
  if (s === null || s.kind !== 'row' || s.group.componentId !== null) return null;
  const duration = props.data.request?.duration_ms;
  return `Ran outside every component, so it is in no component's total — its ${ms2(s.row.time_ms)} ms counts toward the request${duration !== undefined ? `'s ${ms2(duration)} ms` : ''} only.`;
});

function jump(rowKey: string): void {
  ui.showQuerySection('components');
  ui.selectServerQuery(props.data.id, rowKey);
}
</script>

<template>
  <div class="min-w-0" data-wp-query-details>
    <section class="min-w-0 border-b border-border-subtle">
      <div v-if="!inline" class="flex h-6.5 items-center gap-2 border-b border-border-subtle px-4 whitespace-nowrap">
        <WpIcon name="query" :size="13" class="shrink-0 text-kind-server" />
        <span class="text-body font-semibold text-text-primary">Details</span>
        <span v-if="selection?.kind === 'row'" class="wp-truncate text-micro text-text-muted"
          >{{ selection.group.name !== null ? `query · in ${selection.group.name}` : 'query · outside components' }}</span
        >
        <span v-else-if="selection?.kind === 'across'" class="wp-truncate text-micro text-text-muted"
          >statement across {{ selection.entry.components }} components</span
        >
        <MaskTag v-if="masked && selection?.kind === 'row'" />
      </div>

      <p v-if="selection === null" class="px-4 py-2 text-small leading-4 text-text-muted" data-wp-details-empty>
        Select a query to see its variants, sample and origin, and the performance of the component that
        ran it.
      </p>

      <template v-else>
        <!-- The statement, whole: a label over an inset box. -->
        <div class="px-4 pt-3 pb-2" data-wp-details-statement>
          <div class="mb-1 flex h-4 items-center gap-[5px] text-micro whitespace-nowrap text-text-muted">
            <WpIcon name="query" :size="11" class="text-kind-server" />Statement
          </div>
          <p
            v-if="(selection.kind === 'row' ? selection.row.sql : selection.entry.sql) !== undefined"
            class="rounded-control bg-surface-inset px-4 py-3 font-mono text-small leading-[1.65] whitespace-pre-wrap [overflow-wrap:anywhere]"
            data-wp-details-sql
          >
            {{ selection.kind === 'row' ? selection.row.sql : selection.entry.sql }}
          </p>
          <p v-else class="rounded-control bg-surface-inset px-4 py-3 text-small italic text-value-stub">
            statement withheld · table
            <span class="font-mono not-italic">{{
              selection.kind === 'row' ? tableOf(selection.row) : selection.entry.table
            }}</span>
          </p>
        </div>

        <!-- The rule line: why it is labelled, or who withheld it. Inline,
             the row above already carries the label. -->
        <template v-if="selection.kind === 'row'">
          <p
            v-if="selection.label && !inline"
            class="flex items-baseline gap-1.5 px-4 pb-1.5 text-small text-text-secondary"
            data-wp-rule-line
          >
            <span
              class="inline-flex h-4 shrink-0 items-center gap-[3px] rounded-control border px-[5px] text-micro"
              :class="chipClass(selection.label)"
              :data-wp-label="selection.label.kind"
              ><WpIcon :name="selection.label.kind === 'n+1' ? 'warn' : 'repeat'" :size="9" />{{
                selection.label.chip
              }}</span
            >
            <span class="min-w-0">— {{ selection.label.why }}</span>
          </p>
          <p
            v-if="withheldView(selection.row)"
            class="flex items-center gap-1.5 px-4 pb-1 text-small text-text-secondary"
          >
            <WpIcon name="lock" :size="11" class="shrink-0 text-text-muted" data-wp-withheld />
            <span class="min-w-0">{{ withheldView(selection.row)!.text }}</span>
          </p>
        </template>
        <!-- A withheld row without its statement: say why the text is gone too. -->
        <p
          v-if="
            statementWithheldWhy(
              selection.kind === 'row' ? selection.row.withheld : selection.entry.withheld,
              selection.kind === 'row' ? selection.row.sql : selection.entry.sql,
            )
          "
          class="px-4 pb-1 text-small leading-4 text-text-muted"
          data-wp-statement-withheld-why
        >
          {{
            statementWithheldWhy(
              selection.kind === 'row' ? selection.row.withheld : selection.entry.withheld,
              selection.kind === 'row' ? selection.row.sql : selection.entry.sql,
            )
          }}
        </p>
        <p
          v-if="selection.kind === 'across' && acrossWithheldText(selection.entry)"
          class="flex items-center gap-1.5 px-4 pb-1 text-small text-text-secondary"
          data-wp-withheld-line
        >
          <WpIcon name="lock" :size="11" class="shrink-0 text-text-muted" data-wp-withheld />
          <span class="min-w-0">{{ acrossWithheldText(selection.entry) }}</span>
        </p>
        <p
          v-if="selection.kind === 'across' && acrossLabel(selection.entry) && !inline"
          class="flex items-baseline gap-1.5 px-4 pb-1.5 text-small text-text-secondary"
          data-wp-rule-line
        >
          <span
            class="inline-flex h-4 shrink-0 items-center gap-[3px] rounded-control border px-[5px] text-micro"
            :class="chipClass(acrossLabel(selection.entry)!)"
            ><WpIcon :name="acrossLabel(selection.entry)!.kind === 'n+1' ? 'warn' : 'repeat'" :size="9" />{{
              acrossLabel(selection.entry)!.chip
            }}</span
          >
          <span class="min-w-0">— {{ acrossLabel(selection.entry)!.why }}</span>
        </p>

        <!-- The facts, each named. Origin, phase and order are the first execution's. -->
        <Disclosure
          class="mx-4"
          name="query.provenance"
          label="Origin and execution details"
          :default-open="!inline"
          data-wp-query-provenance
        >
          <dl
            class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 pt-1 pb-3 pl-[18px] text-small"
            data-wp-details-facts
          >
            <template v-if="selection.kind === 'row'">
              <dt class="text-text-muted">Component</dt>
              <dd class="min-w-0 font-mono">
                <template v-if="selection.group.name !== null"
                  >{{ selection.group.name }}
                  <span class="text-micro text-text-muted">{{ shortId(selection.group.componentId!) }}</span></template
                >
                <span v-else class="font-ui text-text-secondary">none — outside components</span>
              </dd>
              <dt class="text-text-muted">Runs</dt>
              <dd class="font-mono">{{ selection.row.count }} · {{ selection.row.distinct }} distinct</dd>
              <dt class="text-text-muted">Time</dt>
              <dd class="font-mono">
                {{ ms2(selection.row.time_ms) }} ms total · mean {{ mean(selection.row) }} · slowest
                {{ ms2(selection.row.max_ms) }}
              </dd>
              <dt class="text-text-muted">First seen</dt>
              <dd class="min-w-0 font-mono [overflow-wrap:anywhere]">
                #{{ selection.row.first_seq }} · {{ selection.row.phase ? lifecyclePhaseLabel(selection.row.phase) : 'no phase' }} ·
                {{ originText(selection.row.origin) ?? 'no origin recorded' }}
              </dd>
              <template v-if="runPositions(selection.row)">
                <dt class="text-text-muted">Ran at</dt>
                <dd class="min-w-0 font-mono [overflow-wrap:anywhere]" data-wp-run-positions>
                  {{ runPositions(selection.row) }}
                </dd>
              </template>
              <template v-if="selection.row.connection">
                <dt class="text-text-muted">Connection</dt>
                <dd class="font-mono">{{ selection.row.connection }}</dd>
              </template>
            </template>
            <template v-else>
              <dt class="text-text-muted">Components</dt>
              <dd class="font-mono">{{ selection.entry.components }}</dd>
              <dt class="text-text-muted">Runs</dt>
              <dd class="font-mono">{{ selection.entry.count }} · {{ selection.entry.distinct }} distinct</dd>
              <dt class="text-text-muted">Time</dt>
              <dd class="font-mono">{{ ms2(selection.entry.time_ms) }} ms total</dd>
            </template>
          </dl>
        </Disclosure>

        <!-- The bindings: open from the start on a labelled row, where they
             are what the label is about. -->
        <Disclosure
          v-if="selection.kind === 'row'"
          class="mx-4 mb-1"
          name="query.bindings"
          label="Bindings and samples"
          :default-open="!inline || selection.label !== null"
          data-wp-query-bindings
        >
          <template #meta>
            <template v-if="selection.row.withheld === undefined"
              >· {{ selection.row.variants.length }} listed{{ selection.row.variants_truncated ? ' · capped' : '' }}</template
            >
            <template v-else>· withheld</template>
          </template>
          <QueryVariants
            :key="selection.key"
            class="mb-2 ml-[5px] border-l border-border-subtle pl-3"
            :row="selection.row"
            :masked="masked"
            :footer="false"
          />
        </Disclosure>

        <!-- A cross-component entry: the components it ran in, matched
             against the rows already here — never recounted. -->
        <div v-else class="mx-3 mb-2 border-l border-border-subtle pl-2" data-wp-across-matches>
          <div class="flex h-5 items-center text-micro text-text-muted">
            Ran in · {{ selection.entry.components }} components
          </div>
          <button
            v-for="match in acrossMatches(data, selection.entry)"
            :key="match.rowKey"
            type="button"
            class="wp-focus flex h-5.5 w-full min-w-0 cursor-default items-center gap-1.5 text-left font-mono text-small text-text-link hover:underline"
            :title="`Go to ${match.name}'s row`"
            @click="jump(match.rowKey)"
          >
            <WpIcon name="arrow" :size="11" />
            <ComponentName :name="match.name" />
            <span class="shrink-0 text-micro text-text-muted no-underline"
              >{{ shortId(match.componentId) }}{{ match.parentName ? ` · in ${match.parentName}` : '' }} ·
              {{ match.row.count }}×</span
            >
          </button>
          <p
            v-if="acrossMatches(data, selection.entry).length < selection.entry.components"
            class="flex h-5.5 items-center text-micro text-text-muted"
          >
            {{ acrossMatches(data, selection.entry).length }} of {{ selection.entry.components }} listed in this
            payload — the rest were cut to a cap
          </p>
        </div>
      </template>
    </section>

    <!-- Performance of the component(s) it ran inside. -->
    <Disclosure
      v-if="selection !== null && componentIds.length > 0"
      class="px-4 py-1"
      name="query.timing"
      label="Component timing"
      :default-open="!inline"
      data-wp-query-timing
    >
      <ServerPerformance class="-mx-4" :data="data" :rail="rail" :focus="componentIds" :focus-note="focusNote" />
    </Disclosure>
    <section v-else-if="outsideTiming" class="min-w-0" data-wp-performance-outside>
      <div class="flex h-6.5 items-center gap-2 border-b border-border-subtle px-4">
        <WpIcon name="timing" :size="13" class="shrink-0 text-kind-server" />
        <span class="text-body font-semibold text-text-primary">Performance</span>
      </div>
      <p class="px-4 py-2 text-small leading-4 text-text-secondary">{{ outsideTiming }}</p>
    </section>
  </div>
</template>
