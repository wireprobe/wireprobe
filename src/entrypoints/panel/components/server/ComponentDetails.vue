<script setup lang="ts">
/**
 * The Performance tab's right column (or, narrow, the block under the list):
 * the selected component's numbers, each named. The phases tile the total;
 * View sits inside Render and is never added. A parent's total contains its
 * children's, which are listed with their own totals, never summed.
 *
 * Its queries are listed slowest first, each a jump to its row in the
 * Queries tab.
 */
import { computed } from 'vue';
import type { CompanionPayload } from '../../../../protocol';
import { useUiStore } from '../../stores/ui';
import { shortId } from '../../viewmodel/format';
import {
  componentQueryItems,
  ms2,
  PHASE_LABEL,
  phaseSegments,
  signedBytes,
} from '../../viewmodel/server';
import WpIcon from '../ui/WpIcon.vue';
import PhaseBar from './PhaseBar.vue';

const props = defineProps<{ data: CompanionPayload }>();

const ui = useUiStore();

/** Queries listed here before the rest are left to the Queries tab. */
const QUERY_LINES = 5;

const component = computed(() => {
  const picked = ui.selectedServerComponent;
  if (picked === null || picked.payload !== props.data.id) return null;
  return props.data.components?.find((c) => c.id === picked.id) ?? null;
});

const nameOf = (id: string): string => props.data.components?.find((c) => c.id === id)?.name ?? 'component';

const timings = computed(() => component.value?.timings);
const total = computed(() => timings.value?.total_ms);
/** The bar on this component's own scale: it fills the width. */
const segments = computed(() => phaseSegments(timings.value, total.value ?? 0));

const lifecycle = computed((): string | null => {
  const t = timings.value;
  if (t?.mount_ms !== undefined) return 'mounted in this request';
  if (t?.hydrate_ms !== undefined) return 'restored from its snapshot in this request';
  return null;
});

const parent = computed(() => {
  const id = component.value?.parent;
  if (id === undefined) return null;
  return { id, listed: props.data.components?.some((c) => c.id === id) === true };
});

const children = computed(() =>
  component.value === null ? [] : (props.data.components ?? []).filter((c) => c.parent === component.value!.id),
);

const queryItems = computed(() => (component.value === null ? [] : componentQueryItems(props.data, component.value.id)));
const queryTotals = computed(() =>
  queryItems.value.reduce((sum, item) => ({ runs: sum.runs + item.row.count, ms: sum.ms + item.row.time_ms }), {
    runs: 0,
    ms: 0,
  }),
);

const share = (ms: number): string => (total.value ? `${Math.round((ms / total.value) * 100)}%` : '');

function selectComponent(id: string): void {
  ui.selectServerComponent(props.data.id, id);
}

function openQuery(key: string): void {
  ui.showQuerySection('components');
  ui.selectServerQuery(props.data.id, key);
  ui.setServerDetailTab('queries');
}

function openQueries(): void {
  ui.showQuerySection('components');
  ui.setServerDetailTab('queries');
}
</script>

