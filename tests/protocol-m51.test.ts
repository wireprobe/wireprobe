/** M5.1 protocol additions: cmd:watch and component:state. */

import { describe, expect, it } from 'vitest';
import {
  cmdWatch,
  componentInit,
  componentState,
  isAgentToPanelFrame,
  isCommandFrame,
  isFrame,
  isNormalizedEvent,
  isPanelToAgentFrame,
  PV,
  type ComponentSnapshot,
} from '../src/protocol';
import { projectEventForReplay } from '../src/shared/alpine';

const snapshot = (over: Partial<ComponentSnapshot> = {}): ComponentSnapshot => ({
  id: 'bE4cN0',
  name: 'contact-form',
  parentId: null,
  order: 0,
  state: { name: 'ada', email: '' },
  badges: {},
  ...over,
});

describe('cmd:watch', () => {
  it('builds and validates the pinned shape', () => {
    const frame = cmdWatch('cmd-1', 'bE4cN0');
    expect(frame).toEqual({
      pv: PV,
      kind: 'cmd:watch',
      data: { id: 'cmd-1', componentId: 'bE4cN0' },
    });
    expect(isFrame(frame)).toBe(true);
  });

  it('carries null as the documented clear — not an absent field', () => {
    const cleared = cmdWatch('cmd-2', null);
    expect(cleared.data.componentId).toBeNull();
    expect(isFrame(cleared)).toBe(true);
    expect(isFrame({ pv: PV, kind: 'cmd:watch', data: { id: 'cmd-2' } })).toBe(false);
  });

  it('rejects an empty id, an empty componentId, and a non-string id', () => {
    expect(isFrame({ pv: PV, kind: 'cmd:watch', data: { id: '', componentId: 'c' } })).toBe(false);
    expect(isFrame({ pv: PV, kind: 'cmd:watch', data: { id: 'c', componentId: '' } })).toBe(false);
    expect(isFrame({ pv: PV, kind: 'cmd:watch', data: { id: 1, componentId: null } })).toBe(false);
  });

  it('is panel→agent only, so a forged page-side frame is dropped at the boundary', () => {
    const frame = cmdWatch('cmd-3', 'bE4cN0');
    expect(isCommandFrame(frame)).toBe(true);
    expect(isPanelToAgentFrame(frame)).toBe(true);
    expect(isAgentToPanelFrame(frame)).toBe(false);
  });
});

describe('component:state', () => {
  it('validates the same snapshot shape component:init carries', () => {
    const event = componentState(1_700_000_000_000, snapshot());
    expect(event).toEqual({
      type: 'component:state',
      ts: 1_700_000_000_000,
      component: snapshot(),
    });
    expect(isNormalizedEvent(event)).toBe(true);
  });

  it('rejects a malformed snapshot exactly as component:init does', () => {
    for (const type of ['component:init', 'component:state']) {
      expect(isNormalizedEvent({ type, ts: 1, component: { id: '' } })).toBe(false);
      expect(isNormalizedEvent({ type, ts: 1 })).toBe(false);
    }
  });

  it('rides an evt batch like every other normalized event', () => {
    expect(
      isFrame({
        pv: PV,
        kind: 'evt',
        data: { sessionId: 's', seq: 1, events: [componentState(5, snapshot())] },
      }),
    ).toBe(true);
  });

  it('never survives into the replay buffer, however much budget is free', () => {
    expect(projectEventForReplay(componentState(1, snapshot()), 10_000_000)).toBeNull();
    expect(projectEventForReplay(componentState(1, snapshot()), 0)).toBeNull();
    // The committed sibling is retained under the same budget — the shedding
    // is about what the event MEANS, not about its size.
    const init = componentInit(1, snapshot());
    expect(projectEventForReplay(init, 10_000_000)).toBe(init);
  });
});
