<script setup lang="ts">
/**
 * Panel shell (M5 §1; M6.6). Header + tab bar + the six views.
 *
 * Version-agnostic: it renders whatever normalized data is available and
 * never branches on the Livewire version. The detected version appears in the
 * status label and nowhere else — one of the two permitted sites.
 *
 * The shell also owns the three cross-cutting drivers: the devtools theme
 * signal, the on-page highlight heartbeat, and the auto-refresh scheduler
 * (including every one of its stop conditions).
 */
import { computed, nextTick, onBeforeUnmount, onMounted, watch } from 'vue';
import { AutoRefreshScheduler, MAX_CONCURRENT } from './auto-refresh';
import CountBadge from './components/ui/CountBadge.vue';
import MaskToggle from './components/MaskToggle.vue';
import IconSprite from './components/ui/IconSprite.vue';
import PulseDot from './components/ui/PulseDot.vue';
import SegmentedControl from './components/ui/SegmentedControl.vue';
import WpButton from './components/ui/WpButton.vue';
import WpIcon from './components/ui/WpIcon.vue';
import SelectChip from './components/ui/SelectChip.vue';
import { headerSteps, useContainerWidth } from './components/ui/use-container-width';
import type { IconName } from './components/ui/icons';
import { highlights, panel, watched } from './port';
import { useCommandsStore } from './stores/commands';
import { useConnectionStore } from './stores/connection';
import { useMirrorStore } from './stores/mirror';
import { PANEL_TABS, useUiStore, type PanelTab } from './stores/ui';
import { applyTheme, readThemeSignal } from './theme';
import { buildEventRows, filterEventRows } from './viewmodel/events';
import { deriveRequestRows } from './viewmodel/requests';
import { serverListRows } from './viewmodel/server';
import { buildTimeline, filterTimelineRows } from './viewmodel/timeline';
import ComponentsView from './views/ComponentsView.vue';
import DiagnosticsView from './views/DiagnosticsView.vue';
import EventsView from './views/EventsView.vue';
import RequestsView from './views/RequestsView.vue';
import ServerView from './views/ServerView.vue';
import TimelineView from './views/TimelineView.vue';

const connection = useConnectionStore();
const mirror = useMirrorStore();
const commands = useCommandsStore();
const ui = useUiStore();

// Layout follows the CONTAINER, not a media query: the same panel is 1440px
// docked to the bottom and 400px docked to the side.
const { width: shellWidth, bind: bindShell } = useContainerWidth();
/** What the header strip has given up at this width (see `headerSteps`). */
const steps = computed(() => headerSteps(shellWidth.value, !ui.themeFollowsDevtools));

/**
 * Each main tab's icon (M6.6, decision E), in the tab's text colour, never a
 * kind hue. Timeline is its own glyph, a stream of spans over time: not
 * `timing` (server timing, in the server tint) and not `clock` (the pending
 * glyph — and beside `info` a second ring in the icon-only bar). Server is
 * `query`: the word "Server" already carries that icon on the Requests
 * sub-tab strip, and the `server` glyph stays the mark of what a response
 * returned.
 */
const TAB_ICON: Record<PanelTab, IconName> = {
  components: 'component',
  events: 'event',
  timeline: 'timeline',
  requests: 'exchange',
  server: 'query',
  diagnostics: 'info',
};
/** The header's back and forward (M6.6): each names the tab it leads to. */
const HISTORY_WAYS = [
  { delta: -1, name: 'back', word: 'Back', icon: 'arrowleft' },
  { delta: 1, name: 'forward', word: 'Forward', icon: 'arrow' },
] as const satisfies readonly { delta: -1 | 1; name: string; word: string; icon: IconName }[];
function historyLabel(way: (typeof HISTORY_WAYS)[number]): string {
  const tab = ui.historyTarget(way.delta);
  if (tab === null) return `${way.word} — no ${way.delta < 0 ? 'earlier' : 'later'} view`;
  return `${way.word} to ${PANEL_TABS.find((entry) => entry.id === tab)!.label}`;
}
/** An inactive tab once the strip is too narrow for its label. */
const iconTab = (id: PanelTab): boolean => steps.value.inactiveIconCount && ui.activeTab !== id;
/** Whether a tab shows its count: the active one until the last step, an inactive one until it is icon-only. */
const showCount = (id: PanelTab): boolean =>
  ui.activeTab === id ? !steps.value.noActiveCount : !steps.value.inactiveIconOnly;
