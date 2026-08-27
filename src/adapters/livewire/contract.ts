/**
 * Adapter contract (spec §2, M2 §4) — the normalized event schema both
 * version adapters emit. The panel is version-agnostic: it never branches on
 * Livewire version, only on event availability.
 *
 * Adapters emit and update their registry through these injected services
 * only; they must not import Vue, Pinia, browser-extension APIs, or
 * transport code (M2 §4).
 */

import type {
  CmdResultFrame,
  CommandFrame,
  NormalizedEvent,
  RuntimeCoverageKey,
} from '../../protocol';
import type { ComponentRegistry } from './registry';

export interface AdapterServices {
  emit: (event: NormalizedEvent) => void;
  registry: ComponentRegistry;
  /** The page's Livewire global — documented APIs only (hard constraint #3). */
  livewire: unknown;
  /** Injectable for deterministic tests; production defaults inside the adapter. */
  newCorrelationId?: () => string;
  /** Epoch ms for event `ts`. */
  epochNow?: () => number;
  /** Monotonic ms for span durations (M2 §4). */
  monotonicNow?: () => number;
  /** Current page URL — discriminates real navigations from the navigate
   * plugin's initial-load `livewire:navigated`. */
  getHref?: () => string;
  /**
   * Report a capability OBSERVED to be present or missing on this runtime
   * (M5.4 §7). Optional so an adapter under test needs no stub; a report is
   * evidence, never an inference from a version number.
   */
  reportCoverage?: (key: RuntimeCoverageKey, available: boolean) => void;
}

export interface LivewireAdapter {
  /** Install hooks/interceptors and start emitting normalized events.
   * Idempotent: hooks install exactly once per page-agent lifetime. */
  install(services: AdapterServices): void;
  /** Execute one connection-scoped panel command. Every invocation resolves
   * to a correlated local result; implementations never throw outward. */
  execute(command: CommandFrame): Promise<CmdResultFrame>;
}
