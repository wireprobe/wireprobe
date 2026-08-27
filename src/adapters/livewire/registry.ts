/**
 * Component registry (spec §2.1, M2 §3) — version-agnostic bookkeeping the
 * adapters feed through injected calls. Owns:
 *
 * - parent/child derivation from DOM containment of `[wire:id]` roots
 *   (never `memo.children` — internal data, off-limits);
 * - document order (roots and children alike);
 * - the DOM census (`wire:id` roots seen vs components registered) the panel
 *   shows as "what was scanned";
 * - live-state capture from the component object / `$wire` — NEVER from the
 *   `wire:snapshot` attribute (hard constraint #4), which is parsed exactly
 *   once per initialization for metadata (names + badges) only;
 * - serialization to protocol `ComponentSnapshot`s.
 *
 * The registry emits nothing itself; adapters emit normalized events around
 * these calls (M2 §4).
 */

import type {
  AlpineScopeForest,
  ComponentSnapshot,
  JsonRecord,
  RegistryScan,
} from '../../protocol';
// Imported from the modules directly, not the barrel: the barrel also exports
// the interaction observer, which type-imports this file, and a registry that
// pulls its own consumer in is a cycle waiting to become a runtime one.
import { alpineScopeName } from '../../shared/alpine/name';
import { resolveScopeElement } from '../../shared/alpine/resolve';
import { elementLabel, scopeSelector } from '../../shared/dom/element-label';
import type { OverlayTarget } from '../../shared/overlay';
import { HIGHLIGHT_ALL } from '../../shared/overlay';
import { serializeState } from '../../shared/serialization';
import { parseSnapshotAttribute, type SnapshotMetadata } from './metadata';

/** The documented surface of a live Livewire component object, plus the
 * `ephemeral` state bag used ONLY as a property-name fallback (see
 * `discoverPropertyNames`). */
export interface LiveComponent {
  id: string;
  name?: unknown;
  el?: Element | null;
  $wire?: unknown;
  ephemeral?: unknown;
}

interface Entry {
  id: string;
  name: string;
  live: LiveComponent;
  /** Metadata-derived top-level property names keying the `$wire` reads. */
  propertyNames: string[];
  badges: Record<string, string>;
  state: JsonRecord;
  parentId: string | null;
  order: number;
  alpine?: AlpineScopeForest;
}

const WIRE_ID_SELECTOR = '[wire\\:id]';

/** Distinct `wire:id` values in the document — the census's DOM half, read
 * without the parentage work a full rescan does. */
function countDomRoots(): number {
  const ids = new Set<string>();
  document.querySelectorAll(WIRE_ID_SELECTOR).forEach((el) => {
    const id = el.getAttribute('wire:id');
    if (id !== null) ids.add(id);
  });
  return ids.size;
}

export interface RegistryHooks {
  /**
   * Existing entries whose parentId changed during a rescan (a child
   * observed before its parent, a keyed re-render moving roots). The owner
   * re-emits their init snapshots so the mirrored tree stays correct —
   * without this, a panel that saw the child first would keep it rootless
   * until the next full sync.
   */
  onReparented?: (ids: string[]) => void;
  /**
   * The census changed. Fired from `rescan`, so both numbers are read at the
   * same instant — the panel never has to compare across sources. A rescan
   * that leaves both numbers alone (the common re-render) fires nothing.
   */
  onScan?: (scan: RegistryScan) => void;
}

export class ComponentRegistry {
  private entries = new Map<string, Entry>();
  /** Last census handed to `onScan` — the dedupe that keeps rescans quiet. */
  private census: RegistryScan = { domRoots: 0, registered: 0 };
  private captureAlpine:
    | ((root: Element, componentId: string) => AlpineScopeForest | undefined)
    | undefined;

  constructor(private readonly hooks: RegistryHooks = {}) {}

  /** Installed by the version-independent page-agent Alpine surface. */
  setAlpineCapture(
    capture: (root: Element, componentId: string) => AlpineScopeForest | undefined,
  ): void {
    this.captureAlpine = capture;
  }

