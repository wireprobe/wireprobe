// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  escapePathSegment,
  isSerializedStub,
  joinPath,
  SERIALIZATION_DEFAULTS,
  serializeParams,
  serializeProperty,
  serializeState,
  splitPath,
  type SerializedStub,
} from '../src/shared/serialization';

const asStub = (value: unknown): SerializedStub => {
  expect(isSerializedStub(value)).toBe(true);
  return value as SerializedStub;
};

describe('canonical paths (M2 §2)', () => {
  it('escapes dots and backslashes so distinct paths never collapse', () => {
    expect(joinPath('', 'a.b')).toBe('a\\.b');
    expect(joinPath(joinPath('', 'a'), 'b')).toBe('a.b');
    expect(escapePathSegment('a\\b')).toBe('a\\\\b');
    expect(joinPath('items', 0)).toBe('items.0');
  });

  it('splitPath is the inverse of joinPath', () => {
    const segments = ['plain', 'with.dot', 'with\\slash', '0'];
    const path = segments.reduce((acc, seg) => joinPath(acc, seg), '');
    expect(splitPath(path)).toEqual(segments);
    expect(splitPath('')).toEqual([]);
  });
});

describe('primitives and containers', () => {
  it('preserves JSON primitives, arrays, and records', () => {
    expect(
      serializeState({ n: 1.5, s: 'text', b: false, z: null, arr: [1, 'two'], rec: { k: 'v' } }),
    ).toEqual({ n: 1.5, s: 'text', b: false, z: null, arr: [1, 'two'], rec: { k: 'v' } });
  });

  it('is deterministic — same input, identical output', () => {
    const input = { a: [1, { b: 'x' }], c: { d: null } };
    expect(JSON.stringify(serializeState(input))).toBe(JSON.stringify(serializeState(input)));
  });
});

describe('depth limit (default 6)', () => {
  const chain = (depthOfLeaf: number, leaf: unknown): unknown => {
    // Property value sits at depth 1; each wrapper adds one level.
    let value = leaf;
    for (let d = depthOfLeaf; d > 1; d -= 1) value = { [`k${d}`]: value };
    return value;
  };

  it('keeps scalars through depth 6 exactly', () => {
    const state = serializeState({ p: chain(6, 'leaf') });
    expect(JSON.stringify(state)).toContain('"leaf"');
  });

  it('stubs a non-empty container whose children would exceed the limit', () => {
    const state = serializeState({ p: chain(6, { k7: 'too deep' }) });
    const stub = asStub(
      // walk to depth 6
      splitPath('p.k2.k3.k4.k5.k6').reduce<unknown>((v, seg) => (v as never)[seg], state),
    );
    expect(stub.reason).toBe('depth');
    expect(stub.type).toBe('object');
    expect(stub.path).toBe('p.k2.k3.k4.k5.k6');
    expect(stub.size).toBeGreaterThan(0); // bounded estimate
  });

  it('renders an empty container at the boundary instead of stubbing it', () => {
    const state = serializeState({ p: chain(6, {}) });
    expect(JSON.stringify(state)).toContain('{}');
  });
});

describe('10 KB per-property size cap, UTF-8 measured (M2 §2)', () => {
  const max = SERIALIZATION_DEFAULTS.maxPropertyBytes;

  it('keeps a property whose encoded size is exactly the cap', () => {
    // JSON encoding adds two quote bytes to a plain ASCII string.
    const value = 'a'.repeat(max - 2);
    expect(serializeProperty('p', value)).toBe(value);
  });

  it('replaces a property one byte over the cap with a size stub', () => {
    const value = 'a'.repeat(max - 1);
    const stub = asStub(serializeProperty('p', value));
    expect(stub).toMatchObject({ reason: 'size', type: 'string', path: 'p', size: max + 1 });
  });

  it('measures UTF-8 bytes, not string length', () => {
    // 4000 euro signs: 4002 UTF-16 code units, but 12002 encoded bytes.
    const stub = asStub(serializeProperty('p', '€'.repeat(4000)));
    expect(stub.reason).toBe('size');
    expect(stub.size).toBe(4000 * 3 + 2);
  });

  it('caps structured values by their whole encoded size', () => {
    const stub = asStub(serializeProperty('p', { big: 'x'.repeat(max) }));
    expect(stub.reason).toBe('size');
    expect(stub.type).toBe('object');
  });
});

