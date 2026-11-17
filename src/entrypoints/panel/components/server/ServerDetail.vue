<script setup lang="ts">
/**
 * One payload, in full (M6.3 §1, outcome A, revised 2026-11-01 at the
 * user's call; aligned to M6.6 outcome FB): the environment warning, the
 * summary line led by the payload's kind icon, then three tabs.
 *
 * - Queries: the list; the selected query's Details and the Performance of
 *   the component(s) it ran inside sit beside it when the detail is wide,
 *   below it when it is not.
 * - Performance: every component; the selected component's Details beside
 *   the list when the detail is wide, below it when not.
 * - Effects: the jobs, mail and notifications the request dispatched — a tab
 *   of its own since M6.5 (the user's call), not a section under Performance.
 *
 * Also rendered, inert, as the waiting tab's illustration.
 */
import { computed } from 'vue';
import type { CompanionPayload } from '../../../../protocol';
import { useUiStore } from '../../stores/ui';
import { absoluteTimeMs, bytes } from '../../viewmodel/format';
import { maskPayload } from '../../viewmodel/mask';
import { isNonLocalEnv, ms2 } from '../../viewmodel/server';
import CopyButton from '../ui/CopyButton.vue';
import DetailHead, { type DetailFact } from '../ui/DetailHead.vue';
import WpIcon from '../ui/WpIcon.vue';
import { PAYLOAD_KIND_ICON as KIND_ICON } from './payload-kind';
import {
  RAIL_BESIDE_WIDTH,
  useContainerHeight,
  useContainerWidth,
} from '../ui/use-container-width';
import EnvBanner from './EnvBanner.vue';
import ServerEffects from './ServerEffects.vue';
import ServerPerformance from './ServerPerformance.vue';
import QueryDetails from './QueryDetails.vue';
import ServerQueries from './ServerQueries.vue';
import ComponentDetails from './ComponentDetails.vue';
import type { ServerDetailTab } from '../../stores/ui';
import type { PayloadKind } from '../../viewmodel/server';
import SubTabs, { type SubTab } from '../ui/SubTabs.vue';


const props = withDefaults(
  defineProps<{
    data: CompanionPayload;
    /** When the panel received it (absent on the illustration). */
    ts?: number;
    title: string;
    /** An update's request: in the Requests list (`open`), or gone from it. */
    requestLink?: 'open' | 'gone' | null;
    /** What the payload was: its icon leads the summary. */
    kind?: PayloadKind;
  }>(),
  { kind: 'update' },
);

const emit = defineEmits<{ 'open-request': [] }>();
const ui = useUiStore();
const masked = computed(() => ui.prefs.maskValues);
const { width, bind } = useContainerWidth();
const railBeside = computed(() => width.value >= RAIL_BESIDE_WIDTH);
const { bind: bindRootWidth } = useContainerWidth();
const { height: rootHeight, bind: bindRootHeight } = useContainerHeight();
function bindRoot(element: Element | null): void {
  bindRootWidth(element);
  bindRootHeight(element);
}
/** A very short pane: the head keeps the copy note to itself. */
const SHORT_HEIGHT = 300;
const short = computed(() => rootHeight.value < SHORT_HEIGHT);

const env = computed(() => props.data.app?.env);
const queries = computed(() => props.data.request?.queries);
const components = computed(() => props.data.components?.length ?? 0);

/** The head's facts strip, each present only when the payload carries it. */
const facts = computed((): DetailFact[] => {
  const out: DetailFact[] = [];
  const request = props.data.request;
  if (request?.duration_ms !== undefined) out.push({ label: 'Request', value: ms2(request.duration_ms), unit: 'ms' });
  const q = queries.value;
  out.push({ label: 'Queries', value: q !== undefined ? String(q.count) : '—', ...(q !== undefined && q.duplicates > 0 ? { tone: 'text-status-warning-text' } : {}) });
  if (q !== undefined) {
    out.push({ label: 'Query time', value: ms2(q.time_ms), unit: 'ms' });
    out.push({ label: 'Duplicates', value: String(q.duplicates) });
  }
  const peak = request?.memory?.peak_allocated_bytes;
  if (peak !== undefined) {
    const [value, unit] = bytes(peak).split(' ');
    out.push({ label: 'Peak memory', value: value!, ...(unit ? { unit } : {}) });
  }
  return out;
});

