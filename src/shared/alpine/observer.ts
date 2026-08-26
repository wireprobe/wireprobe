/**
 * Version-independent interaction observer (M4 §6b/§6d; extended in M5.1 §1
 * and ADR-0007). It derives a bounded DOM-declared name set, never patches
 * host prototypes, and uses the same passive listener for three things: the
 * debounced Alpine scope refresh, CustomEvent timeline rows, and — for the ONE
 * component the panel currently watches — a debounced re-read of live Livewire
 * state.
 *
 * Both refresh paths are now bounded by the SAME thing: the one component the
 * panel has selected (ADR-0008). Alpine capture keeps its `hasAlpine` gate on
 * top of that, because a component with no `x-data` has nothing to capture;
 * the state re-read has only the watch, because a Livewire form with no Alpine
 * on it is exactly the case that had no observer at all before M5.1.
 *
 * The watched component gets a SECOND trigger the DOM cannot declare: a
 * reactive subscription to its Livewire state (`LiveStateWatcher`), which
 * fires on the write itself rather than on something the write happened to
 * cause. It feeds the same debounce, so the two never double-emit.
 */

import {
  alpineScopes,
  componentState,
  domEvent,
  type NormalizedEvent,
} from '../../protocol';
import type { ComponentRegistry } from '../../adapters/livewire/registry';
import { serializeProperty } from '../serialization';
import { elementLabel } from '../dom/element-label';
import { LiveStateWatcher, type AlpineEffectRuntime } from './state-watch';

export const ALPINE_OBSERVED_NAME_LIMIT = 64;
export const ALPINE_REFRESH_DEBOUNCE_MS = 50;
export const DOM_EVENT_DETAIL_MAX_BYTES = 4 * 1024;
export const DOM_EVENT_WINDOW_MS = 1_000;
export const DOM_EVENT_MAX_PER_WINDOW = 100;

const WIRE_ID_SELECTOR = '[wire\\:id]';
/** `model` is absent deliberately: `wire:model` is handled by its own branch
 * in `deriveObservedNames`, which `continue`s before this set is consulted. */
const NON_EVENT_WIRE_DIRECTIVES = new Set([
  'id', 'snapshot', 'initial-data', 'key', 'loading', 'target',
  'dirty', 'offline', 'ignore', 'replace', 'transition', 'navigate', 'poll',
  'init', 'cloak', 'stream', 'show', 'text',
]);

export interface AlpineObserverOptions {
  /** Where the reactive watch finds Alpine. Injected so a test can supply a
   * fake, and read lazily because Alpine can boot after the agent installs. */
  alpine?: () => AlpineEffectRuntime | null | undefined;
  epochNow?: () => number;
  monotonicNow?: () => number;
  refreshDebounceMs?: number;
  observedNameLimit?: number;
  emissionWindowMs?: number;
  emissionMaxPerWindow?: number;
  setTimer?: (callback: () => void, delay: number) => number;
  clearTimer?: (timer: number) => void;
}

export interface ObservedNames {
  timeline: string[];
  refresh: string[];
}

const eventName = (raw: string): string | null => {
  const name = raw.split('.')[0]?.trim() ?? '';
  return name.length > 0 && name.length <= 64 && !/\s/.test(name) ? name : null;
};

function ownedElements(root: Element): Element[] {
  let descendants: Element[] = [];
  try {
    descendants = [root, ...root.querySelectorAll('*')];
  } catch {
    return [];
  }
  return descendants.filter((element) => {
    try {
      return element.closest(WIRE_ID_SELECTOR) === root;
    } catch {
      return false;
    }
  });
}

export function deriveObservedNames(
  roots: readonly Element[],
  limit = ALPINE_OBSERVED_NAME_LIMIT,
): ObservedNames {
  const timeline = new Set<string>();
  const refresh = new Set<string>();
  for (const root of roots) {
    for (const element of ownedElements(root)) {
      let attributes: Attr[] = [];
      try {
        attributes = [...element.attributes];
      } catch {
        continue;
      }
      for (const attribute of attributes) {
        const attr = attribute.name;
        // A bound input is the trigger for BOTH refresh paths and a timeline
        // name for neither: a keystroke is not a timeline event.
        if (
          attr === 'x-model' ||
          attr.startsWith('x-model.') ||
          attr === 'wire:model' ||
          attr.startsWith('wire:model.')
        ) {
          refresh.add('input');
          refresh.add('change');
          continue;
        }
        let candidate: string | null = null;
        if (attr.startsWith('x-on:')) candidate = eventName(attr.slice(5));
        else if (attr.startsWith('@')) candidate = eventName(attr.slice(1));
        else if (attr.startsWith('wire:')) {
          const directive = attr.slice(5).split('.')[0] ?? '';
          if (!NON_EVENT_WIRE_DIRECTIVES.has(directive)) candidate = eventName(attr.slice(5));
        }
        if (candidate) {
          timeline.add(candidate);
          refresh.add(candidate);
        }
      }
    }
  }
  const boundedTimeline = [...timeline].slice(0, limit);
  const boundedRefresh = [...refresh].slice(0, limit);
  return { timeline: boundedTimeline, refresh: boundedRefresh };
}

