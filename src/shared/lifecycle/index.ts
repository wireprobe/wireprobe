/**
 * Documented lifecycle document events (M5 §3).
 *
 * Same passivity class as the M4 Alpine listeners: `addEventListener` on
 * documented public event names at the document level, passive, observational
 * only. The name set is CLOSED and pinned — 3.8.2 and 4.3.3 fire exactly the
 * twelve names in `LIFECYCLE_EVENT_NAMES` — so registration iterates a frozen
 * literal and the agent cannot grow the set at runtime. That makes the volume
 * bound structural rather than rate-limited.
 *
 * `livewire:init` is emitted directly rather than listened for: installation
 * happens inside that very event, so a listener would always be too late.
 */

import {
  LIFECYCLE_EVENT_NAMES,
  lifecycleEvent,
  type LifecycleEvent,
  type LifecycleEventName,
} from '../../protocol';

export interface LifecycleTarget {
  addEventListener: (
    type: string,
    listener: () => void,
    options?: { passive?: boolean },
  ) => void;
}

export interface LifecycleOptions {
  epochNow?: () => number;
  /** The event we are already inside of at install time. */
  emitImmediately?: LifecycleEventName | null;
}

export function installLifecycleListeners(
  target: LifecycleTarget,
  emit: (event: LifecycleEvent) => void,
  options: LifecycleOptions = {},
): void {
  const epochNow = options.epochNow ?? (() => Date.now());
  const immediate =
    options.emitImmediately === undefined ? 'livewire:init' : options.emitImmediately;

  if (immediate !== null) emit(lifecycleEvent(epochNow(), immediate));

  for (const name of LIFECYCLE_EVENT_NAMES) {
    if (name === immediate) continue;
    try {
      target.addEventListener(name, () => emit(lifecycleEvent(epochNow(), name)), {
        passive: true,
      });
    } catch {
      // A hostile document must not stop the remaining registrations.
    }
  }
}
