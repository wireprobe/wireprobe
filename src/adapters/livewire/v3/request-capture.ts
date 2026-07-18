/** Passive Livewire v3 `request` hook capture (M3). */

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
import { serializeParams, serializeProperty, serializeState } from '../../../shared/serialization';

type Hook = (name: string, callback: (payload: never) => void) => void;

export interface RequestCaptureServices {
  emit: (event: NormalizedEvent) => void;
  newCorrelationId: () => string;
  epochNow: () => number;
  monotonicNow: () => number;
  captureMaxBytes?: number;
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

const bodyText = (payload: Record<string, unknown>): string => {
  if (typeof payload['payload'] === 'string') return payload['payload'];
  const options = payload['options'];
  if (isRecord(options) && typeof options['body'] === 'string') return options['body'];
  if (payload['payload'] !== undefined) return safeJson(payload['payload']);
  return '';
};

const entryIdentity = (
  snapshot: unknown,
): { componentId?: string; name?: string; data?: Record<string, unknown> } => {
  const decoded = typeof snapshot === 'string' ? parseJson(snapshot) : snapshot;
  if (!isRecord(decoded)) return {};
  const memo = decoded['memo'];
  return {
    ...(isRecord(memo) && typeof memo['id'] === 'string' ? { componentId: memo['id'] } : {}),
    ...(isRecord(memo) && typeof memo['name'] === 'string' ? { name: memo['name'] } : {}),
    ...(isRecord(decoded['data']) ? { data: decoded['data'] } : {}),
  };
};

function captureCalls(value: unknown): RequestCall[] {
  if (!Array.isArray(value)) return [];
  const calls: RequestCall[] = [];
  for (const raw of value) {
    if (!isRecord(raw) || typeof raw['method'] !== 'string') continue;
    calls.push({ method: raw['method'], params: serializeParams(raw['params'] ?? []) });
  }
  return calls;
}

function requestEntries(body: string): RequestStartEntry[] {
  const parsed = parseJson(body);
  const components = isRecord(parsed) ? parsed['components'] : null;
  if (!Array.isArray(components)) return [];
  return components.map((raw): RequestStartEntry => {
    const bytes = byteLength(safeJson(raw));
    if (!isRecord(raw)) return { bytes };
    const identity = entryIdentity(raw['snapshot']);
    const { data, ...identityFields } = identity;
    const updates = raw['updates'];
    return {
      ...identityFields,
      bytes,
      ...(isRecord(data) ? { data: serializeState(data) } : {}),
      ...(isRecord(updates)
        ? { updates: serializeState(updates) }
        : updates !== undefined
          ? { updates: serializeProperty('updates', updates) }
          : {}),
      calls: captureCalls(raw['calls']),
    };
  });
}

function effectSummary(value: unknown): Record<string, ReturnType<typeof serializeProperty>> {
  const out: Record<string, ReturnType<typeof serializeProperty>> = Object.create(null);
  if (!isRecord(value)) return out;
  for (const key of Object.keys(value)) {
    if (key === 'html') {
      if (typeof value[key] === 'string') out['htmlBytes'] = byteLength(value[key]);
      continue;
    }
    out[key] = serializeProperty(key, value[key]);
  }
  return out;
}

function responseEntries(json: unknown): RequestSuccessEntry[] {
  const components = isRecord(json) ? json['components'] : null;
  if (!Array.isArray(components)) return [];
  return components.map((raw): RequestSuccessEntry => {
    const bytes = byteLength(safeJson(raw));
    if (!isRecord(raw)) return { bytes };
    const identity = entryIdentity(raw['snapshot']);
    const { data, ...identityFields } = identity;
    return {
      ...identityFields,
      bytes,
      ...(isRecord(data) ? { data: serializeState(data) } : {}),
      effects: effectSummary(raw['effects'] ?? raw['effect']),
    };
  });
}

const REDACT = new Set([
  'cookie',
  'set-cookie',
  'authorization',
  'x-csrf-token',
  'x-xsrf-token',
]);

function headersFrom(value: unknown): RequestHeader[] {
  const headers: RequestHeader[] = [];
  const add = (name: unknown, rawValue: unknown): void => {
    if (typeof name !== 'string') return;
    const text = typeof rawValue === 'string' ? rawValue : String(rawValue ?? '');
    headers.push({ name, value: REDACT.has(name.toLowerCase()) ? REDACTED_HEADER_VALUE : text });
  };
  try {
    if (typeof Headers !== 'undefined' && value instanceof Headers) {
      value.forEach((headerValue, name) => add(name, headerValue));
    } else if (Array.isArray(value)) {
      for (const pair of value) if (Array.isArray(pair) && pair.length >= 2) add(pair[0], pair[1]);
    } else if (isRecord(value)) {
      for (const [name, headerValue] of Object.entries(value)) add(name, headerValue);
    }
  } catch {
    // Host header implementations can throw; an empty summary is safe.
  }
  return headers.sort((a, b) => a.name.localeCompare(b.name));
}

function boundedStartCapture(entries: RequestStartEntry[], headers: RequestHeader[], cap: number) {
  if (byteLength(safeJson({ entries, headers })) <= cap) {
    return { entries, headers, degraded: false };
  }
  return {
    entries: entries.map(({ componentId, name, bytes }) => ({
      ...(componentId !== undefined ? { componentId } : {}),
      ...(name !== undefined ? { name } : {}),
      bytes,
    })),
    headers: [],
    degraded: true,
  };
}

function boundedSuccessEntries(entries: RequestSuccessEntry[], cap: number) {
  if (byteLength(safeJson(entries)) <= cap) return { entries, degraded: false };
  return {
    entries: entries.map(({ componentId, name, bytes }) => ({
      ...(componentId !== undefined ? { componentId } : {}),
      ...(name !== undefined ? { name } : {}),
      bytes,
    })),
    degraded: true,
  };
}

const numericStatus = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;

const boundedResponseText = (pending: Promise<string | null>): Promise<string | null> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 2_000);
    void pending.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });

