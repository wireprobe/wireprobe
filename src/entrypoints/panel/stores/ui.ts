/**
 * PANEL-LOCAL UI state (spec §6, M2 §5; extended in M5).
 *
 * A `sync:full` replacement never touches this store — `pruneAgainst` drops
 * only the references whose IDs/paths no longer exist in the replaced
 * registry. Everything here is presentation: selection, expansion, filters,
 * split positions, timestamp mode, clear watermarks, theme.
 *
 * Durable settings live in `localStorage` through PrefsStore — explicitly NOT
 * the `chrome.storage` API, so hard constraint #1's empty `permissions`
 * stays untouched. When storage is unavailable the prefs degrade to memory
 * and Diagnostics says so.
 */

import { defineStore } from 'pinia';
import type { AlpineScopeForest, ComponentSnapshot } from '../../../protocol';
import {
  DEFAULT_PREFS,
  PrefsStore,
  SLOW_REQUEST_MAX_MS,
  SLOW_REQUEST_MIN_MS,
  TIMELINE_KINDS,
  type EventSource,
  type PanelPrefs,
  type ThemeOverride,
  type TimelineKind,
  type TimestampMode,
} from '../prefs';
import { defaultCollapsedKeys, scopeKeyOfExpansionPath } from '../viewmodel/alpine';
import { emptyHistory, forgetTargets, neighbour, step, visit, type NavHistory, type NavLocation } from '../viewmodel/nav-history';
import { statePathExists } from '../viewmodel/state-paths';
import type { Theme } from '../theme';
import type { PerformanceSort } from '../viewmodel/server';
import { commitKey } from '../viewmodel/timeline';

/** The Server tab's query order: slowest first, most executed first, or
 * execution order (`first_seq`), which puts a loop back among its neighbours. */
export type QuerySort = 'time' | 'count' | 'order';
export type ServerDetailTab = 'queries' | 'performance' | 'effects';
/** The Components detail's views (M6.6 outcome A). Not a pref: like the other details' tabs. */
export type ComponentDetailTab = 'state' | 'alpine';
export type RequestDetailTab = 'overview' | 'changes' | 'server' | 'response';

export type PanelTab = 'components' | 'events' | 'timeline' | 'requests' | 'server' | 'diagnostics';

/** Where the reader is inside the Server tab: the part of it a link there
 * changes, kept with each Server entry of the history. */
export interface ServerWithin {
  detailTab: ServerDetailTab;
  query: { payload: string; key: string } | null;
  component: { payload: string; id: string } | null;
}

export const PANEL_TABS: { id: PanelTab; label: string }[] = [
  { id: 'components', label: 'Components' },
  { id: 'events', label: 'Events' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'requests', label: 'Requests' },
  { id: 'server', label: 'Server' },
  { id: 'diagnostics', label: 'Diagnostics' },
];

/** Replaceable in tests; the panel installs the real store at boot. */
let prefs = new PrefsStore();

export function __setPrefsStoreForTests(next: PrefsStore): void {
  prefs = next;
}