/** A tab's name for its tooltip and accessible name when only its icon shows. */
const tabName = (id: PanelTab, label: string): string =>
  isLocked(id) ? `${label}, locked` : counts.value[id] > 0 ? `${label}, ${counts.value[id]}` : label;

// --- connection presentation ----------------------------------------------

const currentTheme = computed(() => ui.prefs.themeOverride ?? ui.theme);

const statusLabel = computed(() => {
  if (connection.syncing) return 'Syncing…';
  switch (connection.status) {
    case 'connecting':
      return 'Connecting…';
    case 'connected':
      return mirror.livewireVersion ? `Livewire v${mirror.livewireVersion}` : 'Connected';
    case 'no-livewire':
      return 'No Livewire on this page';
    case 'unsupported':
      return 'Livewire v2 or older — unsupported';
    case 'inaccessible':
      return 'Page inaccessible or not connected — open or reload a supported page';
    case 'disconnected':
      return 'Disconnected — reconnecting…';
  }
  return connection.status;
});

const statusTone = computed(() => {
  if (connection.syncing) return 'bg-status-pending-text';
  switch (connection.status) {
    case 'connected':
      return 'bg-status-success-text';
    case 'inaccessible':
      return 'bg-status-error-text';
    case 'unsupported':
      return 'bg-status-unsupported-text';
    case 'no-livewire':
      return 'bg-status-neutral-text';
    case 'disconnected':
      return 'bg-status-warning-text';
    default:
      return 'bg-status-pending-text';
  }
});

/** Only states that are genuinely still moving pulse. */
const statusPulses = computed(
  () =>
    connection.syncing ||
    connection.status === 'connecting' ||
    connection.status === 'disconnected',
);

// --- live tab counts (panel-local derivation) ------------------------------

const eventCount = computed(
  () =>
    filterEventRows(buildEventRows(mirror.events), {
      showLifecycle: ui.prefs.showLifecycleEvents,
      clearedAt: ui.eventsClearedAt,
    }).length,
);

/** Both count badges report what the tab WILL list under the current durable
 * settings — the lifecycle toggle, the kind filters, the clear watermark.
 * Transient text/component filters are excluded on purpose: a badge that
 * moved while you typed would be noise, but one that disagreed with the list
 * in front of you would be a lie. */
const timelineCount = computed(
  () =>
    filterTimelineRows(buildTimeline(mirror.events), {
      kinds: ui.prefs.timelineKinds,
      clearedAt: ui.timelineClearedAt,
    }).length,
);

const requestCount = computed(() => deriveRequestRows(mirror.events).length);

const counts = computed<Record<PanelTab, number>>(() => ({
  components: mirror.components.length,
  events: eventCount.value,
  timeline: timelineCount.value,
  requests: requestCount.value,
  server: serverListRows(mirror.events).length,
  diagnostics: connection.lifecycle.length,
}));

/** The first gated tab: locked until a companion payload is observed in this
 * document. A presence check on data, never a license check. */
const isLocked = (tab: PanelTab): boolean => tab === 'server' && !mirror.companionObserved;

// A narrow header scrolls its tabs; the active one is always kept in view,
// or a tab chosen from elsewhere would be selected off-screen.
watch(
  () => ui.activeTab,
  async (tab) => {
    await nextTick();
    document
      .querySelector<HTMLElement>(`[data-wp-tab="${tab}"]`)
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  },
);

// --- theme -----------------------------------------------------------------

function bootTheme(): void {
  const signal = readThemeSignal(
    (browser as unknown as { devtools?: { panels?: unknown } }).devtools?.panels as never,
  );
  const resolve = (): void => {
    const override = ui.prefs.themeOverride;
    const theme = signal.hasSignal ? signal.theme : (override ?? signal.theme);
    ui.setTheme(theme, signal.hasSignal);
    applyTheme(document.documentElement, theme);
  };
  resolve();
  signal.subscribe((theme) => {
    ui.setTheme(theme, true);
    applyTheme(document.documentElement, theme);
  });
}

watch(
  () => ui.prefs.themeOverride,
  () => {
    if (ui.themeFollowsDevtools) return; // the browser's signal wins
    const theme = ui.prefs.themeOverride ?? ui.theme;
    ui.setTheme(theme, false);
    applyTheme(document.documentElement, theme);
  },
);

// --- on-page highlight -----------------------------------------------------

watch(
  () => ui.highlightTarget(),
  (next) => highlights.set(next?.target ?? null),
  { deep: true },
);