  /**
   * Register a component, or update the existing entry on a duplicate
   * observation — never a duplicate node (M2 §3). Returns true when the id
   * is new (the caller emits `component:init` exactly then). Re-scans.
   */
  observe(live: LiveComponent): boolean {
    if (typeof live.id !== 'string' || live.id.length === 0) return false;
    const existing = this.entries.get(live.id);

    if (existing) {
      existing.live = live;
      if (typeof live.name === 'string' && live.name.length > 0) existing.name = live.name;
      existing.state = captureState(live, existing.propertyNames);
      existing.alpine = this.captureEntryAlpine(existing);
      this.rescan(live.id);
      return false;
    }

    // One-time metadata parse, at initialization only (spec §2.2).
    const meta = parseSnapshotAttribute(live.el?.getAttribute('wire:snapshot'));
    const name =
      typeof live.name === 'string' && live.name.length > 0 ? live.name : (meta?.name ?? live.id);
    const propertyNames = meta?.propertyNames ?? discoverPropertyNames(live);
    const entry: Entry = {
      id: live.id,
      name,
      live,
      propertyNames,
      badges: meta?.badges ?? {},
      state: captureState(live, propertyNames),
      parentId: null,
      order: Number.MAX_SAFE_INTEGER,
    };
    entry.alpine = this.captureEntryAlpine(entry);
    this.entries.set(live.id, entry);
    this.rescan(live.id);
    return true;
  }

  /** Cleanup-driven removal (M2 §3). Returns false when unknown. Re-scans. */
  remove(id: string): boolean {
    const removed = this.entries.delete(id);
    if (removed) this.rescan();
    return removed;
  }

  /** Navigation: the replacement DOM re-enumerates from scratch (M2 §3).
   * Rescans so a page whose replacement has NO components still reports its
   * census — nothing else would run to correct the outgoing page's numbers. */
  clear(): void {
    this.entries.clear();
    this.rescan();
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  /**
   * Current census — what `sync:full` carries authoritatively.
   *
   * Counted FRESH, because the pathological case has no other trigger: a
   * page whose roots never register runs no `observe`, so no rescan ever
   * happens, and a cached census would report zero roots — hiding the exact
   * discovery gap this exists to reveal. Updates silently: the caller is
   * about to transmit the numbers, so firing `onScan` here would only add a
   * redundant event to a deliberately ordered sync path.
   */
  scanCensus(): RegistryScan {
    this.census = { domRoots: countDomRoots(), registered: this.entries.size };
    return { ...this.census };
  }

  ids(): string[] {
    return [...this.entries.keys()];
  }

  roots(): Element[] {
    const roots: Element[] = [];
    for (const entry of this.entries.values()) {
      if (entry.live.el) roots.push(entry.live.el);
    }
    return roots;
  }

  /**
   * Overlay targets for one `cmd:highlight` (M5 §2). Returns element identity
   * only — the overlay draws boxes; it reads no state and mutates nothing.
   * An unknown id yields an empty list, which renders as "nothing highlighted"
   * rather than an error.
   */
  overlayTargets(target: string, scope?: string): OverlayTarget[] {
    // A scope narrows the outline to one `x-data` element INSIDE the named
    // component (M5.2 §3). It is never a sentinel: 'all' plus a scope key
    // would mean "this scope in every component", which is not a thing.
    if (scope !== undefined) {
      const entry = this.entries.get(target);
      const root = entry?.live.el;
      if (!entry || !root) return [];
      const element = resolveScopeElement(root, scope);
      if (!element) return [];
      return [{
        componentId: entry.id,
        name: alpineScopeName(element) ?? scopeSelector(element),
        element,
        // Always tinted: a scope is a leaf as far as the overlay is concerned,
        // and the fill is what makes a small one findable on a busy page.
        isContainer: false,
        order: entry.order,
      }];
    }

    const parents = new Set<string>();
    for (const entry of this.entries.values()) {
      if (entry.parentId !== null) parents.add(entry.parentId);
    }
    const wanted =
      target === HIGHLIGHT_ALL
        ? [...this.entries.values()]
        : [this.entries.get(target)].filter((entry): entry is Entry => entry !== undefined);

    return wanted
      .filter((entry): entry is Entry & { live: { el: Element } } => Boolean(entry.live.el))
      .sort((a, b) => a.order - b.order)
      .map((entry) => ({
        componentId: entry.id,
        name: entry.name,
        element: entry.live.el,
        isContainer: parents.has(entry.id),
        order: entry.order,
      }));
  }

  /** The live root element for one component, or null. The scope-addressed
   * command path resolves against this and nothing else. */
  rootOf(id: string): Element | null {
    return this.entries.get(id)?.live.el ?? null;
  }

  hasAlpine(id: string): boolean {
    return (this.entries.get(id)?.alpine?.count ?? 0) > 0;
  }

  /** Denormalized display name for commit rows; null when unknown. */
  nameOf(id: string): string | null {
    return this.entries.get(id)?.name ?? null;
  }

  /**
   * Per-commit metadata refresh from a response snapshot observed via the
   * documented hook (spec §2.2). Names/badges replace wholesale — badges may
   * lag between commits; they are hints, not state.
   */
  applyResponseMetadata(id: string, meta: SnapshotMetadata): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.propertyNames = meta.propertyNames;
    entry.badges = meta.badges;
    if (meta.name !== null && !(typeof entry.live.name === 'string' && entry.live.name)) {
      entry.name = meta.name;
    }
  }

