import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  actionCancelled,
  actionError,
  actionStart,
  actionSuccess,
  alpineScopes,
  commitError,
  commitSkipped,
  commitStart,
  commitSuccess,
  componentDestroy,
  componentInit,
  domEvent,
  eventDispatched,
  isComponentSnapshot,
  isJsonValue,
  isNormalizedEvent,
  MAX_JSON_VALIDATION_DEPTH,
  morphDone,
  pageNavigated,
  requestError,
  requestStart,
  requestSuccess,
  type ComponentSnapshot,
  companionData,
} from '../src/protocol';

const snapshot = (over: Partial<ComponentSnapshot> = {}): ComponentSnapshot => ({
  id: 'c1',
  name: 'counter',
  parentId: null,
  order: 0,
  state: { count: 1, items: ['a', 'b'], meta: { nested: true } },
  badges: { 'items': 'Collection' },
  ...over,
});

describe('M2 event builders produce valid events (M2 §1)', () => {
  it('accepts every builder-produced event', () => {
    expect(isNormalizedEvent(componentInit(1, snapshot()))).toBe(true);
    expect(isNormalizedEvent(componentDestroy(1, 'c1'))).toBe(true);
    expect(isNormalizedEvent(commitStart(1, 'k1', 'c1', 'counter'))).toBe(true);
    expect(isNormalizedEvent(commitSuccess(2, 'k1', 'c1', 12.5, snapshot()))).toBe(true);
    expect(isNormalizedEvent(commitSuccess(2, 'k1', 'c1', 0))).toBe(true); // snapshot omitted: component vanished mid-commit
    expect(isNormalizedEvent(commitError(2, 'k1', 'c1', 3, 'commit failed'))).toBe(true);
    expect(isNormalizedEvent(commitSkipped(2, 'k1', 'c1', 'unchanged'))).toBe(true);
    expect(isNormalizedEvent(actionStart(1, 'a1', 'c1', 'increment', 'k1', [2]))).toBe(true);
    expect(isNormalizedEvent(actionStart(1, 'a2', 'c1', 'slow'))).toBe(true);
    expect(isNormalizedEvent(actionSuccess(2, 'a1', 'c1', 'increment', 3, 'k1'))).toBe(true);
    expect(isNormalizedEvent(actionError(2, 'a1', 'c1', 'increment', 3, 'failed', 'k1'))).toBe(true);
    expect(isNormalizedEvent(actionCancelled(2, 'a2', 'c1', 'slow', 'cancelled', undefined, 1))).toBe(true);
    expect(isNormalizedEvent(morphDone(3, 'c1', 1.25))).toBe(true);
    expect(isNormalizedEvent(eventDispatched(2, 'k1', 'c1', 'beacon-pinged', { n: 1 }))).toBe(true);
    expect(isNormalizedEvent(pageNavigated(4))).toBe(true);
    const scopes = {
      count: 1,
      degraded: 'none' as const,
      scopes: [{ componentId: 'c1', index: 0, key: 's1', parentScope: null, label: 'div#scope', size: 4, data: { count: 1 } }],
    };
    expect(isNormalizedEvent(alpineScopes(4, 'c1', scopes))).toBe(true);
    expect(isNormalizedEvent(domEvent(4, 'c1', 'saved', 'button#save', { id: 1 }, 2))).toBe(true);
    expect(isNormalizedEvent(requestStart(5, 'r1', '/livewire/update', 'POST', 12, [{ name: 'Cookie', value: '[redacted]' }], [{ componentId: 'c1', bytes: 10, data: { count: 1 }, updates: {}, calls: [] }]))).toBe(true);
    expect(isNormalizedEvent(requestSuccess(6, 'r1', 200, 4, 20, [{ componentId: 'c1', bytes: 18, data: { count: 2 }, effects: { htmlBytes: 9 } }]))).toBe(true);
    expect(isNormalizedEvent(requestError(6, 'r2', 4, 'request failed', 500, 99))).toBe(true);
  });

  it('commitSuccess omits the component key entirely when not provided', () => {
    expect('component' in commitSuccess(1, 'k1', 'c1', 5)).toBe(false);
  });
});

