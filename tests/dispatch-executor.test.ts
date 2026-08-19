/** M5 §3 — event replay through documented dispatch APIs only, plus the
 * dispatch-target normalization both adapters share. */

import { describe, expect, it, vi } from 'vitest';
import { createV3CommandExecutor, createV4CommandExecutor } from '../src/adapters/livewire/commands';
import { readDispatchTarget } from '../src/adapters/livewire/dispatch-target';
import { cmdDispatch, cmdHighlight, DISPATCH_NAME_MAX_CHARS } from '../src/protocol';

function livewire(overrides: Record<string, unknown> = {}) {
  const wire = {
    $dispatch: vi.fn(),
    $dispatchSelf: vi.fn(),
  };
  const lw = {
    find: vi.fn(() => wire),
    dispatch: vi.fn(),
    dispatchTo: vi.fn(),
    ...overrides,
  };
  return { lw, wire };
}

describe('cmd:dispatch execution', () => {
  it('uses the global dispatch when nothing was targeted', async () => {
    const { lw } = livewire();
    const result = await createV3CommandExecutor(lw)(cmdDispatch('c1', 'beacon-pinged', { pings: 4 }));
    expect(result.data).toEqual({ id: 'c1', ok: true });
    expect(lw.dispatch).toHaveBeenCalledWith('beacon-pinged', { pings: 4 });
    expect(lw.dispatchTo).not.toHaveBeenCalled();
  });

  it('scopes through $wire.$dispatch when the origin component is still live', async () => {
    const { lw, wire } = livewire();
    await createV3CommandExecutor(lw)(
      cmdDispatch('c1', 'beacon-pinged', {}, { componentId: 'bE4cN0' }),
    );
    expect(wire.$dispatch).toHaveBeenCalledWith('beacon-pinged', {});
    expect(lw.dispatch).not.toHaveBeenCalled();
  });

  it('falls back to the global dispatch when the origin component is gone', async () => {
    const { lw } = livewire({ find: vi.fn(() => null) });
    const result = await createV3CommandExecutor(lw)(
      cmdDispatch('c1', 'beacon-pinged', {}, { componentId: 'gone' }),
    );
    expect(result.data.ok).toBe(true);
    expect(lw.dispatch).toHaveBeenCalledWith('beacon-pinged', {});
  });

  it('uses dispatchTo for a recorded name target, without needing the origin', async () => {
    const { lw, wire } = livewire();
    await createV3CommandExecutor(lw)(
      cmdDispatch('c1', 'beacon-pinged', { n: 1 }, { targetName: 'EventBeacon' }),
    );
    expect(lw.dispatchTo).toHaveBeenCalledWith('EventBeacon', 'beacon-pinged', { n: 1 });
    expect(wire.$dispatch).not.toHaveBeenCalled();
  });

  it('uses $dispatchSelf for a recorded self target', async () => {
    const { lw, wire } = livewire();
    await createV4CommandExecutor(lw)(
      cmdDispatch('c1', 'ping', {}, { componentId: 'bE4cN0', self: true }),
    );
    expect(wire.$dispatchSelf).toHaveBeenCalledWith('ping', {});
    expect(lw.dispatch).not.toHaveBeenCalled();
  });

  it('refuses a self target whose origin component disappeared, rather than broadcasting', async () => {
    const { lw } = livewire({ find: vi.fn(() => null) });
    const result = await createV4CommandExecutor(lw)(
      cmdDispatch('c1', 'ping', {}, { componentId: 'gone', self: true }),
    );
    expect(result.data.ok).toBe(false);
    expect(result.data.error).toContain('no longer on the page');
    expect(lw.dispatch).not.toHaveBeenCalled();
  });

  it('NEVER dispatches a truncated payload', async () => {
    const { lw } = livewire();
    const stub = { __lw_stub: true, type: 'string', size: 24_576, path: 'note', reason: 'size' };
    const result = await createV3CommandExecutor(lw)(
      cmdDispatch('c1', 'beacon-pinged', { note: stub }),
    );
    expect(result.data.ok).toBe(false);
    expect(result.data.error).toContain('truncated');
    expect(lw.dispatch).not.toHaveBeenCalled();
  });

  it('detects a stub nested inside an array payload', async () => {
    const { lw } = livewire();
    const stub = { __lw_stub: true, type: 'array', size: 9, path: '0', reason: 'depth' };
    const result = await createV3CommandExecutor(lw)(cmdDispatch('c1', 'x', [[{ deep: stub }]]));
    expect(result.data.ok).toBe(false);
    expect(lw.dispatch).not.toHaveBeenCalled();
  });

  it('rejects an empty or whitespace-only event name', async () => {
    const { lw } = livewire();
    const result = await createV3CommandExecutor(lw)(cmdDispatch('c1', '   ', {}));
    expect(result.data.ok).toBe(false);
    expect(result.data.error).toContain('required');
  });

  it('rejects an over-long event name at the executor too', async () => {
    const { lw } = livewire();
    const result = await createV3CommandExecutor(lw)(
      cmdDispatch('c1', 'x'.repeat(DISPATCH_NAME_MAX_CHARS + 1), {}),
    );
    expect(result.data.ok).toBe(false);
    expect(lw.dispatch).not.toHaveBeenCalled();
  });

  it('reports unsupported when the runtime exposes no dispatch API', async () => {
    const result = await createV3CommandExecutor({ find: () => ({}) })(cmdDispatch('c1', 'x', {}));
    expect(result.data.ok).toBe(false);
    expect(result.data.error).toContain('unsupported');
  });

  it('turns a throwing dispatch into a local failure, never an escaped exception', async () => {
    const { lw } = livewire({
      dispatch: () => {
        throw new Error('page exploded');
      },
    });
    const result = await createV3CommandExecutor(lw)(cmdDispatch('c1', 'x', {}));
    expect(result.data.ok).toBe(false);
    expect(result.data.error).toContain('page exploded');
  });

  it('swallows a rejected promise from dispatch — no unhandled rejection, no second result', async () => {
    const { lw } = livewire({ dispatch: () => Promise.reject(new Error('server said no')) });
    const result = await createV3CommandExecutor(lw)(cmdDispatch('c1', 'x', {}));
    expect(result.data.ok).toBe(true);
    await Promise.resolve();
  });

  it('re-applies the standard bounds on replay: an over-cap payload is refused, not truncated silently', async () => {
    const { lw } = livewire();
    // Under the 10 KB per-property cap this row was captured whole, so its
    // replay is faithful.
    await createV3CommandExecutor(lw)(cmdDispatch('c1', 'x', { note: 'y'.repeat(100) }));
    expect(lw.dispatch).toHaveBeenCalledWith('x', { note: 'y'.repeat(100) });

    // Over the cap, re-serialization stubs the property — and the stub check
    // then refuses rather than dispatching a shortened value.
    const result = await createV3CommandExecutor(lw)(
      cmdDispatch('c2', 'x', { note: 'y'.repeat(20_000) }),
    );
    expect(result.data.ok).toBe(false);
    expect(result.data.error).toContain('truncated');
    expect(lw.dispatch).toHaveBeenCalledTimes(1);
  });
});

