import { describe, expect, it } from 'vitest';
import { pageNavigated, type CompanionDataEvent, type CompanionPayload, type CompanionQueryRow } from '../src/protocol';
import {
  acrossLabel,
  hasNPlusOne,
  isNPlusOne,
  performanceRows,
  phaseSegments,
  rowLabel,
  selectedServerRow,
  serverListRows,
  runPositions,
  signedBytes,
} from '../src/entrypoints/panel/viewmodel/server';
import boot from './fixtures/companion/valid/v3-boot.json';
import update from './fixtures/companion/valid/v3-update.json';

const BOOT = boot as unknown as CompanionPayload;
const UPDATE = update as unknown as CompanionPayload;

const pro = (data: CompanionPayload, ts: number, requestId?: string): CompanionDataEvent => ({
  type: 'pro:data',
  ts,
  phase: data.phase,
  payloadId: data.id,
  ...(requestId === undefined ? {} : { requestId }),
  bytes: 100,
  data,
});

const row = (extra: Partial<CompanionQueryRow> & Record<string, unknown>): CompanionQueryRow =>
  ({
    sql: 'select * from "ships" where "id" = ?',
    count: 1,
    distinct: 1,
    time_ms: 0.1,
    max_ms: 0.1,
    first_seq: 0,
    variants: [{ bindings: [1], count: 1, time_ms: 0.1 }],
    ...extra,
  }) as CompanionQueryRow;

describe('Server tab — labels', () => {
  it('N+1 needs a select and distinct ≥ 5, and names its threshold', () => {
    expect(isNPlusOne(row({ distinct: 4 }))).toBe(false);
    expect(rowLabel(row({ distinct: 5, count: 5 }))).toEqual({
      kind: 'n+1',
      chip: 'N+1 suspected',
      why: 'same query, 5 different values (threshold 5)',
    });
    expect(isNPlusOne(row({ sql: 'update "ships" set "x" = ?', distinct: 9 }))).toBe(false);
  });

  it('a withheld row without sql is never N+1-labelled, but its exact counts still repeat', () => {
    const withheld = row({ sql: undefined, withheld: 'credentials', table: 'sessions', distinct: 9, variants: undefined });
    expect(rowLabel(withheld)).toBeNull();
  });

  it('a repeated variant labels its row; N+1 wins where both apply', () => {
    expect(rowLabel(row({ count: 3, variants: [{ bindings: [1], count: 3, time_ms: 0.1 }] }))).toEqual({
      kind: 'repeated',
      chip: 'Repeated query',
      why: 'identical query ran 3×',
    });
    const both = row({
      count: 7,
      distinct: 6,
      variants: [{ bindings: [1], count: 2, time_ms: 0.1 }],
    });
    expect(rowLabel(both)?.kind).toBe('n+1');
  });

  it('the rollup labels always say how many components', () => {
    const [ships, settings] = BOOT.request!.queries!.across!;
    expect(acrossLabel(ships!)).toMatchObject({ chip: 'N+1 suspected across 7 components' });
    expect(acrossLabel(settings!)).toEqual({
      kind: 'repeated',
      chip: 'Repeated across 7 components',
      why: '9 runs of 2 different values',
    });
    expect(acrossLabel({ sql: 'select 1', count: 2, distinct: 2, components: 2, time_ms: 0 })).toBeNull();
  });

  it('flags a payload that carries an N+1 label', () => {
    expect(hasNPlusOne(BOOT)).toBe(true);
  });
});

