<script setup lang="ts">
/**
 * One component's phases, stacked: the bar on the component's own scale,
 * then each phase with its time and share of the total, View indented inside
 * Render, and the Total. The phases add up to the total; View is never added.
 * With the component's query rows, each phase also says how much of it was
 * query time — a large phase with little query time is the component's own PHP.
 * Shared by the Performance tab's Details and the Requests detail.
 */
import { computed } from 'vue';
import type { CompanionQueryRow, CompanionTimings } from '../../../../protocol';
import { ms2, PHASE_LABEL, phaseSegments, queriesByPhase } from '../../viewmodel/server';
import PhaseBar from './PhaseBar.vue';

const props = defineProps<{
  timings: CompanionTimings | undefined;
  /** The component has children in this payload: Render and the total contain theirs. */
  includesChildren?: boolean;
  /** The component's own query rows, to place their time under the phases. */
  queries?: readonly CompanionQueryRow[];
}>();

const byPhase = computed(() => queriesByPhase(props.queries));
const placed = computed(() => Object.keys(byPhase.value).length > 0);
const queries = (n: number): string => `${n} ${n === 1 ? 'query' : 'queries'}`;

const total = computed(() => props.timings?.total_ms);
/** The bar fills the width: it compares phases, not components. */
const segments = computed(() => phaseSegments(props.timings, total.value ?? 0));
const share = (ms: number): string => (total.value ? `${Math.round((ms / total.value) * 100)}%` : '');
</script>

<template>
  <div data-wp-phase-table>
    <p v-if="segments.length === 0" class="py-1 text-small text-text-muted" data-wp-timings-unavailable>
      Timings unavailable — not reported by the companion for this component.
    </p>
    <template v-else>
      <div class="pt-1 pb-1"><PhaseBar :segments="segments" /></div>
      <div class="grid grid-cols-[minmax(0,1fr)_72px_44px] gap-x-3 gap-y-2 py-3 text-small">
        <template v-for="segment in segments" :key="segment.phase">
          <span class="inline-flex min-w-0 flex-wrap items-center gap-1.5" data-wp-phase-line
            ><i class="inline-block h-2 w-2.5 shrink-0" :class="`wp-phase-${segment.phase}`" /><span
              data-wp-phase-name
              >{{ PHASE_LABEL[segment.phase] }}</span
            ><span
              v-if="byPhase[segment.phase]"
              class="min-w-0 text-micro text-text-muted"
              data-wp-phase-queries
              >· {{ queries(byPhase[segment.phase]!.runs) }}
              <b class="font-mono font-normal">{{ ms2(byPhase[segment.phase]!.ms) }}</b> ms</span
            ></span
          >
          <span class="text-right font-mono">{{ ms2(segment.ms) }}</span>
          <span class="text-right font-mono text-text-muted">{{ share(segment.ms) }}</span>
          <template v-if="segment.phase === 'render' && timings?.view_ms !== undefined">
            <span class="inline-flex items-center gap-1.5 pl-4 text-text-secondary" data-wp-view-line
              ><i class="wp-view-swatch inline-block h-2 w-2.5" />View
              <span class="text-micro text-text-muted">inside Render</span></span
            >
            <span class="text-right font-mono text-text-secondary">{{ ms2(timings.view_ms) }}</span>
            <span />
          </template>
        </template>
        <span class="col-span-full mt-0.5 mb-0.5 border-t border-border-subtle" aria-hidden="true" />
        <span class="font-semibold">Total</span>
        <span class="text-right font-mono font-semibold">{{ total === undefined ? '—' : ms2(total) }}</span>
        <span class="text-right font-mono text-text-muted">ms</span>
      </div>
      <p class="pb-1 text-micro leading-[14px] text-text-muted">
        The phases add up to the total; View is measured inside Render and is not added.<template
          v-if="includesChildren"
        >
          Render and the total include the children's lifecycles.</template
        ><template v-if="placed">
          Query time sits under the phase each query first ran in, all its runs counted there<template
            v-if="includesChildren"
            >; it is this component's own, its children's are in theirs</template
          >.</template
        >
      </p>
    </template>
  </div>
</template>
