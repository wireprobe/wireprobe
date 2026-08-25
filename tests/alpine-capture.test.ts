// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from 'vitest';
import { ALPINE_WIRE_MARKER } from '../src/protocol';
import {
  captureAlpineScopes,
  type AlpineRuntime,
} from '../src/shared/alpine';
import { isSerializedStub } from '../src/shared/serialization';

const mergedProxy = (values: Record<string, unknown>): Record<string, unknown> =>
  new Proxy({}, {
    ownKeys: () => Reflect.ownKeys(values),
    getOwnPropertyDescriptor: () => undefined,
    get: (_target, property) => Reflect.get(values, property),
  });

beforeEach(() => {
  document.body.innerHTML = `
    <div id="outside" x-data></div>
    <div wire:id="c1">
      <section id="parent" class="one two" x-data>
        <div id="child" x-data></div>
        <div wire:id="nested"><div id="nested-scope" x-data></div></div>
      </section>
    </div>
  `;
});

describe('proxy-aware Alpine scope capture', () => {
  it('materializes virtual keys, nesting, stubs, getters, and the component binding marker', () => {
    const root = document.querySelector('[wire\\:id="c1"]')!;
    const parent = document.querySelector('#parent')!;
    const child = document.querySelector('#child')!;
    let getterReads = 0;
    const values: Record<string, unknown> = {
      count: 2,
      fn: function increment() {},
      node: document.body,
      huge: 'x'.repeat(12 * 1024),
      $el: document.body,
      $dispatch: () => {},
    };
    Object.defineProperty(values, 'doubled', {
      enumerable: true,
      get() { getterReads += 1; return 4; },
    });
    Object.defineProperty(values, 'broken', {
      enumerable: true,
      get() { throw new Error('read failed'); },
    });
    const cycle: Record<string, unknown> = {};
    cycle['self'] = cycle;
    values['cycle'] = cycle;
    const proxies = new Map<Element, unknown>([
      [parent, mergedProxy(values)],
      [child, mergedProxy({ child: true })],
    ]);
    const alpine: AlpineRuntime = { $data: (element) => proxies.get(element) };

    expect(Object.keys(proxies.get(parent) as object)).toEqual([]); // pinned proxy trap
    expect(Reflect.ownKeys(proxies.get(parent) as object)).toContain('count');
    const forest = captureAlpineScopes(root, 'c1', alpine)!;
    expect(forest.count).toBe(2); // nested Livewire root is excluded
    expect(forest.scopes.map((scope) => [scope.index, scope.parentScope])).toEqual([
      [0, null], [1, 0],
    ]);
    const data = forest.scopes[0]!.data!;
    expect(data['count']).toBe(2);
    expect(data['doubled']).toBe(4);
    expect(getterReads).toBe(1); // capture-time property access is explicit
    expect(data['$el']).toBeUndefined();
    expect(data['$dispatch']).toBeUndefined();
    expect(data['$wire']).toEqual({ [ALPINE_WIRE_MARKER]: 'wire', componentId: 'c1' });
    expect(isSerializedStub(data['fn'])).toBe(true);
    expect(isSerializedStub(data['node'])).toBe(true);
    expect(isSerializedStub(data['huge'])).toBe(true);
    expect((data['huge'] as { reason: string }).reason).toBe('size');
    expect(isSerializedStub(data['broken'])).toBe(true);
    expect(isSerializedStub((data['cycle'] as Record<string, unknown>)['self'])).toBe(true);
  });

  it('halts further reads after the per-scope time budget and reports unreadKeys', () => {
    const root = document.querySelector('[wire\\:id="c1"]')!;
    const parent = document.querySelector('#parent')!;
    const calls = [0, 0, 20];
    const forest = captureAlpineScopes(
      root,
      'c1',
      { $data: (element) => element === parent ? mergedProxy({ first: 1, second: 2, third: 3 }) : mergedProxy({}) },
      { materializationBudgetMs: 10, monotonicNow: () => calls.shift() ?? 20 },
    )!;
    expect(forest.scopes[0]!.data).toMatchObject({ first: 1 });
    expect(forest.scopes[0]!.data).not.toHaveProperty('second');
    expect(forest.scopes[0]!.unreadKeys).toBe(2);
  });

  it('sheds the largest scopes only, so the small ones keep their values', () => {
    const root = document.querySelector('[wire\\:id="c1"]')!;
    const parent = document.querySelector('#parent')!;
    // One fat scope beside one small one. Dropping the fat one alone is
    // enough, so the small one must survive intact — the whole point.
    const alpine = {
      $data: (element: Element) =>
        element === parent
          ? mergedProxy({ blob: 'x'.repeat(4_000) })
          : mergedProxy({ keep: 'me' }),
    };
    const forest = captureAlpineScopes(root, 'c1', alpine, { componentMaxBytes: 1_000 })!;

    expect(forest.degraded).toBe('partial');
    expect(forest.scopes[0]!.data).toBeUndefined(); // the 4 KB scope
    expect(forest.scopes[1]!.data).toMatchObject({ keep: 'me' });
    // A shed scope still reports what it would have cost.
    expect(forest.scopes[0]!.size).toBeGreaterThan(4_000);
  });

  it('degrades full data to labels and then count under the component budget', () => {
    const root = document.querySelector('[wire\\:id="c1"]')!;
    const alpine = { $data: () => mergedProxy({ blob: 'x'.repeat(4_000) }) };
    const labels = captureAlpineScopes(root, 'c1', alpine, { componentMaxBytes: 600 })!;
    expect(labels.degraded).toBe('labels');
    expect(labels.scopes).toHaveLength(2);
    expect(labels.scopes[0]!.data).toBeUndefined();
    expect(labels.scopes[0]!.size).toBeGreaterThan(4_000);

    const count = captureAlpineScopes(root, 'c1', alpine, { componentMaxBytes: 100 })!;
    expect(count).toEqual({ count: 2, scopes: [], degraded: 'count' });
  });

  it('returns no placeholder or count when the Livewire root owns no x-data', () => {
    const nestedRoot = document.querySelector('[wire\\:id="nested"]')!;
    // Remove its own in-boundary scope; the outside x-data must not matter.
    document.querySelector('#nested-scope')!.remove();
    expect(captureAlpineScopes(nestedRoot, 'nested', { $data: () => mergedProxy({}) })).toBeUndefined();
  });
});
