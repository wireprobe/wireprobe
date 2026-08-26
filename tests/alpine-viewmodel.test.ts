/** Alpine scope presentation and panel-side addressing (M5.2 §2/§4). */

import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { cmdInspect, type AlpineScopeForest, type AlpineScopeSnapshot, type ComponentSnapshot } from '../src/protocol';
import { useCommandsStore } from '../src/entrypoints/panel/stores/commands';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import { useUiStore } from '../src/entrypoints/panel/stores/ui';
import {
  alpineExpansionPath,
  defaultCollapsedKeys,
  inheritedEntries,
  ownEntries,
  scopeDisplayName,
  scopeKeyOfExpansionPath,
  scopeMatches,
  scopeRows,
  wireBindingOf,
} from '../src/entrypoints/panel/viewmodel/alpine';

const scope = (over: Partial<AlpineScopeSnapshot> & { index: number; key: string }): AlpineScopeSnapshot => ({
  componentId: 'c1',
  parentScope: null,
  label: 'div',
  size: 100,
  data: {},
  ...over,
});

/**
 * The reported page in miniature: one bare `x-data` wrapper, three named
 * partial scopes under it, and two more nested inside one of those.
 */
const forest = (): AlpineScopeForest => ({
  count: 6,
  degraded: 'none',
  scopes: [
    scope({ index: 0, key: 's1', label: 'div', data: { $wire: { __wireprobe_alpine: 'wire', componentId: 'c1' } } }),
    scope({ index: 1, key: 's2', parentScope: 0, name: 'invoiceClient', label: 'div.card.invoice-client', data: { clients: [1, 2], busy: false } }),
    scope({ index: 2, key: 's3', parentScope: 0, name: 'invoiceDetails', label: 'div.card.invoice-details', data: { rows: [1], total: 12 }, size: 15_000 }),
    scope({ index: 3, key: 's4', parentScope: 2, name: 'invoiceAddons', label: 'div.px-0', data: { isDelivery: false }, inheritedKeys: 2 }),
    scope({ index: 4, key: 's5', parentScope: 2, name: 'invoiceTaxes', label: 'fieldset', data: { vat: 24 }, inheritedKeys: 2 }),
    scope({ index: 5, key: 's6', parentScope: 0, name: '{ open: false, tab: 1 }', label: 'div.dropdown', data: { open: false } }),
  ],
});