// A highlight is only meaningful while the panel is showing it; the moment
// the devtools tab is hidden or the panel unmounts, nothing may stay drawn on
// the user's page.
function onVisibilityChange(): void {
  if (document.visibilityState !== 'hidden') {
    // Coming back: the state pane is about to be looked at again, so the
    // agent needs its watch back or the values would sit silently stale.
    watched.reassert(ui.selectedComponentId);
    return;
  }
  highlights.stop();
  ui.setHovered(null);
  ui.setHighlightAll(false);
  autoRefresh.stopAll();
  // Nothing is being watched while nothing is being shown — the agent must
  // not keep re-reading a page whose panel is not on screen.
  watched.clear();
}

// --- watched component (M5.1 §1) -------------------------------------------

// The pane shows exactly one component, so exactly one is ever re-read. The
// agent enforces the replacement; this only keeps it pointed at the
// selection, including the null that clears it on deselect.
watch(
  () => ui.selectedComponentId,
  (componentId) => watched.select(componentId),
);

// --- auto-refresh ----------------------------------------------------------

const autoRefresh = new AutoRefreshScheduler({
  setTimer: (callback, delay) => window.setTimeout(callback, delay),
  clearTimer: (timer) => window.clearTimeout(timer),
  onChange: (active) => ui.setAutoRefreshing(active),
  tick: (componentId) => {
    // One predicate for every stop condition: a previous refresh that failed
    // or went indeterminate, a component that vanished, or a connection that
    // cannot currently accept commands (panel.call returns false then).
    const previous = commands.latestFor(componentId, 'call');
    if (
      previous?.method === '$refresh' &&
      (previous.status === 'error' || previous.status === 'indeterminate')
    ) {
      return false;
    }
    if (!mirror.components.some((component) => component.id === componentId)) return false;
    return panel.call(componentId, '$refresh', []);
  },
});

function toggleAutoRefresh(componentId: string): void {
  if (autoRefresh.isActive(componentId)) {
    autoRefresh.stop(componentId);
    ui.refuseAutoRefresh(null);
    return;
  }
  const outcome = autoRefresh.start(componentId);
  ui.refuseAutoRefresh(outcome === 'at-cap' ? componentId : null);
}

// Session change and navigation both replace the registry wholesale; a
// schedule pointed at the old one must not survive either.
watch(
  () => mirror.sessionId,
  () => autoRefresh.stopAll(),
);
watch(
  () => mirror.components.map((component) => component.id),
  (ids) => autoRefresh.pruneAgainst(ids),
);
watch(
  () => connection.status,
  (status) => {
    if (status !== 'connected') autoRefresh.stopAll();
  },
);

onMounted(() => {
  ui.loadPrefs();
  bootTheme();
  document.addEventListener('visibilitychange', onVisibilityChange);
});

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibilityChange);
  highlights.stop();
  autoRefresh.stopAll();
  watched.clear();
});

defineExpose({ autoRefresh, toggleAutoRefresh, highlight: highlights });
</script>