const tab = computed(() => ui.serverDetailTab);
/** The shared strip (M6.6): icons in the server tint, an empty tab dimmed. */
const tabs = computed((): SubTab<ServerDetailTab>[] => [
  {
    id: 'queries',
    label: 'Queries',
    icon: 'query',
    tone: 'text-kind-server',
    count: queries.value !== undefined ? String(queries.value.count) : '—',
    waiting: queries.value === undefined || queries.value.count === 0,
  },
  {
    id: 'performance',
    label: 'Performance',
    icon: 'timing',
    tone: 'text-kind-server',
    count: String(components.value),
    waiting: components.value === 0,
  },
  { id: 'effects', label: 'Effects', icon: 'job', count: String(effectCount.value), waiting: effectCount.value === 0 },
]);
const effectCount = computed(() =>
  (props.data.components ?? []).reduce((sum, component) => sum + (component.effects ?? []).length, 0),
);

/** Copy copies what is shown (decision C). */
const payloadJson = computed(() =>
  JSON.stringify(masked.value ? maskPayload(props.data) : props.data, null, 2),
);
</script>

<template>
  <div
    :ref="(el) => bindRoot(el as Element | null)"
    class="flex min-h-0 min-w-0 flex-1 flex-col"
    data-wp-server-detail
  >
    <EnvBanner v-if="isNonLocalEnv(env)" :env="env" />

    <DetailHead :eyebrow="kind === 'update' ? 'Server payload · update' : 'Server payload'" :icon="KIND_ICON[kind]" :facts="facts" data-wp-server-summary>
      <template #title>{{ title }}</template>
      <template v-if="ts !== undefined" #eyebrow-end>
        <span class="font-mono text-micro tabular-nums">{{ absoluteTimeMs(ts) }}</span>
      </template>
      <template #actions>
        <button
          v-if="requestLink === 'open'"
          type="button"
          class="wp-focus flex cursor-default items-center gap-1 text-small whitespace-nowrap text-text-link hover:underline"
          data-wp-summary-open-request
          @click="emit('open-request')"
        >
          Open request <WpIcon name="arrow" :size="11" />
        </button>
        <span v-else-if="requestLink === 'gone'" class="text-small whitespace-nowrap text-text-muted" data-wp-request-gone
          >request no longer in the list</span
        >
        <CopyButton
          :value="payloadJson"
          :label="masked ? 'Copy payload JSON as shown, values masked' : 'Copy payload JSON'"
        />
      </template>
      <template #sub>
        <span class="flex items-center gap-1"><WpIcon name="query" :size="11" class="text-kind-server" />Companion{{ env ? ` · ${env}` : '' }}</span>
        <span class="tabular-nums">{{ components }} {{ components === 1 ? 'component' : 'components' }}</span>
        <span v-if="masked && !short">Copy JSON — as shown, values masked</span>
      </template>
    </DetailHead>

    <SubTabs
      :tabs="tabs"
      :model-value="tab"
      label="Server detail"
      name="detail"
      @update:model-value="ui.setServerDetailTab($event)"
    />

    <div
      :ref="(el) => bind(el as Element | null)"
      class="flex min-h-0 flex-1"
      :class="railBeside ? '' : 'flex-col overflow-auto'"
      role="tabpanel"
    >
      <template v-if="tab === 'queries'">
        <template v-if="railBeside">
          <div class="min-h-0 min-w-0 flex-1 overflow-auto">
            <ServerQueries :data="data" selectable />
          </div>
          <aside class="flex min-h-0 w-[470px] shrink-0 flex-col overflow-auto border-l border-border-subtle">
            <QueryDetails :data="data" rail />
          </aside>
        </template>
        <template v-else>
          <ServerQueries :data="data" selectable />
          <div class="border-t border-border-subtle" />
          <QueryDetails :data="data" :rail="false" />
        </template>
      </template>
      <div v-else-if="tab === 'effects'" class="min-h-0 min-w-0 flex-1 overflow-auto">
        <ServerEffects :data="data" />
      </div>
      <template v-else-if="railBeside">
        <div class="min-h-0 min-w-0 flex-1 overflow-auto">
          <ServerPerformance :data="data" :rail="false" selectable />
        </div>
        <aside class="flex min-h-0 w-[470px] shrink-0 flex-col overflow-auto border-l border-border-subtle">
          <ComponentDetails :data="data" />
        </aside>
      </template>
      <template v-else>
        <ServerPerformance :data="data" :rail="false" selectable />
        <div class="border-t border-border-subtle" />
        <ComponentDetails :data="data" />
      </template>
    </div>
  </div>
</template>
