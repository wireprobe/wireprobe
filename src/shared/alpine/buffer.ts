/** Alpine is supplementary: shed it before it can evict replay history. */

import type { ComponentSnapshot, NormalizedEvent } from '../../protocol';
import { approximateJsonBytes } from '../buffer/ring-buffer';

const withoutAlpine = (component: ComponentSnapshot): ComponentSnapshot => {
  const { alpine: _alpine, ...base } = component;
  return base;
};

/**
 * Projection used only for replay retention. The live batch still carries
 * the full event; a later sync carries current scopes from the registry.
 */
export function projectEventForReplay(
  event: NormalizedEvent,
  availableBytes: number,
): NormalizedEvent | null {
  // Dropped UNCONDITIONALLY, not merely under byte pressure (M5.1 §1): a
  // local re-read is a fact about right now, and `sync:full` re-serializes
  // current state authoritatively anyway. Buffering one would spend replay
  // bytes — which belong to timeline history — on a value that is at best
  // redundant and at worst an older read replayed after a fresher sync.
  if (event.type === 'component:state') return null;
  // Same reasoning for the companion's document state: `sync:full` carries
  // it authoritatively, so a buffered copy could only ever be stale.
  if (event.type === 'companion:state') return null;
  if (approximateJsonBytes(event) <= availableBytes) return event;
  if (event.type === 'alpine:scopes') return null;
  if (event.type === 'component:init' && event.component.alpine !== undefined) {
    return { ...event, component: withoutAlpine(event.component) };
  }
  if (
    event.type === 'commit:success' &&
    event.component?.alpine !== undefined
  ) {
    return { ...event, component: withoutAlpine(event.component) };
  }
  return event;
}
