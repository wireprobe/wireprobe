<script setup lang="ts">
/**
 * The locked Server tab (M6.3 §1, outcome A): teaser and troubleshooting at
 * once. It describes what the tab shows and sells nothing; it says "not
 * observed on this page" — never "not installed", which the extension cannot
 * know — and offers the causes as possibilities, naming the one command that
 * can tell them apart. A PRESENCE check on data, never a license check.
 *
 * It also says where the companion comes from: a free, open-source package,
 * with a link to its repository and one to the project's site. The links
 * are offered in every layout, the short one included — they are followed
 * by the user and never fetched.
 *
 * The illustration is the real Server tab, rendered inert from the public
 * demo app's page load and labelled as not this page's data.
 */
import { computed, ref } from 'vue';
import type { CompanionDataEvent, CompanionPayload } from '../../../../protocol';
import { COMPANION_REPO_URL, SITE_URL } from '../../docs';
import illustration from '../../server-illustration.json';
import { NOT_OBSERVED_CAUSES, STATUS_COMMAND } from '../../viewmodel/companion';
import { serverListRows } from '../../viewmodel/server';
import CopyButton from '../ui/CopyButton.vue';
import WpIcon from '../ui/WpIcon.vue';
import {
  NARROW_WIDTH,
  useContainerHeight,
  useContainerWidth,
} from '../ui/use-container-width';
import ServerDetail from './ServerDetail.vue';
import ServerList from './ServerList.vue';

const { width, bind: bindWidth } = useContainerWidth();
const { height, bind: bindHeight } = useContainerHeight();
function bindRoot(element: Element | null): void {
  bindWidth(element);
  bindHeight(element);
}

/** Text beside the illustration once both fit. */
const SPLIT_WIDTH = 1100;
/** Below this the causes and the illustration open on request. */
const SHORT_HEIGHT = 300;

const split = computed(() => width.value >= SPLIT_WIDTH);
const narrow = computed(() => width.value < NARROW_WIDTH);
const short = computed(() => height.value < SHORT_HEIGHT);
const detailsOpen = ref(false);
const showDetails = computed(() => !short.value || detailsOpen.value);

const DEMO = illustration as unknown as CompanionPayload;
const demoEvent: CompanionDataEvent = {
  type: 'pro:data',
  ts: 0,
  phase: 'boot',
  payloadId: DEMO.id,
  bytes: 0,
  data: DEMO,
};
const demoRows = serverListRows([demoEvent]);

/** The illustration is laid out at a real panel width, then scaled to fit. */
const { width: frameWidth, bind: bindFrame } = useContainerWidth();
const innerWidth = computed(() => (narrow.value ? 480 : split.value ? 1440 : 1159));
const innerHeight = computed(() => (narrow.value ? 224 : 520));
const scale = computed(() =>
  Number.isFinite(frameWidth.value) && frameWidth.value > 0
    ? Math.min(1, frameWidth.value / innerWidth.value)
    : 0.5,
);
</script>

