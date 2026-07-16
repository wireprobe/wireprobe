/**
 * postMessage transport between the MAIN-world agent and the ISOLATED-world
 * bridge (spec §1.2).
 *
 * The per-page random token is ANTI-COLLISION NAMESPACING, not a security
 * boundary — MAIN-world code is page-accessible and a malicious page can read
 * and forge it. The real defenses are structural: schema validation on every
 * inbound frame, and `cmd:*` frames accepted from the panel Port side only.
 *
 * Message directions:
 * - `bridge-hello`  bridge → page, at bridge boot: token distribution only.
 * - `bridge-ready`  bridge → page, after EVERY successful Port (re)connection:
 *                   the transport-ready signal (the MAIN-world agent cannot
 *                   observe the Port itself). The agent replies with
 *                   `agent:announce`.
 * - `agent-probe`   page → bridge, at agent boot (tokenless): asks the bridge
 *                   to repeat `bridge-hello` in case the agent loaded second.
 * - `to-panel`      page → bridge: application frame from the agent.
 * - `to-page`       bridge → page: panel-originated application frame.
 */

import type { Frame } from '../../protocol';
import { isFrame } from '../../protocol';

export const PAGE_SOURCE = '__wireprobe' as const;

export type PageMessage =
  | { source: typeof PAGE_SOURCE; dir: 'bridge-hello'; token: string }
  | { source: typeof PAGE_SOURCE; dir: 'bridge-ready'; token: string }
  | { source: typeof PAGE_SOURCE; dir: 'agent-probe' }
  | { source: typeof PAGE_SOURCE; dir: 'to-panel'; token: string; frame: Frame }
  | { source: typeof PAGE_SOURCE; dir: 'to-page'; token: string; frame: Frame };

export function isPageMessage(value: unknown): value is PageMessage {
  if (typeof value !== 'object' || value === null) return false;
  const m = value as Record<string, unknown>;
  if (m['source'] !== PAGE_SOURCE) return false;
  switch (m['dir']) {
    case 'bridge-hello':
    case 'bridge-ready':
      return typeof m['token'] === 'string';
    case 'agent-probe':
      return true;
    case 'to-panel':
    case 'to-page':
      return typeof m['token'] === 'string' && isFrame(m['frame']);
    default:
      return false;
  }
}

/**
 * Accepts a framed message only when the token matches AND the frame
 * validates. Returns the frame, or null (drop silently — spec §1.2).
 */
export function acceptFramed(
  message: unknown,
  expectedToken: string,
  dir: 'to-panel' | 'to-page',
): Frame | null {
  if (!isPageMessage(message)) return null;
  if (message.dir !== dir) return null;
  if (message.token !== expectedToken) return null;
  return message.frame;
}