function eventElement(event: Event): Element | null {
  try {
    const target = event.target;
    if (target instanceof Element) return target;
    if (target instanceof Node) return target.parentElement;
  } catch {
    // Cross/host realm wrapper — no attribution is safer than guessing.
  }
  return null;
}

export class AlpineInteractionObserver {
  private listeners = new Map<string, (event: Event) => void>();
  private timelineNames = new Set<string>();
  private refreshTimers = new Map<string, number>();
  /** The single component the panel is watching, or null (M5.1 §1). */
  private watchedId: string | null = null;
  /**
   * The reactive half of the same watch (ADR-0007). Interaction triggers see
   * what the DOM declares; this sees the writes nothing declares — a widget
   * behind `wire:ignore` calling `$wire.set(name, value, false)`. Both feed
   * the SAME debounce and the same re-read, so a component covered by both
   * still produces one `component:state`, not two.
   */
  private readonly stateWatcher: LiveStateWatcher;
  /** One timer, not a map: at most one component is ever watched. */
  private stateTimer: number | undefined;
  private windowStartedAt: number;
  private emittedInWindow = 0;
  private dropped = 0;
  private readonly epochNow: () => number;
  private readonly monotonicNow: () => number;
  private readonly setTimer: (callback: () => void, delay: number) => number;
  private readonly clearTimer: (timer: number) => void;

  constructor(
    private readonly registry: ComponentRegistry,
    private readonly emit: (event: NormalizedEvent) => void,
    private readonly options: AlpineObserverOptions = {},
  ) {
    this.epochNow = options.epochNow ?? (() => Date.now());
    this.monotonicNow =
      options.monotonicNow ??
      (typeof performance !== 'undefined' ? () => performance.now() : () => Date.now());
    this.setTimer = options.setTimer ?? ((callback, delay) => window.setTimeout(callback, delay));
    this.clearTimer = options.clearTimer ?? ((timer) => window.clearTimeout(timer));
    this.windowStartedAt = this.monotonicNow();
    const alpine =
      options.alpine ??
      (() => (window as { Alpine?: AlpineEffectRuntime }).Alpine);
    this.stateWatcher = new LiveStateWatcher(
      alpine,
      (componentId) => this.registry.stateReader(componentId),
      (componentId) => this.markForStateReread(componentId),
    );
  }

  install(): void {
    this.rescan();
    document.addEventListener('livewire:initialized', () => {
      this.refreshAll();
      this.rescan();
    }, { once: true });
  }

  dispose(): void {
    for (const [name, listener] of this.listeners) {
      document.removeEventListener(name, listener, true);
    }
    this.listeners.clear();
    for (const timer of this.refreshTimers.values()) this.clearTimer(timer);
    this.refreshTimers.clear();
    this.setWatched(null);
    this.stateWatcher.dispose();
  }

  /**
   * Point the state re-read at one component, or clear it with `null`. A new
   * id REPLACES the previous one — the at-most-one rule lives here, not in
   * panel discipline — and any re-read still pending for the old id is
   * dropped with it.
   */
  setWatched(componentId: string | null): void {
    if (this.stateTimer !== undefined) {
      this.clearTimer(this.stateTimer);
      this.stateTimer = undefined;
    }
    for (const timer of this.refreshTimers.values()) this.clearTimer(timer);
    this.refreshTimers.clear();
    this.watchedId = componentId;
    this.stateWatcher.watch(componentId);
    // Selecting a component IS the request to see it: read it now rather than
    // leave the pane on whatever the last trigger left behind. This is what
    // makes narrowing the other triggers safe (ADR-0008), and it is also the
    // baseline the reactive watch cannot supply — its first run subscribes
    // and deliberately reports nothing, so without this a write that landed
    // before the watch settled would never reach the pane.
    //
    // ONE call covers both halves: `refreshState` re-captures the component's
    // Alpine forest too, and the `component:state` snapshot carries it, so
    // calling `refresh()` as well would evaluate every `x-data` getter twice
    // per selection — the exact cost ADR-0008 exists to remove.
    if (componentId !== null) this.rereadState(componentId);
  }

  /** True where the reactive watch is installed rather than only interaction
   * triggers — the freshness the panel may claim depends on it. */
  get reactiveWatchAvailable(): boolean {
    return this.stateWatcher.available;
  }

