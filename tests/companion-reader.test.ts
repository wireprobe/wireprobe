// @vitest-environment happy-dom
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contractVerdict, COMPANION_PAYLOAD_KEY } from '../src/companion/detect';
import { boundString, projectPayload } from '../src/companion/normalize';
import { CompanionReader, locateTailMember, utf8Bytes } from '../src/companion/payload';
import {
  COMPANION_PAYLOAD_MAX_BYTES,
  COMPANION_VARIANTS_MAX,
  COMPANION_RUNS_MAX,
  isCompanionPayload,
  isNormalizedEvent,
  type CompanionDataEvent,
  type CompanionPayload,
  type CompanionState,
  type CompanionStateEvent,
  type NormalizedEvent,
} from '../src/protocol';
import { EVENT_BUFFER_BYTE_BUDGET, RingBuffer } from '../src/shared/buffer/ring-buffer';
import { clone } from './fixtures/companion-builders';

const FIXTURES = resolve(__dirname, 'fixtures/companion');
const fixture = (path: string): unknown => JSON.parse(readFileSync(join(FIXTURES, path), 'utf8'));
const update = () => clone(fixture('valid/v3-update.json')) as CompanionPayload;
const boot = () => clone(fixture('valid/v3-boot.json')) as CompanionPayload;

function harness() {
  const events: NormalizedEvent[] = [];
  let now = 1000;
  let ids = 0;
  const reader = new CompanionReader({
    emit: (event) => {
      // Everything the reader emits must cross the bridge's validator.
      expect(isNormalizedEvent(event), JSON.stringify(event).slice(0, 200)).toBe(true);
      events.push(event);
    },
    epochNow: () => (now += 1),
    newId: () => `gen-${++ids}`,
  });
  const data = () => events.filter((e): e is CompanionDataEvent => e.type === 'pro:data');
  const states = () => events.filter((e): e is CompanionStateEvent => e.type === 'companion:state');
  const lastState = (): CompanionState | undefined => states().at(-1)?.state;
  return { reader, events, data, states, lastState };
}

/** A Livewire update response the way the companion extends it: the key last. */
function livewireResponse(payload: unknown, pretty = false) {
  const json = {
    components: [{ snapshot: '{"data":{},"memo":{"id":"x","name":"ship-log"}}', effects: { html: '<div>ok</div>' } }],
    assets: [],
    [COMPANION_PAYLOAD_KEY]: payload,
  };
  const text = pretty ? JSON.stringify(json, null, 2) : JSON.stringify(json);
  const without = { components: json.components, assets: json.assets };
  const plain = pretty ? JSON.stringify(without, null, 2) : JSON.stringify(without);
  return { json, text, plainBytes: utf8Bytes(plain) };
}

