/** Filtering a serialized state tree by property name (M5.2 follow-up). */

import { describe, expect, it } from 'vitest';
import { filterStateTree } from '../src/entrypoints/panel/viewmodel/state-filter';
import { isSerializedStub } from '../src/shared/serialization';
import type { JsonRecord } from '../src/protocol';

/** The shape the filter exists for: everything interesting is inside `form`. */
const state = (): JsonRecord => ({
  client_uuid: null,
  form: {
    status: 'draft',
    client_uuid: '8f2c19be',
    invoiceTaxes: [
      { ref: 'a', rate: 24 },
      { ref: 'b', rate: 13 },
    ],
  },
  companyItems: {
    __lw_stub: true,
    type: 'array',
    size: 41_233,
    path: 'companyItems',
    reason: 'size',
  },
  taxTotal: 124.5,
});

describe('state filter', () => {
  it('returns null for an empty query — "no filter" is not "matches everything"', () => {
    expect(filterStateTree(state(), '')).toBeNull();
    expect(filterStateTree(state(), '   ')).toBeNull();
  });

  it('finds a name nested inside a container and keeps the route to it', () => {
    const filter = filterStateTree(state(), 'status')!;
    expect([...filter.matched]).toEqual(['form.status']);
    expect(filter.visible.has('form')).toBe(true);
    expect(filter.visible.has('taxTotal')).toBe(false);
    // The container on the route opens whatever the reader had collapsed.
    expect(filter.expand.has('form')).toBe(true);
    expect(filter.expand.has('form.status')).toBe(false);
    expect(filter.hidden).toBe(3); // client_uuid, companyItems, taxTotal
  });

  it('matches the property name, never the whole path', () => {
    // `form` matches only itself — otherwise every one of its descendants
    // would be a hit and the filter would flood rather than narrow.
    const filter = filterStateTree(state(), 'form')!;
    expect([...filter.matched]).toEqual(['form']);
    expect(filter.visible.has('form.status')).toBe(false);
    expect(filterStateTree(state(), 'form.status')).toEqual(
      expect.objectContaining({ matched: new Set() }),
    );
  });

  it('matches every depth, including array indices and the same name twice', () => {
    const filter = filterStateTree(state(), 'client_uuid')!;
    expect([...filter.matched].sort()).toEqual(['client_uuid', 'form.client_uuid']);

    const byRef = filterStateTree(state(), 'ref')!;
    expect([...byRef.matched].sort()).toEqual([
      'form.invoiceTaxes.0.ref',
      'form.invoiceTaxes.1.ref',
    ]);
    expect(byRef.expand.has('form.invoiceTaxes')).toBe(true);
    expect(byRef.expand.has('form.invoiceTaxes.0')).toBe(true);
  });

  it('treats a stub as a leaf so the serializer’s own keys never match', () => {
    // Without the stub guard, "size" and "reason" would be hits inside every
    // capped value on the page.
    const filter = filterStateTree(state(), 'reason', isSerializedStub);
    expect(filter!.visible.size).toBe(0);
    const naive = filterStateTree(state(), 'reason');
    expect(naive!.matched.has('companyItems.reason')).toBe(true);
  });

  it('is case-insensitive and reports nothing found rather than everything', () => {
    expect(filterStateTree(state(), 'TAXTOTAL')!.matched.has('taxTotal')).toBe(true);
    const none = filterStateTree(state(), 'nothing-here')!;
    expect(none.visible.size).toBe(0);
    expect(none.hidden).toBe(4);
  });

  it('bounds the walk so a pathological payload cannot cost more than rendering', () => {
    let deep: JsonRecord = { leaf: 1 };
    for (let i = 0; i < 60_000; i += 1) deep = { nest: deep };
    expect(() => filterStateTree(deep, 'leaf')).not.toThrow();
  });
});
