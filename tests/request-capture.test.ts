import { describe, expect, it, vi } from 'vitest';
import { installV3RequestCapture } from '../src/adapters/livewire/v3/request-capture';
import { isRequestEvent, type NormalizedEvent } from '../src/protocol';
import { REDACTED_HEADER_VALUE } from '../src/shared/requests/constants';
import { htmlEffect, outgoingBody, responseBody, responseJson } from './fixtures/v3-request';

const bytes = (text: string) => new TextEncoder().encode(text).length;

function harness(captureMaxBytes = 64 * 1024) {
  const hooks = new Map<string, (payload: unknown) => void>();
  const events: NormalizedEvent[] = [];
  let id = 0;
  let mono = 10;
  installV3RequestCapture(
    ((name: string, callback: (payload: unknown) => void) => hooks.set(name, callback)) as never,
    {
      emit: (event) => events.push(event),
      newCorrelationId: () => `r${++id}`,
      epochNow: () => 100 + events.length,
      monotonicNow: () => mono,
      captureMaxBytes,
    },
  );

  const invoke = (over: Record<string, unknown> = {}) => {
    const callbacks = { respond: [] as ((value: unknown) => void)[], succeed: [] as ((value: unknown) => void)[], fail: [] as ((value: unknown) => void)[] };
    const options = {
      method: 'POST',
      body: outgoingBody,
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'cookie-value',
        Authorization: 'authorization-value',
        'X-CSRF-TOKEN': 'csrf-value',
        'X-XSRF-TOKEN': 'xsrf-value',
      },
    };
    const payload = {
      url: '/livewire/update',
      options,
      payload: outgoingBody,
      respond: (cb: (value: unknown) => void) => callbacks.respond.push(cb),
      succeed: (cb: (value: unknown) => void) => callbacks.succeed.push(cb),
      fail: (cb: (value: unknown) => void) => callbacks.fail.push(cb),
      ...over,
    };
    hooks.get('request')!(payload);
    return { callbacks, options, payload, advance: (value: number) => { mono += value; } };
  };
  return { events, invoke };
}

