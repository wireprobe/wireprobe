/**
 * Bridge — ISOLATED world, document_start (spec §1.2).
 *
 * Two-way relay between the page (postMessage + per-page token) and the
 * background (runtime Port). Validates and relays ONLY — batching and
 * sequencing are owned by the page agent (spec §6).
 *
 * Connection policy lives in BridgeConnection (on-demand, Port-scoped
 * attachment, conditional non-replenishing burst). After every successful
 * Port (re)connection the bridge repeats its ready/token handshake toward
 * the page — the MAIN-world agent cannot observe the Port itself.
 */

import { isCtlMessage } from '../../protocol';
import { BridgeConnection } from '../../shared/messaging/bridge-connection';
import { randomId } from '../../shared/messaging/random-id';
import {
  acceptFramed,
  isPageMessage,
  PAGE_SOURCE,
  type PageMessage,
} from '../../shared/messaging/page-transport';

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_start',
  main() {
    // randomId(), not crypto.randomUUID() — secure-context-only (see random-id.ts).
    const token = randomId();
    const post = (m: PageMessage) => window.postMessage(m, '*');

    const conn = new BridgeConnection({
      connectPort: () => {
        const port = browser.runtime.connect();
        return {
          postMessage: (m: unknown) => port.postMessage(m),
          disconnect: () => port.disconnect(),
          onMessage: (cb: (m: unknown) => void) => port.onMessage.addListener(cb),
          onDisconnect: (cb: () => void) => port.onDisconnect.addListener(cb),
        };
      },
      deliverToPage: (frame) => post({ source: PAGE_SOURCE, dir: 'to-page', token, frame }),
      onConnected: () => post({ source: PAGE_SOURCE, dir: 'bridge-ready', token }),
    });

    // Token distribution only — does NOT signal transport-ready, so it never
    // triggers an announce (and thus never opens a Port) on its own.
    post({ source: PAGE_SOURCE, dir: 'bridge-hello', token });

    window.addEventListener('message', (e: MessageEvent) => {
      if (e.source !== window) return;
      const msg: unknown = e.data;
      if (!isPageMessage(msg)) return;
      if (msg.dir === 'agent-probe') {
        post({ source: PAGE_SOURCE, dir: 'bridge-hello', token });
        return;
      }
      // Schema-validated + token-checked; nonconforming frames drop silently.
      const frame = acceptFramed(msg, token, 'to-panel');
      if (frame) conn.send(frame);
    });

    // ctl:wake — the background wants a Port for this tab (a panel connected).
    browser.runtime.onMessage.addListener((msg: unknown) => {
      if (isCtlMessage(msg) && msg.ctl === 'wake') conn.wake();
    });
  },
});
