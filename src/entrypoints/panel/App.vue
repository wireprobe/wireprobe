<script setup lang="ts">
/**
 * Panel shell (M5 §1; M6.6; fresh look, Studio). A top bar (brand, history,
 * connection, mask, theme), a side rail of the six sections, the view under
 * its heading, and a status footer.
 *
 * Version-agnostic: it renders whatever normalized data is available and
 * never branches on the Livewire version. The detected version appears in the
 * status label and nowhere else — one of the two permitted sites.
 *
 * The shell also owns the three cross-cutting drivers: the devtools theme
 * signal, the on-page highlight heartbeat, and the auto-refresh scheduler
 * (including every one of its stop conditions).
 */
import { computed, onBeforeUnmount, onMounted, watch } from 'vue';
import { AutoRefreshScheduler, MAX_CONCURRENT } from './auto-refresh';
import MaskToggle from './components/MaskToggle.vue';
import IconSprite from './components/ui/IconSprite.vue';
import PulseDot from './components/ui/PulseDot.vue';
import SegmentedControl from './components/ui/SegmentedControl.vue';
import WpButton from './components/ui/WpButton.vue';
import WpIcon from './components/ui/WpIcon.vue';
import SelectChip from './components/ui/SelectChip.vue';
import {
  SHORT_PANEL_HEIGHT,
  shellSteps,
  useContainerHeight,
  useContainerWidth,
} from './components/ui/use-container-width';
import { panelFrame } from './components/ui/panel-frame';
import { extensionVersion } from './extension-info';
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
const { width: shellWidth, bind: bindShellWidth } = useContainerWidth();
const { height: shellHeight, bind: bindShellHeight } = useContainerHeight();
function bindShell(element: Element | null): void {
  bindShellWidth(element);
  bindShellHeight(element);
}
/** What the shell has given up at this width (see `shellSteps`). */
const steps = computed(() => shellSteps(shellWidth.value, !ui.themeFollowsDevtools));
/** A panel docked to the bottom: no view heading, no footer, folded detail heads. */
const short = computed(() => shellHeight.value < SHORT_PANEL_HEIGHT);
watch(short, (value) => (panelFrame.short = value), { immediate: true });

/**
 * Each section's icon (M6.6, decision E), in the rail's text colour, never a
 * kind hue. Timeline is its own glyph, a stream of spans over time; Server is
 * `query`, as on the Requests detail's sub-tab.
 */
const TAB_ICON: Record<PanelTab, IconName> = {
  components: 'component',
  events: 'event',
  timeline: 'timeline',
  requests: 'exchange',
  server: 'query',
  diagnostics: 'info',
};
/** What each view is for, beside its name in the view heading. */
const TAB_BLURB: Record<PanelTab, string> = {
  components: 'The page, from the inside',
  events: 'Follow what was dispatched',
  timeline: 'One session, in order',
  requests: 'Every request, in context',
  server: 'Behind the response',
  diagnostics: 'Connection & runtime',
};
const activeLabel = computed(() => PANEL_TABS.find((entry) => entry.id === ui.activeTab)!.label);
/** The header's back and forward (M6.6): each names the tab it leads to. */
const HISTORY_WAYS = [
  { delta: -1, name: 'back', word: 'Back', icon: 'arrowleft' },
  { delta: 1, name: 'forward', word: 'Forward', icon: 'arrow' },
] as const satisfies readonly { delta: -1 | 1; name: string; word: string; icon: IconName }[];
const SERVER_TAB_LABEL = { queries: 'Queries', performance: 'Performance', effects: 'Effects' } as const;
function historyLabel(way: (typeof HISTORY_WAYS)[number]): string {
  const tab = ui.historyTarget(way.delta);
  if (tab === null) return `${way.word} — no ${way.delta < 0 ? 'earlier' : 'later'} view`;
  const label = PANEL_TABS.find((entry) => entry.id === tab)!.label;
  // A step inside the Server tab names the sub-tab it leads to.
  const serverTab = tab === 'server' && ui.activeTab === 'server' ? ui.historyServerTab(way.delta) : null;
  return serverTab === null ? `${way.word} to ${label}` : `${way.word} to ${label} · ${SERVER_TAB_LABEL[serverTab]}`;
}
/** A section's name for its tooltip and accessible name when only its icon shows. */
const tabName = (id: PanelTab, label: string): string =>
  isWaiting(id) ? `${label}, no data yet` : counts.value[id] > 0 ? `${label}, ${counts.value[id]}` : label;

