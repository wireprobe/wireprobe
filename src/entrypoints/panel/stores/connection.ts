/**
 * PANEL-LOCAL state (spec §6): survives every re-sync — `sync:full`
 * replacement applies to agent-mirrored state only. Holds the connection
 * status, the wake-exhaustion latch (the panel owns it; background restarts
 * never re-arm wake retries), and the panel-synthesized lifecycle log
 * (session-replaced entries etc.).
 */

import { defineStore } from 'pinia';
import type { NormalizedEvent } from '../../../protocol';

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
   * Where a navigation or a reload led: the path and query string. Kept
   * apart from the text so the view can hide the query string while values
   * are masked.
   */
  path?: string;
  /** The site a `site changed` line names; shown before its path. */
  origin?: string;
  /**
   * A `synced` line that stands for a run of them: how many syncs in a row,
   * and when the first one was. `ts` and the text's `throughSeq` are the
   * latest's. See `logSync`.
   */
  sync?: { times: number; since: number };
}

export const useConnectionStore = defineStore('connection', {
  state: () => ({
    status: 'connecting' as ConnectionStatus,
    syncing: false,
    latched: false,
    lifecycle: [] as LifecycleEntry[],
    /** The newest `page:navigated` event already in the log, by its own
     * timestamp: a re-sync replays the buffer, and a visit is logged once. */
    navigationsLoggedThrough: 0,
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
    /**
     * The panel took a full snapshot. It does on every reconnect, and on an
     * idle page that is every time the browser stops the idle extension —
     * about twice a minute. A run of syncs with nothing else logged between
     * them is therefore ONE line: its count, when the run began, and the
     * latest `throughSeq`. The number may move within a run — the panel's
     * own re-read of the selected component after each sync is a batch —
     * and that is not news about the connection. Anything else logged ends
     * the run, so the log keeps every change and loses only the repetition.
     */
    logSync(throughSeq: number, hint?: string) {
      const now = Date.now();
      const text = `synced (throughSeq ${throughSeq})`;
      const last = this.lifecycle.at(-1);
      if (last?.sync !== undefined) {
        last.sync.times += 1;
        last.ts = now;
        last.text = text;
        return;
      }
      this.lifecycle.push({ ts: now, text, ...(hint === undefined ? {} : { hint }), sync: { times: 1, since: now } });
    },
    /**
     * `wire:navigate` visits, from the page agent's own `page:navigated`
     * events — the same in every browser, once per visit, at the time it
     * happened. (The browser's own navigation signal is not used for this:
     * Chrome raises it for a visit's history changes, twice, and Firefox only
     * for a real document load.) Events already logged are skipped, so the
     * buffer a re-sync replays adds nothing.
     */
    logNavigations(events: readonly NormalizedEvent[]): number {
      let logged = 0;
      for (const event of events) {
        if (event.type !== 'page:navigated' || event.ts <= this.navigationsLoggedThrough) continue;
        this.navigationsLoggedThrough = event.ts;
        this.lifecycle.push({ ts: event.ts, text: 'page navigated', ...(event.path === undefined ? {} : { path: event.path }) });
        logged += 1;
      }
      return logged;
    },
    /**
     * The tab moved to another SITE. Every other tab of the panel starts over
     * with the new document, and so does this log: the lines above were about
     * a different application, and paths without their origin would read as
     * if they belonged to this one. The first line says where the log now is.
     */
    startOver(origin: string, path: string) {
      this.lifecycle = [
        {
          ts: Date.now(),
          text: 'site changed — the log starts over',
          hint: 'The tab loaded a different site. The lines logged for the previous site were cleared.',
          origin,
          path,
        },
      ];
    },
    /** A new agent session: the document was loaded afresh — at `path`, when
     * the agent said where. */
    logSessionReplaced(path?: string) {
      this.lifecycle.push({
        ts: Date.now(),
        text: 'session replaced — page fully reloaded',
        ...(path === undefined ? {} : { path }),
      });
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
