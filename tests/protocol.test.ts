import { describe, expect, it } from 'vitest';
import {
  agentAnnounce,
  evt,
  hello,
  isCtlMessage,
  isFrame,
  PV,
  syncFull,
  syncRequest,
} from '../src/protocol';

describe('frame validation (spec §6 envelope + §1.2 schema-validate everything)', () => {
  it('accepts every builder-produced frame', () => {
    expect(isFrame(hello())).toBe(true);
    expect(isFrame(agentAnnounce('s1', 3))).toBe(true);
    expect(isFrame(agentAnnounce('s1', 'legacy'))).toBe(true);
    expect(isFrame(agentAnnounce('s1', null))).toBe(true);
    expect(isFrame(syncRequest())).toBe(true);
    expect(isFrame(syncFull('s1', 0, [], []))).toBe(true);
    expect(
      isFrame(
        syncFull('s1', 2, [], [
          { id: 'c1', name: 'counter', parentId: null, order: 0, state: { count: 1 }, badges: {} },
        ]),
      ),
    ).toBe(true);
    expect(
      isFrame(evt('s1', 1, [{ type: 'livewire:detected', version: 3, ts: 123 }])),
    ).toBe(true);
  });

  it('rejects frames without the pv envelope', () => {
    expect(isFrame({ kind: 'hello', data: {} })).toBe(false);
    expect(isFrame({ pv: 2, kind: 'hello', data: {} })).toBe(false);
  });

  it('rejects unknown kinds — including the removed page:reset frame', () => {
    expect(isFrame({ pv: PV, kind: 'page:reset', data: {} })).toBe(false);
    expect(isFrame({ pv: PV, kind: 'cmd:set', data: {} })).toBe(false); // command frames are not typed yet
  });

  it('rejects tabId smuggling in hello (frames carry no tabId — spec §6)', () => {
    expect(isFrame({ pv: PV, kind: 'hello', data: { tabId: 7 } })).toBe(false);
  });

  it('rejects malformed data per kind', () => {
    expect(isFrame({ pv: PV, kind: 'agent:announce', data: { sessionId: 1 } })).toBe(false);
    expect(
      isFrame({ pv: PV, kind: 'agent:announce', data: { sessionId: 's', livewireVersion: 2 } }),
    ).toBe(false);
    expect(isFrame({ pv: PV, kind: 'evt', data: { sessionId: 's', seq: 'x', events: [] } })).toBe(
      false,
    );
    expect(
      isFrame({ pv: PV, kind: 'evt', data: { sessionId: 's', seq: 1, events: [{ type: 'bogus' }] } }),
    ).toBe(false);
    expect(isFrame({ pv: PV, kind: 'sync:full', data: { sessionId: 's', events: [] } })).toBe(false);
    // components array is required and structurally validated (M2 §1)
    expect(
      isFrame({ pv: PV, kind: 'sync:full', data: { sessionId: 's', throughSeq: 0, events: [] } }),
    ).toBe(false);
    expect(
      isFrame({
        pv: PV,
        kind: 'sync:full',
        data: {
          sessionId: 's',
          throughSeq: 0,
          events: [],
          components: [
            { id: 'c1', name: 'x', parentId: null, order: 0, state: { fn: () => {} }, badges: {} },
          ],
        },
      }),
    ).toBe(false);
  });

  it('rejects non-objects', () => {
    expect(isFrame(null)).toBe(false);
    expect(isFrame('hello')).toBe(false);
    expect(isFrame(42)).toBe(false);
  });
});

describe('transport-control messages', () => {
  it('accepts the five ctl kinds', () => {
    for (const k of ['ack', 'panel-attached', 'panel-detached', 'wake', 'wake-exhausted']) {
      expect(isCtlMessage({ ctl: k })).toBe(true);
    }
  });

  it('rejects unknown ctl kinds and frame-shaped objects', () => {
    expect(isCtlMessage({ ctl: 'reboot' })).toBe(false);
    expect(isCtlMessage(hello())).toBe(false);
    expect(isCtlMessage(null)).toBe(false);
  });
});
