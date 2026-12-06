/** Passive Livewire v4 `interceptRequest` HTTP capture (M4 §5; pinned 4.4.11). */

import {
  requestError,
  requestStart,
  requestSuccess,
  type NormalizedEvent,
  type RequestCall,
  type RequestHeader,
  type RequestStartEntry,
  type RequestSuccessEntry,
} from '../../../protocol';
import {
  REDACTED_HEADER_VALUE,
  REQUEST_CAPTURE_MAX_BYTES,
} from '../../../shared/requests/constants';
import type { CompanionStrip } from '../../../companion/payload';
import { serializeParams, serializeProperty, serializeState } from '../../../shared/serialization';
import { applyHtmlExcerpts, captureEffects } from '../effects';

type InterceptRequest = (callback: (payload: unknown) => void) => unknown;

export interface V4RequestCaptureServices {
  emit: (event: NormalizedEvent) => void;
  newCorrelationId: () => string;
  epochNow: () => number;
  monotonicNow: () => number;
  commitIdForMessage: (message: unknown) => string | undefined;
  captureMaxBytes?: number;
  /** The shared companion reader (channel A) — version-agnostic. */
  readCompanion?: (json: unknown, text: string | null, requestId: string) => CompanionStrip | null;
}

const utf8 = new TextEncoder();
const byteLength = (text: string): number => utf8.encode(text).length;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const safeJson = (value: unknown): string => {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
};

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
};

const read = (record: Record<string, unknown>, key: string): unknown => {
  try {
    return record[key];
  } catch {
    return undefined;
  }
};

function register(
  payload: Record<string, unknown>,
  name: string,
  callback: (value?: unknown) => void,
): void {
  try {
    const registrar = payload[name];
    if (typeof registrar === 'function') registrar(callback);
  } catch {
    // hostile payloads stay inside capture
  }
}

function values(value: unknown): unknown[] {
  try {
    if (Array.isArray(value)) return [...value];
    if (value && typeof (value as { [Symbol.iterator]?: unknown })[Symbol.iterator] === 'function') {
      return Array.from(value as Iterable<unknown>);
    }
  } catch {
    // malformed iterable
  }
  return [];
}

const entryIdentity = (
  snapshot: unknown,
): { componentId?: string; name?: string; data?: Record<string, unknown> } => {
  const decoded = typeof snapshot === 'string' ? parseJson(snapshot) : snapshot;
  if (!isRecord(decoded)) return {};
  const memo = read(decoded, 'memo');
  const data = read(decoded, 'data');
  return {
    ...(isRecord(memo) && typeof read(memo, 'id') === 'string'
      ? { componentId: read(memo, 'id') as string }
      : {}),
    ...(isRecord(memo) && typeof read(memo, 'name') === 'string'
      ? { name: read(memo, 'name') as string }
      : {}),
    ...(isRecord(data) ? { data } : {}),
  };
};

function captureCalls(value: unknown): RequestCall[] {
  if (!Array.isArray(value)) return [];
  const calls: RequestCall[] = [];
  for (const raw of value) {
    if (!isRecord(raw) || typeof read(raw, 'method') !== 'string') continue;
    calls.push({
      method: read(raw, 'method') as string,
      params: serializeParams(read(raw, 'params') ?? []),
    });
  }
  return calls;
}

function requestEntries(body: string, commitIds: readonly (string | undefined)[]): RequestStartEntry[] {
  const parsed = parseJson(body);
  const components = isRecord(parsed) ? read(parsed, 'components') : null;
  if (!Array.isArray(components)) return [];
  return components.map((raw, index): RequestStartEntry => {
    const bytes = byteLength(safeJson(raw));
    const commitId = commitIds[index];
    if (!isRecord(raw)) return { bytes, ...(commitId ? { commitIds: [commitId] } : {}) };
    const identity = entryIdentity(read(raw, 'snapshot'));
    const { data, ...identityFields } = identity;
    const updates = read(raw, 'updates');
    return {
      ...identityFields,
      ...(commitId ? { commitIds: [commitId] } : {}),
      bytes,
      ...(isRecord(data) ? { data: serializeState(data) } : {}),
      ...(isRecord(updates)
        ? { updates: serializeState(updates) }
        : updates !== undefined
          ? { updates: serializeProperty('updates', updates) }
          : {}),
      calls: captureCalls(read(raw, 'calls')),
    };
  });
}

