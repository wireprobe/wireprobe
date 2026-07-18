/**
 * PANEL-LOCAL UI state (spec §6, M2 §5): the active tab, component
 * selection, and expanded/collapsed state rows. A `sync:full` replacement
 * never touches this store — instead `pruneAgainst` drops only the
 * references whose IDs/paths no longer exist in the replaced registry.
 */

import { defineStore } from 'pinia';
import type { ComponentSnapshot } from '../../../protocol';
import { statePathExists } from '../viewmodel/state-paths';

export type PanelTab = 'components' | 'timeline' | 'requests' | 'diagnostics';

export const useUiStore = defineStore('ui', {
  state: () => ({
    activeTab: 'components' as PanelTab,
    selectedComponentId: null as string | null,
    selectedRequestId: null as string | null,
    /** Expanded state-tree paths per component id. Null prototype: ids are
     * page-controlled, and a `wire:id="__proto__"` must not reach the
     * Object.prototype setter through the reactive proxy. */
    expanded: Object.create(null) as Record<string, string[]>,
  }),
  actions: {
    setTab(tab: PanelTab) {
      this.activeTab = tab;
    },
    select(componentId: string | null) {
      this.selectedComponentId = componentId;
    },
    selectRequest(requestId: string | null) {
      this.selectedRequestId = requestId;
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
    /** Keep what still resolves in the replaced registry; prune the rest. */
    pruneAgainst(components: readonly ComponentSnapshot[]) {
      const byId = new Map(components.map((c) => [c.id, c]));
      if (this.selectedComponentId !== null && !byId.has(this.selectedComponentId)) {
        this.selectedComponentId = null;
      }
      const next: Record<string, string[]> = Object.create(null) as Record<string, string[]>;
      for (const [componentId, paths] of Object.entries(this.expanded)) {
        const snapshot = byId.get(componentId);
        if (snapshot === undefined) continue;
        const kept = paths.filter((path) => statePathExists(snapshot.state, path));
        if (kept.length > 0) next[componentId] = kept;
      }
      this.expanded = next;
    },
  },
});
