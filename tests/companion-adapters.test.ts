import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { installV3RequestCapture } from '../src/adapters/livewire/v3/request-capture';
import { installV4RequestCapture } from '../src/adapters/livewire/v4/request-capture';
import { CompanionReader } from '../src/companion/payload';
import type { CompanionDataEvent, NormalizedEvent, RequestSuccessEvent } from '../src/protocol';
import { responseBody, responseJson } from './fixtures/v3-request';
import { v4OutgoingBody, v4ResponseBody, v4ResponseJson } from './fixtures/v4-request';

const bytes = (text: string): number => new TextEncoder().encode(text).length;
const updateFixture = readFileSync(resolve(__dirname, 'fixtures/companion/valid/v3-update.json'), 'utf8');

/** The companion appends its key last; that is the body the browser gets. */
const withPayload = (body: string): string => `${body.trimEnd().slice(0, -1)},"__wireprobe":${JSON.stringify(JSON.parse(updateFixture))}}`;

const successOf = (events: NormalizedEvent[]) =>
  events.find((e): e is RequestSuccessEvent => e.type === 'request:success')!;
const dataOf = (events: NormalizedEvent[]) =>
  events.filter((e): e is CompanionDataEvent => e.type === 'pro:data');

function v3(withReader = true) {
  const events: NormalizedEvent[] = [];
  let hook: ((payload: unknown) => void) | undefined;
  const reader = new CompanionReader({ emit: (e) => events.push(e) });
  installV3RequestCapture(((_: string, cb: (payload: unknown) => void) => { hook = cb; }) as never, {
    emit: (e) => events.push(e),
    newCorrelationId: () => 'r1',
    epochNow: () => 1,
    monotonicNow: () => 1,
    ...(withReader ? { readCompanion: (json, text, id) => reader.readUpdate(json, text, id) } : {}),
  });
  const run = async (body: string, respond = true) => {
    const cbs = { respond: [] as ((v: unknown) => void)[], succeed: [] as ((v: unknown) => void)[] };
    hook!({
      url: '/livewire/update',
      options: { method: 'POST', body: '{}' },
      payload: '{}',
      respond: (cb: (v: unknown) => void) => cbs.respond.push(cb),
      succeed: (cb: (v: unknown) => void) => cbs.succeed.push(cb),
      fail: () => {},
    });
    if (respond) cbs.respond[0]!({ response: new Response(body, { status: 200 }) });
    cbs.succeed[0]!({ status: 200, json: JSON.parse(body) as unknown });
    await vi.waitFor(() => expect(events.some((e) => e.type === 'request:success')).toBe(true));
    return events;
  };
  return { run };
}

function v4(withReader = true) {
  const events: NormalizedEvent[] = [];
  let interceptor: ((payload: unknown) => void) | undefined;
  const reader = new CompanionReader({ emit: (e) => events.push(e) });
  installV4RequestCapture((cb) => { interceptor = cb; }, {
    emit: (e) => events.push(e),
    newCorrelationId: () => 'r1',
    epochNow: () => 1,
    monotonicNow: () => 1,
    commitIdForMessage: () => undefined,
    ...(withReader ? { readCompanion: (json, text, id) => reader.readUpdate(json, text, id) } : {}),
  });
  const run = (body: string) => {
    const cbs = { send: [] as ((v?: unknown) => void)[], success: [] as ((v?: unknown) => void)[] };
    interceptor!({
      request: { uri: '/livewire/update', payload: JSON.parse(v4OutgoingBody) as unknown, options: { method: 'POST', body: v4OutgoingBody }, messages: new Set() },
      onSend: (cb: (v?: unknown) => void) => cbs.send.push(cb),
      onSuccess: (cb: (v?: unknown) => void) => cbs.success.push(cb),
      onError: () => {},
      onFailure: () => {},
      onCancel: () => {},
    });
    cbs.send[0]!({});
    cbs.success[0]!({ response: { status: 200 }, body, json: JSON.parse(body) as unknown });
    return events;
  };
  return { run };
}

describe('channel A through the v3 adapter', () => {
  it('with no payload present, the request is reported exactly as before', async () => {
    const withReader = await v3(true).run(responseBody);
    const without = await v3(false).run(responseBody);
    expect(withReader).toStrictEqual(without);
    expect(successOf(withReader).responseBytes).toBe(bytes(responseBody));
  });

  it('reports the response WITHOUT the payload, and the payload as its own cost', async () => {
    const body = withPayload(responseBody);
    const events = await v3().run(body);
    const success = successOf(events);
    const [data] = dataOf(events);
    expect(success.responseBytes).toBe(bytes(responseBody.trimEnd()));
    expect(success.responseBytesApproximate).toBeUndefined();
    expect(data!.bytes).toBe(bytes(body) - success.responseBytes);
    expect(data!.requestId).toBe(success.requestId);
    // The Livewire entries are untouched by the extra key.
    expect(success.entries[0]).toMatchObject({ componentId: 'c1' });
  });

  it('marks the size approximate when the response text could not be read', async () => {
    const body = withPayload(responseBody);
    const events = await v3().run(body, false);
    expect(successOf(events).responseBytesApproximate).toBe(true);
    expect(dataOf(events)).toHaveLength(1);
  });
});

describe('channel A through the v4 adapter', () => {
  it('with no payload present, the request is reported exactly as before', () => {
    expect(v4(true).run(v4ResponseBody)).toStrictEqual(v4(false).run(v4ResponseBody));
    expect(v4ResponseJson).toBeDefined();
  });

  it('reports the response WITHOUT the payload, and the payload as its own cost', () => {
    const body = withPayload(v4ResponseBody);
    const events = v4().run(body);
    const success = successOf(events);
    const [data] = dataOf(events);
    expect(success.responseBytes).toBe(bytes(v4ResponseBody.trimEnd()));
    expect(data!.bytes).toBe(bytes(body) - success.responseBytes);
    expect(data!.requestId).toBe('r1');
  });
});

describe('the no-companion guarantee', () => {
  it('the fixtures this file relies on carry no payload of their own', () => {
    expect(responseJson).not.toHaveProperty('__wireprobe');
    expect(v4ResponseJson).not.toHaveProperty('__wireprobe');
  });
});
