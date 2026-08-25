/** Passive, proxy-aware Alpine scope capture (M4 §6a). */

import {
  ALPINE_WIRE_MARKER,
  type AlpineScopeForest,
  type AlpineScopeSnapshot,
  type AlpineWireMarker,
  type JsonRecord,
  type JsonValue,
} from '../../protocol';
import { approximateJsonBytes } from '../buffer/ring-buffer';
import { elementLabel } from '../dom/element-label';
import { joinPath, serializeState } from '../serialization';

export const ALPINE_SCOPE_MATERIALIZATION_BUDGET_MS = 10;
export const ALPINE_COMPONENT_MAX_BYTES = 32 * 1024;

/** Pinned Alpine 3.15.12 magic surface. `$wire` is represented separately. */
export const ALPINE_MAGIC_NAMES = new Set([
  '$anchor',
  '$data',
  '$dispatch',
  '$el',
  '$focus',
  '$id',
  '$js',
  '$nextTick',
  '$persist',
  '$queryString',
  '$refs',
  '$root',
  '$store',
  '$watch',
  '$wire',
]);

const WIRE_ID_SELECTOR = '[wire\\:id]';
const X_DATA_SELECTOR = '[x-data]';

export interface AlpineRuntime {
  $data?: (element: Element) => unknown;
}

export interface AlpineCaptureOptions {
  monotonicNow?: () => number;
  materializationBudgetMs?: number;
  componentMaxBytes?: number;
}

const unsupportedRead = (key: string): JsonValue => ({
  __lw_stub: true,
  type: 'unknown',
  size: 0,
  path: joinPath('', key),
  reason: 'unsupported',
  preview: 'property read failed',
});

const wireMarker = (componentId: string): AlpineWireMarker => ({
  [ALPINE_WIRE_MARKER]: 'wire',
  componentId,
});

function ownedScopeElements(root: Element): Element[] {
  let candidates: Element[] = [];
  try {
    if (root.matches(X_DATA_SELECTOR)) candidates.push(root);
    candidates = [...candidates, ...root.querySelectorAll(X_DATA_SELECTOR)];
  } catch {
    return [];
  }
  return candidates.filter((element) => {
    try {
      return element.closest(WIRE_ID_SELECTOR) === root;
    } catch {
      return false;
    }
  });
}

function proxyKeys(value: unknown): string[] {
  if ((typeof value !== 'object' || value === null) && typeof value !== 'function') return [];
  try {
    const seen = new Set<string>();
    const keys: string[] = [];
    for (const key of Reflect.ownKeys(value as object)) {
      if (typeof key !== 'string' || seen.has(key)) continue;
      seen.add(key);
      keys.push(key);
    }
    return keys;
  } catch {
    return [];
  }
}

function materializeScope(
  proxy: unknown,
  componentId: string,
  monotonicNow: () => number,
  budgetMs: number,
): { data: JsonRecord; unreadKeys: number } {
  const raw: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  // The binding is the useful Livewire↔Alpine fact. Never recurse `$wire`.
  raw['$wire'] = wireMarker(componentId);

  const keys = proxyKeys(proxy).filter((key) => !ALPINE_MAGIC_NAMES.has(key));
  const startedAt = monotonicNow();
  let unreadKeys = 0;
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index]!;
    if (monotonicNow() - startedAt >= budgetMs) {
      unreadKeys = keys.length - index;
      break;
    }
    try {
      raw[key] = (proxy as Record<string, unknown>)[key];
    } catch {
      raw[key] = unsupportedRead(key);
    }
    // A single synchronous getter cannot be interrupted, but once it returns
    // the remaining reads are shed immediately if it exhausted the budget.
    if (monotonicNow() - startedAt >= budgetMs && index + 1 < keys.length) {
      unreadKeys = keys.length - index - 1;
      break;
    }
  }
  return { data: serializeState(raw), unreadKeys };
}

/** The scope minus its values — label, structure and measured size survive. */
function withoutData({
  componentId,
  index,
  parentScope,
  label,
  size,
  unreadKeys,
}: AlpineScopeSnapshot): AlpineScopeSnapshot {
  return {
    componentId,
    index,
    parentScope,
    label,
    size,
    ...(unreadKeys !== undefined ? { unreadKeys } : {}),
  };
}

