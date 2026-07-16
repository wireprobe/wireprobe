import { describe, expect, it } from 'vitest';
import { buildTimeline, type CommitRow } from '../src/entrypoints/panel/viewmodel/timeline';
import {
  commitError,
  commitStart,
  commitSuccess,
  eventDispatched,
  morphDone,
  pageNavigated,
} from '../src/protocol';

const commitRows = (rows: ReturnType<typeof buildTimeline>): CommitRow[] =>
  rows.filter((r): r is CommitRow => r.kind === 'commit');

describe('timeline derivation (M2 §5)', () => {
  it('groups commit spans by correlation ID with status and duration', () => {
    const rows = buildTimeline([
      commitStart(100, 'k1', 'c1', 'counter'),
      commitSuccess(120, 'k1', 'c1', 20),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: 'commit',
      commitId: 'k1',
      componentName: 'counter',
      startTs: 100,
      status: 'success',
      durationMs: 20,
    });
  });

  it('keeps overlapping commits independent — identity by ID, never by position or time', () => {
    const rows = commitRows(
      buildTimeline([
        commitStart(100, 'k1', 'c1', 'parent-panel'),
        commitStart(101, 'k2', 'c2', 'counter'),
        commitSuccess(110, 'k2', 'c2', 9),
        commitError(140, 'k1', 'c1', 40, 'commit failed'),
      ]),
    );
    expect(rows.map((r) => [r.commitId, r.status, r.durationMs])).toEqual([
      ['k1', 'error', 40],
      ['k2', 'success', 9],
    ]);
    expect(rows[0]!.error).toBe('commit failed');
  });

  it('renders incomplete spans gracefully, never synthesizing a terminal', () => {
    // A buffered start whose terminal was lost during navigation…
    const pending = commitRows(buildTimeline([commitStart(100, 'k1', 'c1', 'counter')]))[0]!;
    expect(pending).toMatchObject({ status: 'pending', durationMs: null });

    // …and a terminal whose start was evicted from the buffer.
    const orphanTerminal = commitRows(buildTimeline([commitSuccess(200, 'k2', 'c2', 8)]))[0]!;
    expect(orphanTerminal).toMatchObject({ status: 'success', startTs: null, durationMs: 8 });
  });

  it('attaches dispatches to their commit by explicit correlation ID', () => {
    const rows = commitRows(
      buildTimeline([
        commitStart(100, 'k1', 'c1', 'beacon'),
        commitSuccess(110, 'k1', 'c1', 10),
        eventDispatched(110, 'k1', 'c1', 'beacon-pinged', { n: 1 }),
        eventDispatched(111, 'k9', 'c1', 'orphan-event', null), // commit unknown: own pending row
      ]),
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]!.dispatches).toEqual([{ ts: 110, name: 'beacon-pinged', params: { n: 1 } }]);
    expect(rows[1]).toMatchObject({ commitId: 'k9', status: 'pending' });
    expect(rows[1]!.dispatches[0]!.name).toBe('orphan-event');
  });

  it('renders morph spans by component without guessing a commit relationship', () => {
    const rows = buildTimeline(
      [commitStart(100, 'k1', 'c1', 'counter'), morphDone(105, 'c1', 1.5)],
      () => 'counter',
    );
    const morph = rows.find((r) => r.kind === 'morph')!;
    expect(morph).toMatchObject({ componentId: 'c1', componentName: 'counter', durationMs: 1.5 });
    expect('commitId' in morph).toBe(false);
  });

  it('falls back to the registry lookup, then the raw id, for names', () => {
    const withLookup = commitRows(
      buildTimeline([commitSuccess(100, 'k1', 'c9', 5)], () => 'looked-up'),
    )[0]!;
    expect(withLookup.componentName).toBe('looked-up');

    const withoutLookup = commitRows(buildTimeline([commitSuccess(100, 'k1', 'c9', 5)]))[0]!;
    expect(withoutLookup.componentName).toBe('c9');
  });

  it('includes navigation markers and skips non-timeline events', () => {
    const rows = buildTimeline([
      { type: 'livewire:detected', version: 3, ts: 1 },
      pageNavigated(50),
    ]);
    expect(rows).toEqual([{ kind: 'navigated', ts: 50 }]);
  });
});
