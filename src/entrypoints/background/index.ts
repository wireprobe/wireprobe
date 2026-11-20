/**
 * Background — stateless router (spec §1.3, §6).
 * Chrome runs this as a service worker, Firefox as an event page: all
 * listeners register synchronously, nothing here relies on SW-specific
 * globals, and no state survives suspension by design.
 *
 * Routing is transport metadata only: content Ports are keyed by
 * `port.sender.tab.id`; panel Ports encode their inspected tabId in the Port
 * name (`wireprobe-panel:<tabId>`). No frame ever carries a tabId.
 */

import type { Frame } from '../../protocol';
import { ctl, isAgentToPanelFrame, isFrame, isPanelToAgentFrame } from '../../protocol';
import { WakeController } from '../../shared/messaging/wake';
import { popupPath } from '../popup/state';

type Port = ReturnType<typeof browser.runtime.connect>;

interface Pair {
  content?: Port;
  panel?: Port;
  wake: WakeController;
}

const PANEL_PORT_RE = /^wireprobe-panel:(\d+)$/;

export default defineBackground(() => {
  const pairs = new Map<number, Pair>();

  function pairFor(tabId: number): Pair {
    let pair = pairs.get(tabId);
    if (!pair) {
      const created: Pair = {
        // Panel-driven wake (spec §6): "no receiving end" rejections are
        // expected and swallowed inside the controller; exhaustion is
        // reported to the panel, which owns the latch.
        wake: new WakeController({
          sendWake: () => browser.tabs.sendMessage(tabId, ctl('wake')),
          onExhausted: () => {
            try {
              created.panel?.postMessage(ctl('wake-exhausted'));
            } catch {
              // panel Port died meanwhile — nothing to report to
            }
          },
        }),
      };
      pair = created;
      pairs.set(tabId, pair);
    }
    return pair;
  }

  /** Toolbar signal (spec §1.3): icon flip + version badge + this tab's popup —
   * the badge is the deterministic e2e oracle. Legacy/null detections change
   * nothing. */
  function maybeBadge(tabId: number, frame: Frame): void {
    if (frame.kind !== 'agent:announce') return;
    const v = frame.data.livewireVersion;
    if (v !== 3 && v !== 4) return;
    void browser.action.setIcon({
      tabId,
      path: { 16: 'icons/16-color.png', 32: 'icons/32-color.png' },
    });
    void browser.action.setBadgeText({ tabId, text: String(v) });
    // The badge sits on the icon's green tile, so it takes the accent's light
    // value (the panel's dark-theme accent) with the panel's ink for the digit.
    void browser.action.setBadgeBackgroundColor({ tabId, color: '#8edbb5' });
    void browser.action.setBadgeTextColor({ tabId, color: '#202b27' });
    // The popup says what the icon says: this tab's copy carries the version.
    void browser.action.setPopup({ tabId, popup: popupPath(v) });
  }

  function attachContent(tabId: number, port: Port): void {
    const pair = pairFor(tabId);
    pair.content = port;
    pair.wake.ack(); // Port arrival IS the wake acknowledgement
    // Liveness ack FIRST: peers hold their queues until it and recycle
    // unacked Ports — Port creation alone is not liveness (spec §6).
    try {
      port.postMessage(ctl('ack'));
    } catch {
      pair.content = undefined;
      return;
    }
    if (pair.panel) port.postMessage(ctl('panel-attached'));

    port.onMessage.addListener((msg: unknown) => {
      if (!isFrame(msg) || !isAgentToPanelFrame(msg)) return;
      maybeBadge(tabId, msg);
      try {
        pair.panel?.postMessage(msg);
      } catch {
        // panel Port raced away; frame is recoverable via re-sync
      }
    });
    port.onDisconnect.addListener(() => {
      if (pair.content === port) pair.content = undefined;
    });
  }

  function attachPanel(tabId: number, port: Port): void {
    const pair = pairFor(tabId);
    pair.panel = port;
    try {
      port.postMessage(ctl('ack')); // liveness ack (spec §6)
    } catch {
      pair.panel = undefined;
      return;
    }
    if (pair.content) {
      try {
        pair.content.postMessage(ctl('panel-attached'));
      } catch {
        pair.content = undefined;
      }
    }

    port.onMessage.addListener((msg: unknown) => {
      if (!isFrame(msg) || !isPanelToAgentFrame(msg)) return;
      if (pair.content) {
        try {
          pair.content.postMessage(msg);
          return;
        } catch {
          pair.content = undefined;
        }
      }
      pair.wake.start();
    });
    port.onDisconnect.addListener(() => {
      if (pair.panel !== port) return;
      pair.panel = undefined;
      pair.wake.stop(); // wake is panel-driven; no panel, no wake
      try {
        pair.content?.postMessage(ctl('panel-detached'));
      } catch {
        pair.content = undefined;
      }
    });
  }

  browser.runtime.onConnect.addListener((port) => {
    const panelMatch = PANEL_PORT_RE.exec(port.name);
    if (panelMatch) {
      attachPanel(Number(panelMatch[1]), port);
      return;
    }
    const tabId = port.sender?.tab?.id;
    if (typeof tabId === 'number') {
      attachContent(tabId, port);
      return;
    }
    port.disconnect(); // unknown peer
  });
});
