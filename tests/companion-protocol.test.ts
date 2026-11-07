import { describe, expect, it } from 'vitest';
import {
  COMPANION_ACROSS_MAX,
  COMPANION_BINDING_MAX_CHARS,
  COMPANION_BINDINGS_MAX,
  COMPANION_RUNS_MAX,
  COMPANION_COMPONENTS_MAX,
  COMPANION_CONTRACT_VERSIONS,
  COMPANION_EFFECTS_MAX,
  COMPANION_MESSAGE_MAX_CHARS,
  COMPANION_MESSAGES_MAX,
  COMPANION_NAME_MAX_CHARS,
  COMPANION_NOTES_MAX,
  COMPANION_ORIGIN_FILE_MAX_CHARS,
  COMPANION_QUERIES_MAX,
  COMPANION_SQL_MAX_CHARS,
  COMPANION_UNSUPPORTED_MAX,
  COMPANION_VALIDATION_MAX,
  COMPANION_VARIANTS_MAX,
  COMPANION_VERSION_MAX_CHARS,
  RUNTIME_VERSION_MAX_CHARS,
  COMPANION_PAYLOAD_MAX_BYTES,
  codePointLength,
  companionData,
  companionState,
  isFrame,
  syncFull,
  isNormalizedEvent,
  isCompanionOrigin,
  isCompanionPayload,
  isCompanionPayloadShape,
  isCompanionState,
} from '../src/protocol';
import { projectEventForReplay } from '../src/shared/alpine';
import { clone, component, openRow, payload, withheldRow } from './fixtures/companion-builders';

const many = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i));