/**
 * Capture every x-data scope owned by `root`. Undefined means there is no
 * in-boundary scope and therefore no optional snapshot field at all.
 */
export function captureAlpineScopes(
  root: Element,
  componentId: string,
  alpine: AlpineRuntime | null | undefined,
  options: AlpineCaptureOptions = {},
): AlpineScopeForest | undefined {
  if (typeof alpine?.$data !== 'function') return undefined;
  const elements = ownedScopeElements(root);
  if (elements.length === 0) return undefined;

  const monotonicNow =
    options.monotonicNow ??
    (typeof performance !== 'undefined' ? () => performance.now() : () => Date.now());
  const budgetMs = Math.max(
    0,
    options.materializationBudgetMs ?? ALPINE_SCOPE_MATERIALIZATION_BUDGET_MS,
  );
  const elementIndexes = new Map<Element, number>();
  elements.forEach((element, index) => elementIndexes.set(element, index));

  const scopes = elements.map((element, index): AlpineScopeSnapshot => {
    let parentScope: number | null = null;
    try {
      let ancestor = element.parentElement?.closest(X_DATA_SELECTOR) ?? null;
      while (ancestor) {
        const parentIndex = elementIndexes.get(ancestor);
        if (parentIndex !== undefined) {
          parentScope = parentIndex;
          break;
        }
        ancestor = ancestor.parentElement?.closest(X_DATA_SELECTOR) ?? null;
      }
    } catch {
      parentScope = null;
    }

    let proxy: unknown;
    try {
      proxy = alpine.$data!(element);
    } catch {
      proxy = null;
    }
    const materialized = materializeScope(proxy, componentId, monotonicNow, budgetMs);
    const size = approximateJsonBytes(materialized.data);
    return {
      componentId,
      index,
      parentScope,
      label: elementLabel(element),
      size: Number.isFinite(size) ? size : 0,
      data: materialized.data,
      ...(materialized.unreadKeys > 0 ? { unreadKeys: materialized.unreadKeys } : {}),
    };
  });

  const maxBytes = options.componentMaxBytes ?? ALPINE_COMPONENT_MAX_BYTES;
  const full: AlpineScopeForest = { count: scopes.length, scopes, degraded: 'none' };
  const fullBytes = approximateJsonBytes(full);
  if (fullBytes <= maxBytes) return full;

  /**
   * Over budget: shed data LARGEST FIRST, one scope at a time, and stop the
   * moment the rest fits. The old all-or-nothing fallback made one fat scope
   * cost every sibling its values; here a 20 KB scope pays for itself and the
   * small ones around it survive.
   *
   * Largest-first is also least-lossy in a nested forest: `Alpine.$data`
   * returns the MERGED scope, so a deep scope repeats its ancestors' keys and
   * is the most redundant thing in the tree, not the most informative.
   *
   * The running total is arithmetic on the per-scope `size` values — which
   * are exactly the byte counts of the data being removed — rather than a
   * re-measure per candidate. Re-measuring would be O(n²) `JSON.stringify`
   * over the whole forest, on the page's own main thread, at capture time.
   * The estimate is confirmed by one real measurement below.
   */
  const shed = new Set<number>();
  let remaining = fullBytes;
  for (const scope of [...scopes].sort((a, b) => b.size - a.size)) {
    if (remaining <= maxBytes) break;
    shed.add(scope.index);
    remaining -= scope.size;
  }

  const project = (): AlpineScopeSnapshot[] =>
    scopes.map((scope) => (shed.has(scope.index) ? withoutData(scope) : scope));

  if (shed.size < scopes.length) {
    const partial: AlpineScopeForest = {
      count: scopes.length,
      scopes: project(),
      degraded: 'partial',
    };
    // Arithmetic said it fits; this is the measurement that decides.
    if (approximateJsonBytes(partial) <= maxBytes) return partial;
    for (const scope of scopes) shed.add(scope.index);
  }

  const labels: AlpineScopeForest = {
    count: scopes.length,
    scopes: project(),
    degraded: 'labels',
  };
  if (approximateJsonBytes(labels) <= maxBytes) return labels;
  return { count: scopes.length, scopes: [], degraded: 'count' };
}
