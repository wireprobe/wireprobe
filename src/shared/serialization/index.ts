/**
 * Serialization discipline (spec §2.2) — STUB until state inspection lands.
 *
 * It will implement: depth limit 6, 10 KB per-property cap, `{__lw_stub}` markers
 * with lazy fetch for oversized values, cycle-safe traversal, and type-badge
 * metadata sourced from commit response payloads (documented hooks only).
 */

export interface SerializedStub {
  __lw_stub: true;
  type: string;
  size: number;
  path: string;
}

export const SERIALIZATION_DEFAULTS = {
  maxDepth: 6,
  maxPropertyBytes: 10 * 1024,
} as const;
