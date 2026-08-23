/**
 * One agent per document (spec §1.1).
 *
 * Firefox re-injects content scripts into already-open tabs when a temporary
 * add-on is reloaded. Without this claim, the second agent mints a second
 * `sessionId`, both answer every `sync:request`, and the panel reports a page
 * reload that never happened.
 */

import { describe, expect, it } from 'vitest';
import { AGENT_SENTINEL, claimAgentSlot } from '../src/shared/messaging/agent-slot';

const host = (): Record<string, unknown> => ({});

describe('agent slot', () => {
  it('grants the first caller and refuses every later one', () => {
    const window = host();
    expect(claimAgentSlot(window)).toBe(true);
    expect(claimAgentSlot(window)).toBe(false);
    expect(claimAgentSlot(window)).toBe(false);
  });

  it('leaves the mark out of the page’s own enumeration', () => {
    const window = host();
    claimAgentSlot(window);
    expect(Object.keys(window)).toEqual([]);
    expect(AGENT_SENTINEL in window).toBe(true);
  });

  it('stands down for a mark the page already carries', () => {
    // A page can switch the agent off this way. Per the §1.2 threat model that
    // is strictly less harmful than what a hostile page can already do, and a
    // silent agent beats a duplicated one.
    expect(claimAgentSlot({ [AGENT_SENTINEL]: true })).toBe(false);
  });

  it('ignores a same-named value that is not the mark', () => {
    const window: Record<string, unknown> = { [AGENT_SENTINEL]: 'something else' };
    expect(claimAgentSlot(window)).toBe(true);
  });

  it('runs anyway when the mark cannot be written', () => {
    // A frozen window is a name clash, not a reason to disable the agent.
    const frozen = Object.freeze(host());
    expect(claimAgentSlot(frozen)).toBe(true);
  });

  it('lets a later build redefine the mark', () => {
    const window = host();
    claimAgentSlot(window);
    expect(() =>
      Object.defineProperty(window, AGENT_SENTINEL, { value: true, configurable: true }),
    ).not.toThrow();
  });
});
