import { describe, expect, it } from 'vitest';
import { coercePrefs, DEFAULT_PREFS } from '../src/entrypoints/panel/prefs';
import {
  jsonText,
  MASK_GLYPH,
  maskJson,
  maskSegments,
  maskText,
} from '../src/entrypoints/panel/viewmodel/mask';
import {
  callLines,
  dispatchedEventLines,
  updateLines,
} from '../src/entrypoints/panel/viewmodel/requests';

const stub = (extra: Record<string, unknown> = {}) => ({
  __lw_stub: true as const,
  type: 'Date',
  size: 24,
  path: 'when',
  reason: 'unsupported' as const,
  ...extra,
});

describe('Mask values — the pref', () => {
  it('defaults off and coerces only a boolean', () => {
    expect(DEFAULT_PREFS.maskValues).toBe(false);
    expect(coercePrefs({ maskValues: true }).maskValues).toBe(true);
    expect(coercePrefs({ maskValues: 'yes' }).maskValues).toBe(false);
  });
});

describe('Mask values — the transform', () => {
  it('replaces every leaf, null and booleans included, and keeps structure', () => {
    const masked = maskJson({ name: 'Ada', age: 36, ok: true, none: null, tags: ['a', 2], nested: {} });
    expect(masked).toEqual({
      name: MASK_GLYPH,
      age: MASK_GLYPH,
      ok: MASK_GLYPH,
      none: MASK_GLYPH,
      tags: [MASK_GLYPH, MASK_GLYPH],
      nested: {},
    });
  });

  it('keeps a stub’s type, size and reason and drops only its preview', () => {
    expect(maskJson(stub({ preview: 'Date(2026-10-31)' }))).toEqual(stub({ preview: MASK_GLYPH }));
    const capped = stub({ type: 'array', reason: 'size', size: 14_336 });
    expect(maskJson(capped)).toEqual(capped);
  });

  it('never mutates the value it is given — the buffer stays as captured', () => {
    const value = { a: 'secret', b: [1] };
    maskJson(value);
    expect(value).toEqual({ a: 'secret', b: [1] });
  });

  it('copies what is shown', () => {
    expect(jsonText({ token: 'abc' }, true)).toBe(`{"token":"${MASK_GLYPH}"}`);
    expect(jsonText({ token: 'abc' }, false)).toBe('{"token":"abc"}');
    expect(maskText('https://example.test/a?b=1', true)).toBe(MASK_GLYPH);
  });

  it('splits a line into plain and glyph runs', () => {
    expect(maskSegments(`qty = ${MASK_GLYPH}`)).toEqual([
      { text: 'qty = ', glyph: false },
      { text: MASK_GLYPH, glyph: true },
    ]);
  });
});

describe('Mask values — the Requests lines', () => {
  it('masks updates, call params and dispatched params, keeping paths and names', () => {
    expect(updateLines({ manifest: [{ qty: 14 }] }, true)).toEqual([`manifest.0.qty = ${MASK_GLYPH}`]);
    expect(updateLines({ manifest: [{ qty: 14 }] })).toEqual(['manifest.0.qty = 14']);
    expect(callLines([{ method: 'jettison', params: [3, 'hold'] }], true)).toEqual([
      `jettison(${MASK_GLYPH}, ${MASK_GLYPH})`,
    ]);
    expect(
      dispatchedEventLines({ dispatches: [{ name: 'beacon-pinged', params: { pings: 4 } }] }, true),
    ).toEqual([`beacon-pinged {"pings":"${MASK_GLYPH}"}`]);
  });

  it('keeps a size stub’s size, and masks an unsupported value’s preview', () => {
    expect(updateLines({ big: stub({ type: 'array', reason: 'size', size: 20_000 }) }, true)).toEqual([
      'big = [array capped — 20000 bytes]',
    ]);
    expect(updateLines({ when: stub({ preview: 'Date(2026)' }) }, true)).toEqual([
      `when = ${MASK_GLYPH}`,
    ]);
  });
});