/** Install once as part of the v3 adapter. The callback never mutates or
 * cancels any hook argument. */
export function installV3RequestCapture(hook: Hook, services: RequestCaptureServices): void {
  hook('request', (rawPayload: unknown) => {
    if (!isRecord(rawPayload)) return;

    try {
      const requestId = services.newCorrelationId();
      const startedAt = services.monotonicNow();
      const body = bodyText(rawPayload);
      const options = isRecord(rawPayload['options']) ? rawPayload['options'] : {};
      const uri =
        typeof rawPayload['url'] === 'string'
          ? rawPayload['url']
          : typeof rawPayload['uri'] === 'string'
            ? rawPayload['uri']
            : '';
      const method = typeof options['method'] === 'string' ? options['method'] : 'POST';
      const boundedStart = boundedStartCapture(
        requestEntries(body),
        headersFrom(options['headers']),
        services.captureMaxBytes ?? REQUEST_CAPTURE_MAX_BYTES,
      );
      services.emit(
        requestStart(
          services.epochNow(),
          requestId,
          uri,
          method,
          byteLength(body),
          boundedStart.headers,
          boundedStart.entries,
          boundedStart.degraded,
        ),
      );

      let settled = false;
      let responseTextPromise: Promise<string | null> = Promise.resolve(null);
      const respond = rawPayload['respond'];
      if (typeof respond === 'function') {
        respond((responsePayload: unknown) => {
          if (!isRecord(responsePayload)) return;
          const response = responsePayload['response'];
          try {
            if (isRecord(response) && typeof response['clone'] === 'function') {
              const clone = response['clone'].call(response) as { text?: () => Promise<string> };
              if (typeof clone?.text === 'function') {
                responseTextPromise = Promise.resolve(clone.text()).catch(() => null);
              }
            }
          } catch {
            responseTextPromise = Promise.resolve(null);
          }
        });
      }

      const succeed = rawPayload['succeed'];
      if (typeof succeed === 'function') {
        succeed((terminal: unknown) => {
          if (settled) return;
          settled = true;
          void (async () => {
            const record = isRecord(terminal) ? terminal : {};
            const json = record['json'];
            const responseText = await boundedResponseText(responseTextPromise);
            const measuredText = responseText ?? safeJson(json);
            const bounded = boundedSuccessEntries(
              responseEntries(json),
              services.captureMaxBytes ?? REQUEST_CAPTURE_MAX_BYTES,
            );
            services.emit(
              requestSuccess(
                services.epochNow(),
                requestId,
                numericStatus(record['status']) ?? 200,
                Math.max(0, services.monotonicNow() - startedAt),
                byteLength(measuredText),
                bounded.entries,
                bounded.degraded,
              ),
            );
          })();
        });
      }

      const fail = rawPayload['fail'];
      if (typeof fail === 'function') {
        fail((terminal: unknown) => {
          if (settled) return;
          settled = true;
          const record = isRecord(terminal) ? terminal : {};
          const status = numericStatus(record['status']);
          const content = typeof record['content'] === 'string' ? record['content'] : null;
          services.emit(
            requestError(
              services.epochNow(),
              requestId,
              Math.max(0, services.monotonicNow() - startedAt),
              status === undefined ? 'request failed' : `request failed (HTTP ${status})`,
              status,
              content === null ? undefined : byteLength(content),
            ),
          );
        });
      }
    } catch {
      // Capture is passive: malformed/hostile hook shapes must never escape
      // into Livewire's dispatch path.
    }
  });
}