describe('channel A — the update response', () => {
  it('reads a valid payload, emits it for this request, and reports its exact cost', () => {
    const h = harness();
    const { json, text, plainBytes } = livewireResponse(update());
    const strip = h.reader.readUpdate(json, text, 'r1');
    expect(strip).toStrictEqual({ bytes: utf8Bytes(text) - plainBytes, approximate: false });
    const [event] = h.data();
    expect(event?.requestId).toBe('r1');
    expect(event?.phase).toBe('update');
    expect(event?.payloadId).toBe('u3a7d2c9f41e6b08');
    expect(event?.bytes).toBe(strip!.bytes);
    expect(event?.data.components?.[0]?.queries?.[1]?.distinct).toBe(6);
    expect(h.lastState()).toMatchObject({ observed: true, v: 1, companion: '1.0.0', phases: ['update'] });
  });

  it('locates the member in pretty-printed text too', () => {
    const h = harness();
    const { json, text, plainBytes } = livewireResponse(update(), true);
    const strip = h.reader.readUpdate(json, text, 'r1');
    // The pretty form's member carries its own whitespace; only the key's
    // separator differs from the plain body's, so the span is still exact.
    expect(strip?.approximate).toBe(false);
    expect(strip!.bytes).toBeGreaterThan(0);
    expect(strip!.bytes).toBeLessThan(utf8Bytes(text) - plainBytes + 16);
  });

  it('falls back to re-serializing — and says so — when the text is missing or unusable', () => {
    const h = harness();
    const { json } = livewireResponse(update());
    const serialized = utf8Bytes(`,"__wireprobe":${JSON.stringify(json.__wireprobe)}`);
    expect(h.reader.readUpdate(json, null, 'r1')).toStrictEqual({ bytes: serialized, approximate: true });
    expect(h.reader.readUpdate(json, '{"not":"the same body"}', 'r2')?.approximate).toBe(true);
  });

  it('does nothing at all when there is no payload', () => {
    const h = harness();
    const { json, text } = livewireResponse(undefined);
    delete (json as Record<string, unknown>)[COMPANION_PAYLOAD_KEY];
    expect(h.reader.readUpdate(json, text, 'r1')).toBeNull();
    expect(h.reader.readUpdate(null, '', 'r1')).toBeNull();
    expect(h.reader.readUpdate('text', 'text', 'r1')).toBeNull();
    expect(h.events).toStrictEqual([]);
    expect(h.reader.snapshot()).toStrictEqual({ observed: false });
  });

  it('never modifies the object Livewire handed over', () => {
    const h = harness();
    const { json, text } = livewireResponse(clone(fixture('invalid/over-cap-variants.json')));
    const before = structuredClone(json);
    deepFreeze(json);
    expect(h.reader.readUpdate(json, text, 'r1')).not.toBeNull();
    expect(json).toStrictEqual(before);
    expect(COMPANION_PAYLOAD_KEY in json).toBe(true);
  });

  it('refuses an oversized payload whole, with one note saying so', () => {
    const h = harness();
    const big = update();
    big.components = Array.from({ length: 40 }, (_, i) => ({
      id: `c${i}`,
      queries: [{ sql: 'x'.repeat(4000), count: 1, distinct: 1, time_ms: 0, max_ms: 0, first_seq: i, variants: [] }],
    }));
    expect(isCompanionPayload(big), 'within every per-field cap').toBe(true);
    const { json, text } = livewireResponse(big);
    const strip = h.reader.readUpdate(json, text, 'r1');
    expect(strip!.bytes).toBeGreaterThan(COMPANION_PAYLOAD_MAX_BYTES);
    const [event] = h.data();
    expect(event?.data).toStrictEqual({
      v: 1,
      id: big.id,
      phase: 'update',
      notes: [{ code: 'payload_oversized', reason: expect.stringContaining('128 KB') as unknown as string }],
    });
    expect(event?.bytes).toBe(strip!.bytes);
    expect(h.lastState()).toStrictEqual({ observed: false, dropped: 1 });
  });

  it('states an unknown contract version instead of reading it, and never counts it as observed', () => {
    const h = harness();
    const { json, text } = livewireResponse({ ...update(), v: 2 });
    expect(h.reader.readUpdate(json, text, 'r1')).toBeNull();
    expect(h.data()).toStrictEqual([]);
    expect(h.lastState()).toStrictEqual({ observed: false, unsupported: [2] });
    h.reader.readUpdate(json, text, 'r2');
    expect(h.states()).toHaveLength(1); // no news, no event
  });
});