const version = extensionVersion();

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

/** The Server tab has nothing to show until a companion payload is observed
 * in this document: it is dimmed and carries no count, like a sub-tab that is
 * waiting. A presence check on data — nothing is withheld. */
const isWaiting = (tab: PanelTab): boolean => tab === 'server' && !mirror.companionObserved;

/** The rail's foot: whether this document has carried companion data, and from where. */
const companionLine = computed(() => {
  if (!mirror.companionObserved) return 'Not seen on this page';
  const env = serverListRows(mirror.events)[0]?.event.data.app?.env;
  return env ? `Data seen · ${env}` : 'Data seen';
});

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
    class="flex h-full min-h-0 flex-col overflow-hidden bg-surface-panel text-body text-text-primary"
    :data-wp-short="short ? '' : undefined"
  >
    <IconSprite />

    <header
      class="flex shrink-0 items-center gap-2 border-b border-border-subtle px-3"
      :class="short ? 'h-8.5' : 'h-11'"
      data-wp-header
    >
      <!-- Narrow: the bar keeps the mark, the dot and the controls; the
           connection text and the name move into tooltips rather than wrapping. -->
      <span
        class="flex shrink-0 items-center gap-2 text-title font-semibold tracking-[-0.02em]"
        :class="steps.brandTooltip ? '' : 'min-w-[118px]'"
        :title="steps.brandTooltip ? 'Wireprobe' : undefined"
      >
        <span
          class="flex shrink-0 items-center justify-center rounded-[7px] bg-text-primary text-surface-panel"
          :class="short ? 'h-5.5 w-5.5' : 'h-6.5 w-6.5'"
        >
          <WpIcon name="probe" :size="14" />
        </span>
        <template v-if="!steps.brandTooltip">Wireprobe</template>
      </span>

      <!-- Back and forward through the views visited: a link that leads to
           another tab, or elsewhere inside the Server tab, can be walked back,
           and forward again. -->
      <span class="flex shrink-0 items-center gap-0.5" role="group" aria-label="History" data-wp-history>
        <button
          v-for="way in HISTORY_WAYS"
          :key="way.delta"
          type="button"
          class="wp-focus wp-transition inline-flex h-6.5 w-6.5 shrink-0 cursor-default items-center justify-center rounded-control disabled:cursor-not-allowed"
          :class="
            ui.historyTarget(way.delta) === null
              ? 'text-text-disabled'
              : 'text-text-muted hover:bg-surface-raised hover:text-text-primary'
          "
          :disabled="ui.historyTarget(way.delta) === null"
          :title="historyLabel(way)"
          :aria-label="historyLabel(way)"
          :data-wp-history="way.name"
          @click="ui.stepHistory(way.delta)"
        >
          <WpIcon :name="way.icon" :size="14" />
        </button>
      </span>

      <span class="flex min-w-0 shrink items-center gap-1.5" :title="statusLabel" data-wp-status>
        <PulseDot :tone="statusTone" :pulse="statusPulses" :size="6" />
        <span v-if="!steps.statusTooltip" class="wp-truncate text-small text-text-muted">{{ statusLabel }}</span>
      </span>
      <WpButton
        v-if="connection.status === 'inaccessible'"
        variant="secondary"
        @click="panel.retry()"
        >Retry</WpButton
      >

      <span class="ml-auto flex shrink-0 items-center gap-1.5">
        <span
          v-if="ui.autoRefreshing.length > 0"
          class="flex h-6 shrink-0 items-center gap-1.5 rounded-control bg-accent-subtle px-2 text-small tabular-nums text-accent-text"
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

    <div class="flex min-h-0 flex-1">
      <!-- The side rail: words and counts when the panel is wide, icons below
           850 px (the name and count move to the tooltip and the accessible
           name, so readers and tests still see them). -->
      <nav
        class="flex shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border-subtle bg-surface-app"
        :class="[steps.railIcons ? 'w-[52px] px-1.5' : 'w-[152px] px-2', short ? 'py-1.5' : 'py-3.5']"
        aria-label="Panel sections"
        data-wp-rail
      >
        <div
          v-if="!steps.railIcons"
          class="px-2 text-micro uppercase tracking-[0.12em] text-text-muted"
          :class="short ? 'pb-1' : 'pb-2'"
        >
          Inspect
        </div>
        <template v-for="tab in PANEL_TABS" :key="tab.id">
          <span v-if="tab.id === 'diagnostics'" class="mx-2 my-1 h-px shrink-0 bg-border-subtle" />
          <button
            type="button"
            class="wp-focus wp-transition flex w-full shrink-0 cursor-default items-center gap-2 rounded-card text-body font-medium"
            :class="[
              steps.railIcons ? 'justify-center px-0' : 'px-2',
              short ? 'min-h-7.5' : 'min-h-8.5',
              ui.activeTab === tab.id
                ? 'bg-surface-selected text-accent-text'
                : isWaiting(tab.id)
                  ? 'text-text-disabled hover:bg-surface-raised hover:text-text-muted'
                  : 'text-text-muted hover:bg-surface-raised hover:text-text-primary',
            ]"
            :aria-current="ui.activeTab === tab.id ? 'page' : undefined"
            :title="steps.railIcons ? tabName(tab.id, tab.label) : undefined"
            :data-wp-tab="tab.id"
            :data-wp-tab-waiting="isWaiting(tab.id) ? '' : undefined"
            @click="ui.setTab(tab.id)"
          >
            <WpIcon :name="TAB_ICON[tab.id]" :size="15" />
            <!-- Icon-only, the label stays as the button's text for readers and tests. -->
            <span :class="steps.railIcons ? 'sr-only' : 'wp-truncate'">{{ tab.label }}</span>
            <!-- Waiting for data: no count, where 0 would read as "looked, found none". -->
            <span
              v-if="!isWaiting(tab.id) && !steps.railIcons"
              class="ml-auto font-mono text-micro tabular-nums"
              :class="ui.activeTab === tab.id ? 'text-accent-text' : 'text-text-muted'"
              data-wp-tab-count
              >{{ counts[tab.id] }}</span
            >
          </button>
        </template>
        <div
          v-if="!steps.railIcons && !short"
          class="mt-auto border-t border-border-subtle px-2 pt-3.5 text-small text-text-muted"
          data-wp-rail-companion
        >
          <span class="mb-0.5 flex items-center gap-1.5 font-medium text-text-primary">
            <WpIcon name="query" :size="12" />Companion
          </span>
          {{ companionLine }}
        </div>
      </nav>

      <main class="flex min-h-0 min-w-0 flex-1 flex-col">
        <div
          v-if="!short"
          class="flex shrink-0 items-baseline gap-2.5 border-b border-border-subtle px-5 pt-3.5 pb-3"
          data-wp-view-heading
        >
          <h2 class="m-0 text-display font-semibold tracking-[-0.03em]">{{ activeLabel }}</h2>
          <span class="wp-truncate text-small text-text-muted">{{ TAB_BLURB[ui.activeTab] }}</span>
        </div>
        <ComponentsView v-if="ui.activeTab === 'components'" :toggle-auto-refresh="toggleAutoRefresh" />
        <EventsView v-else-if="ui.activeTab === 'events'" />
        <TimelineView v-else-if="ui.activeTab === 'timeline'" />
        <RequestsView v-else-if="ui.activeTab === 'requests'" />
        <ServerView v-else-if="ui.activeTab === 'server'" />
        <DiagnosticsView v-else />
      </main>
    </div>

    <footer
      v-if="!short"
      class="flex h-7 shrink-0 items-center gap-3 border-t border-border-subtle bg-surface-app px-3 text-micro text-text-muted"
      data-wp-footer
    >
      <span class="flex shrink-0 items-center gap-1.5">
        <PulseDot :tone="statusTone" :pulse="statusPulses" :size="6" />{{
          connection.status === 'connected' ? 'Connected' : statusLabel
        }}</span
      >
      <span v-if="!steps.railIcons" class="wp-truncate tabular-nums"
        >{{ counts.components }} component{{ counts.components === 1 ? '' : 's' }} ·
        {{ counts.requests }} request{{ counts.requests === 1 ? '' : 's' }}</span
      >
      <span v-if="version" class="ml-auto shrink-0 font-mono">Wireprobe {{ version }}</span>
    </footer>
  </div>
</template>