describe('cmd:highlight never reaches a version adapter', () => {
  it('returns unsupported rather than pretending to have drawn something', async () => {
    const { lw } = livewire();
    const result = await createV3CommandExecutor(lw)(cmdHighlight('h1', 'all'));
    expect(result.data.ok).toBe(false);
    expect(lw.find).not.toHaveBeenCalled();
  });
});

describe('readDispatchTarget', () => {
  it('reads the v3 shape', () => {
    expect(readDispatchTarget({ name: 'x', to: 'EventBeacon' })).toEqual({
      targetName: 'EventBeacon',
    });
    expect(readDispatchTarget({ name: 'x', self: true })).toEqual({ self: true });
  });

  it('reads the v4 shape onto the same normalized fields', () => {
    expect(readDispatchTarget({ name: 'x', component: 'EventBeacon' })).toEqual({
      targetName: 'EventBeacon',
    });
    expect(readDispatchTarget({ name: 'x', ref: 'beacon', el: '#beacon' })).toEqual({
      targetRef: 'beacon',
      targetEl: '#beacon',
    });
  });

  it('records nothing when the entry carries no target — the no-claim case', () => {
    expect(readDispatchTarget({ name: 'x', params: {} })).toEqual({});
    expect(readDispatchTarget({ name: 'x', self: false })).toEqual({});
    expect(readDispatchTarget({ name: 'x', to: '' })).toEqual({});
    expect(readDispatchTarget({ name: 'x', to: 7 })).toEqual({});
  });

  it('bounds every identity string', () => {
    const long = 'n'.repeat(DISPATCH_NAME_MAX_CHARS + 50);
    const target = readDispatchTarget({ to: long, ref: long, el: long });
    expect(target.targetName!.length).toBe(DISPATCH_NAME_MAX_CHARS);
    expect(target.targetRef!.length).toBe(DISPATCH_NAME_MAX_CHARS);
    expect(target.targetEl!.length).toBe(DISPATCH_NAME_MAX_CHARS);
  });

  it('survives hostile getters on the entry', () => {
    const hostile = Object.defineProperty({}, 'to', {
      enumerable: true,
      get() {
        throw new Error('nope');
      },
    });
    expect(readDispatchTarget(hostile)).toEqual({});
  });
});
