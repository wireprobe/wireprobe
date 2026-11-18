/**
 * Frame validation (spec §1.2 threat model).
 *
 * The bridge schema-validates EVERY inbound frame and drops nonconforming
 * ones — the per-page token is anti-collision namespacing, not a security
 * boundary. Validation is structural, per kind.
 */

import { DISPATCH_NAME_MAX_CHARS, NAV_PATH_MAX } from './events';
import {
  BUNDLE_ASSET_ID_MAX_CHARS,
  BUNDLE_BYTES_MAX,
  PAGE_ORIGIN_MAX_CHARS,
  PV,
  RUNTIME_VERSION_MAX_CHARS,
  type Frame,
} from './frames';
import { isCompanionState } from './companion';
import { isComponentSnapshot, isRegistryScan } from './component';
import { isNormalizedEvent, isRuntimeCoverageKey } from './events';
import { isJsonValue } from './json';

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
      const alpine = data['alpineVersion'];
      const bytes = data['bundleBytes'];
      const assetId = data['bundleAssetId'];
      const page = data['page'];
      return (
        typeof data['sessionId'] === 'string' &&
        (v === 3 || v === 4 || v === 'legacy' || v === null) &&
        (alpine === undefined ||
          (typeof alpine === 'string' &&
            alpine.length > 0 &&
            alpine.length <= RUNTIME_VERSION_MAX_CHARS)) &&
        // A size, not a version: a positive integer, and bounded so a hostile
        // page cannot smuggle anything through a numeric field.
        (bytes === undefined ||
          (typeof bytes === 'number' &&
            Number.isInteger(bytes) &&
            bytes > 0 &&
            bytes <= BUNDLE_BYTES_MAX)) &&
        // A short opaque token and nothing else. The scheme is undocumented,
        // so anything that does not look like one is refused at the boundary.
        (assetId === undefined ||
          (typeof assetId === 'string' &&
            assetId.length > 0 &&
            assetId.length <= BUNDLE_ASSET_ID_MAX_CHARS &&
            /^[A-Za-z0-9]+$/.test(assetId))) &&
        // The document's own address, bounded like every page-controlled string.
        (page === undefined ||
          (isRecord(page) &&
            typeof page['origin'] === 'string' &&
            page['origin'].length > 0 &&
            page['origin'].length <= PAGE_ORIGIN_MAX_CHARS &&
            typeof page['path'] === 'string' &&
            page['path'].length <= NAV_PATH_MAX))
      );
    }
    case 'sync:full':
      return (
        typeof data['sessionId'] === 'string' &&
        typeof data['throughSeq'] === 'number' &&
        isEventArray(data['events']) &&
        Array.isArray(data['components']) &&
        data['components'].every(isComponentSnapshot) &&
        (data['scan'] === undefined || isRegistryScan(data['scan'])) &&
        (data['coverage'] === undefined ||
          (Array.isArray(data['coverage']) && data['coverage'].every(isRuntimeCoverageKey))) &&
        (data['companion'] === undefined || isCompanionState(data['companion']))
      );
    case 'evt':
      return (
        typeof data['sessionId'] === 'string' &&
        typeof data['seq'] === 'number' &&
        isEventArray(data['events'])
      );
    case 'cmd:set':
      return (
        typeof data['id'] === 'string' && data['id'].length > 0 &&
        typeof data['componentId'] === 'string' && data['componentId'].length > 0 &&
        typeof data['path'] === 'string' && data['path'].length > 0 &&
        isJsonValue(data['value'])
      );
    case 'cmd:call':
      return (
        typeof data['id'] === 'string' && data['id'].length > 0 &&
        typeof data['componentId'] === 'string' && data['componentId'].length > 0 &&
        typeof data['method'] === 'string' && data['method'].length > 0 &&
        Array.isArray(data['params']) && data['params'].every(isJsonValue)
      );
    case 'cmd:inspect':
      return (
        typeof data['id'] === 'string' && data['id'].length > 0 &&
        typeof data['componentId'] === 'string' && data['componentId'].length > 0 &&
        typeof data['path'] === 'string' && data['path'].length > 0 &&
        (data['scope'] === undefined ||
          (typeof data['scope'] === 'string' && data['scope'].length > 0))
      );
    case 'cmd:highlight':
      return (
        typeof data['id'] === 'string' && data['id'].length > 0 &&
        typeof data['target'] === 'string' && data['target'].length > 0 &&
        (data['scroll'] === undefined || typeof data['scroll'] === 'boolean') &&
        (data['scope'] === undefined ||
          (typeof data['scope'] === 'string' && data['scope'].length > 0))
      );
    case 'cmd:recapture':
      return (
        typeof data['id'] === 'string' && data['id'].length > 0 &&
        typeof data['componentId'] === 'string' && data['componentId'].length > 0
      );
    case 'cmd:dispatch':
      return (
        typeof data['id'] === 'string' && data['id'].length > 0 &&
        typeof data['name'] === 'string' &&
        data['name'].length > 0 &&
        data['name'].length <= DISPATCH_NAME_MAX_CHARS &&
        isJsonValue(data['params']) &&
        (data['componentId'] === undefined ||
          (typeof data['componentId'] === 'string' && data['componentId'].length > 0)) &&
        (data['self'] === undefined || typeof data['self'] === 'boolean') &&
        (data['targetName'] === undefined ||
          (typeof data['targetName'] === 'string' &&
            data['targetName'].length > 0 &&
            data['targetName'].length <= DISPATCH_NAME_MAX_CHARS))
      );
    case 'cmd:watch':
      // `null` is the documented clear — not an absent field.
      return (
        typeof data['id'] === 'string' && data['id'].length > 0 &&
        (data['componentId'] === null ||
          (typeof data['componentId'] === 'string' && data['componentId'].length > 0))
      );
    case 'cmd:result': {
      if (typeof data['id'] !== 'string' || data['id'].length === 0) return false;
      if (typeof data['ok'] !== 'boolean') return false;
      if (data['value'] !== undefined && !isJsonValue(data['value'])) return false;
      if (data['error'] !== undefined && typeof data['error'] !== 'string') return false;
      if (!data['ok'] && (typeof data['error'] !== 'string' || data['value'] !== undefined)) {
        return false;
      }
      return true;
    }
    default:
      return false;
  }
}
