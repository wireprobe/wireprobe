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

export interface RequestSuccessEntry {
  componentId?: string;
  name?: string;
  /** Documented v4 message linkage only; absent on v3. */
  commitIds?: string[];
  bytes: number;
  data?: JsonValue;
  /** JSON-safe summary. `htmlBytes` replaces the raw `html` effect. */
  effects?: JsonRecord;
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
  responseBytes: number;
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
): RequestSuccessEvent => ({
  type: 'request:success',
  ts,
  requestId,
  status,
  durationMs,
  responseBytes,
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

function isSuccessEntry(value: unknown): value is RequestSuccessEntry {
  if (!isPlainRecord(value)) return false;
  return (
    isFiniteNonNegative(value['bytes']) &&
    isOptionalString(value, 'componentId') &&
    isOptionalString(value, 'name') &&
    isOptionalIds(value, 'commitIds') &&
    (value['data'] === undefined || isJsonValue(value['data'])) &&
    (value['effects'] === undefined || isJsonRecord(value['effects']))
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
