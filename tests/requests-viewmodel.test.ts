import { describe, expect, it } from 'vitest';
import {
  pageNavigated,
  requestError,
  requestStart,
  requestSuccess,
  type JsonRecord,
  type NormalizedEvent,
} from '../src/protocol';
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

  // R1c: the diff reads property paths, never Livewire's dehydrated form.
  // Samples follow both majors' synthesizers: `[value, {s, class?}]` tuples,
  // nested per item inside a collection's own tuple.
  const pathsOf = (sent: object, returned: object) =>
    diffRequestRow(
      deriveRequestRows([
        requestStart(1, 'r', '/', 'POST', 1, [], [{ componentId: 'c', bytes: 1, data: sent as JsonRecord }], false),
        requestSuccess(2, 'r', 200, 1, 1, [{ componentId: 'c', bytes: 1, data: returned as JsonRecord }], false),
      ])[0]!,
    )[0]?.changes.map(({ kind, path }) => [kind, path]) ?? [];

  it('unwraps collection and item tuples, so paths name properties (v4 arr-in-arr shape)', () => {
    const sent = { query: 'a', results: [[], { s: 'arr' }] };
    const returned = {
      query: 'b',
      results: [[[{ id: 1, name: 'x' }, { s: 'arr' }], [{ id: 2, name: 'y' }, { s: 'arr' }]], { s: 'arr' }],
    };
    expect(pathsOf(sent, returned)).toEqual([
      ['changed', 'query'],
      ['added', 'results.0.id'],
      ['added', 'results.0.name'],
      ['added', 'results.1.id'],
      ['added', 'results.1.name'],
    ]);
  });

  it('never reports synthesizer metadata as state, and reports a meta-only change once (Eloquent collection)', () => {
    // Models dehydrate to a null value; their identity lives in the meta.
    const meta = (keys: number[]) => ({ keys, class: 'Illuminate\\Database\\Eloquent\\Collection', modelClass: 'App\\Models\\Item', s: 'elcln' });
    const sent = { items: [null, meta([1])], picked: [null, { key: 1, class: 'App\\Models\\Item', s: 'mdl' }] };
    const returned = { items: [null, meta([1, 2])], picked: [null, { key: 1, class: 'App\\Models\\Item', s: 'mdl' }] };
    expect(pathsOf(sent, returned)).toEqual([['changed', 'items']]);
  });

  it('unwraps enums and dates in place and reports a changed value at the property', () => {
    const sent = { status: ['draft', { s: 'enm', class: 'App\\Status' }], at: ['2026-01-01', { s: 'cbn', type: 'carbon' }] };
    const returned = { status: ['sent', { s: 'enm', class: 'App\\Status' }], at: ['2026-01-01', { s: 'cbn', type: 'carbon' }] };
    expect(pathsOf(sent, returned)).toEqual([['changed', 'status']]);
  });

  it('reports a type change with an equal value once, on the property', () => {
    const sent = { when: ['2026-01-01', { s: 'cbn', type: 'carbon' }] };
    const returned = { when: ['2026-01-01', { s: 'cbn', type: 'immutable' }] };
    expect(pathsOf(sent, returned)).toEqual([['changed', 'when']]);
  });

  it('reports a property going from null to a collection as one change', () => {
    const sent = { found: null };
    const returned = { found: [[[{ id: 1 }, { s: 'arr' }]], { s: 'arr' }] };
    expect(pathsOf(sent, returned)).toEqual([['changed', 'found']]);
  });

  it('leaves a plain user array that is not a tuple alone', () => {
    const sent = { pair: ['a', { label: 'x' }] };
    const returned = { pair: ['a', { label: 'y' }] };
    expect(pathsOf(sent, returned)).toEqual([['changed', 'pair.1.label']]);
  });
});
