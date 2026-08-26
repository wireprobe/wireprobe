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

/** `cmd:highlight`, `cmd:watch` and `cmd:recapture` are deliberately absent.
 * The first two are subscriptions rather than operations with an outcome the
 * user waits on — hover re-asserts a highlight about once a second, and a
 * watch follows every selection change — so tracking either would evict real
 * command history. `cmd:recapture` is a refresh whose whole result is the
 * `alpine:scopes` event that follows it; there is nothing for a row to say
 * that the re-rendered scopes do not. The agent acks all three; the panel
 * simply does not record them. */
export type TrackedCommandKind = 'set' | 'call' | 'inspect' | 'dispatch';

export interface PendingCommand {
  id: string;
  originalId: string;
  reissueCount: number;
  kind: TrackedCommandKind;
  /** Absent for a global event replay, which targets no component. */
  componentId?: string;
  path?: string;
  /** Alpine scope key for a scope-addressed inspect (M5.2 §2). Its absence
   * is what makes a path a Livewire path. */
  scope?: string;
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
  /** Undefined for a Livewire path. A scope key and a Livewire path are
   * different addresses even when the path text matches, so both are part of
   * the key rather than one overwriting the other. */
  scope?: string;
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
      if (
        command.kind === 'cmd:highlight' ||
        command.kind === 'cmd:watch' ||
        command.kind === 'cmd:recapture'
      ) return; // see above
      const kind = command.kind.slice('cmd:'.length) as TrackedCommandKind;
      const data = command.data as Record<string, unknown>;
      this.entries.push({
        id: command.data.id,
        originalId,
        reissueCount,
        kind,
        ...(typeof data['componentId'] === 'string' ? { componentId: data['componentId'] } : {}),
        ...(typeof data['path'] === 'string' ? { path: data['path'] } : {}),
        ...(typeof data['scope'] === 'string' ? { scope: data['scope'] } : {}),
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
        this.cacheInspection(entry.componentId, entry.path, result.value, entry.scope);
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
        if (!snapshot) continue;
        // A Livewire path has to still exist in the new state; a scope-
        // addressed one has to still name a scope in the new forest. Same
        // rule, two address spaces — never reissue a read whose target the
        // sync just told us is gone.
        const alive =
          entry.scope === undefined
            ? statePathExists(snapshot.state, entry.path)
            : (snapshot.alpine?.scopes ?? []).some((scope) => scope.key === entry.scope);
        if (!alive) continue;
        const fresh = cmdInspect(newId(), entry.componentId, entry.path, entry.scope);
        this.register(fresh, entry.originalId, entry.reissueCount + 1);
        reissues.push(fresh);
      }
      return reissues;
    },
    cacheInspection(componentId: string, path: string, value: JsonValue, scope?: string) {
      const existing = this.inspectCache.find(
        (entry) =>
          entry.componentId === componentId && entry.path === path && entry.scope === scope,
      );
      if (existing) existing.value = value;
      else this.inspectCache.push({ componentId, path, value, ...(scope !== undefined ? { scope } : {}) });
    },
    inspectedValue(componentId: string, path: string, scope?: string): JsonValue | undefined {
      return this.inspectCache.find(
        (entry) =>
          entry.componentId === componentId && entry.path === path && entry.scope === scope,
      )?.value;
    },
    invalidateComponent(componentId: string) {
      this.inspectCache = this.inspectCache.filter((entry) => entry.componentId !== componentId);
    },
    /**
     * Drop what a scope key no longer names (ADR-0005 §5). A scope that left
     * the forest took its values with it, and the cache must not keep showing
     * them under a header that is now some other scope's — the exact failure
     * identity replaced the index to prevent.
     */
    invalidateMissingScopes(componentId: string, liveKeys: ReadonlySet<string>) {
      this.inspectCache = this.inspectCache.filter(
        (entry) =>
          entry.componentId !== componentId ||
          entry.scope === undefined ||
          liveKeys.has(entry.scope),
      );
    },
    invalidateAllInspection() {
      this.inspectCache = [];
    },
    latestFor(componentId: string, kind: TrackedCommandKind, path?: string, scope?: string) {
      return [...this.entries]
        .reverse()
        .find(
          (entry) =>
            entry.componentId === componentId &&
            entry.kind === kind &&
            entry.scope === scope &&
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
