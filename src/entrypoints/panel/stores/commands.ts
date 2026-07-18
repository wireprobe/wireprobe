/** Panel-local command registry and lazy-inspection cache (M3). */

import { defineStore } from 'pinia';
import {
  cmdInspect,
  type CmdResultFrame,
  type CommandFrame,
  type ComponentSnapshot,
  type JsonValue,
} from '../../../protocol';
import { statePathExists } from '../viewmodel/state-paths';

export type PendingCommandStatus = 'pending' | 'resolved' | 'error' | 'indeterminate';

export interface PendingCommand {
  id: string;
  originalId: string;
  reissueCount: number;
  kind: 'set' | 'call' | 'inspect';
  componentId: string;
  path?: string;
  method?: string;
  status: PendingCommandStatus;
  error?: string;
  sentAt: number;
}

export interface InspectCacheEntry {
  componentId: string;
  path: string;
  value: JsonValue;
}

const HISTORY_CAP = 200;

export const useCommandsStore = defineStore('commands', {
  state: () => ({
    entries: [] as PendingCommand[],
    inspectCache: [] as InspectCacheEntry[],
  }),
  actions: {
    register(command: CommandFrame, originalId = command.data.id, reissueCount = 0) {
      const kind = command.kind.slice('cmd:'.length) as PendingCommand['kind'];
      this.entries.push({
        id: command.data.id,
        originalId,
        reissueCount,
        kind,
        componentId: command.data.componentId,
        ...('path' in command.data ? { path: command.data.path } : {}),
        ...('method' in command.data ? { method: command.data.method } : {}),
        status: 'pending',
        sentAt: Date.now(),
      });
      this.trimHistory();
    },
    resolve(result: CmdResultFrame['data']) {
      const entry = this.entries.find((candidate) => candidate.id === result.id);
      if (!entry || entry.status !== 'pending') return;
      if (!result.ok) {
        entry.status = 'error';
        entry.error = result.error ?? 'command failed';
        return;
      }
      if (entry.kind === 'inspect') {
        if (result.value === undefined || entry.path === undefined) {
          entry.status = 'error';
          entry.error = 'inspect returned no value';
          return;
        }
        this.cacheInspection(entry.componentId, entry.path, result.value);
      }
      entry.status = 'resolved';
    },
    timeout(id: string) {
      const entry = this.entries.find((candidate) => candidate.id === id);
      if (!entry || entry.status !== 'pending') return;
      entry.status = 'indeterminate';
      entry.error = 'no result received before timeout';
    },
    /** Run after every full replacement. Pending set/call commands become
     * indeterminate; one same-session inspect reissue may be returned. */
    prepareAfterSync(
      previousSessionId: string | null,
      nextSessionId: string,
      components: readonly ComponentSnapshot[],
      newId: () => string,
    ): CommandFrame[] {
      this.invalidateAllInspection();
      const reissues: CommandFrame[] = [];
      const pending = this.entries.filter((entry) => entry.status === 'pending');
      const sameSession = previousSessionId !== null && previousSessionId === nextSessionId;
      for (const entry of pending) {
        entry.status = 'indeterminate';
        if (
          !sameSession ||
          entry.kind !== 'inspect' ||
          entry.path === undefined ||
          entry.reissueCount >= 1
        ) {
          continue;
        }
        const snapshot = components.find((component) => component.id === entry.componentId);
        if (!snapshot || !statePathExists(snapshot.state, entry.path)) continue;
        const fresh = cmdInspect(newId(), entry.componentId, entry.path);
        this.register(fresh, entry.originalId, entry.reissueCount + 1);
        reissues.push(fresh);
      }
      return reissues;
    },
    cacheInspection(componentId: string, path: string, value: JsonValue) {
      const existing = this.inspectCache.find(
        (entry) => entry.componentId === componentId && entry.path === path,
      );
      if (existing) existing.value = value;
      else this.inspectCache.push({ componentId, path, value });
    },
    inspectedValue(componentId: string, path: string): JsonValue | undefined {
      return this.inspectCache.find(
        (entry) => entry.componentId === componentId && entry.path === path,
      )?.value;
    },
    invalidateComponent(componentId: string) {
      this.inspectCache = this.inspectCache.filter((entry) => entry.componentId !== componentId);
    },
    invalidateAllInspection() {
      this.inspectCache = [];
    },
    latestFor(componentId: string, kind: PendingCommand['kind'], path?: string) {
      return [...this.entries]
        .reverse()
        .find(
          (entry) =>
            entry.componentId === componentId &&
            entry.kind === kind &&
            (path === undefined || entry.path === path),
        );
    },
    trimHistory() {
      while (this.entries.length > HISTORY_CAP) {
        const settled = this.entries.findIndex((entry) => entry.status !== 'pending');
        if (settled === -1) break;
        this.entries.splice(settled, 1);
      }
    },
  },
});
