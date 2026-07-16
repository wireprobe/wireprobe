/**
 * Page agent — MAIN world, document_start (spec §1.1).
 *
 * The only context allowed to touch `window.Livewire`. Tiny and inert on
 * non-Livewire pages: listener registration plus a single `agent-probe`
 * postMessage, nothing else. No browser.* APIs exist in this world — the
 * bridge's repeated ready/token handshake is the ONLY transport signal the
 * agent can observe (spec §6).
 *
 * Owns sequencing: random sessionId per document lifetime, `evt` batching
 * (100 ms / 64 KB) with per-batch seq, and force-flush before snapshotting.
 */

import { detectVersion } from '../../adapters/livewire/detect';
import type { Frame, LivewireVersion, NormalizedEvent } from '../../protocol';
import { agentAnnounce, syncFull } from '../../protocol';
import { RingBuffer } from '../../shared/buffer/ring-buffer';
import { AgentBatcher } from '../../shared/messaging/agent-batcher';
import { isPageMessage, PAGE_SOURCE } from '../../shared/messaging/page-transport';
import { randomId } from '../../shared/messaging/random-id';

export default defineContentScript({
  matches: ['<all_urls>'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    // randomId(), not crypto.randomUUID(): the latter is secure-context-only
    // and Livewire dev sites commonly run on plain HTTP (http://app.test).
    const sessionId = randomId();
    const buffer = new RingBuffer<NormalizedEvent>(500);
    let version: LivewireVersion = null;
    let token: string | null = null;
    const preTokenQueue: Frame[] = [];

    function post(frame: Frame): void {
      if (token === null) {
        preTokenQueue.push(frame);
        return;
      }
      window.postMessage({ source: PAGE_SOURCE, dir: 'to-panel', token, frame }, '*');
    }

    const batcher = new AgentBatcher({ sessionId, send: post });

    function emit(event: NormalizedEvent): void {
      buffer.push(event);
      batcher.push(event);
    }

    function announce(): void {
      // Lazy re-detection catches legacy pages (no `livewire:init`) when the
      // panel asks — detection only, never hooks (spec §2).
      if (version === null) version = detectVersion(window as never);
      post(agentAnnounce(sessionId, version));
    }

    window.addEventListener('message', (e: MessageEvent) => {
      if (e.source !== window) return;
      const msg: unknown = e.data;
      if (!isPageMessage(msg)) return;

      if (msg.dir === 'bridge-hello' || msg.dir === 'bridge-ready') {
        token = msg.token;
        while (preTokenQueue.length > 0) post(preTokenQueue.shift()!);
        // bridge-ready = a Port was (re-)established: transport-ready signal.
        if (msg.dir === 'bridge-ready') announce();
        return;
      }

      if (msg.dir === 'to-page' && msg.token === token) {
        const frame = msg.frame;
        if (frame.kind === 'hello') {
          announce();
        } else if (frame.kind === 'sync:request') {
          // Force-flush BEFORE snapshotting so throughSeq covers every event
          // the snapshot reflects (spec §6 — the pending-batch race).
          const throughSeq = batcher.forceFlush();
          post(syncFull(sessionId, throughSeq, buffer.toArray(), []));
        }
      }
    });

    // One-shot: installs nothing until Livewire announces itself.
    document.addEventListener(
      'livewire:init',
      () => {
        version = detectVersion(window as never);
        if (version === 3 || version === 4 || version === 'legacy') {
          emit({ type: 'livewire:detected', version, ts: Date.now() });
          announce();
        }
      },
      { once: true },
    );

    // Boot-order handshake: if the bridge loaded first, ask it to repeat
    // bridge-hello so we obtain the token.
    window.postMessage({ source: PAGE_SOURCE, dir: 'agent-probe' }, '*');
  },
});
