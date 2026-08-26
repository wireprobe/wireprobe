/**
 * `cmd:recapture` — read one component again, now (M5.2 §6; widened by
 * ADR-0007 decision 2).
 *
 * Extracted from the page agent for the reason `WatchDriver` and
 * `HighlightDriver` were: the rule here is not the reads, it is which of them
 * decides success. Answering `ok: false` because a component had no `x-data`
 * was wrong — a Livewire component with state and no Alpine is the ordinary
 * case, and the reader pressing Re-read on one got an error for it.
 */

import { alpineScopes, componentState, type NormalizedEvent } from '../../protocol';
import type { ComponentRegistry } from './registry';

export interface RecaptureOutcome {
  ok: boolean;
  /** Emitted in order: state first, scopes after. */
  events: NormalizedEvent[];
  error?: string;
}

/**
 * State is read first because it is the half with no other manual affordance:
 * Refresh commits, and committing SENDS the uncommitted values the reader was
 * trying to look at (M5.1 finding 3).
 *
 * `refreshState` returning null means the component is gone — the registry has
 * no entry — which is the only honest failure this command has.
 */
export function recaptureComponent(
  registry: ComponentRegistry,
  componentId: string,
  now: number,
): RecaptureOutcome {
  const state = registry.refreshState(componentId);
  if (!state) return { ok: false, events: [], error: 'component not found' };

  const events: NormalizedEvent[] = [componentState(now, state)];
  // A forest is returned only where there is one to report, or where one has
  // just disappeared — an ordinary Alpine-less component emits nothing here
  // and is still a success.
  const scopes = registry.refreshAlpine(componentId);
  if (scopes) events.push(alpineScopes(now, componentId, scopes));
  return { ok: true, events };
}
