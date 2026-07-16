/**
 * Adapter contract (spec §2) — the normalized event schema both version
 * adapters emit. The panel is version-agnostic: it never branches on Livewire
 * version, only on event availability.
 *
 * Detection only for now; the full commit/action/morph event surface
 * arrives with the v3 and v4 adapters.
 */

import type { NormalizedEvent } from '../../protocol';

export interface LivewireAdapter {
  /** Install hooks/interceptors and start emitting normalized events. */
  install(emit: (event: NormalizedEvent) => void): void;
}
