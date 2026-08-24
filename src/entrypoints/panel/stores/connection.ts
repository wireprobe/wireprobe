/**
 * PANEL-LOCAL state (spec §6): survives every re-sync — `sync:full`
 * replacement applies to agent-mirrored state only. Holds the connection
 * status, the wake-exhaustion latch (the panel owns it; background restarts
 * never re-arm wake retries), and the panel-synthesized lifecycle log
 * (session-replaced entries etc.).
 */

import { defineStore } from 'pinia';

export type ConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'no-livewire'
  | 'unsupported'
  | 'inaccessible'
  | 'disconnected';

export interface LifecycleEntry {
  ts: number;
  text: string;
  /**
   * Optional plain-language explanation, shown as the row's tooltip. It
   * belongs to the site that WRITES the line — a log entry and the sentence
   * excusing its jargon should never drift apart in two files.
   */
  hint?: string;
}

export const useConnectionStore = defineStore('connection', {
  state: () => ({
    status: 'connecting' as ConnectionStatus,
    syncing: false,
    latched: false,
    lifecycle: [] as LifecycleEntry[],
  }),
  actions: {
    setStatus(status: ConnectionStatus) {
      this.status = status;
    },
    beginSync() {
      this.syncing = true;
    },
    endSync() {
      this.syncing = false;
    },
    log(text: string, hint?: string) {
      this.lifecycle.push({ ts: Date.now(), text, ...(hint === undefined ? {} : { hint }) });
    },
    latch() {
      this.latched = true;
      this.status = 'inaccessible';
    },
    /** Cleared ONLY by navigation or an explicit user retry (spec §6). */
    clearLatch() {
      this.latched = false;
    },
  },
});