<template>
  <div
    :ref="(el) => bindShell(el as Element | null)"
    class="flex h-full min-h-0 flex-col overflow-hidden bg-surface-app text-body text-text-primary"
  >
    <IconSprite />

    <header
      class="wp-focus-app flex h-8 shrink-0 items-center border-b border-border-subtle px-2"
      :class="steps.noActiveCount ? 'gap-1' : 'gap-2'"
      data-wp-header
    >
      <!-- Narrow: the header keeps its glyph, its dot and the tabs. The
           status text and the name move into tooltips rather than wrapping. -->
      <span class="flex shrink-0 items-center gap-1.5 font-semibold" :title="steps.brandTooltip ? 'Wireprobe' : undefined">
        <WpIcon name="probe" :size="14" class="text-accent" />
        <template v-if="!steps.brandTooltip">Wireprobe</template>
      </span>
      <span v-if="!steps.brandTooltip" class="h-4 w-px shrink-0 bg-border-subtle" />

      <span class="flex shrink-0 items-center gap-1.5" :title="statusLabel">
        <PulseDot :tone="statusTone" :pulse="statusPulses" />
        <span v-if="!steps.statusTooltip" class="whitespace-nowrap text-small text-text-secondary">{{
          statusLabel
        }}</span>
      </span>
      <WpButton
        v-if="connection.status === 'inaccessible'"
        variant="secondary"
        @click="panel.retry()"
        >Retry</WpButton
      >

      <!-- Back and forward through the views visited: a link that leads to
           another tab can be walked back, and forward again. -->
      <span class="flex shrink-0 items-center" role="group" aria-label="History" data-wp-history>
        <button
          v-for="way in HISTORY_WAYS"
          :key="way.delta"
          type="button"
          class="wp-focus wp-focus-app wp-transition inline-flex h-6 w-[22px] shrink-0 cursor-default items-center justify-center rounded-control disabled:cursor-not-allowed"
          :class="
            ui.historyTarget(way.delta) === null
              ? 'text-text-disabled'
              : 'text-text-muted hover:bg-surface-hover hover:text-text-primary'
          "
          :disabled="ui.historyTarget(way.delta) === null"
          :title="historyLabel(way)"
          :aria-label="historyLabel(way)"
          :data-wp-history="way.name"
          @click="ui.stepHistory(way.delta)"
        >
          <WpIcon :name="way.icon" :size="13" />
        </button>
      </span>

      <nav
        class="wp-no-scrollbar flex h-full min-w-0 items-stretch overflow-x-auto overflow-y-hidden"
        aria-label="Panel sections"
      >
        <template v-for="tab in PANEL_TABS" :key="tab.id">
          <span v-if="tab.id === 'diagnostics'" class="my-1.5 mx-1 w-px shrink-0 bg-border-subtle" />
          <button
            type="button"
            class="wp-focus wp-focus-app wp-transition flex shrink-0 cursor-default items-center gap-1.5 text-body"
            :class="[
              iconTab(tab.id) && steps.inactiveIconOnly ? 'px-1.5' : 'px-2',
              ui.activeTab === tab.id
                ? 'text-accent-text shadow-[inset_0_-2px_0_var(--color-accent)]'
                : tab.id === 'diagnostics'
                  ? 'text-text-muted hover:text-text-secondary'
                  : 'text-text-secondary hover:text-text-primary',
            ]"
            :aria-current="ui.activeTab === tab.id ? 'page' : undefined"
            :title="iconTab(tab.id) ? tabName(tab.id, tab.label) : undefined"
            :data-wp-tab="tab.id"
            @click="ui.setTab(tab.id)"
          >
            <WpIcon :name="TAB_ICON[tab.id]" :size="13" />
            <!-- Icon-only, the label stays as the button's text for readers and tests. -->
            <span :class="iconTab(tab.id) ? 'sr-only' : ''">{{ tab.label }}</span>
            <!-- Locked: the lock replaces the count, or sits beside the icon. -->
            <WpIcon
              v-if="isLocked(tab.id)"
              name="lock"
              :size="iconTab(tab.id) ? 9 : 11"
              :class="ui.activeTab === tab.id ? 'text-accent-text' : 'text-text-muted'"
              data-wp-tab-locked
            />
            <CountBadge
              v-else-if="showCount(tab.id)"
              :count="counts[tab.id]"
              :active="ui.activeTab === tab.id"
            />
          </button>
        </template>
      </nav>

      <span class="ml-auto flex shrink-0 items-center" :class="steps.noActiveCount ? 'gap-1' : 'gap-2'">
        <span
          v-if="ui.autoRefreshing.length > 0"
          class="flex h-5 shrink-0 items-center gap-1.5 rounded-control border border-border-strong px-2 text-small tabular-nums text-text-secondary"
          :title="`${ui.autoRefreshing.length} of ${MAX_CONCURRENT} components auto-refreshing — each tick sends that component's uncommitted changes`"
        >
          <PulseDot tone="bg-accent" :size="6" pulse />
          <template v-if="!steps.statusTooltip">auto-refreshing </template>{{ ui.autoRefreshing.length }}
        </span>
        <MaskToggle :compact="steps.maskIcon" />
        <!-- The theme control exists only when the browser gives no theme signal. -->
        <SelectChip
          v-if="!ui.themeFollowsDevtools && steps.themeSelect"
          label="Panel theme"
          :model-value="currentTheme"
          :options="[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]"
          data-wp-theme-select
          @update:model-value="ui.setThemeOverride($event as 'light' | 'dark')"
        />
        <SegmentedControl
          v-else-if="!ui.themeFollowsDevtools"
          label="Panel theme"
          :model-value="ui.prefs.themeOverride ?? ui.theme"
          :options="[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]"
          @update:model-value="ui.setThemeOverride($event as 'light' | 'dark')"
        />
      </span>
    </header>

    <ComponentsView v-if="ui.activeTab === 'components'" :toggle-auto-refresh="toggleAutoRefresh" />
    <EventsView v-else-if="ui.activeTab === 'events'" />
    <TimelineView v-else-if="ui.activeTab === 'timeline'" />
    <RequestsView v-else-if="ui.activeTab === 'requests'" />
    <ServerView v-else-if="ui.activeTab === 'server'" />
    <DiagnosticsView v-else />
  </div>
</template>