describe('channel B — the document block', () => {
  function block(payload: unknown, raw?: string): HTMLScriptElement {
    const el = document.createElement('script');
    el.type = 'application/json';
    el.setAttribute('data-wireprobe', '');
    el.textContent = raw ?? JSON.stringify(payload);
    document.body.append(el);
    return el;
  }

  it('reads the block once, however often the document is scanned', () => {
    document.body.innerHTML = '';
    const h = harness();
    const text = JSON.stringify(boot());
    block(boot());
    h.reader.readDocument(document);
    h.reader.readDocument(document);
    expect(h.data()).toHaveLength(1);
    expect(h.data()[0]).toMatchObject({ phase: 'boot', payloadId: 'b3f1c0a2e9d84c1b', bytes: utf8Bytes(text) });
    expect(h.data()[0]!.requestId).toBeUndefined();
  });

  it('dedupes on the payload id across a wire:navigate swap, and reads a new one', () => {
    document.body.innerHTML = '';
    const h = harness();
    block(boot());
    h.reader.readDocument(document);
    // Swap: a new element carrying the SAME payload, then one carrying another.
    document.body.innerHTML = '';
    block(boot());
    h.reader.readDocument(document);
    expect(h.data()).toHaveLength(1);
    document.body.innerHTML = '';
    block({ ...boot(), id: 'second-page' });
    h.reader.readDocument(document);
    expect(h.data().map((e) => e.payloadId)).toStrictEqual(['b3f1c0a2e9d84c1b', 'second-page']);
  });

  it('keeps what the document observed when a swapped-in page has no block', () => {
    document.body.innerHTML = '';
    const h = harness();
    block(boot());
    h.reader.readDocument(document);
    const observed = h.reader.snapshot();
    document.body.innerHTML = '<p>no block here</p>';
    h.reader.readDocument(document);
    expect(h.reader.snapshot()).toStrictEqual(observed);
    expect(observed.observed).toBe(true);
  });

  it('a full document load is a new reader, which starts not observed', () => {
    expect(harness().reader.snapshot()).toStrictEqual({ observed: false });
  });

  it('refuses an oversized block unparsed, and ignores blocks that are not ours', () => {
    document.body.innerHTML = '';
    const h = harness();
    block(null, 'x'.repeat(COMPANION_PAYLOAD_MAX_BYTES + 1));
    block(null, '{not json');
    block({ hello: 'world' });
    block({ ...boot(), phase: 'update' }); // a payload for the other channel
    h.reader.readDocument(document);
    expect(h.data()).toHaveLength(1);
    expect(h.data()[0]!.data.notes?.[0]?.code).toBe('payload_oversized');
    expect(h.lastState()).toStrictEqual({ observed: false, dropped: 1 });
  });
});

describe('the observed-state rule', () => {
  it('is set by the first valid payload and held when payloads stop', () => {
    const h = harness();
    const { json, text } = livewireResponse(update());
    h.reader.readUpdate(json, text, 'r1');
    const afterFirst = h.reader.snapshot();
    // Later requests carry nothing (a sign-out, a gate that stopped
    // admitting): the document stays observed.
    const bare = livewireResponse(undefined);
    delete (bare.json as Record<string, unknown>)[COMPANION_PAYLOAD_KEY];
    h.reader.readUpdate(bare.json, bare.text, 'r2');
    expect(h.reader.snapshot()).toStrictEqual(afterFirst);
    expect(afterFirst).toMatchObject({ observed: true, lastSeenTs: expect.any(Number) as unknown as number });
  });

  it('records phases in order, the latest notes, and keeps app when a payload omits it', () => {
    document.body.innerHTML = '';
    const h = harness();
    const u = update();
    u.notes = [{ code: 'collector_disabled', reason: 'x' }];
    const { json, text } = livewireResponse(u);
    h.reader.readUpdate(json, text, 'r1');
    const el = document.createElement('script');
    el.type = 'application/json';
    el.setAttribute('data-wireprobe', '');
    const { app: _app, ...bootWithoutApp } = boot();
    el.textContent = JSON.stringify(bootWithoutApp);
    document.body.append(el);
    h.reader.readDocument(document);
    const state = h.reader.snapshot();
    expect(state.phases).toStrictEqual(['boot', 'update']);
    expect(state.app?.livewire).toBe('3.8.11');
    expect(state.notes).toBeUndefined(); // the boot payload carried none
  });
});