describe('v3 request hook capture', () => {
  it('emits a correlated start/success pair with full sizes, parsed entries, redaction, and a bounded html excerpt', async () => {
    const h = harness();
    const run = h.invoke();
    expect(h.events).toHaveLength(1); // start is synchronous
    const start = h.events[0]!;
    expect(start).toMatchObject({ type: 'request:start', requestId: 'r1', uri: '/livewire/update', method: 'POST', payloadBytes: bytes(outgoingBody), degraded: false });
    if (start.type !== 'request:start') throw new Error('wrong event');
    expect(start.entries[0]).toMatchObject({ componentId: 'c1', name: 'counter', data: { count: 1 }, updates: { count: 2 }, calls: [{ method: 'increment', params: [2] }] });
    expect(start.headers.filter((header) => ['cookie', 'authorization', 'x-csrf-token', 'x-xsrf-token'].includes(header.name.toLowerCase())).every((header) => header.value === REDACTED_HEADER_VALUE)).toBe(true);

    run.callbacks.respond[0]!({ response: new Response(responseBody, { status: 200 }) });
    run.advance(7);
    run.callbacks.succeed[0]!({ status: 200, json: responseJson });
    await vi.waitFor(() => expect(h.events).toHaveLength(2));
    const success = h.events[1]!;
    expect(success).toMatchObject({ type: 'request:success', requestId: 'r1', status: 200, durationMs: 7, responseBytes: bytes(responseBody), degraded: false });
    if (success.type !== 'request:success') throw new Error('wrong event');
    expect(success.entries[0]).toMatchObject({ componentId: 'c1', data: { count: 3 }, effects: { htmlBytes: bytes(htmlEffect) } });
    // M5 §4 revises M3 decision 6 from size-only to a bounded excerpt: the
    // TRUE size still rides `htmlBytes`, and the raw `html` effect is never
    // relayed under its own key.
    expect(success.entries[0]!.effects).not.toHaveProperty('html');
    expect(success.entries[0]!.htmlExcerpt).toBe(htmlEffect);

    // The fixture plants these sentinels; none may reach captured data.
    const captured = JSON.stringify(h.events);
    expect(captured).not.toContain('csrf-body-value');
    expect(captured).not.toContain('cookie-value');
    expect(captured).not.toContain('authorization-value');
    expect(captured).not.toContain('csrf-value');
    expect(captured).not.toContain('xsrf-value');
  });

  it('emits exactly one terminal event, handles overlap independently, and measures failure content', async () => {
    const h = harness();
    const first = h.invoke();
    const second = h.invoke({ uri: '/defensive-uri', url: undefined });
    first.advance(2);
    first.callbacks.fail[0]!({ status: 500, content: 'known failure body', preventDefault: () => { throw new Error('must stay passive'); } });
    first.callbacks.succeed[0]!({ status: 200, json: responseJson });
    second.callbacks.fail[0]!({ status: 503, content: null });
    await Promise.resolve();
    const terminals = h.events.filter((event) => event.type === 'request:error' || event.type === 'request:success');
    expect(terminals).toHaveLength(2);
    expect(terminals.map((event) => event.requestId)).toEqual(['r1', 'r2']);
    expect(terminals[0]).toMatchObject({ type: 'request:error', status: 500, responseBytes: bytes('known failure body') });
    expect(h.events.find((event) => event.type === 'request:start' && event.requestId === 'r2')).toMatchObject({ uri: '/defensive-uri' });
  });

  it('measures before bounding, degrades to identities, and never mutates hook arguments', () => {
    const h = harness(200);
    const run = h.invoke();
    const start = h.events[0]!;
    expect(start).toMatchObject({ type: 'request:start', payloadBytes: bytes(outgoingBody), degraded: true });
    if (start.type !== 'request:start') throw new Error('wrong event');
    expect(start.entries[0]).toEqual(expect.objectContaining({ componentId: 'c1', name: 'counter', bytes: expect.any(Number) }));
    expect(start.entries[0]).not.toHaveProperty('data');
    expect(start.headers).toEqual([]);
    expect(run.options.body).toBe(outgoingBody);
    expect(run.options.headers.Cookie).toBe('cookie-value');
  });

  it('bounds the degraded projection itself: trims identities and drops entries that still exceed the cap', () => {
    const h = harness();
    const hugeId = 'x'.repeat(2_000);
    const body = JSON.stringify({
      components: Array.from({ length: 400 }, (_, index) => ({
        snapshot: JSON.stringify({
          memo: { id: `${hugeId}-${index}`, name: hugeId },
          data: { blob: 'y'.repeat(300) },
        }),
        updates: {},
        calls: [],
      })),
    });
    h.invoke({ payload: body, options: { method: 'POST', body } });
    const start = h.events[0]!;
    if (start.type !== 'request:start') throw new Error('wrong event');
    expect(start.degraded).toBe(true);
    // 400 trimmed identities still exceed 64 KB — the projection drops to
    // sizes-only rather than shipping an unbounded identity list.
    expect(start.entries).toEqual([]);
    expect(start.payloadBytes).toBe(bytes(body));
    expect(bytes(JSON.stringify(start))).toBeLessThan(64 * 1024);

    const h2 = harness(600);
    const body2 = JSON.stringify({
      components: [
        {
          snapshot: JSON.stringify({
            memo: { id: hugeId, name: 'ok' },
            data: { blob: 'y'.repeat(600) },
          }),
        },
      ],
    });
    h2.invoke({ payload: body2, options: { method: 'POST', body: body2 } });
    const start2 = h2.events[0]!;
    if (start2.type !== 'request:start') throw new Error('wrong event');
    expect(start2.degraded).toBe(true);
    expect(start2.entries[0]!.componentId).toHaveLength(256); // trimmed, not unbounded
  });

  it('clamps out-of-range statuses to the protocol range instead of poisoning validation', async () => {
    const h = harness();
    const first = h.invoke();
    first.callbacks.succeed[0]!({ status: 1223, json: responseJson });
    await vi.waitFor(() => expect(h.events).toHaveLength(2));
    expect(h.events[1]).toMatchObject({ type: 'request:success', status: 200 });

    const second = h.invoke();
    second.callbacks.fail[0]!({ status: 100_000, content: 'body' });
    const error = h.events.find((event) => event.type === 'request:error')!;
    expect(error).toMatchObject({ type: 'request:error', error: 'request failed' });
    expect(error).not.toHaveProperty('status');
    for (const event of h.events) expect(isRequestEvent(event)).toBe(true);
  });

  it('captures ts and duration synchronously, never billing the bounded response read', async () => {
    vi.useFakeTimers();
    try {
      const h = harness();
      const run = h.invoke();
      run.callbacks.respond[0]!({
        response: { clone: () => ({ text: () => new Promise<string>(() => {}) }) },
      });
      run.advance(7);
      run.callbacks.succeed[0]!({ status: 200, json: responseJson });
      run.advance(5_000); // latency of the capture itself, after the terminal
      await vi.advanceTimersByTimeAsync(2_000); // response-read watchdog
      expect(h.events).toHaveLength(2);
      expect(h.events[1]).toMatchObject({ type: 'request:success', status: 200, durationMs: 7 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('emits exactly one terminal even when terminal fields are hostile getters', async () => {
    const h = harness();
    const first = h.invoke();
    const hostile = {};
    Object.defineProperty(hostile, 'json', { get() { throw new Error('hostile json'); } });
    Object.defineProperty(hostile, 'status', { get() { throw new Error('hostile status'); } });
    expect(() => first.callbacks.succeed[0]!(hostile)).not.toThrow();
    await vi.waitFor(() => expect(h.events).toHaveLength(2));
    expect(h.events[1]).toMatchObject({ type: 'request:success', status: 200 });

    const second = h.invoke();
    const hostileFail = {};
    Object.defineProperty(hostileFail, 'status', { get() { throw new Error('hostile status'); } });
    Object.defineProperty(hostileFail, 'content', { get() { throw new Error('hostile content'); } });
    expect(() => second.callbacks.fail[0]!(hostileFail)).not.toThrow();
    const error = h.events.find((event) => event.type === 'request:error');
    expect(error).toMatchObject({ type: 'request:error', error: 'request failed' });
  });

  it('reads Headers-like objects realm-agnostically (no instanceof)', () => {
    const h = harness();
    h.invoke({
      options: {
        method: 'POST',
        body: outgoingBody,
        // Map has the Headers iteration surface (forEach + get) but is not
        // a Headers instance — stands in for a cross-realm Headers object.
        headers: new Map<string, string>([
          ['Cookie', 'cookie-value'],
          ['X-Custom', 'yes'],
        ]),
      },
    });
    const start = h.events[0]!;
    if (start.type !== 'request:start') throw new Error('wrong event');
    expect(start.headers).toEqual([
      { name: 'Cookie', value: REDACTED_HEADER_VALUE },
      { name: 'X-Custom', value: 'yes' },
    ]);
  });

  it('degrades malformed bodies without throwing or dropping the start event', () => {
    const h = harness();
    expect(() => h.invoke({ payload: '{not json', options: { method: 7, body: '{not json', headers: new Error('host') } })).not.toThrow();
    expect(h.events[0]).toMatchObject({ type: 'request:start', method: 'POST', entries: [] });
  });
});