  /** Update listeners after registry or morph changes. */
  rescan(): void {
    const names = deriveObservedNames(
      this.registry.roots(),
      this.options.observedNameLimit ?? ALPINE_OBSERVED_NAME_LIMIT,
    );
    this.timelineNames = new Set(names.timeline);
    const wanted = new Set(names.refresh);
    for (const [name, listener] of this.listeners) {
      if (wanted.has(name)) continue;
      document.removeEventListener(name, listener, true);
      this.listeners.delete(name);
    }
    for (const name of wanted) {
      if (this.listeners.has(name)) continue;
      const listener = (event: Event): void => this.onEvent(event);
      document.addEventListener(name, listener, { capture: true, passive: true });
      this.listeners.set(name, listener);
    }
  }

  observe(event: NormalizedEvent): void {
    switch (event.type) {
      case 'component:init':
        this.rescan();
        break;
      case 'component:destroy':
        // Its effect can never fire again; drop it rather than let the map
        // grow for the life of the page.
        this.stateWatcher.forget(event.componentId);
        this.rescan();
        break;
      case 'page:navigated':
        // The registry re-enumerates from scratch, so every subscription is
        // to state that no longer exists.
        this.stateWatcher.dispose();
        this.rescan();
        break;
      case 'morph:done':
        this.rescan();
        // Same bound as interaction: a morph in a component nobody is looking
        // at re-captures nothing, and selecting it captures it fresh.
        if (event.componentId === this.watchedId) this.markForRefresh(event.componentId);
        break;
      default:
        break;
    }
  }

  refreshAll(): void {
    for (const id of this.registry.ids()) this.refresh(id);
  }

  private onEvent(event: Event): void {
    try {
      const target = eventElement(event);
      const root = target?.closest(WIRE_ID_SELECTOR) ?? null;
      const componentId = root?.getAttribute('wire:id') ?? null;
      if (!componentId) return;

      // Refreshes are for the component on screen. The timeline is not: a
      // `dom:event` row is history, and history does not depend on what the
      // reader happens to have selected when it happens (ADR-0008).
      if (componentId === this.watchedId) {
        this.markForStateReread(componentId);
        if (this.registry.hasAlpine(componentId)) this.markForRefresh(componentId);
      }
      if (!this.timelineNames.has(event.type) || !(event instanceof CustomEvent)) return;
      this.emitCustomEvent(event, componentId, target!);
    } catch {
      // Passive observation must never escape into page event dispatch.
    }
  }

  private markForRefresh(componentId: string): void {
    const previous = this.refreshTimers.get(componentId);
    if (previous !== undefined) this.clearTimer(previous);
    const timer = this.setTimer(() => {
      this.refreshTimers.delete(componentId);
      this.refresh(componentId);
    }, this.options.refreshDebounceMs ?? ALPINE_REFRESH_DEBOUNCE_MS);
    this.refreshTimers.set(componentId, timer);
  }

  private refresh(componentId: string): void {
    const scopes = this.registry.refreshAlpine(componentId);
    if (scopes) this.emit(alpineScopes(this.epochNow(), componentId, scopes));
  }

  /** Same debounce discipline and constant as the Alpine path (M5.1 §1). */
  private markForStateReread(componentId: string): void {
    if (this.stateTimer !== undefined) this.clearTimer(this.stateTimer);
    this.stateTimer = this.setTimer(() => {
      this.stateTimer = undefined;
      this.rereadState(componentId);
    }, this.options.refreshDebounceMs ?? ALPINE_REFRESH_DEBOUNCE_MS);
  }

  /**
   * Re-read via the same `$wire.$get` path `captureState` already uses — no
   * new Livewire API, no snapshot-attribute read, and no PHP-computed
   * property, because the names come from the once-parsed metadata. A
   * component destroyed during the debounce yields null and emits nothing.
   */
  private rereadState(componentId: string): void {
    if (componentId !== this.watchedId) return;
    const snapshot = this.registry.refreshState(componentId);
    if (snapshot) this.emit(componentState(this.epochNow(), snapshot));
  }

  private emitCustomEvent(event: CustomEvent, componentId: string, target: Element): void {
    const now = this.monotonicNow();
    const windowMs = this.options.emissionWindowMs ?? DOM_EVENT_WINDOW_MS;
    if (now - this.windowStartedAt >= windowMs) {
      this.windowStartedAt = now;
      this.emittedInWindow = 0;
    }
    if (this.emittedInWindow >= (this.options.emissionMaxPerWindow ?? DOM_EVENT_MAX_PER_WINDOW)) {
      this.dropped += 1;
      return;
    }
    this.emittedInWindow += 1;
    const dropped = this.dropped;
    this.dropped = 0;
    this.emit(
      domEvent(
        this.epochNow(),
        componentId,
        event.type.slice(0, 64),
        elementLabel(target),
        serializeProperty('detail', event.detail, { maxPropertyBytes: DOM_EVENT_DETAIL_MAX_BYTES }),
        dropped > 0 ? dropped : undefined,
      ),
    );
  }
}