describe('cap and normalize', () => {
  it('truncates an over-cap list and marks the level, largest count first', () => {
    const over = clone(fixture('invalid/over-cap-variants.json')) as CompanionPayload;
    (over.components![0]!.queries![1] as { variants: { count: number }[] }).variants[29]!.count = 9;
    const { payload, truncated } = projectPayload(over);
    expect(truncated).toBe(true);
    const row = payload.components![0]!.queries![1] as { variants: { count: number }[]; variants_truncated?: boolean };
    expect(row.variants).toHaveLength(COMPANION_VARIANTS_MAX);
    expect(row.variants[0]!.count).toBe(9);
    expect(row.variants_truncated).toBe(true);
    expect(isCompanionPayload(payload)).toBe(true);
  });

  it('caps a row\'s run numbers and marks the list, keeping the first ones', () => {
    const { payload, truncated } = projectPayload(clone(fixture('invalid/over-cap-runs.json')) as CompanionPayload);
    expect(truncated).toBe(true);
    const row = payload.components![0]!.queries!.find((r) => r.count === 60)!;
    expect(row.runs).toHaveLength(COMPANION_RUNS_MAX);
    expect(row.runs![0]).toBe(row.first_seq);
    expect(row.runs_truncated).toBe(true);
    expect(isCompanionPayload(payload)).toBe(true);
  });

  it('keeps a list\'s truncation mark when the size fit dropped the run numbers whole', () => {
    const update = clone(fixture('valid/v3-update.json')) as CompanionPayload;
    const target = update.components![0]!.queries!.find((r) => r.count > 1)!;
    delete target.runs; // as the companion's size fit leaves it
    target.runs_truncated = true;
    const row = projectPayload(update).payload.components![0]!.queries!.find((r) => r.count > 1)!;
    expect(row.runs).toBeUndefined();
    expect(row.runs_truncated).toBe(true);
  });

  it('passes run numbers through, and leaves a row from an older companion without them', () => {
    const edges = projectPayload(clone(fixture('valid/contract-edges.json')) as CompanionPayload).payload;
    const [three, many] = edges.components![0]!.queries!;
    expect(three!.runs).toEqual([11, 516, 517]);
    expect(three!.runs_truncated).toBeUndefined();
    expect(many!.runs).toHaveLength(40);
    expect(many!.runs_truncated).toBe(true);
    // The state captures predate `runs`: a payload from an older companion.
    const older = projectPayload(clone(fixture('valid/state-staging-variants.json')) as CompanionPayload).payload;
    expect(older.components!.flatMap((c) => c.queries ?? []).some((r) => r.runs !== undefined)).toBe(false);
  });

  it('bounds strings with a visible cut', () => {
    expect(boundString('abcdef', 4)).toBe('abc…');
    expect(boundString('abcd', 4)).toBe('abcd');
    expect(boundString('😀😀😀😀😀', 3)).toBe('😀😀…');
    for (const name of ['over-cap-binding.json', 'over-cap-sql.json']) {
      const { payload } = projectPayload(fixture(`invalid/${name}`) as CompanionPayload);
      expect(isCompanionPayload(payload), name).toBe(true);
    }
  });

  it('reports a cut string as truncation, like a cut list', () => {
    for (const name of ['over-cap-binding.json', 'over-cap-sql.json']) {
      expect(projectPayload(fixture(`invalid/${name}`) as CompanionPayload).truncated, name).toBe(true);
      const h = harness();
      const { json, text } = livewireResponse(fixture(`invalid/${name}`));
      h.reader.readUpdate(json, text, 'r1');
      expect(h.reader.snapshot().truncated, `${name} in the document state`).toBe(true);
    }
    // And nothing cut reports nothing.
    expect(projectPayload(update()).truncated).toBe(false);
  });

  it('drops an origin that is not project-relative and keeps its row', () => {
    for (const name of ['origin-absolute.json', 'origin-climbing.json']) {
      const { payload } = projectPayload(fixture(`invalid/${name}`) as CompanionPayload);
      const row = payload.components![0]!.queries!.find((q) => q.first_seq === 1)!;
      expect(row.origin, name).toBeUndefined();
      expect(isCompanionPayload(payload)).toBe(true);
    }
  });

  it('copies known fields only, so extra keys are dropped', () => {
    const { payload } = projectPayload(fixture('valid/unknown-keys.json') as CompanionPayload);
    const text = JSON.stringify(payload);
    for (const key of ['islands', 'octane', 'cpu_ms', 'listeners', 'explain', 'rows', 'severity']) {
      expect(text, key).not.toContain(`"${key}"`);
    }
  });

  it('orders rows by first execution, and drops values from a withheld row', () => {
    const p = update();
    p.components![0]!.queries!.reverse();
    (p.queries![0] as unknown as Record<string, unknown>)['variants'] = [{ bindings: ['secret'], count: 1, time_ms: 0 }];
    const { payload } = projectPayload(p);
    expect(payload.components![0]!.queries!.map((q) => q.first_seq)).toStrictEqual([1, 2]);
    expect(JSON.stringify(payload.queries)).not.toContain('secret');
  });
});

