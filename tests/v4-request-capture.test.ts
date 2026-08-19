import { describe, expect, it } from 'vitest';
import { installV4RequestCapture } from '../src/adapters/livewire/v4/request-capture';
import { isRequestEvent, type NormalizedEvent } from '../src/protocol';
import { REDACTED_HEADER_VALUE } from '../src/shared/requests/constants';
import {
  v4HtmlEffect,
  v4OutgoingBody,
  v4ResponseBody,
  v4ResponseJson,
} from './fixtures/v4-request';

const bytes = (text: string): number => new TextEncoder().encode(text).length;

function harness(captureMaxBytes = 64 * 1024) {
  let interceptor: ((payload: unknown) => void) | undefined;
  const events: NormalizedEvent[] = [];
  const commitIds = new WeakMap<object, string>();
  let nextId = 0;
  let mono = 10;
  installV4RequestCapture(
    (callback) => { interceptor = callback; },
    {
      emit: (event) => events.push(event),
      newCorrelationId: () => `request-${++nextId}`,
      epochNow: () => 100 + events.length,
      monotonicNow: () => mono,
      commitIdForMessage: (message) =>
        typeof message === 'object' && message !== null ? commitIds.get(message) : undefined,
      captureMaxBytes,
    },
  );

  const invoke = (over: Record<string, unknown> = {}) => {
    const message = { component: { id: 'c1' } };
    commitIds.set(message, 'commit-1');
    const request = {
      uri: '/livewire/update',
      payload: JSON.parse(v4OutgoingBody),
      options: {
        method: 'POST',
        body: v4OutgoingBody,
        headers: {
          'Content-Type': 'application/json',
          Cookie: 'cookie-value',
          Authorization: 'authorization-value',
          'X-CSRF-TOKEN': 'csrf-value',
          'X-XSRF-TOKEN': 'xsrf-value',
        },
      },
      messages: new Set([message]),
      ...over,
    };
    const callbacks = {
      send: [] as ((value?: unknown) => void)[],
      success: [] as ((value?: unknown) => void)[],
      error: [] as ((value?: unknown) => void)[],
      failure: [] as ((value?: unknown) => void)[],
      cancel: [] as ((value?: unknown) => void)[],
    };
    interceptor!({
      request,
      onSend: (cb: (value?: unknown) => void) => callbacks.send.push(cb),
      onSuccess: (cb: (value?: unknown) => void) => callbacks.success.push(cb),
      onError: (cb: (value?: unknown) => void) => callbacks.error.push(cb),
      onFailure: (cb: (value?: unknown) => void) => callbacks.failure.push(cb),
      onCancel: (cb: (value?: unknown) => void) => callbacks.cancel.push(cb),
      onParsed: () => {},
    });
    callbacks.send.forEach((cb) => cb({ responsePromise: Promise.resolve() }));
    return { request, callbacks, advance: (amount: number) => { mono += amount; } };
  };
  return { events, invoke };
}

