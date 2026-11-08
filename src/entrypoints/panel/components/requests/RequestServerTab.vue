<script setup lang="ts">
/**
 * The Requests detail's Server sub-tab (M6.5 R4, outcome B modernized): each
 * component's stacked phases, net memory and server effects, as the companion
 * measured them, and a SUMMARY of the request's queries with a link to the
 * Server tab, which stays the one place a query is read in full. Paired by the
 * request id the payload carries; a payload that left the Server list is said
 * to be gone rather than linked.
 */
import { computed } from 'vue';
import type { CompanionDataEvent } from '../../../../protocol';
import { useUiStore } from '../../stores/ui';
import { shortId } from '../../viewmodel/format';
import type { QuerySummary } from '../../viewmodel/request-detail';
import { ms2, signedBytes } from '../../viewmodel/server';
import PhaseTable from '../server/PhaseTable.vue';
import WpIcon from '../ui/WpIcon.vue';
import { RAIL_BESIDE_WIDTH, useContainerWidth } from '../ui/use-container-width';
import type { IconName } from '../ui/icons';

const props = defineProps<{
  companion: CompanionDataEvent | null;
  queries: QuerySummary | null;
  /** The Server list row for this payload, or null once it has left the list. */
  serverKey: string | null;
}>();
const ui = useUiStore();

const { width, bind } = useContainerWidth();
const railBeside = computed(() => width.value >= RAIL_BESIDE_WIDTH - 200);

const components = computed(() => props.companion?.data.components ?? []);
const hasChildren = (id: string): boolean => components.value.some((c) => c.parent === id);
const notes = computed(() => props.companion?.data.notes ?? []);
const request = computed(() => props.companion?.data.request);

const EFFECT_ICON: Record<string, IconName> = { job: 'job', mail: 'mail', notification: 'notify' };
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
</script>

