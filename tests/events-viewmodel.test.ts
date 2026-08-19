/** M5 §3 — Events derivation: provenance separation, filters, the clear
 * watermark, and replay eligibility. */

import { describe, expect, it } from 'vitest';
import {
  buildEventRows,
  filterEventRows,
  newestFirst,
} from '../src/entrypoints/panel/viewmodel/events';
import {
  domEvent,
  eventDispatched,
  lifecycleEvent,
  type NormalizedEvent,
} from '../src/protocol';

const sizeStub = {
  __lw_stub: true,
  type: 'string',
  size: 24_576,
  path: 'note',
  reason: 'size',
} as const;

const nameOf = (id: string): string | null => (id === 'bE4cN0' ? 'EventBeacon' : null);

const history: NormalizedEvent[] = [
  eventDispatched(1_000, 'commit-1', 'bE4cN0', 'beacon-pinged', { pings: 4 }),
  domEvent(2_000, 'bE4cN0', 'beacon-pinged', 'window', { pings: 4 }),
  lifecycleEvent(3_000, 'livewire:navigated'),
  eventDispatched(4_000, 'commit-2', 'bE4cN0', 'targeted', {}, { targetName: 'ChildBadge' }),
];

describe('buildEventRows', () => {
  it('keeps the three provenances separate and never merges them', () => {
    const rows = buildEventRows(history, nameOf);
    expect(rows.map((row) => row.provenance)).toEqual(['server', 'dom', 'lifecycle', 'server']);
    // Two rows share a name and a component and still stay distinct rows.
    expect(rows[0]!.name).toBe(rows[1]!.name);
    expect(rows[0]!.key).not.toBe(rows[1]!.key);
  });

  it('gives every row a key that is stable under buffer eviction', () => {
    const full = buildEventRows(history, nameOf);
    const evicted = buildEventRows(history.slice(1), nameOf);
    expect(evicted.map((row) => row.key)).toEqual(full.slice(1).map((row) => row.key));
  });

  it('distinguishes same-name, same-timestamp rows by ordinal', () => {
    const rows = buildEventRows([
      eventDispatched(5, 'c', 'x', 'dup', {}),
      eventDispatched(5, 'c', 'x', 'dup', {}),
    ]);
    expect(new Set(rows.map((row) => row.key)).size).toBe(2);
  });

  it('renders an origin only when one was actually recorded', () => {
    const rows = buildEventRows(history, nameOf);
    expect(rows[0]!.origin).toBe('from EventBeacon');
    expect(rows[1]!.origin).toBe('target: window');
    expect(rows[2]!.origin).toBeNull(); // lifecycle belongs to the document
    expect(rows[3]!.origin).toBe('to ChildBadge');
  });

  it('makes no origin claim when the component name is unknown', () => {
    const rows = buildEventRows([eventDispatched(1, 'c', 'unknown', 'x', {})]);
    expect(rows[0]!.origin).toBeNull();
  });

  it('carries the recorded targeting through for replay and display', () => {
    const rows = buildEventRows([
      eventDispatched(1, 'c', 'x', 'n', {}, { self: true }),
      eventDispatched(2, 'c', 'x', 'n', {}, { targetRef: 'beacon' }),
    ]);
    expect(rows[0]!.self).toBe(true);
    expect(rows[1]!.targetRef).toBe('beacon');
  });
});