describe('hostile input — every case drops silently and leaves the reader working', () => {
  const hostile: [string, () => unknown][] = [
    ['a string', () => 'nope'],
    ['an array', () => [update()]],
    ['v as an object', () => ({ ...update(), v: { valueOf: () => 1 } })],
    ['v as a string', () => ({ ...update(), v: '1' })],
    ['arrays where records belong', () => ({ ...update(), request: [], app: [] })],
    ['records where arrays belong', () => ({ ...update(), components: { 0: update().components![0] } })],
    ['absurd counts', () => ({ ...update(), components: [{ ...update().components![0]!, queries: [{ ...update().components![0]!.queries![0]!, count: -5 }] }] })],
    ['NaN timing', () => ({ ...update(), request: { duration_ms: Number.NaN } })],
    ['a getter that throws', () => {
      const p = update() as unknown as Record<string, unknown>;
      Object.defineProperty(p, 'components', { enumerable: true, get() { throw new Error('boom'); } });
      return p;
    }],
    ['a proxy that throws', () => new Proxy({}, { get() { throw new Error('boom'); }, ownKeys() { throw new Error('boom'); } })],
    ['a v getter that throws', () => {
      const p = {} as Record<string, unknown>;
      Object.defineProperty(p, 'v', { get() { throw new Error('boom'); } });
      return p;
    }],
    ['a host object', () => Object.assign(new Date(), update())],
  ];

  for (const [label, make] of hostile) {
    it(label, () => {
      const h = harness();
      const json = { components: [], assets: [], [COMPANION_PAYLOAD_KEY]: make() };
      expect(() => h.reader.readUpdate(json, null, 'r1')).not.toThrow();
      expect(h.data(), label).toStrictEqual([]);
      expect(h.reader.snapshot().observed).toBe(false);
      // And the next honest payload still reads.
      const good = livewireResponse(update());
      expect(h.reader.readUpdate(good.json, good.text, 'r2')).not.toBeNull();
    });
  }

  it('a cyclic payload with no response text to size it is dropped silently', () => {
    const h = harness();
    const p = update() as unknown as Record<string, unknown>;
    p['self'] = p;
    const json = { components: [], assets: [], [COMPANION_PAYLOAD_KEY]: p };
    // Unserializable, so only a located member could size it — and there is
    // no text: dropped, silently.
    expect(h.reader.readUpdate(json, null, 'r1')).toBeNull();
    expect(h.data()).toStrictEqual([]);
  });

  it('a 10 MB string is refused as oversized without being read', () => {
    const h = harness();
    const p = { ...update(), companion: 'x'.repeat(10 * 1024 * 1024) };
    const { json, text } = livewireResponse(p);
    expect(h.reader.readUpdate(json, text, 'r1')!.bytes).toBeGreaterThan(10 * 1024 * 1024);
    expect(h.data()[0]!.data.notes?.[0]?.code).toBe('payload_oversized');
  });

  it('prototype-polluting keys pollute nothing and do not survive', () => {
    const h = harness();
    const raw = JSON.parse(readFileSync(join(FIXTURES, 'valid/prototype-keys.json'), 'utf8')) as CompanionPayload;
    document.body.innerHTML = '';
    const el = document.createElement('script');
    el.type = 'application/json';
    el.setAttribute('data-wireprobe', '');
    el.textContent = JSON.stringify(raw);
    document.body.append(el);
    h.reader.readDocument(document);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect((Object.prototype as unknown as Record<string, unknown>)['observed']).toBeUndefined();
    const [event] = h.data();
    expect(event).toBeDefined();
    expect(Object.getPrototypeOf(event!.data)).toBe(Object.prototype);
    expect(Object.keys(event!.data)).not.toContain('__proto__');
    expect(Object.keys(event!.data.app!)).toStrictEqual(['livewire']);
    expect(event!.data.components![0]!.id).toBe('__proto__'); // a value, harmlessly
  });

  it('every invalid golden fixture is dropped, repaired, or stated — as its README says', () => {
    const dropped = new Set(readdirSync(join(FIXTURES, 'invalid')).filter((f) => /^(malformed|foreign|v-object)/.test(f)));
    for (const file of readdirSync(join(FIXTURES, 'invalid')).filter((f) => f.endsWith('.json'))) {
      const h = harness();
      const { json, text } = livewireResponse(fixture(`invalid/${file}`));
      const strip = h.reader.readUpdate(json, text, 'r1');
      if (dropped.has(file)) {
        expect(strip, file).toBeNull();
        expect(h.events, file).toStrictEqual([]);
      } else if (file === 'unknown-v.json') {
        expect(h.data(), file).toStrictEqual([]);
        expect(h.lastState()?.unsupported).toStrictEqual([2]);
      } else {
        expect(h.data(), file).toHaveLength(1);
        expect(isCompanionPayload(h.data()[0]!.data), file).toBe(true);
      }
    }
  });
});

