/**
 * One page agent per document (spec §1.1).
 *
 * Firefox re-injects content scripts into already-open tabs when a temporary
 * add-on is reloaded, so a second agent can start in a document where the
 * first one is still running. Two agents mint two `sessionId`s and BOTH answer
 * every `sync:request`, which the panel reads — correctly, by its own rules —
 * as the page being replaced over and over. The user sees "session replaced —
 * page fully reloaded" on a page that never reloaded, and whichever agent
 * answers last wins.
 *
 * THE INCUMBENT WINS and the newcomer stands down. That direction is not a
 * preference: it is the only one that works with a one-sided change. The
 * incumbent's listeners are already bound and an agent from an older build
 * would not understand a request to yield, so a newcomer cannot reliably take
 * over. It is also the better outcome — the incumbent holds the registry and
 * the buffered history that the newcomer, having missed every hook, does not.
 *
 * Consequence worth knowing while developing: after reloading the extension,
 * the agent still running is the one from the PREVIOUS build. Reload the page
 * to get the new one — which is what the panel has always asked for anyway.
 */

/** Page-visible, like `PAGE_SOURCE` — the MAIN world is the page's own. */
export const AGENT_SENTINEL = '__wireprobeAgent';

/**
 * True when the caller may run as this document's agent. Call once, first
 * thing: a false answer means another agent owns the document and this one
 * must do nothing at all — no listeners, no probe, no adapter.
 */
export function claimAgentSlot(host: Record<string, unknown>): boolean {
  // Strictly `true`, so a page that happens to carry the name with some other
  // value does not silently switch the agent off.
  if (host[AGENT_SENTINEL] === true) return false;
  try {
    Object.defineProperty(host, AGENT_SENTINEL, {
      value: true,
      writable: false,
      // Out of `Object.keys(window)`: the agent is a guest on this page.
      enumerable: false,
      // A later build may need to redefine it.
      configurable: true,
    });
  } catch {
    // A frozen window, or a non-configurable property of the same name. Run
    // anyway: a name clash is a worse reason to disable the agent than the
    // duplicate it would prevent.
    return true;
  }
  return true;
}
