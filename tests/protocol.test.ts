import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  agentAnnounce,
  cmdCall,
  cmdInspect,
  cmdResult,
  cmdSet,
  evt,
  hello,
  isCtlMessage,
  isFrame,
  type FrameKind,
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
    expect(isFrame(cmdSet('x1', 'c1', 'count', 2))).toBe(true);
    expect(isFrame(cmdCall('x2', 'c1', 'increment', [1, { safe: true }]))).toBe(true);
    expect(isFrame(cmdInspect('x3', 'c1', 'deep.value'))).toBe(true);
    expect(isFrame(cmdResult('x4', true, { nested: ['large', 1] }))).toBe(true);
    expect(isFrame(cmdResult('x5', false, undefined, 'nope'))).toBe(true);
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
    expect(isFrame({ pv: PV, kind: 'cmd:unknown', data: {} })).toBe(false);
  });

  // The closed-set assertion moved to tests/protocol-m5.test.ts, where M5
  // grows it deliberately from nine kinds to eleven. Its purpose is
  // no-ACCIDENTAL-growth, so it lives in one place, not two.
  it('still rejects a kind that was never added', () => {
    const kinds: FrameKind[] = ['hello', 'cmd:set'];
    expect(kinds).toHaveLength(2);
    expect(isFrame({ pv: PV, kind: 'cmd:alpine:get', data: {} })).toBe(false);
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
    expect(isFrame({ ...cmdSet('x', 'c', 'p', 1), data: { id: '', componentId: 'c', path: 'p', value: 1 } })).toBe(false);
    expect(isFrame({ ...cmdSet('x', 'c', 'p', 1), data: { id: 'x', componentId: 'c', path: 'p', value: () => {} } })).toBe(false);
    expect(isFrame({ ...cmdCall('x', 'c', 'go', []), data: { id: 'x', componentId: 'c', method: 'go', params: [1n] } })).toBe(false);
    expect(isFrame({ pv: PV, kind: 'cmd:result', data: { id: 'x', ok: false } })).toBe(false);
    expect(isFrame({ pv: PV, kind: 'cmd:result', data: { id: 'x', ok: false, error: 'x', value: 1 } })).toBe(false);
  });

  it('rejects non-objects', () => {
    expect(isFrame(null)).toBe(false);
    expect(isFrame('hello')).toBe(false);
    expect(isFrame(42)).toBe(false);
  });

  it('accepts state-bearing command frames from a foreign realm (Firefox Xray smoke)', () => {
    const set = runInNewContext('({ pv: 1, kind: "cmd:set", data: { id: "s", componentId: "c", path: "count", value: 7 } })');
    const call = runInNewContext('({ pv: 1, kind: "cmd:call", data: { id: "c", componentId: "c", method: "increment", params: [2, { nested: true }] } })');
    const result = runInNewContext(`({ pv: 1, kind: "cmd:result", data: { id: "i", ok: true, value: { rows: Array.from({ length: 40 }, (_, i) => ({ i, values: [i, i + 1] })) } } })`);
    expect(isFrame(set)).toBe(true);
    expect(isFrame(call)).toBe(true);
    expect(isFrame(result)).toBe(true);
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