describe('scope rows', () => {
  it('reads as a tree: depth from the parent chain, parent names on the children', () => {
    const rows = scopeRows(forest());
    expect(rows.map((row) => [row.scope.key, row.depth])).toEqual([
      ['s1', 0], ['s2', 1], ['s3', 1], ['s4', 2], ['s5', 2], ['s6', 1],
    ]);
    expect(rows[3]!.parentName).toBe('invoiceDetails');
    expect(rows[1]!.parentName).toBe('div'); // the bare wrapper has no name
  });

  it('reports the key count even while collapsed — the count is about the scope, not the caret', () => {
    const collapsed = new Set(['s2']);
    const rows = scopeRows(forest(), { isCollapsed: (key) => collapsed.has(key) });
    const client = rows.find((row) => row.scope.key === 's2')!;
    expect(client.entries).toEqual([]);
    expect(client.keyCount).toBe(2);
  });

  it('renders a bare x-data that owns nothing as structure, not an empty card', () => {
    const rows = scopeRows(forest());
    // `$wire` is a binding marker, not a key the author wrote.
    expect(rows[0]!.structural).toBe(true);
    expect(rows[0]!.entries).toEqual([]);
    expect(rows[1]!.structural).toBe(false);
    expect(ownEntries(forest().scopes[0]!.data)).toEqual([]);
  });

  it('collapsing a scope hides its descendants, not just its keys', () => {
    const collapsed = new Set(['s3']);
    const rows = scopeRows(forest(), { isCollapsed: (key) => collapsed.has(key) });
    expect(rows.map((row) => row.scope.key)).toEqual(['s1', 's2', 's3', 's6']);
    expect(rows.find((row) => row.scope.key === 's3')!.entries).toEqual([]);
    expect(rows.find((row) => row.scope.key === 's3')!.hasChildren).toBe(true);
  });

  it('a filter matches names, selectors and own keys, and keeps ancestors as structure', () => {
    const byName = scopeRows(forest(), { query: 'invoiceTaxes' });
    expect(byName.map((row) => row.scope.key)).toEqual(['s1', 's3', 's5']);
    expect(byName.map((row) => row.filteredOut)).toEqual([true, true, false]);

    expect(scopeRows(forest(), { query: 'fieldset' }).map((r) => r.scope.key))
      .toEqual(['s1', 's3', 's5']);
    expect(scopeRows(forest(), { query: 'vat' }).map((r) => r.scope.key))
      .toEqual(['s1', 's3', 's5']);
    expect(scopeRows(forest(), { query: 'nothing-here' })).toEqual([]);
  });

  it('narrows the keys inside a scope, and shows all of them when the SCOPE matched', () => {
    const deep = (): AlpineScopeForest => ({
      count: 2,
      degraded: 'none',
      scopes: [
        scope({ index: 0, key: 's1', name: 'invoiceDetails', data: { form: { status: 'draft', ref: 'a' }, busy: false } }),
        scope({ index: 1, key: 's2', parentScope: 0, name: 'invoiceTaxes', data: { vat: 24 } }),
      ],
    });

    // A key hit, two levels down: the scope shows the route and nothing else.
    const byKey = scopeRows(deep(), { query: 'status' });
    expect(byKey.map((row) => row.scope.key)).toEqual(['s1']);
    expect(byKey[0]!.entries.map(([key]) => key)).toEqual(['form']);
    expect(byKey[0]!.keyFilter!.matched.has('form.status')).toBe(true);

    // A name hit: the reader asked for the scope, so every key in it is the
    // answer and no key filter is applied.
    const byName = scopeRows(deep(), { query: 'invoiceDetails' });
    expect(byName[0]!.entries.map(([key]) => key)).toEqual(['form', 'busy']);
    expect(byName[0]!.keyFilter).toBeUndefined();

    // A scope kept only as a route to a descendant shows no keys of its own.
    const route = scopeRows(deep(), { query: 'vat' });
    expect(route.map((row) => row.scope.key)).toEqual(['s1', 's2']);
    expect(route[0]!.entries).toEqual([]);
    expect(route[0]!.filteredOut).toBe(true);
    expect(route[1]!.entries.map(([key]) => key)).toEqual(['vat']);
  });

  it('a filter overrides collapse — a hidden match would be a filter that lied', () => {
    const collapsed = new Set(['s3']);
    const rows = scopeRows(forest(), { query: 'vat', isCollapsed: (key) => collapsed.has(key) });
    expect(rows.map((row) => row.scope.key)).toContain('s5');
    expect(rows.find((row) => row.scope.key === 's5')!.entries).toEqual([['vat', 24]]);
  });

  it('names a scope by its x-data when that is a name, and by its selector when it is not', () => {
    const scopes = forest().scopes;
    expect(scopeDisplayName(scopes[2]!)).toBe('invoiceDetails');
    expect(scopeDisplayName(scopes[5]!)).toBe('{…}'); // an object literal is not a name
    expect(scopeDisplayName(scopes[0]!)).toBeNull(); // a bare x-data names nothing
    expect(scopeMatches(scopes[5]!, 'open')).toBe(true);
  });

  it('states the Livewire binding once for the forest rather than per scope', () => {
    expect(wireBindingOf(forest())).toBe('c1');
    expect(wireBindingOf({ count: 0, scopes: [], degraded: 'none' })).toBeNull();
  });

  it('handles a shed forest and a count-only forest without inventing rows', () => {
    const shed: AlpineScopeForest = {
      count: 2,
      degraded: 'partial',
      scopes: [
        scope({ index: 0, key: 's1', name: 'big', data: undefined, size: 20_000 }),
        scope({ index: 1, key: 's2', parentScope: 0, name: 'small', data: { ok: true } }),
      ],
    };
    const rows = scopeRows(shed);
    expect(rows[0]!.structural).toBe(false); // no data is not "owns nothing"
    expect(rows[0]!.entries).toEqual([]);
    expect(scopeRows({ count: 9, scopes: [], degraded: 'count' })).toEqual([]);
  });
});

