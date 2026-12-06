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
import { scopeSelector } from '../dom/element-label';
import { joinPath, serializeState } from '../serialization';
import { scopeKeyFor } from './identity';
import { alpineScopeName } from './name';

export const ALPINE_SCOPE_MATERIALIZATION_BUDGET_MS = 10;
export const ALPINE_COMPONENT_MAX_BYTES = 32 * 1024;

/**
 * Per-property caps tried, in order, when a forest overflows the component
 * budget — each one below the 10 KB serialization default. The rungs are
 * coarse on purpose: every extra rung is another full re-serialization on the
 * page's main thread, and the difference between 512 B and 400 B of a capped
 * array is nothing a reader would notice.
 */
export const VALUE_CAP_LADDER = [2 * 1024, 512, 128] as const;

/** Alpine's magic surface, read from the pinned bundles. Identical in Alpine
 * 3.15.12 (Livewire 3.8.12) and 3.17.6 (Livewire 3.8.13 and 4.4.11) —
 * re-verified at the 2026-12-06 re-pin. `$wire` is represented separately. */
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
export const X_DATA_SELECTOR = '[x-data]';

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

/**
 * Every `x-data` element the component owns, in DOM order. Exported because
 * the command path re-runs exactly this enumeration to resolve a scope key
 * back to an element (ADR-0005 §2) — a second, subtly different walk would
 * mean a key could resolve on one path and not the other.
 */
