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
const LABEL_MAX_CHARS = 160;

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

const safeAttribute = (element: Element, name: string): string => {
  try {
    return element.getAttribute(name) ?? '';
  } catch {
    return '';
  }
};

export function alpineElementLabel(element: Element): string {
  let tag = 'element';
  let id = '';
  let classes = '';
  try {
    tag = element.tagName.toLowerCase() || tag;
    const rawId = safeAttribute(element, 'id').trim();
    if (rawId) id = `#${rawId.replace(/\s+/g, '-')}`;
    const rawClasses = safeAttribute(element, 'class').trim();
    if (rawClasses) {
      classes = `.${rawClasses.split(/\s+/).filter(Boolean).slice(0, 3).join('.')}`;
    }
  } catch {
    // The bounded fallback label is enough for a hostile element wrapper.
  }
  return `${tag}${id}${classes}`.slice(0, LABEL_MAX_CHARS);
}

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

function labelProjection(scopes: readonly AlpineScopeSnapshot[]): AlpineScopeSnapshot[] {
  return scopes.map(({ componentId, index, parentScope, label, size, unreadKeys }) => ({
    componentId,
    index,
    parentScope,
    label,
    size,
    ...(unreadKeys !== undefined ? { unreadKeys } : {}),
  }));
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
      label: alpineElementLabel(element),
      size: Number.isFinite(size) ? size : 0,
      data: materialized.data,
      ...(materialized.unreadKeys > 0 ? { unreadKeys: materialized.unreadKeys } : {}),
    };
  });

  const maxBytes = options.componentMaxBytes ?? ALPINE_COMPONENT_MAX_BYTES;
  const full: AlpineScopeForest = { count: scopes.length, scopes, degraded: 'none' };
  if (approximateJsonBytes(full) <= maxBytes) return full;

  const labels: AlpineScopeForest = {
    count: scopes.length,
    scopes: labelProjection(scopes),
    degraded: 'labels',
  };
  if (approximateJsonBytes(labels) <= maxBytes) return labels;
  return { count: scopes.length, scopes: [], degraded: 'count' };
}
