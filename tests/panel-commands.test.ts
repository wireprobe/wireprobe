import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { cmdCall, cmdInspect, cmdResult, cmdSet, commitSuccess, componentDestroy, componentInit, pageNavigated, type ComponentSnapshot } from '../src/protocol';
import { useCommandsStore } from '../src/entrypoints/panel/stores/commands';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import { canDispatchCommands, isEditableLeaf, parseCallParams, parseScalarEdit } from '../src/entrypoints/panel/viewmodel/editing';

const snap = (id = 'c1'): ComponentSnapshot => ({
  id,
  name: 'counter',
  parentId: null,
  order: 0,
  state: {
    count: 1,
    name: 'Ada',
    enabled: true,
    none: null,
    nested: { value: 2 },
    stub: { __lw_stub: true, type: 'object', size: 99, path: 'stub', reason: 'depth' },
  },
  badges: {},
});

beforeEach(() => setActivePinia(createPinia()));

describe('panel command lifecycle', () => {
  it('transitions pending commands to resolved/error/timeout-indeterminate', () => {
    const store = useCommandsStore();
    store.register(cmdSet('s', 'c1', 'count', 2));
    store.register(cmdCall('c', 'c1', 'increment', []));
    store.register(cmdInspect('i', 'c1', 'stub'));
    expect(store.entries.every((entry) => entry.status === 'pending')).toBe(true);
    store.resolve(cmdResult('s', true).data);
    store.resolve(cmdResult('c', false, undefined, 'reserved').data);
    store.timeout('i');
    expect(store.entries.map((entry) => entry.status)).toEqual(['resolved', 'error', 'indeterminate']);
  });

  it('marks set/call indeterminate on re-sync and reissues inspect once only in the same session', () => {
    const store = useCommandsStore();
    store.register(cmdSet('s', 'c1', 'count', 2));
    store.register(cmdCall('c', 'c1', 'increment', []));
    store.register(cmdInspect('i', 'c1', 'stub'));
    let next = 0;
    const reissued = store.prepareAfterSync('session', 'session', [snap()], () => `fresh-${++next}`);
    expect(reissued).toEqual([cmdInspect('fresh-1', 'c1', 'stub')]);
    expect(store.entries.slice(0, 3).map((entry) => entry.status)).toEqual(['indeterminate', 'indeterminate', 'indeterminate']);
    expect(store.entries[3]).toMatchObject({ status: 'pending', originalId: 'i', reissueCount: 1 });

    expect(store.prepareAfterSync('session', 'session', [snap()], () => 'never')).toEqual([]);
    expect(store.entries[3]!.status).toBe('indeterminate');

    // Commands dispatched only after the full sync was applied are not
    // retroactively marked by that completed synchronization.
    store.register(cmdSet('after', 'c1', 'count', 3));
    expect(store.entries.at(-1)!.status).toBe('pending');
  });

  it('does not reissue inspect across sessions or when the target disappeared', () => {
    const changed = useCommandsStore();
    changed.register(cmdInspect('a', 'c1', 'stub'));
    expect(changed.prepareAfterSync('old', 'new', [snap()], () => 'x')).toEqual([]);
    expect(changed.entries[0]!.status).toBe('indeterminate');

    setActivePinia(createPinia());
    const missing = useCommandsStore();
    missing.register(cmdInspect('b', 'c1', 'gone'));
    expect(missing.prepareAfterSync('same', 'same', [snap()], () => 'x')).toEqual([]);
  });

  it('stores inspect results locally and invalidates them on every authoritative registry path', () => {
    const commands = useCommandsStore();
    const mirror = useMirrorStore();
    commands.register(cmdInspect('i', 'c1', 'stub'));
    commands.resolve(cmdResult('i', true, { real: 1 }).data);
    expect(commands.inspectedValue('c1', 'stub')).toEqual({ real: 1 });
    mirror.appendEvents([componentInit(1, snap())]);
    expect(commands.inspectedValue('c1', 'stub')).toBeUndefined();

    commands.cacheInspection('c1', 'stub', { real: 2 });
    mirror.appendEvents([commitSuccess(2, 'commit', 'c1', 1, snap())]);
    expect(commands.inspectCache).toEqual([]);

    commands.cacheInspection('c1', 'stub', { real: 2 });
    mirror.appendEvents([componentDestroy(3, 'c1')]);
    expect(commands.inspectCache).toEqual([]);

    commands.cacheInspection('c1', 'stub', { real: 3 });
    mirror.appendEvents([pageNavigated(4)]);
    expect(commands.inspectCache).toEqual([]);

    commands.cacheInspection('c1', 'stub', { real: 4 });
    mirror.replaceFromSync({ sessionId: 'same', throughSeq: 1, events: [], components: [snap()] });
    expect(commands.inspectCache).toEqual([]); // same-session replacement too
  });
});

describe('panel editing gates', () => {
  it('allows only string/number/boolean leaves and validates finite numbers', () => {
    expect(isEditableLeaf('x')).toBe(true);
    expect(isEditableLeaf(1)).toBe(true);
    expect(isEditableLeaf(false)).toBe(true);
    expect(isEditableLeaf(null)).toBe(false);
    expect(isEditableLeaf({ nested: 1 })).toBe(false);
    expect(isEditableLeaf({ __lw_stub: true, type: 'x', size: 1, path: 'x', reason: 'size' })).toBe(false);
    expect(parseScalarEdit(1, '2.5')).toEqual({ ok: true, value: 2.5 });
    expect(parseScalarEdit(1, 'Infinity').ok).toBe(false);
    expect(parseScalarEdit('old', 'new')).toEqual({ ok: true, value: 'new' });
  });

  it('validates call params and gates dispatch for the full synchronization window', () => {
    expect(parseCallParams('[1,"x",{"ok":true}]')).toEqual({ ok: true, value: [1, 'x', { ok: true }] });
    expect(parseCallParams('{"not":"array"}').ok).toBe(false);
    expect(parseCallParams('[NaN]').ok).toBe(false);
    expect(canDispatchCommands('connected', false)).toBe(true);
    expect(canDispatchCommands('connected', true)).toBe(false);
    expect(canDispatchCommands('disconnected', false)).toBe(false);
  });
});
