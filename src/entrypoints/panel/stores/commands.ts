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

/** `cmd:highlight` and `cmd:watch` are deliberately absent. Both are
 * subscriptions rather than operations with an outcome the user waits on —
 * hover re-asserts a highlight about once a second, and a watch follows every
 * selection change — so tracking either would evict real command history.
 * The agent still acks them; the panel simply does not record them. */
export type TrackedCommandKind = 'set' | 'call' | 'inspect' | 'dispatch';

export interface PendingCommand {
  id: string;
  originalId: string;
  reissueCount: number;
  kind: TrackedCommandKind;
  /** Absent for a global event replay, which targets no component. */
  componentId?: string;
  path?: string;
  method?: string;
  /** Event name for a `dispatch`; the row it belongs to keys off this. */
  eventName?: string;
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
      if (command.kind === 'cmd:highlight' || command.kind === 'cmd:watch') return; // see above
      const kind = command.kind.slice('cmd:'.length) as TrackedCommandKind;
      const data = command.data as Record<string, unknown>;
      this.entries.push({
        id: command.data.id,
        originalId,
        reissueCount,
        kind,
        ...(typeof data['componentId'] === 'string' ? { componentId: data['componentId'] } : {}),
        ...(typeof data['path'] === 'string' ? { path: data['path'] } : {}),
        ...(typeof data['method'] === 'string' ? { method: data['method'] } : {}),
        ...(command.kind === 'cmd:dispatch' ? { eventName: command.data.name } : {}),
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
        if (result.value === undefined || entry.path === undefined || entry.componentId === undefined) {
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
    /** Latest replay attempt for one event name — the Events detail rail reads
     * this to show its pending → confirmed / failed / unconfirmed sequence. */
    latestDispatch(eventName: string) {
      return [...this.entries]
        .reverse()
        .find((entry) => entry.kind === 'dispatch' && entry.eventName === eventName);
    },
    /** Run after every full replacement. Pending set/call/dispatch commands
     * become indeterminate; one same-session inspect reissue may be returned. */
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
          entry.componentId === undefined ||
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
    latestFor(componentId: string, kind: TrackedCommandKind, path?: string) {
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
