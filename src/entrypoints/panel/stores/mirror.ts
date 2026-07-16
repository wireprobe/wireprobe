/**
 * AGENT-MIRRORED state (spec §6): `sync:full` REPLACES these slices wholesale
 * (never merges); `evt` batches append after passing the replay gate. Batches
 * for an unknown session queue here until their `sync:full` lands.
 */

import { defineStore } from 'pinia';
import type { EvtFrame, LivewireVersion, NormalizedEvent, SyncFullFrame } from '../../../protocol';

export const useMirrorStore = defineStore('mirror', {
  state: () => ({
    sessionId: null as string | null,
    livewireVersion: null as LivewireVersion,
    events: [] as NormalizedEvent[],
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
      this.events = [...data.events];
    },
    appendEvents(events: NormalizedEvent[]) {
      this.events.push(...events);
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
