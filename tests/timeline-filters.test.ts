/** M5 §4 — Timeline filters, lifecycle rows, and the documented commit→
 * request linkage (and its deliberate absence on v3). */

import { describe, expect, it } from 'vitest';
import {
  buildTimeline,
  filterTimelineRows,
  requestIdsByCommit,
  showsDispatches,
  showsNestedActions,
  type TimelineKindFilter,
} from '../src/entrypoints/panel/viewmodel/timeline';
import { TIMELINE_KINDS } from '../src/entrypoints/panel/prefs';
import {
  actionStart,
  actionSuccess,
  commitStart,
  commitSuccess,
  domEvent,
  eventDispatched,
  lifecycleEvent,
  morphDone,
  pageNavigated,
  requestStart,
  requestSuccess,
  type NormalizedEvent,
} from '../src/protocol';

const ALL = [...TIMELINE_KINDS] as TimelineKindFilter[];

const history: NormalizedEvent[] = [
  commitStart(1_000, 'commit-1', 'c1', 'Counter'),
  actionStart(1_010, 'action-1', 'c1', 'increment', 'commit-1', [2]),
  actionSuccess(1_020, 'action-1', 'c1', 'increment', 10, 'commit-1'),
  eventDispatched(1_030, 'commit-1', 'c1', 'counted', { n: 1 }),
  commitSuccess(1_040, 'commit-1', 'c1', 40),
  morphDone(1_050, 'c1', 3),
  domEvent(1_060, 'c2', 'beacon-pinged', 'window', { pings: 1 }),
  lifecycleEvent(1_070, 'livewire:navigated'),
  actionStart(1_080, 'action-2', 'c2', 'ping'),
  pageNavigated(1_090),
];

const nameOf = (id: string): string | null => (id === 'c1' ? 'Counter' : 'EventBeacon');

describe('lifecycle rows', () => {
  it('appear as their own row kind, filtered by the lifecycle toggle', () => {
    const rows = buildTimeline(history, nameOf);
    expect(rows.filter((row) => row.kind === 'lifecycle')).toHaveLength(1);

    const without = filterTimelineRows(rows, {
      kinds: ALL.filter((kind) => kind !== 'lifecycle'),
    });
    expect(without.some((row) => row.kind === 'lifecycle')).toBe(false);
  });
});

describe('kind filters', () => {
  const rows = buildTimeline(history, nameOf);

  it('hides each kind independently', () => {
    for (const kind of ALL) {
      const filtered = filterTimelineRows(rows, { kinds: ALL.filter((k) => k !== kind) });
      const remaining = new Set(filtered.map((row) => row.kind));
      if (kind === 'commits') expect(remaining.has('commit')).toBe(false);
      if (kind === 'morphs') expect(remaining.has('morph')).toBe(false);
      if (kind === 'dom') expect(remaining.has('dom-event')).toBe(false);
      if (kind === 'lifecycle') expect(remaining.has('lifecycle')).toBe(false);
    }
  });

  it('NEVER hides the navigation marker — it is the stream reset boundary', () => {
    const filtered = filterTimelineRows(rows, { kinds: [] });
    expect(filtered.map((row) => row.kind)).toEqual(['navigated']);
  });

  it('drives the commit child lines through the same toggles', () => {
    expect(showsNestedActions({ kinds: ALL })).toBe(true);
    expect(showsDispatches({ kinds: ALL })).toBe(true);
    expect(showsNestedActions({ kinds: ['commits'] })).toBe(false);
    expect(showsDispatches({ kinds: ['commits'] })).toBe(false);
  });
});

describe('component and text filters', () => {
  const rows = buildTimeline(history, nameOf);

  it('filters by component, keeping only rows that carry one', () => {
    const filtered = filterTimelineRows(rows, { kinds: ALL, componentId: 'c1' });
    expect(filtered.every((row) => row.kind !== 'lifecycle')).toBe(true);
    expect(filtered.some((row) => row.kind === 'commit')).toBe(true);
    expect(filtered.some((row) => row.kind === 'dom-event')).toBe(false);
  });

  it('searches across the content of every row kind', () => {
    expect(filterTimelineRows(rows, { kinds: ALL, search: 'increment' })).toHaveLength(1);
    expect(filterTimelineRows(rows, { kinds: ALL, search: 'beacon-pinged' })).toHaveLength(1);
    expect(filterTimelineRows(rows, { kinds: ALL, search: 'livewire:navigated' })).toHaveLength(1);
    expect(filterTimelineRows(rows, { kinds: ALL, search: 'counted' })).toHaveLength(1);
  });

  it('treats a blank search as no filter', () => {
    expect(filterTimelineRows(rows, { kinds: ALL, search: '  ' })).toHaveLength(rows.length);
  });
});

describe('clear watermark', () => {
  const rows = buildTimeline(history, nameOf);

  it('hides everything at or before the mark, and survives a replay', () => {
    const filtered = filterTimelineRows(rows, { kinds: ALL, clearedAt: 1_060 });
    expect(filtered.every((row) => row.kind !== 'commit')).toBe(true);
    const replayed = filterTimelineRows(buildTimeline([...history], nameOf), {
      kinds: ALL,
      clearedAt: 1_060,
    });
    expect(replayed.map((row) => row.kind)).toEqual(filtered.map((row) => row.kind));
  });
});

describe('commit → request linkage', () => {
  const linked: NormalizedEvent[] = [
    commitStart(1, 'commit-1', 'c1', 'Counter'),
    commitSuccess(2, 'commit-1', 'c1', 5),
    requestStart(3, 'req-1', '/livewire/update', 'POST', 10, [], [
      { componentId: 'c1', bytes: 4, commitIds: ['commit-1'] },
    ]),
    requestSuccess(4, 'req-1', 200, 6, 8, [{ componentId: 'c1', bytes: 4 }]),
  ];

  it('links a commit row only where the runtime recorded the linkage', () => {
    const rows = buildTimeline(linked, nameOf);
    const commit = rows.find((row) => row.kind === 'commit');
    expect(commit?.kind === 'commit' && commit.requestId).toBe('req-1');
  });

  it('leaves requestId null when nothing linked it — the v3 case', () => {
    const rows = buildTimeline(history, nameOf);
    const commit = rows.find((row) => row.kind === 'commit');
    expect(commit?.kind === 'commit' && commit.requestId).toBeNull();
  });

  it('never infers a link from timing, however close the timestamps are', () => {
    const adjacent: NormalizedEvent[] = [
      commitStart(1, 'commit-x', 'c1', 'Counter'),
      requestStart(1, 'req-x', '/livewire/update', 'POST', 1, [], [{ componentId: 'c1', bytes: 1 }]),
    ];
    const commit = buildTimeline(adjacent, nameOf).find((row) => row.kind === 'commit');
    expect(commit?.kind === 'commit' && commit.requestId).toBeNull();
  });

  it('maps each commit to the first request that claimed it', () => {
    const map = requestIdsByCommit(linked);
    expect(map.get('commit-1')).toBe('req-1');
    expect(map.size).toBe(1);
  });
});
