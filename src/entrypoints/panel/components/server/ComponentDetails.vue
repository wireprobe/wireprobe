<script setup lang="ts">
/**
 * Details of the component selected in the Performance tab — under its row
 * (`inline`, no heading: the row above names it), or beside the list in a
 * short, wide panel: the selected component's numbers, each named. The phases tile the total;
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
import { componentQueryItems, ms2, signedBytes } from '../../viewmodel/server';
import WpIcon from '../ui/WpIcon.vue';
import PhaseTable from './PhaseTable.vue';

const props = withDefaults(defineProps<{ data: CompanionPayload; inline?: boolean }>(), { inline: false });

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

function selectComponent(id: string): void {
  ui.selectServerComponent(props.data.id, id);
}

/** Links to the Queries sub-tab: steps of the header's history, so Back
 * returns here with this component still selected. */
function openQuery(key: string): void {
  ui.openServerQuery(props.data.id, key);
}

function openQueries(): void {
  ui.openServerQuery(props.data.id, null);
}
</script>

<template>
  <div class="min-w-0" data-wp-component-details>
    <div v-if="!inline" class="flex h-6.5 items-center gap-2 border-b border-border-subtle px-4 whitespace-nowrap">
      <WpIcon name="component" :size="13" class="shrink-0 text-text-muted" />
      <span class="text-body font-semibold text-text-primary">Details</span>
      <span v-if="component" class="wp-truncate text-micro text-text-muted"
        >component · {{ component.name ?? 'component' }}</span
      >
    </div>

    <p v-if="component === null" class="px-4 py-2 text-small leading-4 text-text-muted" data-wp-details-empty>
      Select a component to see its phases, memory, parent and children, and the queries it ran.
    </p>

    <template v-else>
      <!-- Who it is. -->
      <dl
        class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 border-b border-border-subtle px-4 py-2 text-small"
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
        <div class="flex h-6.5 items-center gap-2 border-b border-border-subtle px-4">
          <WpIcon name="timing" :size="13" class="shrink-0 text-kind-server" />
          <span class="text-body font-semibold text-text-primary">Phases</span>
        </div>
        <PhaseTable
          class="px-4 pt-1"
          :timings="timings"
          :includes-children="children.length > 0"
          :queries="component?.queries"
        />
      </section>

      <!-- Its children, each with its own total: contained, never added. -->
      <section v-if="children.length > 0" class="border-b border-border-subtle" data-wp-component-children>
        <div class="flex h-6.5 items-center gap-2 border-b border-border-subtle px-4">
          <WpIcon name="component" :size="13" class="shrink-0 text-text-muted" />
          <span class="text-body font-semibold text-text-primary">Children</span>
          <span class="text-micro text-text-muted">{{ children.length }} · inside its total</span>
        </div>
        <button
          v-for="child in children"
          :key="child.id"
          type="button"
          class="wp-focus grid h-6 w-full cursor-default grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 px-4 text-left text-small hover:bg-surface-hover"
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
        <div class="flex h-6.5 items-center gap-2 border-b border-border-subtle px-4 whitespace-nowrap">
          <WpIcon name="query" :size="13" class="shrink-0 text-kind-server" />
          <span class="text-body font-semibold text-text-primary">Queries</span>
          <span v-if="queryItems.length > 0" class="wp-truncate text-micro text-text-muted"
            >{{ queryItems.length }} {{ queryItems.length === 1 ? 'row' : 'rows' }} · {{ queryTotals.runs }}
            {{ queryTotals.runs === 1 ? 'run' : 'runs' }} · {{ ms2(queryTotals.ms) }} ms, inside its
            phases</span
          >
        </div>
        <p v-if="queryItems.length === 0" class="px-4 py-2 text-small text-text-muted">
          No queries attributed to this component{{ children.length > 0 ? ' — its children\'s are their own' : '' }}.
        </p>
        <template v-else>
          <button
            v-for="item in queryItems.slice(0, QUERY_LINES)"
            :key="item.key"
            type="button"
            class="wp-focus grid h-6 w-full cursor-default grid-cols-[14px_minmax(0,1fr)_auto] items-center gap-x-2 px-4 text-left font-mono text-small hover:bg-surface-hover"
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
            class="wp-focus flex h-6 w-full cursor-default items-center px-4 text-left text-small text-text-link hover:underline"
            data-wp-component-queries-more
            @click="openQueries"
          >
            {{ queryItems.length - QUERY_LINES }} more in the Queries tab
          </button>
        </template>
      </section>

      <p
        v-if="(component.validation?.length ?? 0) > 0"
        class="border-b border-border-subtle px-4 py-2 text-small text-text-secondary"
      >
        {{ component.validation!.length }} validation
        {{ component.validation!.length === 1 ? 'entry' : 'entries' }} — shown in the Component detail.
      </p>
    </template>
  </div>
</template>
