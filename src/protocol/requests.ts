/**
 * HTTP-level Livewire request events (M3). Raw request/response text never
 * crosses the boundary: only measured sizes and bounded serializer output do.
 */

import type { JsonRecord, JsonValue } from './json';
import { isJsonRecord, isJsonValue, isPlainRecord } from './json';

export interface RequestHeader {
  name: string;
  value: string;
}

/**
 * Response-HTML excerpt ceiling (M5 §4). Chars, not bytes: the validator runs
 * on the receiving side where re-encoding every excerpt to measure UTF-8
 * length would be wasted work, and the agent already enforces the byte budget
 * before emitting. One char is at least one byte, so this can only be
 * stricter than the byte cap, never looser.
 */
export const HTML_EFFECT_EXCERPT_CAP = 16 * 1024;

/** Redirect URLs, download filenames, and content types. */
export const EFFECT_IDENTITY_MAX_CHARS = 2048;

export interface RequestCall {
  method: string;
  params: JsonValue;
}

export interface RequestStartEntry {
  componentId?: string;
  name?: string;
  /** Documented v4 message linkage only; absent on v3. */
  commitIds?: string[];
  bytes: number;
  data?: JsonValue;
  updates?: JsonValue;
  calls?: RequestCall[];
}

/**
 * Download identity (M5 §4) — pinned from `supportFileDownloads.js` in both
 * 3.8.2 and 4.3.3: `effects.download = { content, contentType, name }`.
 * `content` is the base64 FILE BODY and is dropped at the agent: it is
 * payload, not identity, and must never cross the boundary.
 */
export interface RequestDownloadIdentity {
  name?: string;
  contentType?: string;
}

export interface RequestSuccessEntry {
  componentId?: string;
  name?: string;
  /** Documented v4 message linkage only; absent on v3. */
  commitIds?: string[];
  bytes: number;
  data?: JsonValue;
  /** JSON-safe summary. `htmlBytes` replaces the raw `html` effect. */
  effects?: JsonRecord;
  /**
   * Bounded excerpt of the `html` effect (M5 §4 — a DELIBERATE revision of
   * M3's size-only decision 6). The full measured size stays in
   * `effects.htmlBytes`; the excerpt is capped at HTML_EFFECT_EXCERPT_CAP and
   * counts against the per-direction capture budget, so an entry that would
   * exceed the budget keeps today's size-only behaviour exactly. Absent on
   * every capture made before the revision — those render unchanged.
   */
  htmlExcerpt?: string;
  /** Documented `effects.redirect` URL, length-capped. */
  redirect?: string;
  /** Documented `effects.redirectUsingNavigate` flag. */
  redirectUsingNavigate?: boolean;
  /** Documented `effects.download` identity — never its content. */
  download?: RequestDownloadIdentity;
}

export interface RequestStartEvent {
  type: 'request:start';
  ts: number;
  requestId: string;
  uri: string;
  method: string;
  payloadBytes: number;
  headers: RequestHeader[];
  entries: RequestStartEntry[];
  degraded: boolean;
}

export interface RequestSuccessEvent {
  type: 'request:success';
  ts: number;
  requestId: string;
  status: number;
  durationMs: number;
  /**
   * The Livewire response's size. When a companion payload rode the
   * response, its member is NOT counted here — its cost is the `bytes` of the
   * `pro:data` event carrying the same `requestId`.
   */
  responseBytes: number;
  /**
   * Set when that subtraction could not locate the member in the response
   * text and measured it by re-serializing instead: the size is then close,
   * not exact, and the panel says so. Absent means exact as measured.
   */
  responseBytesApproximate?: true;
  entries: RequestSuccessEntry[];
  degraded: boolean;
}

export interface RequestErrorEvent {
  type: 'request:error';
  ts: number;
  requestId: string;
  status?: number;
  durationMs: number;
  responseBytes?: number;
  error: string;
}

export type RequestEvent = RequestStartEvent | RequestSuccessEvent | RequestErrorEvent;

export const requestStart = (
  ts: number,
  requestId: string,
  uri: string,
  method: string,
  payloadBytes: number,
  headers: RequestHeader[],
  entries: RequestStartEntry[],
  degraded = false,
): RequestStartEvent => ({
  type: 'request:start',
  ts,
  requestId,
  uri,
  method,
  payloadBytes,
  headers,
  entries,
  degraded,
});

export const requestSuccess = (
  ts: number,
  requestId: string,
  status: number,
  durationMs: number,
  responseBytes: number,
  entries: RequestSuccessEntry[],
  degraded = false,
  responseBytesApproximate = false,
): RequestSuccessEvent => ({
  type: 'request:success',
  ts,
  requestId,
  status,
  durationMs,
  responseBytes,
  ...(responseBytesApproximate ? { responseBytesApproximate: true as const } : {}),
  entries,
  degraded,
});

