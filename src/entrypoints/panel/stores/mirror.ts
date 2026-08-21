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
  ComponentSnapshot,
  EvtFrame,
  LivewireVersion,
  NormalizedEvent,
  RegistryScan,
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
     * The agent's registry census — `wire:id` roots seen vs components
     * registered, both read on the page at the same instant. Null until an
     * agent reports one; the tree then simply shows no scan line rather
     * than inventing numbers from `components.length`.
     */
    scan: null as RegistryScan | null,
    queuedBatches: [] as EvtFrame[],
  }),
  actions: {
    setAnnounce(data: {
      sessionId: string;
      livewireVersion: LivewireVersion;
      alpineVersion?: string;
    }) {
      this.sessionId = data.sessionId;
      this.livewireVersion = data.livewireVersion;
      // An announce that predates Alpine's boot must not erase a version a
      // later one already established.
      if (data.alpineVersion !== undefined) this.alpineVersion = data.alpineVersion;
    },
    /** Replacement semantics — clear and rebuild, never merge (spec §6). */
    replaceFromSync(data: SyncFullFrame['data']) {
      useCommandsStore().invalidateAllInspection();
      this.sessionId = data.sessionId;
      // Measure the raw frame data before it becomes reactive state.
      const events: NormalizedEvent[] = [];
      const sizes: number[] = [];
      this.eventBytes = appendBoundedInPlace(events, sizes, 0, data.events);
      this.events = events;
      this.eventSizes = sizes;
      this.components = [...data.components];
      this.scan = data.scan ?? null;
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
        case 'component:destroy':
          useCommandsStore().invalidateComponent(event.componentId);
          this.components = this.components.filter((c) => c.id !== event.componentId);
          break;
        case 'registry:scan':
          this.scan = event.scan;
          break;
        case 'commit:success':
          useCommandsStore().invalidateComponent(event.componentId);
          if (event.component !== undefined) this.upsert(event.component);
          break;
        case 'alpine:scopes': {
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
          break;
        default:
          break;
      }
    },
    /** Same id updates in place (duplicate observation ≠ duplicate node). */
    upsert(snapshot: ComponentSnapshot) {
      const index = this.components.findIndex((c) => c.id === snapshot.id);
      if (index === -1) {
        this.components.push(snapshot);
      } else {
        this.components[index] = snapshot;
      }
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