describe('Server tab — the payload list', () => {
  it('lists newest first, the boot payload titled by its component count', () => {
    const rows = serverListRows([pro(BOOT, 1), pro(UPDATE, 2, 'r1')]);
    expect(rows.map((r) => r.event.phase)).toEqual(['update', 'boot']);
    expect(rows[1]!.title).toBe('11 components');
    expect(rows[1]!.queryCount).toBe(33);
  });

  it('labels the first boot payload a page load and each one after a wire:navigate a navigation', () => {
    const rows = serverListRows([
      pro(BOOT, 1),
      pro(UPDATE, 2, 'r1'),
      pageNavigated(3),
      pro(BOOT, 3),
      pro(UPDATE, 4, 'r2'),
      pageNavigated(5),
      pro(BOOT, 6),
    ]);
    expect(rows.map((r) => r.kind)).toEqual(['navigation', 'update', 'navigation', 'update', 'page load']);
  });

  it("gives a navigation's payload the path of its visit, and no other row one", () => {
    const rows = serverListRows([
      pro(BOOT, 1),
      pageNavigated(3, '/members?page=2'),
      pro(BOOT, 3),
      pro(UPDATE, 4, 'r2'),
      pageNavigated(5),
      pro(BOOT, 6),
    ]);
    // Newest first: a visit that said nothing, the update, the visit to /members, the page load.
    expect(rows.map((r) => r.path)).toEqual([undefined, undefined, '/members?page=2', undefined]);
  });

  it('a session that starts with no navigation has only a page load', () => {
    expect(serverListRows([pro(BOOT, 1)]).map((r) => r.kind)).toEqual(['page load']);
  });

  it('follows the newest until a pick, then stays on the pick', () => {
    const first = serverListRows([pro(BOOT, 1)]);
    expect(selectedServerRow(first, null)!.event.phase).toBe('boot');
    const picked = first[0]!.key;
    const later = serverListRows([pro(BOOT, 1), pro(UPDATE, 2, 'r1')]);
    expect(selectedServerRow(later, null)!.event.phase).toBe('update');
    expect(selectedServerRow(later, picked)!.event.phase).toBe('boot');
    expect(selectedServerRow(later, 'gone')!.event.phase).toBe('update');
  });
});

describe('Server tab — performance', () => {
  it('nests children under their parent, ordered by total, and never sums them', () => {
    const rows = performanceRows(BOOT, 'total');
    expect(rows[0]).toMatchObject({ depth: 0, children: 6, includesChildren: true, totalMs: 9.8 });
    expect(rows.slice(1, 7).every((r) => r.depth === 1)).toBe(true);
    expect(rows[7]!.component.name).toBe('voyage-board');
    expect(performanceRows(BOOT, 'order')[0]!.component.name).toBe('ship-log');
  });

  it('a collapsed parent hides its children', () => {
    const parent = BOOT.components!.find((c) => c.name === 'crew-roster')!.id;
    expect(performanceRows(BOOT, 'total', new Set([parent]))).toHaveLength(11 - 6);
  });

  it('draws only the phases the payload has, with View inside Render', () => {
    const segments = phaseSegments({ total_ms: 4, mount_ms: 1, render_ms: 2, view_ms: 1, dehydrate_ms: 1 }, 8);
    expect(segments.map((s) => s.phase)).toEqual(['mount', 'render', 'dehydrate']);
    expect(segments[1]).toMatchObject({ share: 0.25, viewShare: 0.5 });
  });

  it('net memory is signed', () => {
    expect(signedBytes(96_256)).toBe('+94.0 KB');
    expect(signedBytes(-512)).toBe('−512 B');
    expect(signedBytes(0)).toBe('0 B');
  });
});

describe('Server tab — run positions (M6.5 R3)', () => {
  const row = (over: Partial<CompanionQueryRow>): CompanionQueryRow =>
    ({ sql: 's', variants: [], count: 1, distinct: 1, time_ms: 0, max_ms: 0, first_seq: 2, ...over }) as CompanionQueryRow;

  it('says nothing for a row that ran once — First seen already numbers it', () => {
    expect(runPositions(row({}))).toBeNull();
  });

  it('lists every run when the companion numbered them', () => {
    expect(runPositions(row({ count: 5, runs: [2, 4, 7, 11, 13] }))).toBe('#2, #4, #7, #11, #13');
  });

  it('says how many a capped list shows, the count staying exact', () => {
    expect(runPositions(row({ count: 500, runs: [2, 3, 4], runs_truncated: true }))).toBe('#2, #3, #4 · first 3 of 500 listed');
  });

  it('says the later runs are not numbered when the companion sent no run numbers', () => {
    expect(runPositions(row({ count: 5 }))).toBe('#2 first · the companion did not number the later 4');
    expect(runPositions(row({ count: 2 }))).toBe('#2 first · the companion did not number the later one');
  });

  it('says the run numbers were dropped to fit when the size fit removed them', () => {
    expect(runPositions(row({ count: 5, runs_truncated: true }))).toBe(
      '#2 first · the later 4 were not listed, to fit the payload under its size cap',
    );
  });
});