<template>
  <div class="min-w-0" data-wp-component-details>
    <div class="flex h-6.5 items-center gap-2 border-b border-border-subtle px-3 whitespace-nowrap">
      <span class="text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">Details</span>
      <span v-if="component" class="wp-truncate text-micro text-text-muted"
        >component · {{ component.name ?? 'component' }}</span
      >
    </div>

    <p v-if="component === null" class="px-3 py-2 text-small leading-4 text-text-muted" data-wp-details-empty>
      Select a component to see its phases, memory, parent and children, and the queries it ran.
    </p>

    <template v-else>
      <!-- Who it is. -->
      <dl
        class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 border-b border-border-subtle px-3 py-2 text-small"
        data-wp-component-facts
      >
        <dt class="text-text-muted">Component</dt>
        <dd class="min-w-0 font-mono [overflow-wrap:anywhere]">
          {{ component.name ?? 'component' }}
          <span class="text-micro text-text-muted">{{ component.id }}</span>
        </dd>
        <template v-if="lifecycle">
          <dt class="text-text-muted">Lifecycle</dt>
          <dd>{{ lifecycle }}</dd>
        </template>
        <dt class="text-text-muted">Parent</dt>
        <dd class="min-w-0">
          <button
            v-if="parent?.listed"
            type="button"
            class="wp-focus inline-flex max-w-full min-w-0 cursor-default items-center gap-1.5 font-mono text-text-link hover:underline"
            :title="`Select ${nameOf(parent.id)}`"
            data-wp-component-jump
            @click="selectComponent(parent.id)"
          >
            <WpIcon name="arrow" :size="11" class="shrink-0" />
            <span class="wp-truncate">{{ nameOf(parent.id) }}</span>
            <span class="shrink-0 text-micro text-text-muted">{{ shortId(parent.id) }}</span>
          </button>
          <span v-else-if="parent" class="font-mono"
            >{{ shortId(parent.id) }} <span class="font-ui text-text-muted">— not in this payload</span></span
          >
          <span v-else class="text-text-secondary">none — a root component in this request</span>
        </dd>
        <dt class="text-text-muted">Net memory</dt>
        <dd>
          <span class="font-mono">{{
            component.memory?.net_bytes === undefined ? '—' : signedBytes(component.memory.net_bytes)
          }}</span>
          <span class="text-text-muted">
            · change from its first boundary to its last{{ children.length > 0 ? ', its children included' : '' }}; not a
            peak</span
          >
        </dd>
      </dl>

      <!-- The phases, each named, on this component's own scale. -->
      <section class="border-b border-border-subtle" data-wp-component-phases>
        <div class="flex h-6.5 items-center border-b border-border-subtle px-3">
          <span class="text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">Phases</span>
        </div>
        <p
          v-if="segments.length === 0"
          class="px-3 py-2 text-small text-text-muted"
          data-wp-timings-unavailable
        >
          Timings unavailable — not reported by the companion for this component.
        </p>
        <template v-else>
          <div class="px-3 pt-2 pb-1"><PhaseBar :segments="segments" /></div>
          <div class="grid grid-cols-[minmax(0,1fr)_72px_44px] gap-x-2 px-3 pb-2 text-small">
            <template v-for="segment in segments" :key="segment.phase">
              <span class="inline-flex items-center gap-1.5"
                ><i class="inline-block h-2 w-2.5" :class="`wp-phase-${segment.phase}`" />{{
                  PHASE_LABEL[segment.phase]
                }}</span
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
            <span class="mt-0.5 border-t border-border-subtle pt-0.5 font-semibold">Total</span>
            <span class="mt-0.5 border-t border-border-subtle pt-0.5 text-right font-mono font-semibold">{{
              total === undefined ? '—' : ms2(total)
            }}</span>
            <span class="mt-0.5 border-t border-border-subtle pt-0.5 text-right font-mono text-text-muted">ms</span>
          </div>
          <p class="px-3 pb-2 text-micro leading-[14px] text-text-muted">
            The phases add up to the total; View is measured inside Render and is not added.<template
              v-if="children.length > 0"
            >
              Render and the total include the children's lifecycles.</template
            >
          </p>
        </template>
      </section>

      <!-- Its children, each with its own total: contained, never added. -->
      <section v-if="children.length > 0" class="border-b border-border-subtle" data-wp-component-children>
        <div class="flex h-6.5 items-center gap-2 border-b border-border-subtle px-3">
          <span class="text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">Children</span>
          <span class="text-micro text-text-muted">{{ children.length }} · inside its total</span>
        </div>
        <button
          v-for="child in children"
          :key="child.id"
          type="button"
          class="wp-focus grid h-6 w-full cursor-default grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 px-3 text-left text-small hover:bg-surface-hover"
          :title="`Select ${child.name ?? 'component'}`"
          data-wp-component-jump
          @click="selectComponent(child.id)"
        >
          <span class="flex min-w-0 items-center gap-1.5 font-mono text-text-link"
            ><WpIcon name="arrow" :size="11" class="shrink-0" /><span class="wp-truncate">{{
              child.name ?? 'component'
            }}</span
            ><span class="shrink-0 text-micro text-text-muted">{{ shortId(child.id) }}</span></span
          >
          <span class="font-mono text-text-secondary">{{
            child.timings?.total_ms === undefined ? '—' : `${ms2(child.timings.total_ms)} ms`
          }}</span>
        </button>
      </section>

      <!-- Its queries, slowest first: a child's are the child's own. -->
      <section class="border-b border-border-subtle" data-wp-component-queries>
        <div class="flex h-6.5 items-center gap-2 border-b border-border-subtle px-3 whitespace-nowrap">
          <span class="text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">Queries</span>
          <span v-if="queryItems.length > 0" class="wp-truncate text-micro text-text-muted"
            >{{ queryItems.length }} {{ queryItems.length === 1 ? 'row' : 'rows' }} · {{ queryTotals.runs }}
            {{ queryTotals.runs === 1 ? 'run' : 'runs' }} · {{ ms2(queryTotals.ms) }} ms, inside its
            phases</span
          >
        </div>
        <p v-if="queryItems.length === 0" class="px-3 py-2 text-small text-text-muted">
          No queries attributed to this component{{ children.length > 0 ? ' — its children\'s are their own' : '' }}.
        </p>
        <template v-else>
          <button
            v-for="item in queryItems.slice(0, QUERY_LINES)"
            :key="item.key"
            type="button"
            class="wp-focus grid h-6 w-full cursor-default grid-cols-[14px_minmax(0,1fr)_auto] items-center gap-x-2 px-3 text-left font-mono text-small hover:bg-surface-hover"
            :title="item.row.sql ?? 'statement withheld'"
            data-wp-component-query
            @click="openQuery(item.key)"
          >
            <WpIcon :name="item.row.withheld !== undefined ? 'lock' : 'arrow'" :size="11" class="text-text-muted" />
            <span v-if="item.row.sql !== undefined" class="wp-truncate text-text-link">{{ item.row.sql }}</span>
            <span v-else class="wp-truncate font-ui italic text-value-stub"
              >statement withheld · table {{ 'table' in item.row ? item.row.table : '' }}</span
            >
            <span class="text-micro text-text-muted">{{ item.row.count }}× · {{ ms2(item.row.time_ms) }} ms</span>
          </button>
          <button
            v-if="queryItems.length > QUERY_LINES"
            type="button"
            class="wp-focus flex h-6 w-full cursor-default items-center px-3 text-left text-small text-text-link hover:underline"
            data-wp-component-queries-more
            @click="openQueries"
          >
            {{ queryItems.length - QUERY_LINES }} more in the Queries tab
          </button>
        </template>
      </section>

      <p
        v-if="(component.validation?.length ?? 0) > 0"
        class="border-b border-border-subtle px-3 py-2 text-small text-text-secondary"
      >
        {{ component.validation!.length }} validation
        {{ component.validation!.length === 1 ? 'entry' : 'entries' }} — shown in the Component detail.
      </p>
    </template>
  </div>
</template>