describe('v4 interceptRequest capture', () => {
  it('captures documented message linkage, full sizes, redaction, and a bounded html excerpt', () => {
    const h = harness();
    const run = h.invoke();
    const start = h.events[0]!;
    expect(start).toMatchObject({
      type: 'request:start', requestId: 'request-1', uri: '/livewire/update',
      method: 'POST', payloadBytes: bytes(v4OutgoingBody), degraded: false,
    });
    if (start.type !== 'request:start') throw new Error('wrong event');
    expect(start.entries[0]).toMatchObject({
      componentId: 'c1', name: 'counter', commitIds: ['commit-1'],
      data: { count: 1 }, updates: { count: 2 },
      calls: [{ method: 'increment', params: [2] }],
    });
    expect(
      start.headers
        .filter((header) => ['cookie', 'authorization', 'x-csrf-token', 'x-xsrf-token'].includes(header.name.toLowerCase()))
        .every((header) => header.value === REDACTED_HEADER_VALUE),
    ).toBe(true);

    run.advance(7);
    run.callbacks.success[0]!({
      response: { status: 200 }, body: v4ResponseBody, json: v4ResponseJson,
    });
    const success = h.events[1]!;
    expect(success).toMatchObject({
      type: 'request:success', requestId: 'request-1', status: 200,
      durationMs: 7, responseBytes: bytes(v4ResponseBody), degraded: false,
    });
    if (success.type !== 'request:success') throw new Error('wrong event');
    expect(success.entries[0]).toMatchObject({
      componentId: 'c1', commitIds: ['commit-1'], data: { count: 3 },
      effects: { htmlBytes: bytes(v4HtmlEffect) },
    });
    // M5 §4 revises M3 decision 6: the true size still rides `htmlBytes`, and
    // the raw `html` effect is never relayed under its own key.
    expect(success.entries[0]!.effects).not.toHaveProperty('html');
    expect(success.entries[0]!.htmlExcerpt).toBe(v4HtmlEffect);
    expect(JSON.stringify(h.events)).not.toContain('cookie-value');
    expect(JSON.stringify(h.events)).not.toContain('csrf-body-value');
  });

  it('keeps overlap independent and emits exactly one sanitized terminal', () => {
    const h = harness();
    const first = h.invoke();
    const second = h.invoke({ uri: '/second' });
    first.advance(2);
    first.callbacks.error[0]!({ response: { status: 500 }, body: 'SECRET RESPONSE' });
    first.callbacks.success[0]!({ response: { status: 200 }, body: v4ResponseBody, json: v4ResponseJson });
    second.callbacks.failure[0]!({ error: new Error('SECRET STACK') });
    const terminals = h.events.filter((event) =>
      event.type === 'request:error' || event.type === 'request:success');
    expect(terminals).toHaveLength(2);
    expect(terminals.map((event) => event.requestId)).toEqual(['request-1', 'request-2']);
    expect(terminals[0]).toMatchObject({
      type: 'request:error', status: 500, responseBytes: bytes('SECRET RESPONSE'),
      error: 'request failed (HTTP 500)',
    });
    expect(terminals[1]).toMatchObject({
      type: 'request:error', error: 'request transport failed',
    });
    expect(JSON.stringify(terminals)).not.toContain('SECRET');
  });

  it('measures before bounding and retains identities plus documented links', () => {
    const h = harness(220);
    const run = h.invoke();
    const start = h.events[0]!;
    if (start.type !== 'request:start') throw new Error('wrong event');
    expect(start.payloadBytes).toBe(bytes(v4OutgoingBody));
    expect(start.degraded).toBe(true);
    expect(start.headers).toEqual([]);
    expect(start.entries[0]).toMatchObject({ componentId: 'c1', commitIds: ['commit-1'] });
    expect(start.entries[0]).not.toHaveProperty('data');
    expect(run.request.options.body).toBe(v4OutgoingBody); // capture stayed passive
  });

  it('handles skipped response identities and validates every emitted request event', () => {
    const h = harness();
    const run = h.invoke();
    const body = JSON.stringify({ components: [{ id: 'c1', skip: true }] });
    run.callbacks.success[0]!({
      response: { status: 200 }, body, json: { components: [{ id: 'c1', skip: true }] },
    });
    const success = h.events[1]!;
    if (success.type !== 'request:success') throw new Error('wrong event');
    expect(success.entries[0]).toMatchObject({ componentId: 'c1', commitIds: ['commit-1'] });
    for (const event of h.events) expect(isRequestEvent(event)).toBe(true);
  });

  it('keeps terminal timing synchronous and degrades hostile terminal getters', () => {
    const h = harness();
    const run = h.invoke();
    run.advance(7);
    const hostile = new Proxy({}, {
      ownKeys() { throw new Error('hostile keys'); },
      get(_target, property) {
        if (property === 'response') return { status: 200 };
        if (property === 'body') return v4ResponseBody;
        if (property === 'json') return { components: [{ snapshot: '{}', effects: hostile }] };
        return undefined;
      },
    });
    expect(() => run.callbacks.success[0]!(hostile)).not.toThrow();
    expect(h.events[1]).toMatchObject({
      type: 'request:success', durationMs: 7, degraded: true, entries: [],
    });
  });
});
