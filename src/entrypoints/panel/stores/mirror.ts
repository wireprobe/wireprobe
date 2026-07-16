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
  SyncFullFrame,
} from '../../../protocol';
import { EVENT_BUFFER_CAPACITY } from '../../../shared/buffer/ring-buffer';

export const useMirrorStore = defineStore('mirror', {
  state: () => ({
    sessionId: null as string | null,
    livewireVersion: null as LivewireVersion,
    events: [] as NormalizedEvent[],
    components: [] as ComponentSnapshot[],
    queuedBatches: [] as EvtFrame[],
  }),
  actions: {
    setAnnounce(data: { sessionId: string; livewireVersion: LivewireVersion }) {
      this.sessionId = data.sessionId;
      this.livewireVersion = data.livewireVersion;
    },
    /** Replacement semantics — clear and rebuild, never merge (spec §6). */
    replaceFromSync(data: SyncFullFrame['data']) {
      this.sessionId = data.sessionId;
      this.events = data.events.slice(-EVENT_BUFFER_CAPACITY);
      this.components = [...data.components];
    },
    /** Post-gate batches: append to history AND reduce into the registry. */
    appendEvents(events: NormalizedEvent[]) {
      for (const event of events) this.reduce(event);
      this.events.push(...events);
      if (this.events.length > EVENT_BUFFER_CAPACITY) {
        this.events.splice(0, this.events.length - EVENT_BUFFER_CAPACITY);
      }
    },
    /** Incremental registry reduction (M2 §5). */
    reduce(event: NormalizedEvent) {
      switch (event.type) {
        case 'component:init':
          this.upsert(event.component);
          break;
        case 'component:destroy':
          this.components = this.components.filter((c) => c.id !== event.componentId);
          break;
        case 'commit:success':
          if (event.component !== undefined) this.upsert(event.component);
          break;
        case 'page:navigated':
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