export const useUiStore = defineStore('ui', {
  state: () => ({
    activeTab: 'components' as PanelTab,
    /** The views visited, for the header's back and forward (M6.6): this
     * session only, never a pref. A step is a change of tab, or a link
     * followed inside one. */
    nav: emptyHistory<PanelTab, ServerWithin>({ tab: 'components', target: null }) as NavHistory<PanelTab, ServerWithin>,
    selectedComponentId: null as string | null,
    selectedRequestId: null as string | null,
    selectedEventKey: null as string | null,
    /** The payload the Server tab was pinned to; null = follow the newest. */
    selectedServerKey: null as string | null,
    serverQuerySort: 'time' as QuerySort,
    serverPerfSort: 'total' as PerformanceSort,
    /** Performance rows folded to their parent, by component id. */
    collapsedServerComponents: [] as string[],
    /** Hidden Queries sections (across, components, outside) — this session
     * only, shared by the Server tab and the Requests detail. */
    collapsedQuerySections: [] as string[],
    /** The Requests detail's sub-tab: the last one used is kept for the next
     * request selected, this session only (M6.5). */
    requestDetailTab: 'overview' as RequestDetailTab,
    /** The Timeline row picked, by its key (`viewmodel/timeline`): its Details
     * are open. A row picked there, or the commit an event's "Show in
     * Timeline" pointed out (M6.5). */
    selectedTimelineKey: null as string | null,
    /** The property picked in Changes, for the request it was picked in. */
    selectedChange: null as { request: string; component: string; property: string } | null,
    /** The Server detail's tab — this session only, never a pref. */
    serverDetailTab: 'queries' as ServerDetailTab,
    componentDetailTab: 'state' as ComponentDetailTab,
    /** The query picked on the Queries tab, for the payload it was picked in. */
    selectedServerQuery: null as { payload: string; key: string } | null,
    /** The component picked on the Performance tab, for the payload it was picked in. */
    selectedServerComponent: null as { payload: string; id: string } | null,
    /** Expanded state-tree paths per component id. Null prototype: ids are
     * page-controlled, and a `wire:id="__proto__"` must not reach the
     * Object.prototype setter through the reactive proxy. */
    expanded: Object.create(null) as Record<string, string[]>,
    /**
     * Collapsed Alpine scopes, by scope key (M5.2 §4). Keys are unique per
     * document, so one flat list serves every component — and a scope that
     * disappears takes its entry with it on the next prune.
     */
    collapsedScopeKeys: [] as string[],
    /** Components whose default collapse has already been applied, so a
     * re-capture never re-closes a scope the user opened by hand. */
    scopeDefaultsApplied: [] as string[],
    /** The §6 capture disclosures: right, and read once. */
    alpineExplainerOpen: false,
    /**
     * Named disclosures the user opened or closed by hand (`Disclosure.vue`),
     * by name: supporting detail kept one click away — a query's bindings, the
     * method form. This session only. A name absent here is at its default,
     * which the place that draws it decides (bindings open on a flagged row).
     */
    disclosures: {} as Record<string, boolean>,
    /** What the state pane's freshness DEPENDS ON (ADR-0007 §3). Not a
     * staleness indicator: a missed trigger is by definition undetectable,
     * and pretending otherwise would be worse than saying nothing. */
    stateExplainerOpen: false,

    // --- filters (session-scoped; a filter is not a setting) ---------------
    componentFilter: '',
    /** Livewire state filter — matches a property name at any depth. */
    stateFilter: '',
    /** Alpine scope filter — matches a scope's name, selector or its keys. */
    alpineFilter: '',
    eventSearch: '',
    eventSourceFilter: null as EventSource | null,
    eventComponentFilter: null as string | null,
    timelineSearch: '',
    timelineComponentFilter: null as string | null,
    requestSearch: '',

    /**
     * Clear watermarks (M5 §3/§4) — panel-local, by timestamp, so a replay or
     * re-sync re-hides exactly what was cleared. The agent's buffer is never
     * touched: Clear hides, it does not delete.
     */
    eventsClearedAt: 0,
    timelineClearedAt: 0,

    // --- on-page highlight (M5 §2) ---------------------------------------
    /** Component whose row is hovered; drives the transient overlay. */
    hoveredComponentId: null as string | null,
    /** Persistent per-component Highlight toggle from the detail header. */
    pinnedHighlightId: null as string | null,
    highlightAll: false,

    /** Collapsed component-tree nodes (panel-local, ids only). */
    collapsedComponentIds: [] as string[],

    /** Component ids currently auto-refreshing (M5 §5). */
    autoRefreshing: [] as string[],
    /** Set when a toggle was refused at the cap; cleared when a slot frees. */
    autoRefreshRefusedFor: null as string | null,

    // --- durable settings, mirrored from PrefsStore ------------------------
    prefs: { ...DEFAULT_PREFS } as PanelPrefs,
    prefsPersistent: true,
    /** The theme DevTools reports; light when it reports none. What the panel
     * wears is `resolveTheme(prefs.themeOverride, devtoolsTheme)`. */
    devtoolsTheme: 'light' as Theme,
    /** False when the browser exposed no devtools theme signal. */
    devtoolsThemeKnown: true,
  }),
  actions: {
    loadPrefs() {
      this.prefs = { ...prefs.all() };
      this.prefsPersistent = prefs.isPersistent();
    },
    setPref<K extends keyof PanelPrefs>(key: K, value: PanelPrefs[K]) {
      prefs.set(key, value);
      this.prefs = { ...prefs.all() };
    },

    /** What is selected in a tab: the part of a view the history keeps. */
    locationOf(tab: PanelTab): NavLocation<PanelTab, ServerWithin> {
      const target =
        tab === 'components'
          ? this.selectedComponentId
          : tab === 'events'
            ? this.selectedEventKey
            : tab === 'timeline'
              ? this.selectedTimelineKey
              : tab === 'requests'
                ? this.selectedRequestId
                : tab === 'server'
                  ? this.selectedServerKey
                  : null;
      if (tab !== 'server') return { tab, target };
      return {
        tab,
        target,
        within: {
          detailTab: this.serverDetailTab,
          query: this.selectedServerQuery,
          component: this.selectedServerComponent,
        },
      };
    },
    /** Every change of tab goes through here, so each one is a step of the
     * history. A link sets what it selects first, then moves. */
    goTo(tab: PanelTab) {
      if (tab === this.activeTab) return;
      const leaving = this.locationOf(this.activeTab);
      this.activeTab = tab;
      this.nav = visit(this.nav, leaving, this.locationOf(tab));
    },
    setTab(tab: PanelTab) {
      this.goTo(tab);
    },
    /** One step through the views visited: the tab, and what was selected in
     * it. A target that has since left the panel leaves the tab with nothing
     * selected, as when it leaves under a selection. */
    stepHistory(delta: -1 | 1) {
      const next = step(this.nav, this.locationOf(this.activeTab), delta);
      if (next === null) return;
      this.nav = next;
      const { tab, target } = next.entries[next.index]!;
      if (tab === 'components') this.selectedComponentId = target;
      else if (tab === 'events') this.selectedEventKey = target;
      else if (tab === 'requests') this.selectedRequestId = target;
      else if (tab === 'server') {
        this.selectedServerKey = target;
        // The sub-tab and what was selected under it, as the reader left them.
        const { within } = next.entries[next.index]!;
        if (within) {
          this.serverDetailTab = within.detailTab;
          this.selectedServerQuery = within.query;
          this.selectedServerComponent = within.component;
        }
      } else if (tab === 'timeline') {
        // A commit, or a row under one, needs the commits shown, as when a link led here.
        if (target !== null && !/^(dom|lifecycle|morph):/.test(target) && !this.isTimelineKindOn('commits')) {
          this.toggleTimelineKind('commits');
        }
        this.selectedTimelineKey = target;
      }
      this.activeTab = tab;
    },
    goBack() {
      this.stepHistory(-1);
    },
    goForward() {
      this.stepHistory(1);
    },
    /** Where a step would lead, or null: the buttons' state and their names. */
    historyTarget(delta: -1 | 1): PanelTab | null {
      return neighbour(this.nav, delta)?.tab ?? null;
    },
    /** The Server sub-tab a step would lead to, where the entry names one. */
    historyServerTab(delta: -1 | 1): ServerDetailTab | null {
      return neighbour(this.nav, delta)?.within?.detailTab ?? null;
    },
    /**
     * A link followed INSIDE the Server tab is a step too: `leaving` is where
     * the reader was before the link changed anything, and where they are now
     * is added, so Back returns to the list, the row and the sub-tab they
     * came from. Nothing is added when the link led nowhere new.
     */
    stepWithinServer(leaving: NavLocation<PanelTab, ServerWithin>) {
      if (this.activeTab !== 'server') return;
      const arriving = this.locationOf('server');
      const a = leaving.within;
      const b = arriving.within;
      if (
        a !== undefined &&
        b !== undefined &&
        a.detailTab === b.detailTab &&
        a.query?.payload === b.query?.payload &&
        a.query?.key === b.query?.key &&
        a.component?.payload === b.component?.payload &&
        a.component?.id === b.component?.id
      ) {
        return;
      }
      this.nav = visit(this.nav, leaving, arriving);
    },
    /** Server › a component's Details → Queries: that query's row, selected —
     * or, with no key, the list ("N more in the Queries tab"). */
    openServerQuery(payload: string, key: string | null) {
      const leaving = this.locationOf('server');
      this.showQuerySection('components');
      if (key !== null) this.selectedServerQuery = { payload, key };
      this.serverDetailTab = 'queries';
      this.stepWithinServer(leaving);
    },
    /** Server › a query's Details → Performance: that component, selected. */
    openServerComponent(payload: string, id: string) {
      const leaving = this.locationOf('server');
      this.selectedServerComponent = { payload, id };
      this.serverDetailTab = 'performance';
      this.stepWithinServer(leaving);
    },
    select(componentId: string | null) {
      this.selectedComponentId = componentId;
    },
    selectRequest(requestId: string | null) {
      this.selectedRequestId = requestId;
    },
    selectServerPayload(key: string | null) {
      this.selectedServerKey = key;
    },
    setRequestDetailTab(tab: RequestDetailTab) {
      this.requestDetailTab = tab;
    },
    selectChange(request: string, component: string, property: string | null) {
      this.selectedChange = property === null ? null : { request, component, property };
    },
    /** Requests → Server: that request's payload, selected (the list pins). */
    openServerPayload(key: string) {
      this.selectedServerKey = key;
      this.goTo('server');
    },
    /** Events → Timeline: the commit that dispatched an event, pointed out —
     * the commits filter is turned on if it was off, or the row would be hidden. */
    showInTimeline(commitId: string) {
      if (!this.isTimelineKindOn('commits')) this.toggleTimelineKind('commits');
      this.selectedTimelineKey = commitKey(commitId);
      this.goTo('timeline');
    },
    /** Server → Requests: that request selected, on the sub-tab last used. */
    openRequest(requestId: string) {
      this.selectedRequestId = requestId;
      this.goTo('requests');
    },
    setServerQuerySort(sort: QuerySort) {
      this.serverQuerySort = sort;
    },
    setServerPerfSort(sort: PerformanceSort) {
      this.serverPerfSort = sort;
    },
    toggleServerComponent(componentId: string) {
      this.collapsedServerComponents = this.collapsedServerComponents.includes(componentId)
        ? this.collapsedServerComponents.filter((id) => id !== componentId)
        : [...this.collapsedServerComponents, componentId];
    },
    setComponentDetailTab(tab: ComponentDetailTab) {
      this.componentDetailTab = tab;
    },
    setServerDetailTab(tab: ServerDetailTab) {
      this.serverDetailTab = tab;
    },
    selectServerQuery(payload: string, key: string | null) {
      this.selectedServerQuery = key === null ? null : { payload, key };
    },
    selectServerComponent(payload: string, id: string | null) {
      this.selectedServerComponent = id === null ? null : { payload, id };
    },
    toggleQuerySection(section: string) {
      this.collapsedQuerySections = this.collapsedQuerySections.includes(section)
        ? this.collapsedQuerySections.filter((key) => key !== section)
        : [...this.collapsedQuerySections, section];
    },
    showQuerySection(section: string) {
      this.collapsedQuerySections = this.collapsedQuerySections.filter((key) => key !== section);
    },
    selectEvent(key: string | null) {
      this.selectedEventKey = key;
    },
    selectTimelineRow(key: string | null) {
      this.selectedTimelineKey = key;
    },
    /** Timeline → Events: that event selected. The Events filters that could
     * hide it are cleared, or the link would lead to an empty detail. */
    openEvent(key: string) {
      this.eventSearch = '';
      this.eventSourceFilter = null;
      this.eventComponentFilter = null;
      this.selectedEventKey = key;
      this.goTo('events');
    },
    /** Any tab → Components: that component selected. */
    openComponent(componentId: string) {
      this.selectedComponentId = componentId;
      this.goTo('components');
    },
    isDisclosureOpen(name: string, fallback: boolean): boolean {
      return this.disclosures[name] ?? fallback;
    },
    setDisclosure(name: string, open: boolean) {
      this.disclosures[name] = open;
    },
    isExpanded(componentId: string, path: string): boolean {
      return this.expanded[componentId]?.includes(path) ?? false;
    },
    toggleExpanded(componentId: string, path: string) {
      const paths = this.expanded[componentId] ?? [];
      this.expanded[componentId] = paths.includes(path)
        ? paths.filter((p) => p !== path)
        : [...paths, path];
    },
    /** Expand/collapse all: the tree toolbar acts on the whole registry. */
    setExpandedPaths(componentId: string, paths: string[]) {
      if (paths.length === 0) delete this.expanded[componentId];
      else this.expanded[componentId] = paths;
    },
    collapseAll() {
      this.expanded = Object.create(null) as Record<string, string[]>;
    },
    isComponentCollapsed(componentId: string): boolean {
      return this.collapsedComponentIds.includes(componentId);
    },
    toggleComponentCollapsed(componentId: string) {
      this.collapsedComponentIds = this.isComponentCollapsed(componentId)
        ? this.collapsedComponentIds.filter((id) => id !== componentId)
        : [...this.collapsedComponentIds, componentId];
    },
    expandAllComponents() {
      this.collapsedComponentIds = [];
    },

    // --- Alpine scopes ----------------------------------------------------
    isScopeCollapsed(key: string): boolean {
      return this.collapsedScopeKeys.includes(key);
    },
    toggleScopeCollapsed(key: string) {
      this.collapsedScopeKeys = this.isScopeCollapsed(key)
        ? this.collapsedScopeKeys.filter((entry) => entry !== key)
        : [...this.collapsedScopeKeys, key];
    },
    expandAllScopes(keys: readonly string[]) {
      const wanted = new Set(keys);
      this.collapsedScopeKeys = this.collapsedScopeKeys.filter((key) => !wanted.has(key));
    },
    collapseAllScopes(keys: readonly string[]) {
      const already = new Set(this.collapsedScopeKeys);
      this.collapsedScopeKeys = [
        ...this.collapsedScopeKeys,
        ...keys.filter((key) => !already.has(key)),
      ];
    },
    setStateFilter(query: string) {
      this.stateFilter = query;
    },
    setAlpineFilter(query: string) {
      this.alpineFilter = query;
    },
    toggleAlpineExplainer() {
      this.alpineExplainerOpen = !this.alpineExplainerOpen;
    },
    toggleStateExplainer() {
      this.stateExplainerOpen = !this.stateExplainerOpen;
    },
    /**
     * Collapse everything past the first scope, ONCE per component, and only
     * where there are enough scopes for opening all of them to be a wall.
     * Applied once by design: a re-capture that re-closed a scope the reader
     * had opened would be the panel arguing with them.
     */
    applyDefaultScopeCollapse(componentId: string, forest: AlpineScopeForest | undefined) {
      if (this.scopeDefaultsApplied.includes(componentId)) return;
      const keys = defaultCollapsedKeys(forest);
      this.scopeDefaultsApplied = [...this.scopeDefaultsApplied, componentId];
      if (keys.length > 0) this.collapseAllScopes(keys);
    },
    collapseAllComponents(componentIds: readonly string[]) {
      this.collapsedComponentIds = [...componentIds];
    },

    // --- timestamps, filters, watermarks ---------------------------------
    setTimestampMode(mode: TimestampMode) {
      this.setPref('timestampMode', mode);
    },
    toggleTimelineKind(kind: TimelineKind) {
      const current = this.prefs.timelineKinds;
      this.setPref(
        'timelineKinds',
        current.includes(kind) ? current.filter((k) => k !== kind) : [...current, kind],
      );
    },
    isTimelineKindOn(kind: TimelineKind): boolean {
      return this.prefs.timelineKinds.includes(kind);
    },
    setMaskValues(on: boolean) {
      this.setPref('maskValues', on);
    },
    setShowLifecycleEvents(show: boolean) {
      this.setPref('showLifecycleEvents', show);
    },
    setSlowRequestMs(ms: number) {
      this.setPref(
        'slowRequestMs',
        Math.min(SLOW_REQUEST_MAX_MS, Math.max(SLOW_REQUEST_MIN_MS, Math.round(ms))),
      );
    },
    setSplit(
      key: 'splitComponents' | 'splitEvents' | 'splitRequests' | 'splitComponentState',
      px: number,
    ) {
      this.setPref(key, px);
    },
    setAlpineCollapsed(collapsed: boolean) {
      this.setPref('alpineCollapsed', collapsed);
    },
    /** Clear hides everything currently listed; nothing is deleted anywhere. */
    clearEvents(latestTs: number) {
      this.eventsClearedAt = Math.max(this.eventsClearedAt, latestTs);
      this.selectedEventKey = null;
    },
    clearTimeline(latestTs: number) {
      this.timelineClearedAt = Math.max(this.timelineClearedAt, latestTs);
      this.selectedTimelineKey = null;
    },

    // --- highlight --------------------------------------------------------
    setHovered(componentId: string | null) {
      this.hoveredComponentId = componentId;
    },
    togglePinnedHighlight(componentId: string) {
      this.pinnedHighlightId = this.pinnedHighlightId === componentId ? null : componentId;
    },
    setHighlightAll(on: boolean) {
      this.highlightAll = on;
    },
    /** Hover wins over the pinned toggle, which wins over highlight-all. */
    highlightTarget(): { target: string; scroll?: boolean } | null {
      if (this.hoveredComponentId !== null) return { target: this.hoveredComponentId };
      if (this.pinnedHighlightId !== null) return { target: this.pinnedHighlightId };
      if (this.highlightAll) return { target: 'all' };
      return null;
    },

    // --- auto-refresh -----------------------------------------------------
    setAutoRefreshing(ids: string[]) {
      this.autoRefreshing = ids;
      if (this.autoRefreshRefusedFor !== null && ids.length < 3) {
        this.autoRefreshRefusedFor = null;
      }
    },
    refuseAutoRefresh(componentId: string | null) {
      this.autoRefreshRefusedFor = componentId;
    },

    // --- theme ------------------------------------------------------------
    setDevtoolsTheme(theme: Theme, known: boolean) {
      this.devtoolsTheme = theme;
      this.devtoolsThemeKnown = known;
    },
    /** null is Auto: follow DevTools again. */
    setThemeOverride(override: ThemeOverride) {
      this.setPref('themeOverride', override);
    },

    /** Keep what still resolves in the replaced registry; prune the rest. */
    pruneAgainst(components: readonly ComponentSnapshot[]) {
      const byId = new Map(components.map((c) => [c.id, c]));
      if (this.selectedComponentId !== null && !byId.has(this.selectedComponentId)) {
        this.selectedComponentId = null;
      }
      if (this.pinnedHighlightId !== null && !byId.has(this.pinnedHighlightId)) {
        this.pinnedHighlightId = null;
      }
      if (this.hoveredComponentId !== null && !byId.has(this.hoveredComponentId)) {
        this.hoveredComponentId = null;
      }
      if (this.eventComponentFilter !== null && !byId.has(this.eventComponentFilter)) {
        this.eventComponentFilter = null;
      }
      if (this.timelineComponentFilter !== null && !byId.has(this.timelineComponentFilter)) {
        this.timelineComponentFilter = null;
      }
      this.nav = forgetTargets(this.nav, 'components', (id) => byId.has(id));
      this.collapsedComponentIds = this.collapsedComponentIds.filter((id) => byId.has(id));
      this.scopeDefaultsApplied = this.scopeDefaultsApplied.filter((id) => byId.has(id));

      // Scope keys live and die with their elements, so a replaced page takes
      // every one of them with it. Keeping a collapse for a key that no
      // longer exists would silently close whichever scope inherits the key
      // string next — which, since keys are never reused, cannot happen, but
      // the list would still grow without bound across a long session.
      const liveScopeKeys = new Set<string>();
      for (const component of components) {
        for (const scope of component.alpine?.scopes ?? []) liveScopeKeys.add(scope.key);
      }
      this.collapsedScopeKeys = this.collapsedScopeKeys.filter((key) => liveScopeKeys.has(key));

      const next: Record<string, string[]> = Object.create(null) as Record<string, string[]>;
      for (const [componentId, paths] of Object.entries(this.expanded)) {
        const snapshot = byId.get(componentId);
        if (snapshot === undefined) continue;
        const kept = paths.filter((path) => {
          // An Alpine row survives while its scope does; a Livewire row
          // survives while its property does. Two address spaces, one list.
          const scopeKey = scopeKeyOfExpansionPath(path);
          return scopeKey === null
            ? statePathExists(snapshot.state, path)
            : liveScopeKeys.has(scopeKey);
        });
        if (kept.length > 0) next[componentId] = kept;
      }
      this.expanded = next;
    },
  },
});

export { TIMELINE_KINDS };
export type { EventSource, TimelineKind, TimestampMode };
