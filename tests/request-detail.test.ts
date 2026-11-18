import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { requestStart, requestSuccess, type CompanionPayload, type JsonRecord } from '../src/protocol';
import { deriveRequestRows } from '../src/entrypoints/panel/viewmodel/requests';
import {
  changeCounts,
  componentChanges,
  leafGroups,
  leafLabel,
  querySummary,
  requestIdentity,
  changeCopyText,
  shapeText,
  shortenedLength,
} from '../src/entrypoints/panel/viewmodel/request-detail';

const row = (sent: object, returned: object, calls = [{ method: 'searchPlate', params: [] }], updates: object = {}) =>
  deriveRequestRows([
    requestStart(1, 'r', '/u', 'POST', 1, [], [
      { componentId: 'c', name: 'plate-search', bytes: 1, data: sent as JsonRecord, calls, updates: updates as JsonRecord },
    ], false),
    requestSuccess(2, 'r', 200, 1, 1, [{ componentId: 'c', name: 'plate-search', bytes: 1, data: returned as JsonRecord }], false),
  ])[0]!;

describe('Requests list row identity (M6.5 R1d)', () => {
  it('names the component and the call', () => {
    expect(requestIdentity(row({}, {}))).toMatchObject({ component: 'plate-search', label: 'searchPlate()', kind: 'call', moreLabels: 0 });
  });

  it('reads an update-only request ($commit) as the property it synced', () => {
    const id = requestIdentity(row({}, {}, [{ method: '$commit', params: [] }], { query: 'ab', page: 2 }));
    expect(id).toMatchObject({ label: 'update query', kind: 'update', moreLabels: 1 });
  });

  it('reads Livewire\'s event delivery (__dispatch) as the event it answered', async () => {
    const id = requestIdentity(row({}, {}, [{ method: '__dispatch', params: ['beacon-pinged', { at: 'now' }] as never }]));
    expect(id).toMatchObject({ label: 'on beacon-pinged', kind: 'event' });
    const { callLines } = await import('../src/entrypoints/panel/viewmodel/requests');
    expect(callLines([{ method: '__dispatch', params: ['beacon-pinged', { at: 'now' }] }])).toEqual(['on beacon-pinged {"at":"now"}']);
    expect(callLines([{ method: 'save', params: [1] }])).toEqual(['save(1)']);
  });

  it('says nothing when the request neither called nor updated', () => {
    expect(requestIdentity(row({}, {}, []))).toMatchObject({ label: null, kind: 'none' });
  });
});

describe('Changes grouped by property (M6.5 R1b)', () => {
  const sent = { query: 'a', step: 1, results: [[], { s: 'arr' }], same: null };
  const returned = {
    query: 'b',
    step: 2,
    results: [[[{ id: 1, name: 'x' }, { s: 'arr' }], [{ id: 2, name: 'y' }, { s: 'arr' }]], { s: 'arr' }],
    same: null,
  };

  it('makes one row per property: scalars with before and after, a filled collection as one change', () => {
    const [c] = componentChanges(row(sent, returned));
    expect(c!.changed.map((ch) => [ch.property, ch.kind, ch.scalar])).toEqual([
      ['query', 'changed', true],
      ['step', 'changed', true],
      ['results', 'changed', false],
    ]);
    const results = c!.changed[2]!;
    expect(shapeText(results.before)).toBe('[ ]');
    expect(shapeText(results.after)).toBe('2 records');
    expect(results.added).toBe(4);
    expect(c!.unchanged).toEqual([{ property: 'same', value: null }]);
    expect(changeCounts([c!])).toEqual({ changed: 3, added: 0, removed: 0 });
  });

  it('groups a collection\'s leaves by record and labels them below it', () => {
    const results = componentChanges(row(sent, returned))[0]!.changed[2]!;
    const groups = leafGroups(results);
    expect(groups.map((g) => [g.key, g.leaves.length])).toEqual([['0', 2], ['1', 2]]);
    expect(leafLabel(results, groups[0]!.leaves[0]!, true)).toBe('id');
  });

  it('reads a property that appeared as added', () => {
    const [c] = componentChanges(row({ a: 1 }, { a: 1, b: 2 }));
    expect(c!.changed).toMatchObject([{ property: 'b', kind: 'added', scalar: true }]);
  });
});

describe('The query summary (M6.5 R4)', () => {
  const fixture = (name: string) =>
    JSON.parse(readFileSync(resolve(__dirname, 'fixtures/companion/valid', name), 'utf8')) as CompanionPayload;

  it('counts queries, time and the labels that fired', () => {
    const update = fixture('v3-update.json');
    const summary = querySummary(update)!;
    expect(summary.count).toBe(update.request!.queries!.count);
    expect(summary.timeMs).toBe(update.request!.queries!.time_ms);
    expect(summary.nPlusOne).toBeGreaterThan(0);
  });

  it('is absent when the payload reports no queries', () => {
    expect(querySummary({ v: 1, id: 'x', phase: 'update', companion: '1' } as CompanionPayload)).toBeNull();
  });
});

describe('Update lines read Livewire\'s own update paths', () => {
  it('prints a dotted update key as the path it is, not escaped', async () => {
    const { updateLines } = await import('../src/entrypoints/panel/viewmodel/requests');
    expect(updateLines({ 'items.1.qty': 2, query: 'ab' })).toEqual(['items.1.qty = 2', 'query = "ab"']);
    // A nested value under a key still joins below it.
    expect(updateLines({ 'form.address': { city: 'Rhodes' } })).toEqual(['form.address.city = "Rhodes"']);
  });

  it('keeps what each value is, for the state tree\'s colours', async () => {
    const { updateEntries } = await import('../src/entrypoints/panel/viewmodel/requests');
    expect(updateEntries({ qty: 2, query: 'ab', open: true, note: null })).toEqual([
      { path: 'qty', value: '2', type: 'number' },
      { path: 'query', value: '"ab"', type: 'string' },
      { path: 'open', value: 'true', type: 'boolean' },
      { path: 'note', value: 'null', type: 'null' },
    ]);
  });
});

describe('a change side for the clipboard', () => {
  it('copies a string as its own text and anything else as indented JSON', () => {
    const body = `<p>Dear <strong>{{full_name}}</strong>,</p>\n${'x'.repeat(120)}`;
    // Shown shortened; copied whole, with its line break and without quotes.
    expect(shapeText(body).length).toBeLessThan(body.length);
    expect(shortenedLength(body)).toBe(body.length);
    expect(changeCopyText(body)).toBe(body);
    expect(shortenedLength('short')).toBeNull();
    expect(changeCopyText({ a: 1, list: ['x'] })).toBe('{\n  "a": 1,\n  "list": [\n    "x"\n  ]\n}');
    expect(changeCopyText(0)).toBe('0');
    expect(changeCopyText(null)).toBe('null');
  });

  it('has nothing to copy for an absent side or a stub', () => {
    expect(changeCopyText(undefined)).toBeNull();
    expect(changeCopyText({ __lw_stub: true, type: 'string', size: 20480, reason: 'size' } as never)).toBeNull();
  });
});
