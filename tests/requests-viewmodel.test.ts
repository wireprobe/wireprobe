import { describe, expect, it } from 'vitest';
import { pageNavigated, requestError, requestStart, requestSuccess, type NormalizedEvent } from '../src/protocol';
import { deriveRequestRows, diffRequestRow } from '../src/entrypoints/panel/viewmodel/requests';
import { REQUEST_SIZE_WARNING_BYTES } from '../src/shared/requests/constants';

describe('Requests viewmodel', () => {
  it('derives correlated and incomplete rows without a second store', () => {
    const events: NormalizedEvent[] = [
      requestStart(1, 'r1', '/update', 'POST', 20, [], [], false),
      pageNavigated(2),
      requestSuccess(3, 'r1', 200, 2, 30, [], false),
      requestStart(4, 'r2', '/pending', 'POST', 5, [], [], false),
      requestError(5, 'terminal-only', 1, 'failed', 500, 12),
    ];
    const rows = deriveRequestRows(events);
    expect(rows).toHaveLength(3);
    expect(rows.find((row) => row.requestId === 'r1')).toMatchObject({ start: { uri: '/update' }, terminal: { status: 200 } });
    expect(rows.find((row) => row.requestId === 'r2')!.terminal).toBeUndefined();
    expect(rows.find((row) => row.requestId === 'terminal-only')!.start).toBeUndefined();
  });

  it('warns from full measured sizes even when retained content degraded', () => {
    const row = deriveRequestRows([
      requestStart(1, 'r', '/', 'POST', REQUEST_SIZE_WARNING_BYTES, [], [{ componentId: 'c', bytes: 1 }], true),
      requestSuccess(2, 'r', 200, 1, 1, [{ componentId: 'c', bytes: 1 }], true),
    ])[0]!;
    expect(row.warned).toBe(true);
  });

  it('computes stable leaf-level added/removed/changed diffs and compares stubs by size', () => {
    const start = requestStart(1, 'r', '/', 'POST', 1, [], [{
      componentId: 'c',
      bytes: 1,
      data: {
        same: 1,
        changed: 'a',
        removed: { z: true },
        stub: { __lw_stub: true, type: 'string', size: 10, path: 'stub', reason: 'size' },
      },
    }], false);
    const success = requestSuccess(2, 'r', 200, 1, 1, [{
      componentId: 'c',
      bytes: 1,
      data: {
        same: 1,
        changed: 'b',
        added: { a: 2 },
        stub: { __lw_stub: true, type: 'string', size: 11, path: 'stub', reason: 'size' },
      },
    }], false);
    const row = deriveRequestRows([start, success])[0]!;
    expect(diffRequestRow(row)[0]!.changes.map(({ kind, path }) => [kind, path])).toEqual([
      ['added', 'added.a'],
      ['changed', 'changed'],
      ['removed', 'removed.z'],
      ['changed', 'stub'],
    ]);
  });

  it('treats 0 and -0 as equal — a JSON round-trip must not show a phantom change', () => {
    const start = requestStart(1, 'r', '/', 'POST', 1, [], [{
      componentId: 'c',
      bytes: 1,
      data: { price: 0, real: 1 },
    }], false);
    const success = requestSuccess(2, 'r', 200, 1, 1, [{
      componentId: 'c',
      bytes: 1,
      data: { price: -0, real: 2 },
    }], false);
    const row = deriveRequestRows([start, success])[0]!;
    expect(diffRequestRow(row)[0]!.changes.map(({ kind, path }) => [kind, path])).toEqual([
      ['changed', 'real'],
    ]);
  });
});
