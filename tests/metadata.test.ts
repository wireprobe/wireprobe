import { describe, expect, it } from 'vitest';
import {
  metadataFromResponseSnapshot,
  parseSnapshotAttribute,
} from '../src/adapters/livewire/metadata';

/** Dehydrated shape mimicking Livewire v3's wire:snapshot / response snapshot. */
const snapshotJson = JSON.stringify({
  data: {
    count: 1,
    items: [
      [10, 20, [{ title: 'first' }, { s: 'elmdl', class: 'App\\Models\\Post' }]],
      { s: 'clctn', class: 'Illuminate\\Support\\Collection' },
    ],
    status: ['active', { s: 'enm', class: 'App\\Enums\\Status' }],
    when: ['2026-07-16T00:00:00+00:00', { s: 'cbn' }],
    tags: [['a', 'b'], { s: 'arr' }],
  },
  memo: { id: 'c1', name: 'counter' },
  checksum: 'abc',
});

describe('one-time wire:snapshot parse — metadata ONLY (spec §2.2)', () => {
  it('extracts name, property names, and path-keyed badges — never values', () => {
    const meta = parseSnapshotAttribute(snapshotJson)!;
    expect(meta.name).toBe('counter');
    expect(meta.propertyNames).toEqual(['count', 'items', 'status', 'when', 'tags']);
    expect(meta.badges).toEqual({
      'items': 'Collection',
      'items.2': 'Post', // nested tuple inside the collection's value
      'status': 'Status',
      'when': 'Carbon',
    });
    // The overlay carries no state: nothing in the result contains the values.
    expect(JSON.stringify(meta)).not.toContain('first');
    expect(JSON.stringify(meta)).not.toContain('2026-07-16');
  });

  it('skips structural synth keys (arr/int/float/std) as badge noise', () => {
    const meta = parseSnapshotAttribute(
      JSON.stringify({ data: { n: [1, { s: 'int' }], plain: [[1], { s: 'arr' }] }, memo: {} }),
    )!;
    expect(meta.badges).toEqual({});
    expect(meta.propertyNames).toEqual(['n', 'plain']);
  });

  it('falls back to the label map, then the raw key, without class meta', () => {
    const meta = parseSnapshotAttribute(
      JSON.stringify({ data: { a: [1, { s: 'wrbl' }], b: [1, { s: 'customSynth' }] } }),
    )!;
    expect(meta.badges).toEqual({ a: 'Wireable', b: 'customSynth' });
  });

  it('escapes dotted property names in badge paths', () => {
    const meta = parseSnapshotAttribute(
      JSON.stringify({ data: { 'a.b': [1, { s: 'cbn' }] } }),
    )!;
    expect(meta.badges).toEqual({ 'a\\.b': 'Carbon' });
  });

  it('degrades to null on malformed input — never throws (M2 §2)', () => {
    expect(parseSnapshotAttribute(null)).toBeNull();
    expect(parseSnapshotAttribute('')).toBeNull();
    expect(parseSnapshotAttribute('not json {')).toBeNull();
    expect(parseSnapshotAttribute('"just a string"')).toBeNull();
    expect(parseSnapshotAttribute(JSON.stringify({ memo: {} }))).toBeNull(); // no data record
    expect(parseSnapshotAttribute(JSON.stringify({ data: [1, 2] }))).toBeNull();
  });
});

describe('response-snapshot metadata (documented commit hook source)', () => {
  it('accepts the parsed-object form and the JSON-string form', () => {
    const obj = { data: { flag: [1, { s: 'enm', class: 'A\\B' }] }, memo: { name: 'x' } };
    expect(metadataFromResponseSnapshot(obj)?.badges).toEqual({ flag: 'B' });
    expect(metadataFromResponseSnapshot(JSON.stringify(obj))?.badges).toEqual({ flag: 'B' });
  });

  it('degrades to null on unexpected shapes', () => {
    expect(metadataFromResponseSnapshot(undefined)).toBeNull();
    expect(metadataFromResponseSnapshot(42)).toBeNull();
    expect(metadataFromResponseSnapshot({ data: 'nope' })).toBeNull();
  });
});