describe('cycles and repeated references', () => {
  it('stubs a true cycle at the repeated ancestor', () => {
    const o: Record<string, unknown> = { name: 'x' };
    o['self'] = o;
    const out = serializeProperty('me', o) as Record<string, unknown>;
    expect(out['name']).toBe('x');
    expect(asStub(out['self'])).toMatchObject({ reason: 'cycle', type: 'object', path: 'me.self' });
  });

  it('serializes repeated NON-cyclic references fully', () => {
    const leaf = { v: 1 };
    expect(serializeState({ a: leaf, b: leaf })).toEqual({ a: { v: 1 }, b: { v: 1 } });
  });
});

describe('unsupported values never break serialization (M2 §2)', () => {
  it('locks the display representation per case', () => {
    expect(asStub(serializeProperty('p', undefined))).toMatchObject({
      reason: 'unsupported',
      type: 'undefined',
      preview: 'undefined',
    });
    expect(asStub(serializeProperty('p', NaN))).toMatchObject({ type: 'number', preview: 'NaN' });
    expect(asStub(serializeProperty('p', Infinity)).preview).toBe('Infinity');
    expect(asStub(serializeProperty('p', -Infinity)).preview).toBe('-Infinity');
    expect(asStub(serializeProperty('p', 42n))).toMatchObject({ type: 'bigint', preview: '42n' });
    expect(asStub(serializeProperty('p', Symbol('tag'))).preview).toBe('Symbol(tag)');
    function inc(): void {}
    expect(asStub(serializeProperty('p', inc))).toMatchObject({
      type: 'function',
      preview: 'ƒ inc()',
    });
    expect(asStub(serializeProperty('p', () => {})).preview).toBe('ƒ anonymous()');
  });

  it('stubs host objects with their constructor label', () => {
    expect(asStub(serializeProperty('p', new Map())).type).toBe('Map');
    expect(asStub(serializeProperty('p', new Error('x'))).type).toBe('Error');
    const date = new Date('2026-07-16T00:00:00.000Z');
    expect(asStub(serializeProperty('p', date))).toMatchObject({
      type: 'Date',
      preview: '2026-07-16T00:00:00.000Z',
    });
  });

  it('stubs DOM nodes', () => {
    const stub = asStub(serializeProperty('p', document.createElement('div')));
    expect(stub.reason).toBe('unsupported');
    expect(stub.type).toBe('DOM<DIV>');
  });

  it('stubs values nested inside supported containers', () => {
    const out = serializeProperty('p', { ok: 1, bad: 7n }) as Record<string, unknown>;
    expect(out['ok']).toBe(1);
    expect(asStub(out['bad']).path).toBe('p.bad');
  });

  it('survives throwing getters', () => {
    const hostile = Object.defineProperty({ ok: true }, 'boom', {
      enumerable: true,
      get() {
        throw new Error('nope');
      },
    });
    const out = serializeProperty('p', hostile) as Record<string, unknown>;
    expect(out['ok']).toBe(true);
    expect(asStub(out['boom']).reason).toBe('unsupported');
  });

  it('preserves keys literally named __proto__ as own properties', () => {
    // Valid decoded JSON: JSON.parse creates an OWN __proto__ data property.
    const state = JSON.parse('{"__proto__": {"x": 1}, "nested": {"__proto__": "s"}}') as Record<
      string,
      unknown
    >;
    const out = serializeState(state);
    const encoded = JSON.stringify(out);
    expect(encoded).toContain('"__proto__":{"x":1}');
    expect(encoded).toContain('"__proto__":"s"');
    expect(Object.getPrototypeOf(out)).toBeNull(); // no prototype was assigned
  });

  it('everything it emits validates and JSON-round-trips', () => {
    const out = serializeState({
      cycle: (() => {
        const o: Record<string, unknown> = {};
        o['o'] = o;
        return o;
      })(),
      fn: () => {},
      big: 1n,
      nan: NaN,
      el: document.createElement('span'),
    });
    expect(JSON.parse(JSON.stringify(out))).toEqual(out);
  });
});

describe('dispatch parameters (per-parameter cap)', () => {
  const max = SERIALIZATION_DEFAULTS.maxPropertyBytes;

  it('caps each positional parameter independently', () => {
    const out = serializeParams([1, 'x'.repeat(max)]) as unknown[];
    expect(out[0]).toBe(1);
    expect(asStub(out[1])).toMatchObject({ reason: 'size', path: '1' });
  });

  it('handles named parameters and scalars', () => {
    expect(serializeParams({ to: 'inbox', n: 2 })).toEqual({ to: 'inbox', n: 2 });
    expect(serializeParams('ping')).toBe('ping');
    expect(serializeParams(undefined)).toMatchObject({ __lw_stub: true, type: 'undefined' });
  });
});
