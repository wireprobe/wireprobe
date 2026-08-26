/** M5.2 protocol additions: scope-addressed cmd:inspect / cmd:highlight, cmd:recapture. */

import { describe, expect, it } from 'vitest';
import {
  cmdHighlight,
  cmdInspect,
  cmdRecapture,
  COMMAND_KINDS,
  isAgentToPanelFrame,
  isAlpineScopeForest,
  isCommandFrame,
  isFrame,
  isPanelToAgentFrame,
  PV,
  type AlpineScopeSnapshot,
} from '../src/protocol';

const scope = (over: Partial<AlpineScopeSnapshot> = {}): AlpineScopeSnapshot => ({
  componentId: 'c1',
  index: 0,
  key: 's1',
  parentScope: null,
  label: 'div#details.card.invoice-details',
  size: 120,
  data: { busy: false },
  ...over,
});

describe('scope-addressed cmd:inspect', () => {
  it('omits `scope` entirely when absent, so every M3 frame is byte-identical', () => {
    expect(cmdInspect('cmd-1', 'c1', 'rows')).toEqual({
      pv: PV,
      kind: 'cmd:inspect',
      data: { id: 'cmd-1', componentId: 'c1', path: 'rows' },
    });
  });

  it('carries the scope key when given one, and validates both shapes', () => {
    const scoped = cmdInspect('cmd-2', 'c1', 'rows.1.label', 's7');
    expect(scoped.data.scope).toBe('s7');
    expect(isFrame(scoped)).toBe(true);
    expect(isFrame(cmdInspect('cmd-3', 'c1', 'rows'))).toBe(true);
  });

  it('rejects an empty scope — absent means Livewire, never "the empty scope"', () => {
    expect(isFrame({
      pv: PV, kind: 'cmd:inspect', data: { id: 'x', componentId: 'c1', path: 'p', scope: '' },
    })).toBe(false);
    expect(isFrame({
      pv: PV, kind: 'cmd:inspect', data: { id: 'x', componentId: 'c1', path: 'p', scope: 3 },
    })).toBe(false);
  });

  it('stays panel-origin-only, scope or no scope', () => {
    for (const frame of [cmdInspect('a', 'c1', 'p'), cmdInspect('b', 'c1', 'p', 's2')]) {
      expect(isCommandFrame(frame)).toBe(true);
      expect(isPanelToAgentFrame(frame)).toBe(true);
      expect(isAgentToPanelFrame(frame)).toBe(false);
    }
  });
});

describe('scope-addressed cmd:highlight', () => {
  it('takes the same address as cmd:inspect and keeps scroll independent', () => {
    const frame = cmdHighlight('cmd-4', 'c1', false, 's7');
    expect(frame.data).toEqual({ id: 'cmd-4', target: 'c1', scroll: false, scope: 's7' });
    expect(isFrame(frame)).toBe(true);
    expect(cmdHighlight('cmd-5', 'all').data).toEqual({ id: 'cmd-5', target: 'all' });
    expect(isFrame({
      pv: PV, kind: 'cmd:highlight', data: { id: 'x', target: 'c1', scope: '' },
    })).toBe(false);
  });
});

describe('cmd:recapture', () => {
  it('builds and validates the pinned shape', () => {
    const frame = cmdRecapture('cmd-6', 'c1');
    expect(frame).toEqual({ pv: PV, kind: 'cmd:recapture', data: { id: 'cmd-6', componentId: 'c1' } });
    expect(isFrame(frame)).toBe(true);
  });

  it('is in COMMAND_KINDS, which is what makes the direction rule cover it', () => {
    expect(COMMAND_KINDS).toContain('cmd:recapture');
    const frame = cmdRecapture('cmd-7', 'c1');
    expect(isCommandFrame(frame)).toBe(true);
    expect(isPanelToAgentFrame(frame)).toBe(true);
    // A page that forges one upward is dropped by the same rule as every
    // other `cmd:*` — the bridge never accepts commands from the page side.
    expect(isAgentToPanelFrame(frame)).toBe(false);
  });

  it('rejects a missing or empty componentId', () => {
    expect(isFrame({ pv: PV, kind: 'cmd:recapture', data: { id: 'x' } })).toBe(false);
    expect(isFrame({ pv: PV, kind: 'cmd:recapture', data: { id: 'x', componentId: '' } })).toBe(false);
  });
});

describe('AlpineScopeSnapshot.key and .name', () => {
  it('requires a non-empty key and accepts an absent name', () => {
    const forest = { count: 1, scopes: [scope()], degraded: 'none' as const };
    expect(isAlpineScopeForest(forest)).toBe(true);
    expect(isAlpineScopeForest({
      ...forest, scopes: [{ ...scope(), name: 'invoiceDetails' }],
    })).toBe(true);
    expect(isAlpineScopeForest({ ...forest, scopes: [{ ...scope(), key: '' }] })).toBe(false);
    expect(isAlpineScopeForest({ ...forest, scopes: [{ ...scope(), name: '' }] })).toBe(false);
  });

  it('rejects duplicate keys — an address that names two scopes is not an address', () => {
    expect(isAlpineScopeForest({
      count: 2,
      scopes: [scope(), scope({ index: 1, parentScope: 0 })],
      degraded: 'none',
    })).toBe(false);
    expect(isAlpineScopeForest({
      count: 2,
      scopes: [scope(), scope({ index: 1, key: 's2', parentScope: 0 })],
      degraded: 'none',
    })).toBe(true);
  });

  it('keeps the key on a scope the byte budget stripped, so a shed scope stays addressable', () => {
    // `partial` mixes shed and kept; the shed one must still carry its key or
    // it could never be re-fetched once the budget eased.
    const forest = {
      count: 2,
      scopes: [
        { ...scope(), data: undefined, size: 20_000 },
        scope({ index: 1, key: 's2', parentScope: 0 }),
      ],
      degraded: 'partial' as const,
    };
    expect(isAlpineScopeForest(forest)).toBe(true);
    expect(forest.scopes[0]!.key).toBe('s1');
  });
});