<template>
  <p v-if="!companion" class="px-3 py-2 text-body text-text-muted" data-wp-no-companion-data>
    no companion data for this request
  </p>
  <div v-else :ref="(el) => bind(el as Element | null)" class="flex min-h-0 flex-1" :class="railBeside ? '' : 'flex-col overflow-auto'" data-wp-request-server>
    <section class="min-w-0" :class="railBeside ? 'flex-1 overflow-auto' : 'shrink-0'">
      <p v-if="components.length === 0" class="px-3 py-2 text-small text-text-muted">No components reported for this request.</p>
      <article v-for="component in components" :key="component.id" class="border-b border-border-subtle">
        <div class="flex h-6.5 items-center gap-2 bg-kind-server-tint px-3 whitespace-nowrap">
          <WpIcon name="timing" :size="13" class="text-kind-server" />
          <span class="wp-truncate font-mono text-body font-semibold">{{ component.name ?? 'component' }}</span>
          <span class="font-mono text-micro text-text-muted">{{ shortId(component.id) }}</span>
          <span class="text-micro text-text-muted">· timing as the companion measured it</span>
          <span class="flex-1" />
          <template v-if="component.memory?.net_bytes !== undefined">
            <WpIcon name="memory" :size="11" class="text-text-muted" />
            <span class="text-micro text-text-muted">Net memory change</span>
            <span class="font-mono text-small text-text-secondary">{{ signedBytes(component.memory.net_bytes) }}</span>
          </template>
        </div>
        <div class="max-w-[480px] px-3 pt-1">
          <PhaseTable :timings="component.timings" :includes-children="hasChildren(component.id)" :queries="component.queries" />
        </div>
        <div class="px-3 pb-2" data-wp-server-effects>
          <p v-if="(component.effects ?? []).length === 0" class="flex items-center gap-1.5 text-micro text-text-muted">
            <WpIcon name="job" :size="11" /><WpIcon name="mail" :size="11" /><WpIcon name="notify" :size="11" />Server effects · none — no jobs, mail or
            notifications reported.
          </p>
          <p v-for="(effect, e) in component.effects ?? []" :key="e" class="flex h-5.5 items-center gap-2 text-small whitespace-nowrap">
            <WpIcon :name="EFFECT_ICON[effect.type] ?? 'server'" :size="12" class="text-kind-server" />
            <span class="w-[82px] shrink-0 text-micro text-text-muted">{{ effect.type }}</span>
            <span class="wp-truncate font-mono">{{ effect.name }}</span>
            <template v-if="effect.queue !== undefined"
              ><span class="text-micro text-text-muted">queue</span><span class="font-mono text-text-secondary">{{ effect.queue }}</span></template
            >
          </p>
        </div>
      </article>
    </section>

    <aside class="flex shrink-0 flex-col" :class="railBeside ? 'w-[340px] overflow-auto border-l border-border-subtle' : 'border-t border-border-subtle'" data-wp-query-summary>
      <div class="flex h-6.5 items-center gap-2 bg-kind-server-tint px-3">
        <WpIcon name="query" :size="12" class="text-kind-server" />
        <span class="text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">Queries</span>
        <span class="text-micro text-text-muted">summary · the full list lives in the Server tab</span>
      </div>
      <div class="flex flex-col gap-2 px-3 py-2">
        <p v-if="queries" class="flex flex-wrap items-baseline gap-x-2">
          <span class="font-mono text-title font-semibold text-kind-server">{{ plural(queries.count, 'query', 'queries') }}</span>
          <span class="font-mono text-body text-text-secondary">{{ ms2(queries.timeMs) }} ms</span>
          <span v-if="request?.duration_ms !== undefined" class="text-micro text-text-muted">· request {{ ms2(request.duration_ms) }} ms</span>
        </p>
        <p v-else class="text-small text-text-muted">No queries reported for this request.</p>
        <p v-if="queries" class="flex flex-wrap items-center gap-1.5">
          <span v-if="queries.nPlusOne" class="inline-flex h-4 items-center gap-1 rounded-control border border-status-warning-border bg-status-warning-bg px-1.5 text-micro text-status-warning-text"
            ><WpIcon name="warn" :size="10" />{{ queries.nPlusOne }} N+1 suspected</span
          >
          <span v-if="queries.repeated" class="inline-flex h-4 items-center gap-1 rounded-control border border-status-neutral-border bg-status-neutral-bg px-1.5 text-micro text-status-neutral-text"
            ><WpIcon name="repeat" :size="10" />{{ plural(queries.repeated, 'repeated query', 'repeated queries') }}</span
          >
          <span v-if="queries.withheld" class="inline-flex h-4 items-center gap-1 rounded-control border border-status-neutral-border bg-status-neutral-bg px-1.5 text-micro text-status-neutral-text"
            ><WpIcon name="lock" :size="10" />{{ plural(queries.withheld, 'row') }} withheld</span
          >
          <span v-if="!queries.nPlusOne" class="text-micro text-text-muted">no N+1 suspected</span>
        </p>
        <p v-for="(note, n) in notes" :key="n" class="flex gap-1.5 rounded-control bg-surface-inset px-2 py-[3px] text-micro leading-[14px] text-text-muted">
          <WpIcon name="info" :size="11" class="mt-px" />Companion note: {{ note.reason }}
        </p>
        <template v-if="serverKey">
          <button
            type="button"
            class="wp-focus inline-flex h-5.5 w-fit cursor-default items-center gap-1.5 rounded-control border border-border-strong bg-surface-panel px-2 text-small text-text-secondary hover:bg-surface-hover"
            data-wp-open-in-server
            @click="ui.openServerPayload(serverKey)"
          >
            Open in Server <WpIcon name="arrow" :size="11" />
          </button>
          <span class="text-micro text-text-muted">Opens this request's payload in the Server tab, selected.</span>
        </template>
        <p v-else class="text-micro text-text-muted" data-wp-server-gone>payload no longer in the Server list</p>
      </div>
    </aside>
  </div>
</template>