describe('inherited keys, resolved panel-side', () => {
  it('walks the ancestors and skips what the scope shadows', () => {
    const scopes = forest().scopes;
    const groups = inheritedEntries(scopes, 4); // invoiceTaxes, under invoiceDetails
    expect(groups.map((group) => group.from)).toEqual(['invoiceDetails']);
    expect(groups[0]!.entries.map(([key]) => key)).toEqual(['rows', 'total']);
  });

  it('a key the child holds itself is its own, never restated as inherited', () => {
    const scopes = [
      scope({ index: 0, key: 's1', name: 'parent', data: { shared: 'from parent', only: 1 } }),
      scope({ index: 1, key: 's2', parentScope: 0, name: 'child', data: { shared: 'shadowed' } }),
    ];
    const groups = inheritedEntries(scopes, 1);
    expect(groups[0]!.entries.map(([key]) => key)).toEqual(['only']);
  });

  it('has nothing to inherit at the root', () => {
    expect(inheritedEntries(forest().scopes, 0)).toEqual([]);
  });
});

describe('expansion addressing', () => {
  it('separates a Livewire path from the same path inside a scope', () => {
    expect(alpineExpansionPath('s3', 'rows')).toBe('__alpine.s3.rows');
    expect(scopeKeyOfExpansionPath('__alpine.s3.rows')).toBe('s3');
    expect(scopeKeyOfExpansionPath('rows')).toBeNull();
    expect(scopeKeyOfExpansionPath('__alpine.s3')).toBe('s3');
  });
});

describe('default collapse', () => {
  it('collapses past the first scope that owns something, never a structural wrapper', () => {
    // s1 is the bare wrapper: collapsing it would fold the whole tree, and
    // counting it as "the first" would leave everything with data shut.
    expect(defaultCollapsedKeys(forest())).toEqual(['s3', 's4', 's5', 's6']);
    expect(defaultCollapsedKeys({
      count: 2,
      degraded: 'none',
      scopes: [scope({ index: 0, key: 's1' }), scope({ index: 1, key: 's2', parentScope: 0 })],
    })).toEqual([]);
    expect(defaultCollapsedKeys(undefined)).toEqual([]);
  });
});

describe('ui store scope state', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('applies the default once per component, so a re-capture never re-closes what was opened', () => {
    const ui = useUiStore();
    ui.applyDefaultScopeCollapse('c1', forest());
    expect(ui.collapsedScopeKeys).toEqual(['s3', 's4', 's5', 's6']);

    ui.toggleScopeCollapsed('s3'); // the reader opens one
    ui.applyDefaultScopeCollapse('c1', forest()); // a re-capture arrives
    expect(ui.isScopeCollapsed('s3')).toBe(false);
  });

  it('expands and collapses all without duplicating keys', () => {
    const ui = useUiStore();
    const keys = forest().scopes.map((s) => s.key);
    ui.collapseAllScopes(keys);
    ui.collapseAllScopes(keys);
    expect(ui.collapsedScopeKeys).toHaveLength(keys.length);
    ui.expandAllScopes(keys);
    expect(ui.collapsedScopeKeys).toEqual([]);
  });

  it('prunes collapse state and Alpine expansions against a replaced registry', () => {
    const ui = useUiStore();
    ui.collapseAllScopes(['s1', 's2', 'sGone']);
    ui.toggleExpanded('c1', '__alpine.s2.rows');
    ui.toggleExpanded('c1', '__alpine.sGone.rows');
    ui.toggleExpanded('c1', 'count');
    ui.applyDefaultScopeCollapse('gone', forest());

    const replaced: ComponentSnapshot[] = [{
      id: 'c1',
      name: 'counter',
      parentId: null,
      order: 0,
      state: { count: 1 },
      badges: {},
      alpine: {
        count: 2,
        degraded: 'none',
        scopes: [scope({ index: 0, key: 's1' }), scope({ index: 1, key: 's2', parentScope: 0 })],
      },
    }];
    ui.pruneAgainst(replaced);

    expect(ui.collapsedScopeKeys).toEqual(['s1', 's2']);
    expect(ui.expanded['c1']).toEqual(['__alpine.s2.rows', 'count']);
    expect(ui.scopeDefaultsApplied).not.toContain('gone');
  });
});

