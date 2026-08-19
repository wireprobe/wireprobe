/**
 * Shared vocabulary for the component library. These live outside the SFCs
 * because `<script setup>` cannot carry module exports — and because a type
 * used by three views belongs in one place regardless.
 */

/** The eight statuses the design pins, each with its own glyph. */
export type StatusTone =
  | 'success'
  | 'error'
  | 'warning'
  | 'pending'
  | 'skipped'
  | 'cancelled'
  | 'neutral'
  | 'unsupported';

/** Event sources. Never merged, never blended (M5 §3). */
export type Provenance = 'server' | 'dom' | 'lifecycle';

/** `degraded` is deliberately not a warning: capture notices are normal. */
export type CalloutTone = 'info' | 'warning' | 'error' | 'degraded';

/** Below this, master-detail stacks instead of shrinking into unusability. */
export const NARROW_WIDTH = 560;