export const requestError = (
  ts: number,
  requestId: string,
  durationMs: number,
  error: string,
  status?: number,
  responseBytes?: number,
): RequestErrorEvent => ({
  type: 'request:error',
  ts,
  requestId,
  durationMs,
  error,
  ...(status !== undefined ? { status } : {}),
  ...(responseBytes !== undefined ? { responseBytes } : {}),
});

const isFiniteNonNegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const isStatus = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 999;

const isOptionalString = (record: Record<string, unknown>, key: string): boolean =>
  record[key] === undefined || typeof record[key] === 'string';

const isOptionalIds = (record: Record<string, unknown>, key: string): boolean =>
  record[key] === undefined ||
  (Array.isArray(record[key]) &&
    (record[key] as unknown[]).every(
      (value) => typeof value === 'string' && value.length > 0,
    ));

function isHeader(value: unknown): value is RequestHeader {
  if (!isPlainRecord(value)) return false;
  return typeof value['name'] === 'string' && typeof value['value'] === 'string';
}

function isCall(value: unknown): value is RequestCall {
  if (!isPlainRecord(value)) return false;
  return typeof value['method'] === 'string' && isJsonValue(value['params']);
}

function isStartEntry(value: unknown): value is RequestStartEntry {
  if (!isPlainRecord(value)) return false;
  return (
    isFiniteNonNegative(value['bytes']) &&
    isOptionalString(value, 'componentId') &&
    isOptionalString(value, 'name') &&
    isOptionalIds(value, 'commitIds') &&
    (value['data'] === undefined || isJsonValue(value['data'])) &&
    (value['updates'] === undefined || isJsonValue(value['updates'])) &&
    (value['calls'] === undefined ||
      (Array.isArray(value['calls']) && value['calls'].every(isCall)))
  );
}

const isOptionalBounded = (record: Record<string, unknown>, key: string): boolean =>
  record[key] === undefined ||
  (typeof record[key] === 'string' && (record[key] as string).length <= EFFECT_IDENTITY_MAX_CHARS);

function isDownloadIdentity(value: unknown): value is RequestDownloadIdentity {
  if (!isPlainRecord(value)) return false;
  return isOptionalBounded(value, 'name') && isOptionalBounded(value, 'contentType');
}

function isSuccessEntry(value: unknown): value is RequestSuccessEntry {
  if (!isPlainRecord(value)) return false;
  return (
    isFiniteNonNegative(value['bytes']) &&
    isOptionalString(value, 'componentId') &&
    isOptionalString(value, 'name') &&
    isOptionalIds(value, 'commitIds') &&
    (value['data'] === undefined || isJsonValue(value['data'])) &&
    (value['effects'] === undefined || isJsonRecord(value['effects'])) &&
    (value['htmlExcerpt'] === undefined ||
      (typeof value['htmlExcerpt'] === 'string' &&
        value['htmlExcerpt'].length <= HTML_EFFECT_EXCERPT_CAP)) &&
    (value['redirect'] === undefined ||
      (typeof value['redirect'] === 'string' &&
        value['redirect'].length <= EFFECT_IDENTITY_MAX_CHARS)) &&
    (value['redirectUsingNavigate'] === undefined ||
      typeof value['redirectUsingNavigate'] === 'boolean') &&
    (value['download'] === undefined || isDownloadIdentity(value['download']))
  );
}

export function isRequestEvent(value: unknown): value is RequestEvent {
  if (!isPlainRecord(value)) return false;
  if (!isFiniteNonNegative(value['ts'])) return false;
  if (typeof value['requestId'] !== 'string' || value['requestId'].length === 0) return false;

  switch (value['type']) {
    case 'request:start':
      return (
        typeof value['uri'] === 'string' &&
        typeof value['method'] === 'string' &&
        isFiniteNonNegative(value['payloadBytes']) &&
        Array.isArray(value['headers']) &&
        value['headers'].every(isHeader) &&
        Array.isArray(value['entries']) &&
        value['entries'].every(isStartEntry) &&
        typeof value['degraded'] === 'boolean'
      );
    case 'request:success':
      return (
        isStatus(value['status']) &&
        isFiniteNonNegative(value['durationMs']) &&
        isFiniteNonNegative(value['responseBytes']) &&
        (value['responseBytesApproximate'] === undefined ||
          value['responseBytesApproximate'] === true) &&
        Array.isArray(value['entries']) &&
        value['entries'].every(isSuccessEntry) &&
        typeof value['degraded'] === 'boolean'
      );
    case 'request:error':
      return (
        (value['status'] === undefined || isStatus(value['status'])) &&
        isFiniteNonNegative(value['durationMs']) &&
        (value['responseBytes'] === undefined || isFiniteNonNegative(value['responseBytes'])) &&
        typeof value['error'] === 'string'
      );
    default:
      return false;
  }
}
