/**
 * Frame validation (spec §1.2 threat model).
 *
 * The bridge schema-validates EVERY inbound frame and drops nonconforming
 * ones — the per-page token is anti-collision namespacing, not a security
 * boundary. Validation is structural, per kind.
 */

import { PV, type Frame } from './frames';
import { isComponentSnapshot } from './component';
import { isNormalizedEvent } from './events';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isEventArray(value: unknown): boolean {
  return Array.isArray(value) && value.every(isNormalizedEvent);
}

export function isFrame(value: unknown): value is Frame {
  if (!isRecord(value)) return false;
  if (value['pv'] !== PV) return false;
  const data = value['data'];
  if (!isRecord(data)) return false;

  switch (value['kind']) {
    case 'hello':
    case 'sync:request':
      return Object.keys(data).length === 0;
    case 'agent:announce': {
      const v = data['livewireVersion'];
      return (
        typeof data['sessionId'] === 'string' &&
        (v === 3 || v === 4 || v === 'legacy' || v === null)
      );
    }
    case 'sync:full':
      return (
        typeof data['sessionId'] === 'string' &&
        typeof data['throughSeq'] === 'number' &&
        isEventArray(data['events']) &&
        Array.isArray(data['components']) &&
        data['components'].every(isComponentSnapshot)
      );
    case 'evt':
      return (
        typeof data['sessionId'] === 'string' &&
        typeof data['seq'] === 'number' &&
        isEventArray(data['events'])
      );
    default:
      return false;
  }
}
