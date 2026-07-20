/**
 * Version-independent Alpine interaction observer (M4 §6b/§6d).
 * It derives a bounded DOM-declared name set, never patches host prototypes,
 * and uses the same passive listener for debounced refresh and CustomEvent
 * timeline rows.
 */

import { alpineScopes, domEvent, type NormalizedEvent } from '../../protocol';
import type { ComponentRegistry } from '../../adapters/livewire/registry';
import { serializeProperty } from '../serialization';
import { alpineElementLabel } from './capture';

export const ALPINE_OBSERVED_NAME_LIMIT = 64;
export const ALPINE_REFRESH_DEBOUNCE_MS = 50;
export const DOM_EVENT_DETAIL_MAX_BYTES = 4 * 1024;
export const DOM_EVENT_WINDOW_MS = 1_000;
export const DOM_EVENT_MAX_PER_WINDOW = 100;

const WIRE_ID_SELECTOR = '[wire\\:id]';
const NON_EVENT_WIRE_DIRECTIVES = new Set([
  'id', 'snapshot', 'initial-data', 'key', 'model', 'loading', 'target',
  'dirty', 'offline', 'ignore', 'replace', 'transition', 'navigate', 'poll',
  'init', 'cloak', 'stream', 'show', 'text',
]);

export interface AlpineObserverOptions {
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
        if (attr === 'x-model' || attr.startsWith('x-model.')) {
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
      case 'component:destroy':
      case 'page:navigated':
        this.rescan();
        break;
      case 'morph:done':
        this.rescan();
        this.markForRefresh(event.componentId);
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
      if (!componentId || !this.registry.hasAlpine(componentId)) return;

      this.markForRefresh(componentId);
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
        alpineElementLabel(target),
        serializeProperty('detail', event.detail, { maxPropertyBytes: DOM_EVENT_DETAIL_MAX_BYTES }),
        dropped > 0 ? dropped : undefined,
      ),
    );
  }
}
