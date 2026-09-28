<script setup lang="ts">
/**
 * Queries block in the Requests detail (M6.1) — in-house and PROVISIONAL.
 *
 * It exists to prove the pipe: a companion payload read from this request's
 * response, rendered through the existing tokens. The query row's anatomy is
 * owned by the Server view's design round and this block is rebuilt to that
 * outcome — so it deliberately carries none of what that round decides: no
 * "N+1 suspected" or "repeated query" labels, no cross-component block, no
 * origin or phase, no sorting.
 *
 * Rows render exactly what the collector sent: `count` executions over
 * `distinct` identical-query groups, total and slowest time. The panel never
 * regroups or recounts them.
 */
import { computed, ref } from 'vue';
import type { CompanionDataEvent } from '../../../protocol';
import CalloutBanner from './ui/CalloutBanner.vue';
import WpIcon from './ui/WpIcon.vue';
import { duration, shortId } from '../viewmodel/format';
import { isRefusedPayload, queryGroups } from '../viewmodel/companion';

const props = defineProps<{ data: CompanionDataEvent }>();

const refused = computed(() => isRefusedPayload(props.data.data));
const refusal = computed(
  () => props.data.data.notes?.find((note) => note.code === 'payload_oversized')?.reason ?? '',
);
const groups = computed(() => queryGroups(props.data.data));
const summary = computed(() => props.data.data.request?.queries);

/** Expanded rows, by row key — presentation state only, per request. */
const open = ref(new Set<string>());
function toggle(key: string): void {
  const next = new Set(open.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  open.value = next;
}
</script>

<template>
  <div data-wp-queries class="mt-3">
    <p class="flex items-baseline gap-2">
      <span class="text-micro font-semibold uppercase tracking-[0.08em] text-text-secondary"
        >Queries · server</span
      >
      <span v-if="summary" class="font-mono text-micro tabular-nums text-text-muted"
        >{{ summary.count }} {{ summary.count === 1 ? 'query' : 'queries' }} ·
        {{ duration(summary.time_ms) }}</span
      >
    </p>

    <CalloutBanner v-if="refused" tone="degraded" class="mt-1">
      Companion data for this request was not read: {{ refusal }}.
    </CalloutBanner>

    <template v-else>
      <!-- The grouping rule, named once: a row is one statement shape. -->
      <p class="mt-0.5 text-micro text-text-muted">
        One row per statement shape — statements that differ only inside quoted strings share a
        row. Counts and times are the companion's.
      </p>
      <p v-if="groups.length === 0" class="mt-1 font-mono text-micro text-text-muted">
        No queries reported for this request.
      </p>

      <section v-for="group in groups" :key="group.key" class="mt-2">
        <p class="flex items-baseline gap-2 font-mono text-small">
          <span class="font-semibold">{{ group.title }}</span>
          <span v-if="group.componentId" class="text-micro text-text-muted">{{
            shortId(group.componentId)
          }}</span>
        </p>
        <div class="mt-1 ml-1 border-l border-border-subtle pl-2">
          <div
            v-for="row in group.rows"
            :key="row.key"
            data-wp-query-row
            class="mb-1 rounded-control bg-surface-inset p-1.5 font-mono text-micro"
          >
            <div class="flex items-start gap-1.5">
              <button
                v-if="row.variants.length > 0"
                type="button"
                class="wp-focus mt-px flex w-3 shrink-0 cursor-default items-center justify-center rounded-badge text-text-muted hover:text-text-primary"
                :aria-expanded="open.has(row.key)"
                :aria-label="open.has(row.key) ? 'Hide the identical queries' : 'Show the identical queries'"
                @click="toggle(row.key)"
              >
                <WpIcon :name="open.has(row.key) ? 'cd' : 'cr'" :size="12" />
              </button>
              <span v-else class="w-3 shrink-0" />
              <span
                class="min-w-0 flex-1 [overflow-wrap:anywhere] text-text-primary"
                :title="row.sql ?? undefined"
                >{{ row.sql ?? '(statement withheld)' }}</span
              >
            </div>
            <p class="mt-0.5 ml-4.5 flex flex-wrap gap-x-3 tabular-nums text-text-muted">
              <span>×{{ row.count }}</span>
              <span>{{ row.distinct }} distinct</span>
              <span>total {{ duration(row.timeMs) }}</span>
              <span>slowest {{ duration(row.maxMs) }}</span>
            </p>
            <p v-if="row.withheld" class="mt-0.5 ml-4.5 text-text-secondary" data-wp-withheld>
              {{ row.withheld.text }}
            </p>
            <div v-if="open.has(row.key)" class="mt-1 ml-4.5 border-l border-border-subtle pl-2">
              <p v-for="variant in row.variants" :key="variant.key" class="text-text-secondary">
                <span class="tabular-nums text-text-muted">×{{ variant.count }}</span>
                {{ variant.bindings }}
                <span class="tabular-nums text-text-muted">{{ duration(variant.timeMs) }}</span>
                <span v-if="variant.truncated" class="text-text-muted"> · bindings cut</span>
                <span
                  v-if="variant.sample"
                  class="block [overflow-wrap:anywhere] text-text-muted"
                  >{{ variant.sample }}</span
                >
              </p>
              <p v-if="row.variantsTruncated" class="text-text-muted">
                showing {{ row.variants.length }} of {{ row.distinct }} — the rest were cut to fit
              </p>
            </div>
          </div>
          <p v-if="group.truncated" class="text-micro text-text-muted">
            This list was cut to fit its cap.
          </p>
        </div>
      </section>
    </template>
  </div>
</template>