describe('the tail member locator', () => {
  it('finds only the last top-level member', () => {
    const text = '{"a":1,"__wireprobe":{"v":1}}';
    expect(locateTailMember(text)).toStrictEqual({ start: 6, end: text.length - 1 });
    // A nested key with the same name is not the member.
    expect(locateTailMember('{"a":{"__wireprobe":1},"b":2}')).toBeNull();
    // Nor is a non-last one.
    expect(locateTailMember('{"__wireprobe":1,"b":2}')).toBeNull();
    // An escaped occurrence inside a string cannot match.
    expect(locateTailMember('{"a":"\\"__wireprobe\\":1","__wireprobe":{"x":"}"}}')?.start).toBe(24);
    expect(locateTailMember('')).toBeNull();
    expect(locateTailMember('[1,2]')).toBeNull();
  });
});

describe('detect', () => {
  it('reads the contract verdict', () => {
    expect(contractVerdict({ v: 1 })).toStrictEqual({ kind: 'accepted', v: 1 });
    expect(contractVerdict({ v: 2 })).toStrictEqual({ kind: 'unsupported', v: 2 });
    for (const raw of [{ v: '1' }, { v: 1.5 }, { v: 0 }, { v: -1 }, { v: 1e9 }, {}, null, [], 'x']) {
      expect(contractVerdict(raw), JSON.stringify(raw)).toStrictEqual({ kind: 'foreign' });
    }
  });
});

describe('the replay budget', () => {
  it('sheds old events under a payload-heavy session instead of exceeding the budget', () => {
    const buffer = new RingBuffer<NormalizedEvent>(500, EVENT_BUFFER_BYTE_BUDGET);
    const h = harness();
    const heavy = update();
    heavy.components = Array.from({ length: 25 }, (_, i) => ({
      id: `c${i}`,
      queries: [{ sql: 'y'.repeat(4000), count: 1, distinct: 1, time_ms: 0, max_ms: 0, first_seq: i, variants: [] }],
    }));
    buffer.push({ type: 'page:navigated', ts: 1 });
    for (let i = 0; i < 60; i += 1) {
      const { json, text } = livewireResponse({ ...heavy, id: `p${i}` });
      h.reader.readUpdate(json, text, `r${i}`);
    }
    for (const event of h.events) buffer.push(event);
    expect(buffer.byteSize).toBeLessThanOrEqual(EVENT_BUFFER_BYTE_BUDGET);
    const kept = buffer.toArray();
    expect(kept[0]?.type).not.toBe('page:navigated'); // the oldest went first
    expect(kept.at(-1)?.type).toBe('companion:state');
  });
});

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