describe('companion payload contract', () => {
  it('accepts a complete payload, and a minimal one', () => {
    expect(isCompanionPayload(payload())).toBe(true);
    expect(isCompanionPayload({ v: 1, id: 'x', phase: 'boot' })).toBe(true);
  });

  it('accepts exactly the contract versions this build knows', () => {
    expect(COMPANION_CONTRACT_VERSIONS).toStrictEqual([1]);
    for (const v of [0, 2, '1', 1.5, null, {}, [1]]) {
      expect(isCompanionPayload({ ...payload(), v }), `v=${JSON.stringify(v)}`).toBe(false);
    }
  });

  it('requires id and phase', () => {
    expect(isCompanionPayload({ ...payload(), id: '' })).toBe(false);
    expect(isCompanionPayload({ ...payload(), id: 7 })).toBe(false);
    expect(isCompanionPayload({ ...payload(), phase: 'mount' })).toBe(false);
    const { phase: _phase, ...noPhase } = payload();
    expect(isCompanionPayload(noPhase)).toBe(false);
  });

  it('validates unknown extra keys, at every level', () => {
    const p = clone(payload()) as unknown as Record<string, unknown>;
    p['future'] = { anything: [1, 2] };
    (p['app'] as Record<string, unknown>)['octane'] = true;
    ((p['components'] as Record<string, unknown>[])[0]!)['islands'] = [];
    expect(isCompanionPayload(p)).toBe(true);
  });

  it('rejects wrong types field by field', () => {
    const cases: [string, unknown][] = [
      ['app.debug', { ...payload(), app: { debug: 'yes' } }],
      ['app as array', { ...payload(), app: [] }],
      ['request.duration_ms negative', { ...payload(), request: { duration_ms: -1 } }],
      ['request.memory.peak float', { ...payload(), request: { memory: { peak_allocated_bytes: 1.5 } } }],
      ['request.queries.count missing', { ...payload(), request: { queries: { time_ms: 0, duplicates: 0 } } }],
      ['components as record', { ...payload(), components: { a: component() } }],
      ['component.id empty', { ...payload(), components: [component({ id: '' })] }],
      ['timing NaN', { ...payload(), components: [component({ timings: { render_ms: Number.NaN } })] }],
      ['timing Infinity', { ...payload(), components: [component({ timings: { render_ms: Infinity } })] }],
      ['timing negative', { ...payload(), components: [component({ timings: { call_ms: -0.5 } })] }],
      ['net_bytes float', { ...payload(), components: [component({ memory: { net_bytes: 1.5 } })] }],
      ['row.count zero', { ...payload(), queries: [openRow({ count: 0 })] }],
      ['row.count string', { ...payload(), queries: [openRow({ count: '3' as never })] }],
      ['row.phase unknown', { ...payload(), queries: [openRow({ phase: 'boot' as never })] }],
      ['row.first_seq negative', { ...payload(), queries: [openRow({ first_seq: -1 })] }],
      ['open row without sql', { ...payload(), queries: [{ ...openRow(), sql: undefined }] }],
      ['open row without variants', { ...payload(), queries: [{ ...openRow(), variants: undefined }] }],
      ['binding object', { ...payload(), queries: [openRow({ variants: [{ bindings: [{}] as never, count: 1, time_ms: 0 }] })] }],
      ['withheld row without table', { ...payload(), queries: [{ ...withheldRow(), table: undefined }] }],
      ['withheld null', { ...payload(), queries: [{ ...openRow(), withheld: null as never }] }],
      ['validation messages string', { ...payload(), components: [component({ validation: [{ key: 'a', messages: 'x' as never }] })] }],
      ['effect without name', { ...payload(), components: [component({ effects: [{ type: 'job' } as never] })] }],
      ['note without code', { ...payload(), notes: [{ reason: 'x' } as never] }],
      ['truncated string', { ...payload(), truncated: 'yes' }],
    ];
    for (const [label, value] of cases) expect(isCompanionPayload(value), label).toBe(false);
  });

  it('keeps a withheld row free of values, and an open row free of `withheld`', () => {
    expect(isCompanionPayload({ ...payload(), queries: [withheldRow()] })).toBe(true);
    const { sql: _sql, ...noSql } = withheldRow();
    expect(isCompanionPayload({ ...payload(), queries: [noSql] }), 'sql is optional there').toBe(true);
    expect(isCompanionPayload({ ...payload(), queries: [withheldRow({ column: 'remember_token', table: 'users' })] })).toBe(true);
    // An unknown reason is open on this side.
    expect(isCompanionPayload({ ...payload(), queries: [withheldRow({ withheld: 'future_reason' })] })).toBe(true);
  });

  it('holds origin to a project-relative path', () => {
    for (const file of ['app/Livewire/ShipLog.php', 'resources/views/livewire/voyage-board.blade.php', 'a..b/c.php', '.env.php']) {
      expect(isCompanionOrigin({ file }), file).toBe(true);
    }
    for (const file of [
      '/var/www/app/Livewire/ShipLog.php',
      '\\\\server\\share\\x.php',
      'C:\\app\\x.php',
      'file:///etc/passwd',
      '../outside.php',
      'app/../../etc/passwd',
      'app/..',
      '..',
      '',
    ]) {
      expect(isCompanionOrigin({ file }), file).toBe(false);
    }
    expect(isCompanionOrigin({ file: 'a.php', line: 0 })).toBe(false);
    expect(isCompanionOrigin({ file: 'a.php', line: 2.5 })).toBe(false);
    expect(isCompanionPayload({ ...payload(), queries: [openRow({ origin: { file: '/abs.php' } })] })).toBe(false);
  });

  it('accepts run numbers as an optional list of safe non-negative integers (added after the freeze)', () => {
    expect(isCompanionPayload({ ...payload(), queries: [openRow({ runs: [0, 4, 9], runs_truncated: false })] })).toBe(true);
    expect(isCompanionPayload({ ...payload(), queries: [openRow()] })).toBe(true);
    for (const runs of [[1.5], [-1], ['3'], [2 ** 53], 7] as never[]) {
      expect(isCompanionPayload({ ...payload(), queries: [openRow({ runs })] }), JSON.stringify(runs)).toBe(false);
    }
    expect(isCompanionPayload({ ...payload(), queries: [openRow({ runs: [1], runs_truncated: 'yes' as never })] })).toBe(false);
  });

  it('enforces every cap, and the shape check ignores them', () => {
    const over: [string, unknown][] = [
      ['components', { ...payload(), components: many(COMPANION_COMPONENTS_MAX + 1, (i) => component({ id: `c${i}` })) }],
      ['request queries', { ...payload(), queries: many(COMPANION_QUERIES_MAX + 1, () => openRow()) }],
      ['component queries', { ...payload(), components: [component({ queries: many(COMPANION_QUERIES_MAX + 1, () => openRow()) })] }],
      ['variants', { ...payload(), queries: [openRow({ variants: many(COMPANION_VARIANTS_MAX + 1, () => ({ bindings: [], count: 1, time_ms: 0 })) })] }],
      ['bindings', { ...payload(), queries: [openRow({ variants: [{ bindings: many(COMPANION_BINDINGS_MAX + 1, (i) => i), count: 1, time_ms: 0 }] })] }],
      ['runs', { ...payload(), queries: [openRow({ runs: many(COMPANION_RUNS_MAX + 1, (i) => i) })] }],
      ['across', { ...payload(), request: { queries: { count: 1, time_ms: 0, duplicates: 0, across: many(COMPANION_ACROSS_MAX + 1, () => ({ count: 2, distinct: 1, components: 2, time_ms: 0 })) } } }],
      ['validation', { ...payload(), components: [component({ validation: many(COMPANION_VALIDATION_MAX + 1, (i) => ({ key: `k${i}`, messages: [] })) })] }],
      ['messages', { ...payload(), components: [component({ validation: [{ key: 'k', messages: many(COMPANION_MESSAGES_MAX + 1, () => 'm') }] })] }],
      ['effects', { ...payload(), components: [component({ effects: many(COMPANION_EFFECTS_MAX + 1, () => ({ type: 'job', name: 'J' })) })] }],
      ['notes', { ...payload(), notes: many(COMPANION_NOTES_MAX + 1, () => ({ code: 'c', reason: 'r' })) }],
      ['sql', { ...payload(), queries: [openRow({ sql: 'x'.repeat(COMPANION_SQL_MAX_CHARS + 1) })] }],
      ['sample', { ...payload(), queries: [openRow({ variants: [{ bindings: [], sample: 'x'.repeat(COMPANION_SQL_MAX_CHARS + 1), count: 1, time_ms: 0 }] })] }],
      ['binding chars', { ...payload(), queries: [openRow({ variants: [{ bindings: ['x'.repeat(COMPANION_BINDING_MAX_CHARS + 1)], count: 1, time_ms: 0 }] })] }],
      ['origin file', { ...payload(), queries: [openRow({ origin: { file: 'a'.repeat(COMPANION_ORIGIN_FILE_MAX_CHARS + 1) } })] }],
      ['message chars', { ...payload(), notes: [{ code: 'c', reason: 'x'.repeat(COMPANION_MESSAGE_MAX_CHARS + 1) }] }],
      ['name chars', { ...payload(), components: [component({ name: 'x'.repeat(COMPANION_NAME_MAX_CHARS + 1) })] }],
      ['version chars', { ...payload(), companion: 'x'.repeat(COMPANION_VERSION_MAX_CHARS + 1) }],
    ];
    for (const [label, value] of over) {
      expect(isCompanionPayload(value), `${label} over cap`).toBe(false);
      expect(isCompanionPayloadShape(value), `${label} is still the right shape`).toBe(true);
    }
  });

  it('accepts only safe integers — a larger one arrives already rounded', () => {
    const unsafe = Number.MAX_SAFE_INTEGER + 1;
    expect(JSON.parse('9007199254740993')).toBe(unsafe); // what JSON parsing does to it
    const cases: [string, unknown][] = [
      ['row count', { ...payload(), queries: [openRow({ count: unsafe })] }],
      ['row distinct', { ...payload(), queries: [openRow({ distinct: unsafe })] }],
      ['first_seq', { ...payload(), queries: [openRow({ first_seq: unsafe })] }],
      ['variant count', { ...payload(), queries: [openRow({ variants: [{ bindings: [], count: unsafe, time_ms: 0 }] })] }],
      ['origin line', { ...payload(), queries: [openRow({ origin: { file: 'a.php', line: unsafe } })] }],
      ['peak bytes', { ...payload(), request: { memory: { peak_allocated_bytes: unsafe } } }],
      ['request count', { ...payload(), request: { queries: { count: unsafe, time_ms: 0, duplicates: 0 } } }],
      ['net_bytes high', { ...payload(), components: [component({ memory: { net_bytes: unsafe } })] }],
      ['net_bytes low', { ...payload(), components: [component({ memory: { net_bytes: -unsafe } })] }],
    ];
    for (const [label, value] of cases) expect(isCompanionPayload(value), label).toBe(false);
    expect(isCompanionPayload({ ...payload(), queries: [openRow({ count: Number.MAX_SAFE_INTEGER, distinct: 1 })] })).toBe(true);
    expect(isNormalizedEvent({ ...companionData(1, 'p', 1, { v: 1, id: 'p', phase: 'boot' }), bytes: unsafe })).toBe(false);
  });

  it('counts string caps in code points, as JSON Schema does', () => {
    const astral = '😀'.repeat(COMPANION_NAME_MAX_CHARS); // 2 UTF-16 units each
    expect(astral.length).toBe(COMPANION_NAME_MAX_CHARS * 2);
    expect(codePointLength(astral)).toBe(COMPANION_NAME_MAX_CHARS);
    expect(isCompanionPayload({ ...payload(), components: [component({ name: astral })] })).toBe(true);
  });

  it('reuses the runtime version bound for version strings', () => {
    expect(COMPANION_VERSION_MAX_CHARS).toBe(RUNTIME_VERSION_MAX_CHARS);
  });

  it('never trusts prototype identity (realm-agnostic), and rejects host objects', () => {
    const nullProto = Object.assign(Object.create(null) as Record<string, unknown>, payload());
    expect(isCompanionPayload(nullProto)).toBe(true);
    expect(isCompanionPayload({ ...payload(), app: new Date() })).toBe(false);
    expect(isCompanionPayload({ ...payload(), components: [Object.assign(new Map(), component())] })).toBe(false);
  });

  it('terminates on a cycle — the payload has a fixed depth', () => {
    const p = clone(payload()) as unknown as Record<string, unknown>;
    p['self'] = p;
    (p['app'] as Record<string, unknown>)['loop'] = p;
    expect(isCompanionPayload(p)).toBe(true);
  });
});

