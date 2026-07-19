import { isJsonValue, type JsonValue } from '../../../protocol';
import { isSerializedStub } from '../../../shared/serialization';
import type { ConnectionStatus } from '../stores/connection';

export const canDispatchCommands = (status: ConnectionStatus, syncing: boolean): boolean =>
  status === 'connected' && !syncing;

export const isEditableLeaf = (value: JsonValue): value is string | number | boolean =>
  !isSerializedStub(value) &&
  value !== null &&
  (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean');

/** Decimal literals only — `Number('')` is 0 and `Number('0x1A')` is 26,
 * neither of which is an edit a user typed as a plain number. */
const DECIMAL_LITERAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

export function parseScalarEdit(
  mirrored: string | number,
  draft: string,
): { ok: true; value: string | number } | { ok: false; error: string } {
  if (typeof mirrored === 'string') return { ok: true, value: draft };
  const trimmed = draft.trim();
  const parsed = DECIMAL_LITERAL.test(trimmed) ? Number(trimmed) : Number.NaN;
  return Number.isFinite(parsed)
    ? { ok: true, value: parsed }
    : { ok: false, error: 'enter a finite number' };
}

export function parseCallParams(
  text: string,
): { ok: true; value: JsonValue[] } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return { ok: false, error: 'params must be valid JSON' };
  }
  if (!Array.isArray(parsed) || !parsed.every(isJsonValue)) {
    return { ok: false, error: 'params must be a JSON array' };
  }
  return { ok: true, value: parsed };
}
