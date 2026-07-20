import { describe, expect, it } from 'vitest';
import { createV3CommandExecutor, createV4CommandExecutor, V3_RESERVED_CALL_NAMES, V4_RESERVED_CALL_NAMES, unsupportedCommand } from '../src/adapters/livewire/commands';
import { cmdCall, cmdInspect, cmdSet } from '../src/protocol';
import { isInspectableStub, isSerializedStub } from '../src/shared/serialization';

describe('v3 command executor', () => {
  it('dispatches set/call, maps refresh, and acknowledges without awaiting network promises', async () => {
    const calls: unknown[][] = [];
    const wire = {
      $set: (...args: unknown[]) => { calls.push(['set', ...args]); return new Promise(() => {}); },
      $call: (...args: unknown[]) => { calls.push(['call', ...args]); return Promise.reject(new Error('network')); },
      $refresh: () => { calls.push(['refresh']); return Promise.resolve(); },
      $get: () => 1,
    };
    const execute = createV3CommandExecutor({ find: () => wire });
    expect((await execute(cmdSet('s', 'c', 'items.0.name', 'Ada'))).data.ok).toBe(true);
    expect((await execute(cmdCall('c', 'c', 'increment', [2]))).data.ok).toBe(true);
    expect((await execute(cmdCall('r', 'c', '$refresh', []))).data.ok).toBe(true);
    expect(calls).toEqual([
      ['set', 'items.0.name', 'Ada'],
      ['call', 'increment', 2],
      ['refresh'],
    ]);
    await Promise.resolve(); // rejected server promise was swallowed
  });

  it('rejects unknown components, local throws, and canonical paths not representable in dot notation', async () => {
    expect((await createV3CommandExecutor({ find: () => null })(cmdSet('x', 'missing', 'count', 1))).data).toMatchObject({ ok: false, error: 'component not found' });
    const throwing = createV3CommandExecutor({ find: () => ({ $set: () => { throw new Error('local boom'); } }) });
    expect((await throwing(cmdSet('x', 'c', 'count', 1))).data).toMatchObject({ ok: false, error: 'local boom' });
    let reached = false;
    const execute = createV3CommandExecutor({ find: () => ({ $set: () => { reached = true; } }) });
    expect((await execute(cmdSet('x', 'c', 'a\\.b', 1))).data.ok).toBe(false);
    expect(reached).toBe(false);
  });

  it('rejects pinned magics, non-dollar aliases, and reserved proxy names before $call', async () => {
    const called: string[] = [];
    const execute = createV3CommandExecutor({ find: () => ({ $call: (method: string) => called.push(method) }) });
    for (const method of ['$set', '$dispatch', ...V3_RESERVED_CALL_NAMES]) {
      expect((await execute(cmdCall(method, 'c', method, []))).data.ok).toBe(false);
    }
    expect(called).toEqual([]);
  });

  it('inspects current live values with a fresh depth budget and a dedicated cap', async () => {
    let deep: unknown = { leaf: 1 };
    for (let index = 0; index < 6; index += 1) deep = { next: deep };
    const execute = createV3CommandExecutor({ find: () => ({ $get: (path: string) => path === 'deep' ? deep : 'x'.repeat(300 * 1024) }) });
    const nested = await execute(cmdInspect('i1', 'c', 'deep'));
    expect(nested.data.ok).toBe(true);
    expect(isSerializedStub(nested.data.value)).toBe(false); // fresh root, not the original snapshot's stub
    const huge = await execute(cmdInspect('i2', 'c', 'huge'));
    expect(isSerializedStub(huge.data.value)).toBe(true);
    expect((huge.data.value as { size: number }).size).toBeGreaterThan(256 * 1024);
  });

  it('only offers depth/size stubs for inspection and stubs unsupported adapters', async () => {
    expect(isInspectableStub({ __lw_stub: true, type: 'x', size: 1, path: 'x', reason: 'depth' })).toBe(true);
    expect(isInspectableStub({ __lw_stub: true, type: 'x', size: 1, path: 'x', reason: 'size' })).toBe(true);
    expect(isInspectableStub({ __lw_stub: true, type: 'x', size: 0, path: 'x', reason: 'cycle' })).toBe(false);
    expect(isInspectableStub({ __lw_stub: true, type: 'x', size: 0, path: 'x', reason: 'unsupported' })).toBe(false);
    expect((await unsupportedCommand(cmdInspect('i', 'c', 'x'))).data).toMatchObject({ ok: false, error: expect.stringContaining('unsupported') });
    expect((await unsupportedCommand(cmdSet('v4', 'c', 'count', 1))).data).toMatchObject({ ok: false, error: expect.stringContaining('unsupported') });
  });
});

describe('v4 command executor', () => {
  it('uses the v4 proxy surface and rejects every pinned v4 alias locally', async () => {
    const calls: unknown[][] = [];
    const execute = createV4CommandExecutor({ find: () => ({
      $set: (...args: unknown[]) => calls.push(['set', ...args]),
      $call: (...args: unknown[]) => calls.push(['call', ...args]),
      $refresh: () => calls.push(['refresh']),
      $get: () => ({ current: true }),
    }) });
    expect((await execute(cmdSet('s4', 'c', 'count', 2))).data.ok).toBe(true);
    expect((await execute(cmdCall('c4', 'c', 'increment', [2]))).data.ok).toBe(true);
    expect((await execute(cmdCall('r4', 'c', '$refresh', []))).data.ok).toBe(true);
    for (const name of V4_RESERVED_CALL_NAMES) {
      expect((await execute(cmdCall(`deny-${name}`, 'c', name, []))).data.ok).toBe(false);
    }
    expect(calls).toEqual([
      ['set', 'count', 2],
      ['call', 'increment', 2],
      ['refresh'],
    ]);
  });
});