describe('companion document state', () => {
  it('accepts the observed and the not-observed states', () => {
    expect(isCompanionState({ observed: false })).toBe(true);
    expect(
      isCompanionState({
        observed: true,
        lastSeenTs: 1,
        v: 1,
        companion: '1.0.0',
        app: { env: 'local' },
        phases: ['boot', 'update'],
        lastBytes: 1200,
        truncated: false,
        notes: [{ code: 'c', reason: 'r' }],
        dropped: 1,
        unsupported: [2],
      }),
    ).toBe(true);
  });

  it('rejects malformed state', () => {
    expect(isCompanionState({})).toBe(false);
    expect(isCompanionState({ observed: true, v: 2 })).toBe(false);
    expect(isCompanionState({ observed: true, phases: ['boot', 'update', 'boot'] })).toBe(false);
    expect(isCompanionState({ observed: false, unsupported: many(COMPANION_UNSUPPORTED_MAX + 1, (i) => i + 2) })).toBe(false);
    expect(isCompanionState({ observed: false, dropped: -1 })).toBe(false);
  });
});

describe('pro:data', () => {
  it('carries requestId exactly when the payload rode a request', () => {
    const update = payload({ id: 'u1', phase: 'update' });
    const boot = payload({ id: 'b1', phase: 'boot' });
    expect(isNormalizedEvent(companionData(1, 'u1', 800, update, 'r1'))).toBe(true);
    expect(isNormalizedEvent(companionData(1, 'u1', 800, update)), 'update needs a request').toBe(false);
    expect(isNormalizedEvent(companionData(1, 'b1', 800, boot))).toBe(true);
    expect(isNormalizedEvent(companionData(1, 'b1', 800, boot, 'r1')), 'boot rode no request').toBe(false);
  });

  it('keeps the event consistent with the payload it carries', () => {
    const data = payload({ id: 'u1', phase: 'update' });
    expect(isNormalizedEvent({ ...companionData(1, 'u1', 1, data, 'r1'), payloadId: 'other' })).toBe(false);
    expect(isNormalizedEvent({ ...companionData(1, 'u1', 1, data, 'r1'), phase: 'boot', requestId: undefined })).toBe(false);
    expect(isNormalizedEvent({ ...companionData(1, 'u1', 1, data, 'r1'), bytes: -1 })).toBe(false);
    expect(isNormalizedEvent({ ...companionData(1, 'u1', 1, data, 'r1'), bytes: 1.5 })).toBe(false);
    expect(isNormalizedEvent(companionData(1, 'u1', 1, { ...data, components: [component({ id: '' })] }, 'r1'))).toBe(false);
  });

  it('only carries an over-budget size alongside the note that refuses it', () => {
    const over = COMPANION_PAYLOAD_MAX_BYTES + 1;
    const carried = payload({ id: 'u1', phase: 'update', notes: undefined });
    expect(isNormalizedEvent(companionData(1, 'u1', over, carried, 'r1'))).toBe(false);
    const refused = { v: 1 as const, id: 'u1', phase: 'update' as const, notes: [{ code: 'payload_oversized', reason: 'dropped' }] };
    expect(isNormalizedEvent(companionData(1, 'u1', over, refused, 'r1'))).toBe(true);
  });
});

describe('companion state on the wire', () => {
  it('rides companion:state and sync:full, both validated', () => {
    const state = { observed: true, lastSeenTs: 5, v: 1 as const, app: { livewire: '3.8.10' } };
    expect(isNormalizedEvent(companionState(1, state))).toBe(true);
    expect(isNormalizedEvent(companionState(1, { observed: 'yes' } as never))).toBe(false);
    expect(isFrame(syncFull('s1', 0, [], [], undefined, undefined, state))).toBe(true);
    expect(isFrame(syncFull('s1', 0, [], [], undefined, undefined, { observed: true, v: 9 } as never))).toBe(false);
    expect('companion' in syncFull('s1', 0, [], []).data, 'additive: absent unless given').toBe(false);
  });

  it('is never retained for replay — sync:full carries it', () => {
    expect(projectEventForReplay(companionState(1, { observed: true }), Infinity)).toBeNull();
  });
});
