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
import WpIcon from '../ui/WpIcon.vue';
import { PAYLOAD_KIND_ICON as KIND_ICON } from './payload-kind';
import {
  NARROW_WIDTH,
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
import type { IconName } from '../ui/icons';
import SubTabs, { type SubTab } from '../ui/SubTabs.vue';


const props = withDefaults(
  defineProps<{
    data: CompanionPayload;
    /** When the panel received it (absent on the illustration). */
    ts?: number;
    title: string;
    /** The narrow layout carries the title in its back bar instead. */
    showTitle?: boolean;
    /** An update's request: in the Requests list (`open`), or gone from it. */
    requestLink?: 'open' | 'gone' | null;
    /** What the payload was: its icon leads the summary. */
    kind?: PayloadKind;
  }>(),
  { showTitle: true, kind: 'update' },
);

const emit = defineEmits<{ 'open-request': [] }>();
const ui = useUiStore();
const masked = computed(() => ui.prefs.maskValues);
const { width, bind } = useContainerWidth();
const railBeside = computed(() => width.value >= RAIL_BESIDE_WIDTH);
const { width: rootWidth, bind: bindRootWidth } = useContainerWidth();
const { height: rootHeight, bind: bindRootHeight } = useContainerHeight();
function bindRoot(element: Element | null): void {
  bindRootWidth(element);
  bindRootHeight(element);
}
/** Narrow, the back bar carries the title. */
const titled = computed(() => props.showTitle && rootWidth.value >= NARROW_WIDTH);
/** A very short pane: the summary keeps to one line. */
const SHORT_HEIGHT = 300;
const short = computed(() => rootHeight.value < SHORT_HEIGHT);

const env = computed(() => props.data.app?.env);
const queries = computed(() => props.data.request?.queries);
const components = computed(() => props.data.components?.length ?? 0);

type Part = string | { b: string } | { icon: IconName; tone: string };

/** The summary's facts, each present only when the payload carries it. */
const facts = computed((): Part[][] => {
  const out: Part[][] = [];
  const request = props.data.request;
  if (props.ts !== undefined) out.push([absoluteTimeMs(props.ts)]);
  if (request?.duration_ms !== undefined) out.push(['request ', { b: `${ms2(request.duration_ms)} ms` }]);
  const peak = request?.memory?.peak_allocated_bytes;
  if (peak !== undefined) out.push([{ icon: 'memory', tone: '' }, 'peak memory ', { b: bytes(peak) }]);
  const q = queries.value;
  if (q !== undefined) {
    out.push([{ icon: 'query', tone: 'text-kind-server' }, { b: String(q.count) }, ' queries in ', { b: `${ms2(q.time_ms)} ms` }]);
    out.push([{ b: String(q.duplicates) }, ' duplicates']);
  } else {
    out.push(['queries —']);
  }
  out.push([{ b: String(components.value) }, components.value === 1 ? ' component' : ' components']);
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

    <div
      class="flex shrink-0 items-center gap-x-2.5 gap-y-[5px] border-b border-border-subtle px-3"
      :class="short ? 'h-6 flex-nowrap' : titled ? 'min-h-[34px] flex-wrap py-[7px]' : 'min-h-[34px] flex-nowrap !items-start py-[7px]'"
      data-wp-server-summary
    >
      <span v-if="titled" class="flex items-center gap-1.5 font-mono text-body font-semibold"
        ><WpIcon :name="KIND_ICON[kind]" :size="14" class="text-text-muted" />{{ title }}</span
      >
      <span class="text-micro leading-4 text-text-muted" :class="short ? 'wp-truncate' : titled ? '' : 'min-w-0 flex-1'">
        <template v-for="(fact, f) in facts" :key="f"
          ><template v-if="f > 0"> · </template
          ><template v-for="(part, p) in fact" :key="p"
            ><WpIcon v-if="typeof part !== 'string' && 'icon' in part" :name="part.icon" :size="11" class="mr-0.5 inline-block align-[-2px]" :class="part.tone" /><b
              v-else-if="typeof part !== 'string'"
              class="font-mono font-normal text-text-secondary"
              >{{ part.b }}</b
            ><template v-else>{{ part }}</template></template
          ></template
        >
      </span>
      <span class="ml-auto flex shrink-0 items-center gap-1.5">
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
        <span v-if="masked && !short" class="text-micro text-text-muted"
          >Copy JSON — as shown, values masked</span
        >
        <CopyButton
          :value="payloadJson"
          :label="masked ? 'Copy payload JSON as shown, values masked' : 'Copy payload JSON'"
        />
      </span>
    </div>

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