describe('event validation rejections (M2 §1, §7)', () => {
  it('rejects unknown event kinds', () => {
    expect(isNormalizedEvent({ type: 'action:unknown', ts: 1 })).toBe(false);
    expect(isNormalizedEvent({ type: 'bogus', ts: 1 })).toBe(false);
  });

  it('knows pro:data — the one kind the companion payload adds — and nothing else new', () => {
    // Flipped deliberately, in its own commit: `pro:data` was the one
    // reserved kind this assertion used to hold invalid. A bare shell is
    // still malformed; a well-formed event is now valid.
    expect(isNormalizedEvent({ type: 'pro:data', ts: 1 })).toBe(false);
    expect(
      isNormalizedEvent(companionData(1, 'p1', 120, { v: 1, id: 'p1', phase: 'update' }, 'r1')),
    ).toBe(true);
    expect(isNormalizedEvent(companionData(1, 'p2', 90, { v: 1, id: 'p2', phase: 'boot' }))).toBe(true);
  });

  it('rejects missing or non-finite ts', () => {
    expect(isNormalizedEvent({ type: 'page:navigated' })).toBe(false);
    expect(isNormalizedEvent({ type: 'page:navigated', ts: Infinity })).toBe(false);
  });

  it('rejects invalid correlation IDs', () => {
    expect(isNormalizedEvent(commitStart(1, '', 'c1', 'counter'))).toBe(false);
    expect(isNormalizedEvent(commitSuccess(1, 'k1', '', 2))).toBe(false);
    expect(isNormalizedEvent({ type: 'commit:start', ts: 1, commitId: 7, componentId: 'c1', componentName: 'x' })).toBe(false);
  });

  it('rejects malformed M4 action terminals and optional commit IDs', () => {
    const terminal = actionSuccess(2, 'a1', 'c1', 'increment', 3, 'k1');
    const { ts: _ts, ...withoutTs } = terminal;
    expect(isNormalizedEvent(withoutTs)).toBe(false);
    expect(isNormalizedEvent({ ...terminal, actionId: '' })).toBe(false);
    expect(isNormalizedEvent({ ...terminal, componentId: '' })).toBe(false);
    expect(isNormalizedEvent({ ...terminal, method: 7 })).toBe(false);
    expect(isNormalizedEvent({ ...terminal, commitId: '' })).toBe(false);
    expect(isNormalizedEvent({ ...terminal, commitId: 7 })).toBe(false);
    expect(isNormalizedEvent({ ...actionStart(1, 'a', 'c', 'go'), params: [() => {}] })).toBe(false);
  });

  it('rejects invalid durations (negative, non-finite, non-number)', () => {
    expect(isNormalizedEvent(commitSuccess(1, 'k1', 'c1', -1))).toBe(false);
    expect(isNormalizedEvent(morphDone(1, 'c1', NaN))).toBe(false);
    expect(isNormalizedEvent({ type: 'commit:error', ts: 1, commitId: 'k', componentId: 'c', durationMs: '3', error: 'x' })).toBe(false);
  });

  it('rejects malformed nested state recursively', () => {
    expect(isComponentSnapshot(snapshot({ state: { deep: { fn: () => {} } } as never }))).toBe(false);
    expect(isComponentSnapshot(snapshot({ state: { big: 1n } as never }))).toBe(false);
    expect(isComponentSnapshot(snapshot({ state: { n: NaN } }))).toBe(false);
    expect(isComponentSnapshot(snapshot({ state: { arr: [1, undefined] } as never }))).toBe(false);
  });

  it('rejects raw host objects surviving structured clone (Error, class instances)', () => {
    expect(isJsonValue(new Error('boom'))).toBe(false);
    expect(isJsonValue(new Date())).toBe(false);
    expect(isComponentSnapshot(snapshot({ state: { e: new Error('x') } as never }))).toBe(false);
    expect(
      isNormalizedEvent({ ...commitError(1, 'k', 'c', 1, 'x'), error: new Error('x') }),
    ).toBe(false);
  });

  it('accepts plain values from a FOREIGN realm while still rejecting its host objects', () => {
    // Firefox's bridge reads page frames through Xray vision: plain objects
    // keep the page compartment's Object.prototype. A vm context reproduces
    // the shape — different realm, different prototype identities.
    const foreignPlain: unknown = runInNewContext('({ count: 1, items: [1, { deep: true }] })');
    expect(Object.getPrototypeOf(foreignPlain) === Object.prototype).toBe(false); // the trap
    expect(isJsonValue(foreignPlain)).toBe(true);
    expect(
      isComponentSnapshot({
        ...snapshot(),
        state: foreignPlain,
        badges: runInNewContext('({ items: "Collection" })'),
      }),
    ).toBe(true);
    expect(isJsonValue(runInNewContext('new Date()'))).toBe(false);
    expect(isJsonValue(runInNewContext('new Error("boom")'))).toBe(false);
  });

  it('accepts null-prototype records but bounds validation recursion', () => {
    const bare = Object.create(null) as Record<string, unknown>;
    bare['ok'] = 1;
    expect(isJsonValue(bare)).toBe(true);

    let deep: unknown = 'leaf';
    for (let i = 0; i <= MAX_JSON_VALIDATION_DEPTH + 1; i += 1) deep = [deep];
    expect(isJsonValue(deep)).toBe(false); // page-origin input must not exhaust the stack
  });

  it('rejects malformed snapshots (id, parentId, order, badges)', () => {
    expect(isComponentSnapshot(snapshot({ id: '' }))).toBe(false);
    expect(isComponentSnapshot(snapshot({ parentId: '' }))).toBe(false);
    expect(isComponentSnapshot(snapshot({ order: -1 }))).toBe(false);
    expect(isComponentSnapshot(snapshot({ order: NaN }))).toBe(false);
    expect(isComponentSnapshot(snapshot({ order: '3' as never }))).toBe(false);
    const { order: _order, ...withoutOrder } = snapshot();
    expect(isComponentSnapshot(withoutOrder)).toBe(false);
    expect(isComponentSnapshot(snapshot({ order: Number.MAX_SAFE_INTEGER }))).toBe(true); // detached root
    expect(isComponentSnapshot(snapshot({ badges: { p: 7 } as never }))).toBe(false);
    expect(isComponentSnapshot(snapshot({ badges: ['x'] as never }))).toBe(false);
    expect(isComponentSnapshot({ ...snapshot(), state: [] })).toBe(false);
  });

  it('validates optional Alpine forests while retaining M3 snapshot compatibility', () => {
    expect(isComponentSnapshot(snapshot())).toBe(true);
    expect(isComponentSnapshot(snapshot({
      alpine: {
        count: 1,
        degraded: 'none',
        scopes: [{ componentId: 'c1', index: 0, key: 's1', parentScope: null, label: 'div', size: 12, data: { ok: true } }],
      },
    }))).toBe(true);
    expect(isComponentSnapshot({
      ...snapshot(),
      alpine: { count: 1, degraded: 'none', scopes: [{ componentId: 'c1', index: 2, key: 's1', parentScope: null, label: 'x', size: 1 }] },
    })).toBe(false);
    expect(isComponentSnapshot({
      ...snapshot(),
      alpine: { count: 1, degraded: 'none', scopes: [{ componentId: 'c1', index: 0, key: 's1', parentScope: null, label: 'x', size: 1, data: { fn: () => {} } }] },
    })).toBe(false);
    expect(isComponentSnapshot({
      ...snapshot(),
      alpine: { count: 1, degraded: 'none', scopes: [{ componentId: 'c1', index: 0, key: 's1', parentScope: null, label: 'x', size: 1 }] },
    })).toBe(false);
    expect(isComponentSnapshot({
      ...snapshot(),
      alpine: { count: 1, degraded: 'count', scopes: [{ componentId: 'c1', index: 0, key: 's1', parentScope: null, label: 'x', size: 1 }] },
    })).toBe(false);

    // `partial` is the mixed level: it must have shed one and kept one, or it
    // is `none` or `labels` wearing the wrong name.
    const shed = { componentId: 'c1', index: 0, key: 's1', parentScope: null, label: 'x', size: 9 };
    const kept = { componentId: 'c1', index: 1, key: 's2', parentScope: null, label: 'y', size: 1, data: { ok: true } };
    expect(isComponentSnapshot(snapshot({
      alpine: { count: 2, degraded: 'partial', scopes: [shed, kept] },
    }))).toBe(true);
    expect(isComponentSnapshot({
      ...snapshot(),
      alpine: { count: 2, degraded: 'partial', scopes: [{ ...shed, data: {} }, kept] },
    })).toBe(false);
    expect(isComponentSnapshot({
      ...snapshot(),
      alpine: { count: 2, degraded: 'partial', scopes: [shed, { ...kept, data: undefined }] },
    })).toBe(false);
  });

  it('rejects host objects posing as badge records — even with no enumerable props', () => {
    expect(isComponentSnapshot(snapshot({ badges: new Date() as never }))).toBe(false);
    expect(isComponentSnapshot(snapshot({ badges: new Error('x') as never }))).toBe(false);
    expect(isComponentSnapshot(snapshot({ badges: new Map() as never }))).toBe(false);
  });

  it('rejects malformed dispatch params', () => {
    expect(
      isNormalizedEvent({ ...eventDispatched(1, 'k', 'c', 'evt', null), params: () => {} }),
    ).toBe(false);
    expect(isNormalizedEvent(eventDispatched(1, 'k', 'c', '', null))).toBe(false);
  });

  it('rejects malformed request events recursively', () => {
    expect(isNormalizedEvent({ ...requestStart(1, 'r', '/', 'POST', 1, [], [], false), requestId: '' })).toBe(false);
    expect(isNormalizedEvent({ ...requestSuccess(1, 'r', 200, 1, 1, []), responseBytes: -1 })).toBe(false);
    expect(isNormalizedEvent({ ...requestError(1, 'r', 1, 'x'), status: '500' })).toBe(false);
    expect(isNormalizedEvent({ ...requestStart(1, 'r', '/', 'POST', 1, [], [], false), entries: [{ bytes: 1, data: { fn: () => {} } }] })).toBe(false);
    expect(isNormalizedEvent({ ...requestStart(1, 'r', '/', 'POST', 1, [], [], false), entries: [{ bytes: 1, commitIds: [''] }] })).toBe(false);
    expect(isNormalizedEvent(requestStart(1, 'r', '/', 'POST', 1, [], [{ bytes: 1, commitIds: ['k1'] }]))).toBe(true);
  });
});
