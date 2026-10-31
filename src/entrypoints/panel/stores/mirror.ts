/**
 * AGENT-MIRRORED state (spec §6, M2 §5): `sync:full` REPLACES these slices
 * wholesale — never merges. The `components` array is the AUTHORITATIVE
 * registry at snapshot time; the replayed `events` are NEVER reduced into
 * it (they are already reflected there — only batches with
 * `seq > throughSeq`, applied through appendEvents, mutate the mirrored
 * registry). Event history is bounded to the agent's replay-buffer
 * capacity: the panel must not grow an unbounded second history.
 */

import { defineStore } from 'pinia';
import type {
  CompanionState,
  ComponentSnapshot,
  EvtFrame,
  JsonRecord,
  LivewireVersion,
  NormalizedEvent,
  RegistryScan,
  RuntimeCoverageKey,
  SyncFullFrame,
} from '../../../protocol';
import { appendBoundedInPlace } from '../../../shared/buffer/ring-buffer';
import { useCommandsStore } from './commands';

export const useMirrorStore = defineStore('mirror', {
  state: () => ({
    sessionId: null as string | null,
    livewireVersion: null as LivewireVersion,
    /** Alpine's exact version when it published one (M5). */
    alpineVersion: null as string | null,
    events: [] as NormalizedEvent[],
    /** Byte size of each retained event, measured once at insertion —
     * appending a batch never re-measures the retained history. */
    eventSizes: [] as number[],
    eventBytes: 0,
    components: [] as ComponentSnapshot[],
    /**
     * State as of the last COMMIT, per component id (M5.1 §2) — the baseline
     * the state pane diffs against to mark uncommitted values.
     *
     * Written by `component:init`, `commit:success` and `sync:full`; NOT by
     * `component:state`, which is a local re-read and carries no claim about
     * what the server holds.
     *
     * A `sync:full` does NOT reset it within the same session. Chrome kills
     * the MV3 service worker after ~30s idle, so the panel reconnects and
     * re-syncs routinely while nothing at all has happened on the page —
     * discarding the baseline there would silently drop the marks every half
     * minute of typing. A re-sync tells us what the state IS, never what was
     * committed, so it is no reason to forget what we already saw committed.
     * See `replaceFromSync` for how the three sources are layered.
     *
     * Null prototype: component ids are page-controlled, and a
     * `wire:id="__proto__"` must not reach Object.prototype through the
     * reactive proxy.
     */
    committedState: Object.create(null) as Record<string, JsonRecord>,
    /**
     * The session those baselines belong to. Tracked separately from
     * `sessionId` on purpose: `setAnnounce` writes `sessionId` as soon as a
     * reconnect announces, which on a reloaded page is already the NEW id by
     * the time the sync arrives — comparing against it would carry a dead
     * page's baselines into a fresh one.
     */
    committedSession: null as string | null,
    /**
     * The agent's registry census — `wire:id` roots seen vs components
     * registered, both read on the page at the same instant. Null until an
     * agent reports one; the tree then simply shows no scan line rather
     * than inventing numbers from `components.length`.
     */
    scan: null as RegistryScan | null,
    /**
     * Capabilities the agent OBSERVED to be missing on this runtime (M5.4 §7).
     *
     * Empty is the normal state and means "nothing has shown a capability is
     * missing" — NOT "everything works". The panel therefore renders these as
     * losses and never renders the complement as a guarantee.
     */
    coverage: [] as RuntimeCoverageKey[],
    /** Byte length of the Livewire bundle this page loaded (ADR-0010); the
     * panel resolves it against the shipped size dictionary. */
    bundleBytes: null as number | null,
    /** The `?id=` asset hash on the bundle's URL — the key that survives a
     * cached response, where the byte length does not (ADR-0010 amendment 1). */
    bundleAssetId: null as string | null,
    /**
     * What the agent knows about the companion in THIS document (M6.1).
     * Null until an agent reports it — which renders exactly like "not
     * observed", the state of every page without the companion. Current
     * state, like `scan` and `coverage`: set by `sync:full` and replaced by
     * each `companion:state`, never reduced from replayed `pro:data`.
     */
    companion: null as CompanionState | null,
    queuedBatches: [] as EvtFrame[],
  }),
  getters: {
    /** Whether this document has carried a companion payload (M6.1 §1's
     * observed-state rule). The gate for the Server tab, and the only one. */
    companionObserved: (state): boolean => state.companion?.observed === true,
  },
  actions: {
    setAnnounce(data: {
      sessionId: string;
      livewireVersion: LivewireVersion;
      alpineVersion?: string;
      bundleBytes?: number;
      bundleAssetId?: string;
    }) {
      // A new session is a new document, and nothing the old one reported is
      // evidence about this one. Field-found: a panel that had seen one app
      // kept its bundle size across a navigation to another and offered it as
      // this page's identity — only the Alpine cross-check stopped a wrong
      // release being named. Runtime identity is per-document, so it clears
      // with the document.
      if (data.sessionId !== this.sessionId) {
        this.alpineVersion = null;
        this.bundleBytes = null;
        this.bundleAssetId = null;
        // A full document load resets what was observed (M6.1 §1).
        this.companion = null;
      }
      this.sessionId = data.sessionId;
      this.livewireVersion = data.livewireVersion;
      // Within ONE session the rule is the opposite: an announce that predates
      // Alpine's boot, or the bundle's timing entry existing, must not erase
      // what a later one established.
      if (data.alpineVersion !== undefined) this.alpineVersion = data.alpineVersion;
      if (data.bundleBytes !== undefined) this.bundleBytes = data.bundleBytes;
      if (data.bundleAssetId !== undefined) this.bundleAssetId = data.bundleAssetId;
    },
    /** Replacement semantics — clear and rebuild, never merge (spec §6). */
    replaceFromSync(data: SyncFullFrame['data']) {
      useCommandsStore().invalidateAllInspection();
      // A baseline belongs to the document that produced it: a new session
      // means a reloaded page, and every commit we remember refers to a dead
      // one. Within the same session it stays valid — see `committedState`.
      const carried =
        this.committedSession === data.sessionId
          ? this.committedState
          : (Object.create(null) as Record<string, JsonRecord>);
      this.sessionId = data.sessionId;
      // Measure the raw frame data before it becomes reactive state.
      const events: NormalizedEvent[] = [];
      const sizes: number[] = [];
      this.eventBytes = appendBoundedInPlace(events, sizes, 0, data.events);
      this.events = events;
      this.eventSizes = sizes;
      this.components = [...data.components];
      this.committedState = this.rebuildCommitted(data, carried);
      this.committedSession = data.sessionId;
      this.scan = data.scan ?? null;
      this.coverage = data.coverage ?? [];
      this.companion = data.companion ?? null;
    },
    /**
     * The committed baseline after a `sync:full`, layered most-authoritative
     * last:
     *
     * 1. what we already knew, carried forward (same session only);
     * 2. what the replayed history proves — the newest `component:init` or
     *    `commit:success` per component. This is NOT reducing replayed events
     *    into the registry (spec §6 forbids that, and `components` above is
     *    untouched by this): those events are records of commits, which is
     *    exactly what a committed baseline is. They arrive in order and the
     *    ring buffer evicts oldest-first, so a later event can never be
     *    overwritten by an earlier one. `component:state` cannot appear here
     *    at all — it is shed from replay by construction.
     * 3. current state, for a component we have never seen committed. The
     *    marks then mean "changed since this sync" rather than "since the
     *    last commit", which under-claims (a value typed before the sync goes
     *    unmarked) and so errs toward saying too little. Inventing a real
     *    baseline by re-reading `wire:snapshot` is forbidden — spec §2.2,
     *    hard constraint #4.
     */
    rebuildCommitted(
      data: SyncFullFrame['data'],
      carried: Record<string, JsonRecord>,
    ): Record<string, JsonRecord> {
      const committed: Record<string, JsonRecord> = Object.create(null) as Record<
        string,
        JsonRecord
      >;
      for (const component of data.components) {
        const prior = carried[component.id];
        if (prior !== undefined) committed[component.id] = prior;
      }
      for (const event of data.events) {
        if (event.type === 'component:init') {
          committed[event.component.id] = event.component.state;
        } else if (event.type === 'commit:success' && event.component !== undefined) {
          committed[event.component.id] = event.component.state;
        }
      }
      for (const component of data.components) {
        if (committed[component.id] === undefined) committed[component.id] = component.state;
      }
      return committed;
    },
    /** Post-gate batches: append to history AND reduce into the registry. */
    appendEvents(events: NormalizedEvent[]) {
      for (const event of events) this.reduce(event);
      this.eventBytes = appendBoundedInPlace(
        this.events,
        this.eventSizes,
        this.eventBytes,
        events,
      );
    },
    /** Incremental registry reduction (M2 §5). */
    reduce(event: NormalizedEvent) {
      switch (event.type) {
        case 'component:init':
          useCommandsStore().invalidateComponent(event.component.id);
          this.upsert(event.component);
          break;
        case 'component:state':
          // Local re-read: the displayed value moves, the committed baseline
          // deliberately does not — that gap IS the uncommitted marking.
          this.upsert(event.component, false);
          break;
        case 'component:destroy':
          useCommandsStore().invalidateComponent(event.componentId);
          this.components = this.components.filter((c) => c.id !== event.componentId);
          delete this.committedState[event.componentId];
          break;
        case 'registry:scan':
          this.scan = event.scan;
          break;
        case 'runtime:coverage':
          // A full snapshot, not a delta: the agent emits only on change, and
          // the newest report replaces whatever stood before it.
          this.coverage = event.unavailable;
          break;
        case 'companion:state':
          // Also a full snapshot: the agent's current knowledge replaces ours.
          this.companion = event.state;
          break;
        case 'commit:success':
          useCommandsStore().invalidateComponent(event.componentId);
          if (event.component !== undefined) this.upsert(event.component);
          break;
        case 'alpine:scopes': {
          // A fetched Alpine value belongs to the scope that produced it, so
          // a re-capture that no longer carries that scope key takes the
          // cached value with it (ADR-0005 §5).
          useCommandsStore().invalidateMissingScopes(
            event.componentId,
            new Set(event.scopes.scopes.map((scope) => scope.key)),
          );
          const index = this.components.findIndex((component) => component.id === event.componentId);
          if (index !== -1) {
            const component = this.components[index]!;
            this.components[index] = event.scopes.count > 0
              ? { ...component, alpine: event.scopes }
              : (() => {
                  const { alpine: _alpine, ...withoutAlpine } = component;
                  return withoutAlpine;
                })();
          }
          break;
        }
        case 'page:navigated':
          useCommandsStore().invalidateAllInspection();
          // Soft reload: the agent cleared and re-enumerates; mirroring the
          // clear here keeps the tree correct whether or not cleanup-driven
          // destroys arrived first. Timeline history is untouched.
          this.components = [];
          this.committedState = Object.create(null) as Record<string, JsonRecord>;
          break;
        default:
          break;
      }
    },
    /**
     * Same id updates in place (duplicate observation ≠ duplicate node).
     * `committed` records whether this snapshot is also the new committed
     * baseline — true for every server-driven source, false for a local
     * re-read (M5.1 §2).
     */
    upsert(snapshot: ComponentSnapshot, committed = true) {
      // EVERY snapshot carries the current Alpine forest, so every snapshot is
      // a chance for a scope to have gone. Pruning here rather than at each
      // call site is what makes the rule unconditional: a fetched Alpine value
      // is only ever shown under the scope that produced it (ADR-0005 §5).
      useCommandsStore().invalidateMissingScopes(
        snapshot.id,
        new Set((snapshot.alpine?.scopes ?? []).map((scope) => scope.key)),
      );
      const index = this.components.findIndex((c) => c.id === snapshot.id);
      if (index === -1) {
        this.components.push(snapshot);
      } else {
        this.components[index] = snapshot;
      }
      if (committed) this.committedState[snapshot.id] = snapshot.state;
    },
    /** Committed baseline for one component; null when none is known yet. */
    committedFor(componentId: string): JsonRecord | null {
      return this.committedState[componentId] ?? null;
    },
    componentName(id: string): string | null {
      return this.components.find((c) => c.id === id)?.name ?? null;
    },
    queueBatch(frame: EvtFrame) {
      this.queuedBatches.push(frame);
    },
    drainQueued(): EvtFrame[] {
      const drained = this.queuedBatches;
      this.queuedBatches = [];
      return drained;
    },
  },
});