function responseEntries(
  json: unknown,
  commitsByComponent: ReadonlyMap<string, string[]>,
  captureMaxBytes: number,
): RequestSuccessEntry[] {
  const components = isRecord(json) ? read(json, 'components') : null;
  if (!Array.isArray(components)) return [];
  const htmls: (string | undefined)[] = [];
  const entries = components.map((raw): RequestSuccessEntry => {
    const bytes = byteLength(safeJson(raw));
    if (!isRecord(raw)) {
      htmls.push(undefined);
      return { bytes };
    }
    const snapshot = read(raw, 'snapshot');
    const identity = entryIdentity(snapshot);
    const explicitId = read(raw, 'id');
    const componentId = identity.componentId ??
      (typeof explicitId === 'string' ? explicitId : undefined);
    const { data, componentId: _componentId, ...identityFields } = identity;
    const commitIds = componentId ? commitsByComponent.get(componentId) : undefined;
    const captured = captureEffects(read(raw, 'effects') ?? read(raw, 'effect'));
    htmls.push(captured.html);
    return {
      ...identityFields,
      ...(componentId ? { componentId } : {}),
      ...(commitIds && commitIds.length > 0 ? { commitIds } : {}),
      bytes,
      ...(isRecord(data) ? { data: serializeState(data) } : {}),
      effects: captured.effects,
      ...(captured.redirect !== undefined ? { redirect: captured.redirect } : {}),
      ...(captured.redirectUsingNavigate !== undefined
        ? { redirectUsingNavigate: captured.redirectUsingNavigate }
        : {}),
      ...(captured.download !== undefined ? { download: captured.download } : {}),
    };
  });
  applyHtmlExcerpts(entries, htmls, captureMaxBytes);
  return entries;
}

const REDACT = new Set([
  'cookie', 'set-cookie', 'authorization', 'x-csrf-token', 'x-xsrf-token',
]);

const isHeadersLike = (
  value: unknown,
): value is { forEach: (callback: (value: unknown, name: unknown) => void) => void } => {
  const candidate = value as { forEach?: unknown; get?: unknown } | null | undefined;
  return typeof candidate?.forEach === 'function' && typeof candidate?.get === 'function';
};

function headersFrom(value: unknown): RequestHeader[] {
  const headers: RequestHeader[] = [];
  const add = (name: unknown, rawValue: unknown): void => {
    if (typeof name !== 'string') return;
    const text = typeof rawValue === 'string' ? rawValue : String(rawValue ?? '');
    headers.push({ name, value: REDACT.has(name.toLowerCase()) ? REDACTED_HEADER_VALUE : text });
  };
  try {
    if (Array.isArray(value)) {
      for (const pair of value) if (Array.isArray(pair) && pair.length >= 2) add(pair[0], pair[1]);
    } else if (isHeadersLike(value)) {
      value.forEach((headerValue, name) => add(name, headerValue));
    } else if (isRecord(value)) {
      for (const [name, headerValue] of Object.entries(value)) add(name, headerValue);
    }
  } catch {
    // empty is safe
  }
  return headers.sort((a, b) => a.name.localeCompare(b.name));
}

const IDENTITY_MAX_CHARS = 256;
const trimIdentity = (value: string): string => value.slice(0, IDENTITY_MAX_CHARS);

function identityProjection<T extends { componentId?: string; name?: string; commitIds?: string[]; bytes: number }>(
  entries: readonly T[],
): RequestStartEntry[] {
  return entries.map(({ componentId, name, commitIds, bytes }) => ({
    ...(componentId !== undefined ? { componentId: trimIdentity(componentId) } : {}),
    ...(name !== undefined ? { name: trimIdentity(name) } : {}),
    ...(commitIds !== undefined ? { commitIds: commitIds.map(trimIdentity) } : {}),
    bytes,
  }));
}

function boundedStart(entries: RequestStartEntry[], headers: RequestHeader[], cap: number) {
  if (byteLength(safeJson({ entries, headers })) <= cap) return { entries, headers, degraded: false };
  const identities = identityProjection(entries);
  return {
    entries: byteLength(safeJson(identities)) <= cap ? identities : [],
    headers: [],
    degraded: true,
  };
}

function boundedSuccess(entries: RequestSuccessEntry[], cap: number) {
  if (byteLength(safeJson(entries)) <= cap) return { entries, degraded: false };
  // Redirect and download identity survive degradation — they are a few
  // bounded characters and they ARE the fact the row exists to report. The
  // HTML excerpt does not: it is what blew the budget.
  const identities: RequestSuccessEntry[] = identityProjection(entries).map((identity, index) => {
    const source = entries[index];
    return {
      ...identity,
      ...(source?.redirect !== undefined ? { redirect: source.redirect } : {}),
      ...(source?.redirectUsingNavigate !== undefined
        ? { redirectUsingNavigate: source.redirectUsingNavigate }
        : {}),
      ...(source?.download !== undefined ? { download: source.download } : {}),
    };
  });
  return { entries: byteLength(safeJson(identities)) <= cap ? identities : [], degraded: true };
}

const numericStatus = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 999
    ? value
    : undefined;