  /**
   * Re-read live values from `$wire` (after a successful commit, M2 §3) and
   * return the refreshed snapshot — null when the component disappeared
   * during the commit (the caller then omits it; cleanup owns removal).
   */
  /**
   * What a reactive watch has to read to subscribe to this component's state:
   * the same property names and the same `$wire.$get` the capture uses. Null
   * when the component is gone, or has no readable `$wire`.
   *
   * Two runtime properties this rests on, both pinned in
   * `e2e/specs/runtime-pins.spec.ts` rather than assumed: `$wire.$get` reads
   * THROUGH the reactive proxy (or the effect would subscribe to nothing and
   * report nothing, silently), and a component's reactive object keeps its
   * identity across a commit (or the subscription would be left holding a
   * detached object). ADR-0009 §4.
   */
  stateReader(id: string): { names: string[]; read: (name: string) => unknown } | null {
    const entry = this.entries.get(id);
    if (!entry) return null;
    const read = wireReader(entry.live);
    return read ? { names: entry.propertyNames, read } : null;
  }

  refreshState(id: string): ComponentSnapshot | null {
    const entry = this.entries.get(id);
    if (!entry) return null;
    entry.state = captureState(entry.live, entry.propertyNames);
    entry.alpine = this.captureEntryAlpine(entry);
    return this.snapshotOf(id);
  }

  /**
   * Replace one component's Alpine forest. A count-zero forest is returned
   * only when a previously present forest disappeared, allowing the panel to
   * clear it without paying empty events for ordinary non-Alpine components.
   */
  refreshAlpine(id: string): AlpineScopeForest | null {
    const entry = this.entries.get(id);
    if (!entry) return null;
    const hadAlpine = entry.alpine !== undefined;
    entry.alpine = this.captureEntryAlpine(entry);
    if (entry.alpine) return entry.alpine;
    return hadAlpine ? { count: 0, scopes: [], degraded: 'none' } : null;
  }

  snapshotOf(id: string): ComponentSnapshot | null {
    const entry = this.entries.get(id);
    if (!entry) return null;
    const descriptor = entry.live.el ? elementLabel(entry.live.el) : undefined;
    return {
      id: entry.id,
      name: entry.name,
      parentId: entry.parentId,
      order: entry.order,
      state: entry.state,
      badges: entry.badges,
      ...(descriptor !== undefined ? { descriptor } : {}),
      ...(entry.alpine !== undefined ? { alpine: entry.alpine } : {}),
    };
  }

  /** Current registry in document order — the `sync:full` components array. */
  snapshots(): ComponentSnapshot[] {
    // A fresh sync must carry current Alpine state even if no recent
    // interaction/morph trigger occurred while the panel was closed.
    for (const entry of this.entries.values()) {
      entry.alpine = this.captureEntryAlpine(entry);
    }
    return [...this.entries.values()]
      .sort((a, b) => a.order - b.order)
      .map((entry) => this.snapshotOf(entry.id)!);
  }

