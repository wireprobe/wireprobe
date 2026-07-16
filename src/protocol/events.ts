/**
 * Normalized event types (spec §2, §6).
 *
 * ALL replayable data travels as events inside `evt` batches — never as
 * standalone frames — so it inherits ring-buffer replay and seq dedup.
 * `page:navigated` is type-only for now (its producer lands with the v3
 * adapter's navigation handling); `pro:data` joins with companion payload
 * support.
 */

export type LivewireVersion = 3 | 4 | 'legacy' | null;

/** Emitted once when the page agent detects Livewire at `livewire:init`. */
export interface LivewireDetectedEvent {
  type: 'livewire:detected';
  version: Exclude<LivewireVersion, null>;
  ts: number;
}

/** `wire:navigate` soft reset within the same agent session (producer: v3 adapter). */
export interface PageNavigatedEvent {
  type: 'page:navigated';
  ts: number;
}

export type NormalizedEvent = LivewireDetectedEvent | PageNavigatedEvent;

export function isNormalizedEvent(value: unknown): value is NormalizedEvent {
  if (typeof value !== 'object' || value === null) return false;
  const ev = value as Record<string, unknown>;
  if (ev['type'] === 'livewire:detected') {
    return (
      (ev['version'] === 3 || ev['version'] === 4 || ev['version'] === 'legacy') &&
      typeof ev['ts'] === 'number'
    );
  }
  if (ev['type'] === 'page:navigated') {
    return typeof ev['ts'] === 'number';
  }
  return false;
}