export function ownedScopeElements(root: Element): Element[] {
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

/**
 * Alpine's `$data` returns a MERGE proxy: it reads its own and its inherited
 * keys fine, but `Object.keys` on it is empty, so enumeration has to go
 * through `Reflect.ownKeys` on the prototype chain instead.
 *
 * Pinned against the shipped runtime by
 * `e2e/specs/runtime-pins.spec.ts` ("returns a merge proxy that enumerates
 * EMPTY"), both lanes — ADR-0009 §4, because there is nothing to feature-test
 * here and a comment asserting it is exactly what that decision forbids.
 */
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

/**
 * Reads every key once and returns the RAW record. Serialization is the
 * caller's job precisely so the forest can be re-serialized at a tighter
 * per-property cap without re-reading a single property — re-reading would
 * run the page's `x-data` getters again, which is the one cost that must be
 * incurred exactly once per capture.
 */
function materializeScope(
  proxy: unknown,
  componentId: string,
  monotonicNow: () => number,
  budgetMs: number,
): { raw: Record<string, unknown>; unreadKeys: number } {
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
  return { raw, unreadKeys };
}

/** The scope minus its values — label, structure and measured size survive. */
function withoutData({
  componentId,
  index,
  key,
  parentScope,
  label,
  name,
  size,
  unreadKeys,
}: AlpineScopeSnapshot): AlpineScopeSnapshot {
  return {
    componentId,
    index,
    key,
    parentScope,
    label,
    ...(name !== undefined ? { name } : {}),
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

  interface ScopeFrame {
    raw: Record<string, unknown>;
    unreadKeys: number;
    parentScope: number | null;
    inheritedKeys?: number;
    base: Omit<AlpineScopeSnapshot, 'data' | 'unreadKeys' | 'inheritedKeys'>;
  }

  const frames: ScopeFrame[] = elements.map((element, index): ScopeFrame => {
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
    const { raw, unreadKeys } = materializeScope(proxy, componentId, monotonicNow, budgetMs);
    const size = approximateJsonBytes(serializeState(raw));
    const name = alpineScopeName(element);
    return {
      raw,
      unreadKeys,
      parentScope,
      base: {
        componentId,
        index,
        // Minted on first sight and never again, so this scope keeps the same
        // address for as long as its element lives (ADR-0005 §1).
        key: scopeKeyFor(element),
        parentScope,
        label: scopeSelector(element),
        ...(name !== undefined ? { name } : {}),
        // Always the size of the WHOLE merged scope at the default cap: "20 KB"
        // has to mean what this scope really costs, not what is left of it
        // after inheritance is factored out or a cap is tightened.
        size: Number.isFinite(size) ? size : 0,
      },
    };
  });

  /**
   * INHERITANCE IS NOT CONTENT. `Alpine.$data(el)` returns the MERGED scope,
   * so a nested scope repeats every key of every ancestor — on a deep form
   * the same collections are counted three or four times, and the panel
   * showed them that many times too. Each scope therefore carries only what
   * it ADDS, and says how many keys it inherited and from where.
   *
   * A key counts as inherited only when the parent holds the IDENTICAL value
   * (`===`: by value for scalars, by reference for objects, which is what
   * Alpine's merged read returns). Anything else — a shadowed key, a parent
   * whose read was cut short by the time budget, a runtime that hands back a
   * fresh wrapper per read — stays own. The failure mode is keeping a
   * duplicate, never hiding a difference.
   */
  for (const frame of frames) {
    const parent = frame.parentScope === null ? undefined : frames[frame.parentScope];
    if (parent === undefined) continue;
    const own: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    let inherited = 0;
    for (const key of Object.keys(frame.raw)) {
      // `$wire` is minted per scope, so identity never matches — but it is
      // the same binding by construction within one component.
      const isInherited =
        key in parent.raw && (key === '$wire' || parent.raw[key] === frame.raw[key]);
      if (!isInherited) {
        own[key] = frame.raw[key];
        continue;
      }
      // Deduped, but NOT counted: `$wire` is a binding marker, not a key the
      // author wrote, and the panel renders it once for the whole component
      // rather than per scope. Counting it gave every child of a bare `x-data`
      // wrapper a "1 inherited" link that revealed nothing when opened —
      // field-reported 2026-08-26.
      if (key !== '$wire') inherited += 1;
    }
    frame.raw = own;
    frame.inheritedKeys = inherited;
  }

  /** The forest re-serialized with a tighter per-property cap. Keys, types
   * and scalars survive every cap; only oversized values become stubs. */
  const scopesAt = (maxPropertyBytes?: number): AlpineScopeSnapshot[] =>
    frames.map((frame) => ({
      ...frame.base,
      data: serializeState(
        frame.raw,
        maxPropertyBytes === undefined ? {} : { maxPropertyBytes },
      ),
      ...(frame.unreadKeys > 0 ? { unreadKeys: frame.unreadKeys } : {}),
      ...(frame.inheritedKeys !== undefined && frame.inheritedKeys > 0
        ? { inheritedKeys: frame.inheritedKeys }
        : {}),
    }));

  const scopes = scopesAt();

  const maxBytes = options.componentMaxBytes ?? ALPINE_COMPONENT_MAX_BYTES;
  const full: AlpineScopeForest = { count: scopes.length, scopes, degraded: 'none' };
  const fullBytes = approximateJsonBytes(full);
  if (fullBytes <= maxBytes) return full;

  /**
   * FIRST spend the budget on structure, never on keys.
   *
   * A scope is large because it holds a few big collections, not because it
   * holds many facts — so tighten the PER-PROPERTY cap and let the oversized
   * values become the stubs the panel already renders as
   * `[array capped — 121 items]`. Every key, every type and every scalar
   * survives at every rung, which is the part a developer actually reads:
   * `is_published: false` is worth more than the 17th element of `countries`.
   *
   * Only if even the tightest cap will not fit does the scope-level shedding
   * below start taking whole scopes away.
   */
  for (const cap of VALUE_CAP_LADDER) {
    const tightened: AlpineScopeForest = {
      count: scopes.length,
      scopes: scopesAt(cap),
      degraded: 'none',
      valueCapBytes: cap,
    };
    if (approximateJsonBytes(tightened) <= maxBytes) return tightened;
  }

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
  const tightest = VALUE_CAP_LADDER[VALUE_CAP_LADDER.length - 1]!;
  const capped = scopesAt(tightest);
  const shed = new Set<number>();
  let remaining = approximateJsonBytes({ count: capped.length, scopes: capped, degraded: 'none' });
  for (const scope of [...capped].sort((a, b) => b.size - a.size)) {
    if (remaining <= maxBytes) break;
    shed.add(scope.index);
    remaining -= approximateJsonBytes(scope.data);
  }

  const project = (): AlpineScopeSnapshot[] =>
    capped.map((scope) => (shed.has(scope.index) ? withoutData(scope) : scope));

  if (shed.size < scopes.length) {
    const partial: AlpineScopeForest = {
      count: scopes.length,
      scopes: project(),
      degraded: 'partial',
      valueCapBytes: tightest,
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