  /**
   * Recompute parentage and document order from the live DOM. Runs after
   * every registration/removal so both stay correct through re-renders
   * (M2 §3). `parentId` only ever references a CURRENT registry member —
   * a containing `[wire:id]` root that is not (yet) registered reads as
   * null until its own observation triggers the next rescan.
   *
   * `excludeFromReparented` suppresses the notification for the entry whose
   * own observation caused the rescan — its snapshot is emitted fresh anyway.
   */
  rescan(excludeFromReparented?: string): void {
    const order = new Map<string, number>();
    document.querySelectorAll(WIRE_ID_SELECTOR).forEach((el, index) => {
      const id = el.getAttribute('wire:id');
      if (id !== null && !order.has(id)) order.set(id, index);
    });
    // order.size is countDomRoots() by construction — distinct ids, which a
    // mid-morph duplicate node must not inflate.
    this.notifyScan({ domRoots: order.size, registered: this.entries.size });

    const reparented: string[] = [];
    for (const entry of this.entries.values()) {
      entry.order = order.get(entry.id) ?? Number.MAX_SAFE_INTEGER;
      const parentId = this.findParentId(entry.live.el ?? null, entry.id);
      if (parentId !== entry.parentId) {
        entry.parentId = parentId;
        if (entry.id !== excludeFromReparented) reparented.push(entry.id);
      }
    }
    if (reparented.length > 0) this.hooks.onReparented?.(reparented);
  }

  private notifyScan(next: RegistryScan): void {
    if (next.domRoots === this.census.domRoots && next.registered === this.census.registered) {
      return;
    }
    this.census = next;
    this.hooks.onScan?.({ ...next });
  }

  /** Nearest containing ancestor root with a different wire:id (M2 §3). */
  private findParentId(el: Element | null, ownId: string): string | null {
    let ancestor = el?.parentElement?.closest(WIRE_ID_SELECTOR) ?? null;
    while (ancestor) {
      const id = ancestor.getAttribute('wire:id');
      if (id !== null && id !== ownId && this.entries.has(id)) return id;
      ancestor = ancestor.parentElement?.closest(WIRE_ID_SELECTOR) ?? null;
    }
    return null;
  }

  private captureEntryAlpine(entry: Entry): AlpineScopeForest | undefined {
    if (!entry.live.el || !this.captureAlpine) return undefined;
    try {
      return this.captureAlpine(entry.live.el, entry.id);
    } catch {
      return undefined;
    }
  }
}

/** Live values come from the component object / `$wire` only. A property
 * whose read throws is omitted — never an error, never a blocked capture.
 *
 * Reads go through `$wire.$get(name)` (a documented, local reactive read):
 * the $wire proxy resolves its ALIASES before state, so direct `$wire[name]`
 * access on a property named `id`, `get`, `set`, `call`, `el`, `on`, … would
 * capture Livewire's helper instead of the value. Direct access remains only
 * as the fallback when `$get` is absent. */
function captureState(live: LiveComponent, propertyNames: string[]): JsonRecord {
  const read = wireReader(live);
  if (!read) return {};
  // Null prototype: a property literally named `__proto__` must become an
  // own key, not a prototype assignment that vanishes from the JSON.
  const raw: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const name of propertyNames) {
    try {
      raw[name] = read(name);
    } catch {
      // hostile/broken proxy read — omit this property
    }
  }
  return serializeState(raw);
}

/**
 * The one way this codebase reads a Livewire property, shared by the capture
 * above and by the reactive watch — which must subscribe to exactly the reads
 * the capture performs, or it would watch something other than what it shows.
 *
 * Returns null when there is no usable `$wire`.
 */
export function wireReader(live: LiveComponent): ((name: string) => unknown) | null {
  const wire = live.$wire;
  if (typeof wire !== 'object' || wire === null) return null;
  const record = wire as Record<string, unknown>;
  let getter: unknown;
  try {
    getter = record['$get'];
  } catch {
    getter = undefined;
  }
  return typeof getter === 'function'
    ? (name: string) => (getter as (property: string) => unknown).call(wire, name)
    : (name: string) => record[name];
}

/**
 * Property-name fallback when the one-time metadata parse failed (M2 §2:
 * malformed metadata degrades to no badges but must never block state
 * capture). `$wire` is a non-enumerable proxy, so the only name source left
 * is the component's `ephemeral` state bag — an internal surface, read
 * defensively for KEYS only (values still flow through `$get`); if it ever
 * disappears the component simply stays stateless until its first commit
 * response supplies names.
 */
function discoverPropertyNames(live: LiveComponent): string[] {
  try {
    if (isRecordLike(live.ephemeral)) return Object.keys(live.ephemeral);
  } catch {
    // hostile getter — fall through
  }
  return [];
}

const isRecordLike = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
