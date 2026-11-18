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
  /**
   * Where a `page navigated` line led: the path and query string of the
   * document the tab moved to. Kept apart from the text so the view can hide
   * the query string while values are masked.
   */
  path?: string;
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
    /** A full navigation of the inspected tab, and where it led when the
     * browser said. */
    logNavigation(path?: string) {
      this.lifecycle.push({ ts: Date.now(), text: 'page navigated', ...(path === undefined ? {} : { path }) });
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
