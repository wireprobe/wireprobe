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
import type { CompanionStrip } from '../../../companion/payload';
import { serializeParams, serializeProperty, serializeState } from '../../../shared/serialization';
import { applyHtmlExcerpts, captureEffects } from '../effects';

type Hook = (name: string, callback: (payload: never) => void) => void;

export interface RequestCaptureServices {
  emit: (event: NormalizedEvent) => void;
  newCorrelationId: () => string;
  epochNow: () => number;
  monotonicNow: () => number;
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

/** Entries plus the raw fragments the excerpt pass will budget against. */
function responseEntries(json: unknown, captureMaxBytes: number): RequestSuccessEntry[] {
  const components = isRecord(json) ? json['components'] : null;
  if (!Array.isArray(components)) return [];
  const htmls: (string | undefined)[] = [];
  const entries = components.map((raw): RequestSuccessEntry => {
    const bytes = byteLength(safeJson(raw));
    if (!isRecord(raw)) {
      htmls.push(undefined);
      return { bytes };
    }
    const identity = entryIdentity(raw['snapshot']);
    const { data, ...identityFields } = identity;
    const captured = captureEffects(raw['effects'] ?? raw['effect']);
    htmls.push(captured.html);
    return {
      ...identityFields,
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

/** Realm-agnostic Headers detection: `instanceof Headers` fails for
 * cross-realm instances (the M2 Firefox Xray regression class). Anything
 * exposing the Headers/Map iteration surface is read the same way. */
const isHeadersLike = (
  value: unknown,
): value is { forEach: (callback: (value: unknown, name: unknown) => void) => void } => {
  const candidate = value as { forEach?: unknown; get?: unknown } | null | undefined;
  return typeof candidate?.forEach === 'function' && typeof candidate?.get === 'function';
};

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
    if (Array.isArray(value)) {
      for (const pair of value) if (Array.isArray(pair) && pair.length >= 2) add(pair[0], pair[1]);
    } else if (isHeadersLike(value)) {
      value.forEach((headerValue, name) => add(name, headerValue));
    } else if (isRecord(value)) {
      for (const [name, headerValue] of Object.entries(value)) add(name, headerValue);
    }
  } catch {
    // Host header implementations can throw; an empty summary is safe.
  }
  return headers.sort((a, b) => a.name.localeCompare(b.name));
}

/** Identity strings come from page-controlled snapshot memos — bound them. */
const IDENTITY_MAX_CHARS = 256;

const trimIdentity = (value: string): string =>
  value.length > IDENTITY_MAX_CHARS ? value.slice(0, IDENTITY_MAX_CHARS) : value;

function identityProjection(
  entries: readonly { componentId?: string; name?: string; bytes: number }[],
): { componentId?: string; name?: string; bytes: number }[] {
  return entries.map(({ componentId, name, bytes }) => ({
    ...(componentId !== undefined ? { componentId: trimIdentity(componentId) } : {}),
    ...(name !== undefined ? { name: trimIdentity(name) } : {}),
    bytes,
  }));
}

function boundedStartCapture(entries: RequestStartEntry[], headers: RequestHeader[], cap: number) {
  if (byteLength(safeJson({ entries, headers })) <= cap) {
    return { entries, headers, degraded: false };
  }
  // The degraded projection is page-controlled too (identity strings, entry
  // count) — it must prove it fits or drop to sizes-only; the event's full
  // payloadBytes survives either way.
  const identities = identityProjection(entries);
  return {
    entries: byteLength(safeJson(identities)) <= cap ? identities : [],
    headers: [],
    degraded: true,
  };
}

function boundedSuccessEntries(entries: RequestSuccessEntry[], cap: number) {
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
  return {
    entries: byteLength(safeJson(identities)) <= cap ? identities : [],
    degraded: true,
  };
}

/** Protocol `isStatus` accepts 0..999 — a page-forgeable out-of-range status
 * must degrade to undefined here, never poison frame validation downstream. */
const numericStatus = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 999
    ? value
    : undefined;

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
          // Timing is captured synchronously — the bounded response read
          // below must never bill its own latency (up to the 2 s watchdog)
          // to the request. Terminal fields are read defensively up front:
          // a hostile getter must neither escape into Livewire's dispatch
          // nor leave a zero-terminal span.
          const ts = services.epochNow();
          const durationMs = Math.max(0, services.monotonicNow() - startedAt);
          let json: unknown;
          let status: number | undefined;
          try {
            const record = isRecord(terminal) ? terminal : {};
            json = record['json'];
            status = numericStatus(record['status']);
          } catch {
            // fields stay undefined
          }
          void (async () => {
            let emitted = false;
            try {
              const responseText = await boundedResponseText(responseTextPromise);
              const measuredText = responseText ?? safeJson(json);
              // A companion payload's member is its own cost, not the
              // response's; absent a payload this is exactly the old size.
              const strip = services.readCompanion?.(json, responseText, requestId) ?? null;
              const responseBytes = byteLength(measuredText);
              const captureMaxBytes = services.captureMaxBytes ?? REQUEST_CAPTURE_MAX_BYTES;
              const bounded = boundedSuccessEntries(
                responseEntries(json, captureMaxBytes),
                captureMaxBytes,
              );
              emitted = true;
              services.emit(
                requestSuccess(
                  ts,
                  requestId,
                  status ?? 200,
                  durationMs,
                  strip === null ? responseBytes : Math.max(0, responseBytes - strip.bytes),
                  bounded.entries,
                  bounded.degraded,
                  strip !== null && (strip.approximate || responseText === null),
                ),
              );
            } catch {
              // Exactly one terminal even when capture itself fails.
              if (!emitted) {
                try {
                  services.emit(requestSuccess(ts, requestId, status ?? 200, durationMs, 0, [], true));
                } catch {
                  // capture stays silent
                }
              }
            }
          })();
        });
      }

      const fail = rawPayload['fail'];
      if (typeof fail === 'function') {
        fail((terminal: unknown) => {
          if (settled) return;
          settled = true;
          // Same discipline as succeed: defensive reads, then an emit that
          // cannot throw into Livewire's request-failure dispatch.
          const ts = services.epochNow();
          const durationMs = Math.max(0, services.monotonicNow() - startedAt);
          let status: number | undefined;
          let contentBytes: number | undefined;
          try {
            const record = isRecord(terminal) ? terminal : {};
            status = numericStatus(record['status']);
            const content = record['content'];
            if (typeof content === 'string') contentBytes = byteLength(content);
          } catch {
            // fields stay undefined
          }
          try {
            services.emit(
              requestError(
                ts,
                requestId,
                durationMs,
                status === undefined ? 'request failed' : `request failed (HTTP ${status})`,
                status,
                contentBytes,
              ),
            );
          } catch {
            // capture stays silent
          }
        });
      }
    } catch {
      // Capture is passive: malformed/hostile hook shapes must never escape
      // into Livewire's dispatch path.
    }
  });
}