describe('replay eligibility', () => {
  it('allows a fully captured server dispatch and a fully captured DOM event', () => {
    const rows = buildEventRows(history, nameOf);
    expect(rows[0]!.replay.replayable).toBe(true);
    expect(rows[1]!.replay.replayable).toBe(true);
  });

  it('refuses a stub-truncated payload, and says why', () => {
    const rows = buildEventRows([
      eventDispatched(1, 'c', 'x', 'n', { note: sizeStub }),
      domEvent(2, 'x', 'n', 'window', { note: sizeStub }),
    ]);
    for (const row of rows) {
      expect(row.replay.replayable).toBe(false);
      if (!row.replay.replayable) expect(row.replay.reason).toContain('truncated');
    }
  });

  it('refuses an element/ref-targeted dispatch rather than replaying it at the wrong target', () => {
    const rows = buildEventRows([
      eventDispatched(1, 'c', 'x', 'n', {}, { targetEl: '#beacon' }),
      eventDispatched(2, 'c', 'x', 'n', {}, { targetRef: 'beacon' }),
    ]);
    for (const row of rows) {
      expect(row.replay.replayable).toBe(false);
      if (!row.replay.replayable) expect(row.replay.reason).toContain('specific element');
    }
  });

  it('never offers to re-fire a lifecycle event', () => {
    const rows = buildEventRows([lifecycleEvent(1, 'alpine:init')]);
    expect(rows[0]!.replay.replayable).toBe(false);
  });
});

describe('filterEventRows', () => {
  const rows = buildEventRows(history, nameOf);

  it('hides lifecycle rows until the toggle is on', () => {
    expect(filterEventRows(rows, {}).some((row) => row.provenance === 'lifecycle')).toBe(false);
    expect(
      filterEventRows(rows, { showLifecycle: true }).some((row) => row.provenance === 'lifecycle'),
    ).toBe(true);
  });

  it('filters by source without merging the others in', () => {
    const dom = filterEventRows(rows, { source: 'dom' });
    expect(dom).toHaveLength(1);
    expect(dom[0]!.provenance).toBe('dom');
  });

  it('filters by component', () => {
    expect(filterEventRows(rows, { componentId: 'bE4cN0' })).toHaveLength(3);
    expect(filterEventRows(rows, { componentId: 'nope' })).toHaveLength(0);
  });

  it('searches name, component and origin', () => {
    expect(filterEventRows(rows, { search: 'beacon-pinged' })).toHaveLength(2);
    expect(filterEventRows(rows, { search: 'EventBeacon' })).toHaveLength(3);
    expect(filterEventRows(rows, { search: 'ChildBadge' })).toHaveLength(1);
    expect(filterEventRows(rows, { search: '   ' })).toHaveLength(3);
  });

  it('hides everything at or before the clear watermark', () => {
    expect(filterEventRows(rows, { clearedAt: 2_000 })).toHaveLength(1);
    expect(filterEventRows(rows, { clearedAt: 4_000 })).toHaveLength(0);
  });

  it('re-hides the same rows after a re-sync replays them', () => {
    // A re-sync replays the identical history with the identical timestamps,
    // so a watermark taken before it still hides exactly what it hid.
    const cleared = 2_000;
    const before = filterEventRows(rows, { clearedAt: cleared }).map((row) => row.key);
    const replayed = buildEventRows([...history], nameOf);
    const after = filterEventRows(replayed, { clearedAt: cleared }).map((row) => row.key);
    expect(after).toEqual(before);
  });

  it('keeps a newer row that arrives after the clear', () => {
    const withNewer = buildEventRows(
      [...history, eventDispatched(9_000, 'commit-9', 'bE4cN0', 'later', {})],
      nameOf,
    );
    const visible = filterEventRows(withNewer, { clearedAt: 4_000 });
    expect(visible.map((row) => row.name)).toEqual(['later']);
  });
});

describe('newestFirst', () => {
  it('sorts by timestamp descending, deterministically on ties', () => {
    const rows = newestFirst(buildEventRows(history, nameOf));
    expect(rows.map((row) => row.ts)).toEqual([4_000, 3_000, 2_000, 1_000]);
    const tied = newestFirst(
      buildEventRows([eventDispatched(5, 'c', 'x', 'a', {}), eventDispatched(5, 'c', 'x', 'b', {})]),
    );
    expect(newestFirst(tied).map((row) => row.key)).toEqual(tied.map((row) => row.key));
  });
});