export function installV4RequestCapture(
  interceptRequest: InterceptRequest,
  services: V4RequestCaptureServices,
): void {
  interceptRequest((rawPayload: unknown) => {
    if (!isRecord(rawPayload)) return;
    const request = read(rawPayload, 'request');
    if (!isRecord(request)) return;

    const requestId = services.newCorrelationId();
    let started = false;
    let settled = false;
    let startedAt = 0;
    let commitsByComponent = new Map<string, string[]>();

    register(rawPayload, 'onSend', () => {
      if (started) return;
      started = true;
      startedAt = services.monotonicNow();
      const ts = services.epochNow();
      try {
        const options = isRecord(read(request, 'options')) ? read(request, 'options') as Record<string, unknown> : {};
        const body = typeof read(options, 'body') === 'string'
          ? read(options, 'body') as string
          : safeJson(read(request, 'payload'));
        const messages = values(read(request, 'messages'));
        const commitIds = messages.map(services.commitIdForMessage);
        commitsByComponent = new Map();
        messages.forEach((message, index) => {
          if (!isRecord(message)) return;
          const component = read(message, 'component');
          if (!isRecord(component) || typeof read(component, 'id') !== 'string') return;
          const commitId = commitIds[index];
          if (!commitId) return;
          const id = read(component, 'id') as string;
          commitsByComponent.set(id, [...(commitsByComponent.get(id) ?? []), commitId]);
        });
        const bounded = boundedStart(
          requestEntries(body, commitIds),
          headersFrom(read(options, 'headers')),
          services.captureMaxBytes ?? REQUEST_CAPTURE_MAX_BYTES,
        );
        services.emit(
          requestStart(
            ts,
            requestId,
            typeof read(request, 'uri') === 'string' ? read(request, 'uri') as string : '',
            typeof read(options, 'method') === 'string' ? read(options, 'method') as string : 'POST',
            byteLength(body),
            bounded.headers,
            bounded.entries,
            bounded.degraded,
          ),
        );
      } catch {
        services.emit(requestStart(ts, requestId, '', 'POST', 0, [], [], true));
      }
    });

    const duration = (): number => started ? Math.max(0, services.monotonicNow() - startedAt) : 0;
    register(rawPayload, 'onSuccess', (terminal: unknown) => {
      if (settled || !started) return;
      settled = true;
      // Capture terminal time before parsing/serialization work so its cost
      // is never billed to the network span.
      const ts = services.epochNow();
      const durationMs = duration();
      try {
        const record = isRecord(terminal) ? terminal : {};
        const response = read(record, 'response');
        const body = typeof read(record, 'body') === 'string' ? read(record, 'body') as string : '';
        const json = read(record, 'json');
        const captureMaxBytes = services.captureMaxBytes ?? REQUEST_CAPTURE_MAX_BYTES;
        const bounded = boundedSuccess(
          responseEntries(json, commitsByComponent, captureMaxBytes),
          captureMaxBytes,
        );
        // A companion payload's member is its own cost, not the response's;
        // absent a payload this is exactly the old size.
        const strip = services.readCompanion?.(json, body || null, requestId) ?? null;
        const responseBytes = byteLength(body || safeJson(json));
        services.emit(
          requestSuccess(
            ts,
            requestId,
            isRecord(response) ? numericStatus(read(response, 'status')) ?? 200 : 200,
            durationMs,
            strip === null ? responseBytes : Math.max(0, responseBytes - strip.bytes),
            bounded.entries,
            bounded.degraded,
            strip !== null && (strip.approximate || !body),
          ),
        );
      } catch {
        // Exactly one terminal even when a hostile getter/proxy breaks
        // capture. Raw values are discarded; the degraded identity is safe.
        services.emit(requestSuccess(ts, requestId, 200, durationMs, 0, [], true));
      }
    });

    const fail = (terminal: unknown, transport: boolean): void => {
      if (settled || !started) return;
      settled = true;
      const ts = services.epochNow();
      const durationMs = duration();
      try {
        const record = isRecord(terminal) ? terminal : {};
        const response = read(record, 'response');
        const body = typeof read(record, 'body') === 'string' ? read(record, 'body') as string : undefined;
        const status = isRecord(response) ? numericStatus(read(response, 'status')) : undefined;
        services.emit(
          requestError(
            ts,
            requestId,
            durationMs,
            transport ? 'request transport failed' : status === undefined ? 'request failed' : `request failed (HTTP ${status})`,
            status,
            body === undefined ? undefined : byteLength(body),
          ),
        );
      } catch {
        services.emit(
          requestError(ts, requestId, durationMs, transport ? 'request transport failed' : 'request failed'),
        );
      }
    };
    register(rawPayload, 'onError', (terminal) => fail(terminal, false));
    register(rawPayload, 'onFailure', (terminal) => fail(terminal, true));
    register(rawPayload, 'onCancel', () => fail({}, false));
  });
}