<template>
  <div
    :ref="(el) => bindRoot(el as Element | null)"
    class="flex min-h-0 flex-1 overflow-auto bg-surface-panel"
    :class="split ? '' : 'flex-col'"
    data-wp-server-locked
  >
    <div
      class="flex shrink-0 flex-col"
      :class="[
        split ? 'w-[560px] border-r border-border-subtle px-5 py-4' : narrow ? 'px-3 py-2.5' : 'max-w-[760px] px-6 py-5',
        short ? 'gap-[7px]' : 'gap-2.5',
      ]"
    >
      <p class="flex items-center gap-2">
        <span
          class="inline-flex h-4.5 shrink-0 items-center gap-1 rounded-control border border-status-neutral-border bg-status-neutral-bg px-1.5 text-micro text-status-neutral-text"
          ><WpIcon name="lock" :size="10" />locked</span
        >
        <span class="font-semibold text-text-primary" :class="short ? 'text-body' : 'text-title'"
          >No companion response observed on this page</span
        >
      </p>
      <p v-if="short" class="text-small leading-4 text-text-secondary">
        This tab shows each request's queries, component timings and effects when the optional
        Wireprobe companion package adds them to the response.
      </p>
      <p v-else-if="narrow" class="text-body leading-[18px] text-text-secondary">
        This tab shows the server's side of each request — queries with N+1 and repeated-query
        labels, component timings and net memory change, and dispatched jobs, mail and
        notifications — when a response carries data from the optional Wireprobe companion
        package.
      </p>
      <p v-else class="text-body leading-[18px] text-text-secondary">
        This tab shows the server's side of each request — its database queries, with N+1 and
        repeated-query labels, each component's lifecycle timings and net memory change, and the
        jobs, mail and notifications it dispatched. It fills in when a response carries data from
        the optional Wireprobe companion package.
      </p>
      <p
        class="text-text-secondary"
        :class="short ? 'text-small leading-4' : 'text-body leading-[18px]'"
        data-wp-companion-links
      >
        The companion is a free, open-source Laravel package: install it from
        <a
          :href="COMPANION_REPO_URL"
          target="_blank"
          rel="noreferrer"
          class="wp-focus rounded-badge text-text-link hover:underline"
          >GitHub</a
        >, or read more at
        <a
          :href="SITE_URL"
          target="_blank"
          rel="noreferrer"
          class="wp-focus rounded-badge text-text-link hover:underline"
          >wireprobe.dev</a
        >.
      </p>

      <template v-if="showDetails">
        <p class="text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">
          Possible causes
        </p>
        <ul class="flex flex-col gap-0.5" data-wp-causes>
          <li
            v-for="(cause, index) in NOT_OBSERVED_CAUSES"
            :key="index"
            class="flex gap-2 text-body leading-[18px] text-text-secondary"
          >
            <span class="mt-[7px] h-[5px] w-[5px] shrink-0 rounded-full bg-text-muted" />
            <span
              ><template v-for="(part, p) in cause" :key="p"
                ><code v-if="typeof part !== 'string'" class="font-mono text-small">{{ part.code }}</code
                ><template v-else>{{ part }}</template></template
              ></span
            >
          </li>
        </ul>
      </template>

      <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span :class="short ? 'text-small text-text-muted' : 'text-body text-text-secondary'">{{
          short ? 'Ask the app:' : 'The app can tell you which:'
        }}</span>
        <code
          class="wp-focus rounded-control border border-border-subtle bg-surface-inset px-1.5 py-0.5 font-mono text-small text-text-primary"
          tabindex="0"
          data-wp-status-command
          >{{ STATUS_COMMAND }}</code
        >
        <CopyButton :value="STATUS_COMMAND" label="Copy command" />
      </p>
      <p v-if="!short && !split && !narrow" class="text-small text-text-muted">
        This tab unlocks on the first page load or Livewire request whose response carries
        companion data.
      </p>
      <button
        v-if="short"
        type="button"
        class="wp-focus flex h-5.5 cursor-default items-center gap-1 self-start text-small text-text-link hover:underline"
        :aria-expanded="detailsOpen"
        @click="detailsOpen = !detailsOpen"
      >
        <WpIcon :name="detailsOpen ? 'cd' : 'cr'" :size="12" />
        Possible causes ({{ NOT_OBSERVED_CAUSES.length }}) and what this tab looks like
      </button>
    </div>

    <div
      v-if="showDetails"
      class="flex min-w-0 flex-col gap-2"
      :class="split ? 'flex-1 bg-surface-app px-5 py-4' : narrow ? 'px-3 pb-3' : 'px-6 pb-6'"
    >
      <p class="text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">
        What it looks like
        <span class="font-normal normal-case tracking-normal"
          >· illustration: the public demo app's page load</span
        >
      </p>
      <div
        :ref="(el) => bindFrame(el as Element | null)"
        class="relative w-full overflow-hidden rounded-card border border-border-strong bg-surface-panel"
        :style="{ height: `${Math.round(innerHeight * scale)}px` }"
        aria-hidden="true"
        inert
        data-wp-illustration
      >
        <div
          class="pointer-events-none flex origin-top-left"
          :style="{
            width: `${innerWidth}px`,
            height: `${innerHeight}px`,
            transform: `scale(${scale})`,
          }"
        >
          <div v-if="!narrow" class="flex w-[280px] shrink-0 border-r border-border-subtle">
            <ServerList :rows="demoRows" :selected-key="demoRows[0]?.key ?? null" :following="true" />
          </div>
          <ServerDetail :data="DEMO" title="page load" kind="page load" />
        </div>
        <span
          class="absolute bottom-1.5 left-2 rounded-badge border border-border-subtle bg-surface-raised px-[5px] text-micro leading-4 text-text-muted"
          >illustration · not this page's data</span
        >
      </div>
    </div>
  </div>
</template>