describe('commands store, addressed by scope', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('keeps a Livewire path and a scope path with the same text apart', () => {
    const commands = useCommandsStore();
    commands.register(cmdInspect('a', 'c1', 'rows'));
    commands.resolve({ id: 'a', ok: true, value: ['livewire'] });
    commands.register(cmdInspect('b', 'c1', 'rows', 's3'));
    commands.resolve({ id: 'b', ok: true, value: ['alpine'] });

    expect(commands.inspectedValue('c1', 'rows')).toEqual(['livewire']);
    expect(commands.inspectedValue('c1', 'rows', 's3')).toEqual(['alpine']);
    expect(commands.inspectedValue('c1', 'rows', 's4')).toBeUndefined();
  });

  it('drops a fetched value when its scope leaves the forest, and keeps Livewire values', () => {
    const commands = useCommandsStore();
    commands.register(cmdInspect('a', 'c1', 'rows'));
    commands.resolve({ id: 'a', ok: true, value: ['livewire'] });
    commands.register(cmdInspect('b', 'c1', 'rows', 's3'));
    commands.resolve({ id: 'b', ok: true, value: ['alpine'] });
    commands.register(cmdInspect('c', 'c1', 'vat', 's5'));
    commands.resolve({ id: 'c', ok: true, value: 24 });

    commands.invalidateMissingScopes('c1', new Set(['s5']));
    expect(commands.inspectedValue('c1', 'rows', 's3')).toBeUndefined();
    expect(commands.inspectedValue('c1', 'vat', 's5')).toBe(24);
    expect(commands.inspectedValue('c1', 'rows')).toEqual(['livewire']);
  });

  it('drops a fetched Alpine value on ANY snapshot that no longer carries its scope', () => {
    // Not only on `alpine:scopes`: every snapshot carries the current forest,
    // so a commit or a local re-read can retire a scope just as well.
    setActivePinia(createPinia());
    const commands = useCommandsStore();
    const mirror = useMirrorStore();
    commands.register(cmdInspect('a', 'c1', 'rows', 's3'));
    commands.resolve({ id: 'a', ok: true, value: ['alpine'] });
    expect(commands.inspectedValue('c1', 'rows', 's3')).toEqual(['alpine']);

    mirror.reduce({
      type: 'component:state',
      ts: 1,
      component: {
        id: 'c1',
        name: 'counter',
        parentId: null,
        order: 0,
        state: {},
        badges: {},
        alpine: { count: 1, degraded: 'none', scopes: [scope({ index: 0, key: 'sNew' })] },
      },
    });
    expect(commands.inspectedValue('c1', 'rows', 's3')).toBeUndefined();
  });

  it('reissues a pending scope inspect only while its scope survives the sync', () => {
    const commands = useCommandsStore();
    commands.register(cmdInspect('alive', 'c1', 'rows', 's3'));
    commands.register(cmdInspect('dead', 'c1', 'rows', 'sGone'));

    const snapshot: ComponentSnapshot = {
      id: 'c1',
      name: 'counter',
      parentId: null,
      order: 0,
      state: { count: 1 },
      badges: {},
      alpine: { count: 1, degraded: 'none', scopes: [scope({ index: 0, key: 's3' })] },
    };
    let next = 0;
    const reissues = commands.prepareAfterSync('sess', 'sess', [snapshot], () => `r${++next}`);

    expect(reissues).toHaveLength(1);
    expect(reissues[0]!.kind).toBe('cmd:inspect');
    expect((reissues[0]!.data as { scope?: string }).scope).toBe('s3');
  });
});
