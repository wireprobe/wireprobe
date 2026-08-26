// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HIGHLIGHT_ALL,
  HIGHLIGHT_NONE,
  HOVER_TTL_MS,
  OVERLAY_MARKER,
  PageOverlay,
  type OverlayTarget,
} from '../src/shared/overlay';

interface Timer {
  callback: () => void;
  delay: number;
  id: number;
}

function harness(options: { bodyIsComponent?: boolean } = {}) {
  document.body.innerHTML = '';
  document.body.removeAttribute('wire:id');
  if (options.bodyIsComponent) document.body.setAttribute('wire:id', 'page-root');

  const make = (id: string, name: string): HTMLElement => {
    const element = document.createElement('div');
    element.setAttribute('wire:id', id);
    element.className = 'panel';
    document.body.appendChild(element);
    return element;
  };

  const parent = make('Xy12Ab', 'ParentPanel');
  const child = document.createElement('div');
  child.setAttribute('wire:id', 'qW3eRt');
  parent.appendChild(child);
  const leaf = make('a1B2c3', 'Counter');

  const targets: Record<string, OverlayTarget> = {
    Xy12Ab: { componentId: 'Xy12Ab', name: 'ParentPanel', element: parent, isContainer: true, order: 0 },
    qW3eRt: { componentId: 'qW3eRt', name: 'ChildBadge', element: child, isContainer: false, order: 1 },
    a1B2c3: { componentId: 'a1B2c3', name: 'Counter', element: leaf, isContainer: false, order: 2 },
  };

  const timers: Timer[] = [];
  let nextTimer = 1;
  const listeners: { type: string; options: unknown }[] = [];
  const removed: string[] = [];

  const win = {
    innerWidth: 1200,
    innerHeight: 800,
    addEventListener: (type: string, _handler: unknown, opts: unknown) =>
      void listeners.push({ type, options: opts }),
    removeEventListener: (type: string) => void removed.push(type),
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    },
    cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false }),
  } as unknown as Window;

  // One `x-data` scope inside the leaf component, addressed by key — the
  // shape `registry.overlayTargets(target, scope)` produces.
  const scopeElement = document.createElement('div');
  scopeElement.setAttribute('x-data', 'invoiceTaxes');
  leaf.appendChild(scopeElement);

  const overlay = new PageOverlay(
    (target, scope) => {
      if (scope !== undefined) {
        return target === 'a1B2c3' && scope === 's9'
          ? [{
              componentId: 'a1B2c3',
              name: 'invoiceTaxes',
              element: scopeElement,
              isContainer: false,
              order: 2,
            }]
          : [];
      }
      if (target === HIGHLIGHT_ALL) return Object.values(targets);
      const found = targets[target];
      return found ? [found] : [];
    },
    {
      document,
      window: win,
      setTimer: (callback, delay) => {
        const id = nextTimer++;
        timers.push({ callback, delay, id });
        return id;
      },
      clearTimer: (id) => {
        const index = timers.findIndex((timer) => timer.id === id);
        if (index !== -1) timers.splice(index, 1);
      },
    },
  );

  return {
    overlay,
    parent,
    child,
    leaf,
    scopeElement,
    timers,
    listeners,
    removed,
    fire: (delay: number) => {
      const timer = timers.find((entry) => entry.delay === delay);
      if (!timer) throw new Error(`no timer armed at ${delay}ms`);
      timers.splice(timers.indexOf(timer), 1);
      timer.callback();
    },
    markers: () => document.querySelectorAll(`[${OVERLAY_MARKER}]`),
    outlines: () => document.querySelectorAll(`[${OVERLAY_MARKER}="outline"]`),
    labels: () => [...document.querySelectorAll<HTMLElement>(`[${OVERLAY_MARKER}="label"]`)],
  };
}

let h: ReturnType<typeof harness>;
beforeEach(() => (h = harness()));
afterEach(() => h.overlay.destroy());

describe('overlay rendering', () => {
  it('draws one outline and one label per target', () => {
    expect(h.overlay.apply('a1B2c3')).toBe(true);
    expect(h.outlines()).toHaveLength(1);
    expect(h.labels()).toHaveLength(1);
    expect(h.labels()[0]?.textContent).toContain('Counter');
    expect(h.labels()[0]?.textContent).toContain('a1B2c3');
  });

  it('draws every registry root for the all sentinel, in tree order', () => {
    h.overlay.apply(HIGHLIGHT_ALL);
    expect(h.outlines()).toHaveLength(3);
    expect(h.labels().map((label) => label.textContent)).toEqual([
      'ParentPanelXy12Ab',
      'ChildBadgeqW3eRt',
      'Countera1B2c3',
    ]);
  });

  it('tints leaves but leaves containers outline-only, so nested fills never stack', () => {
    h.overlay.apply(HIGHLIGHT_ALL);
    const [parentOutline, childOutline] = [...h.outlines()] as HTMLElement[];
    expect(parentOutline?.style.background).toBe('');
    expect(childOutline?.style.background).not.toBe('');
  });

  it('makes every node fixed and pointer-events:none — it can never capture a click', () => {
    h.overlay.apply(HIGHLIGHT_ALL);
    for (const node of [...h.markers()] as HTMLElement[]) {
      expect(node.style.position).toBe('fixed');
      expect(node.style.pointerEvents).toBe('none');
    }
  });

  it('re-rendering replaces rather than accumulates', () => {
    h.overlay.apply(HIGHLIGHT_ALL);
    h.overlay.apply('a1B2c3');
    expect(h.outlines()).toHaveLength(1);
  });

  it('renders nothing for an unknown id, and stays clearable', () => {
    expect(h.overlay.apply('does-not-exist')).toBe(true);
    expect(h.outlines()).toHaveLength(0);
    h.overlay.clear();
    expect(h.markers()).toHaveLength(0);
  });
});

describe('overlay passivity', () => {
  it('never mutates a page element', () => {
    const before = document.body.innerHTML;
    h.overlay.apply(HIGHLIGHT_ALL);
    h.overlay.clear();
    expect(document.body.innerHTML).toBe(before);
  });

  it('inserts its container outside every component subtree', () => {
    h.overlay.apply('qW3eRt');
    const root = document.querySelector(`[${OVERLAY_MARKER}="root"]`)!;
    expect(root.parentElement).toBe(document.body);
    expect(h.parent.querySelector(`[${OVERLAY_MARKER}]`)).toBeNull();
    expect(h.child.querySelector(`[${OVERLAY_MARKER}]`)).toBeNull();
  });

  it('falls back to <html> when <body> is itself a component root', () => {
    const local = harness({ bodyIsComponent: true });
    local.overlay.apply('a1B2c3');
    const root = document.querySelector(`[${OVERLAY_MARKER}="root"]`)!;
    expect(root.parentElement).toBe(document.documentElement);
    local.overlay.destroy();
  });

  it('registers only passive viewport listeners, and removes them on clear', () => {
    h.overlay.apply('a1B2c3');
    expect(h.listeners.map((entry) => entry.type)).toEqual(['scroll', 'resize']);
    for (const entry of h.listeners) {
      expect((entry.options as { passive?: boolean }).passive).toBe(true);
    }
    h.overlay.clear();
    expect(h.removed).toEqual(['scroll', 'resize']);
  });
});

describe('overlay lifecycle', () => {
  it('expires a single highlight after the TTL — a dead panel leaves nothing behind', () => {
    h.overlay.apply('a1B2c3');
    expect(h.markers().length).toBeGreaterThan(0);
    h.fire(HOVER_TTL_MS);
    expect(h.markers()).toHaveLength(0);
    expect(h.overlay.asserted).toBeNull();
  });

  it('re-asserting restarts the TTL rather than stacking timers', () => {
    h.overlay.apply('a1B2c3');
    h.overlay.apply('a1B2c3');
    expect(h.timers.filter((timer) => timer.delay === HOVER_TTL_MS)).toHaveLength(1);
  });

  it('does not expire highlight-all', () => {
    h.overlay.apply(HIGHLIGHT_ALL);
    expect(h.timers.some((timer) => timer.delay === HOVER_TTL_MS)).toBe(false);
    expect(h.overlay.asserted).toBe(HIGHLIGHT_ALL);
  });

  it('leaves zero wireprobe nodes after the none sentinel', () => {
    h.overlay.apply(HIGHLIGHT_ALL);
    h.overlay.apply(HIGHLIGHT_NONE);
    expect(h.markers()).toHaveLength(0);
    expect(h.overlay.asserted).toBeNull();
  });

  it('leaves zero wireprobe nodes after destroy', () => {
    h.overlay.apply(HIGHLIGHT_ALL);
    h.overlay.destroy();
    expect(h.markers()).toHaveLength(0);
  });

  it('reports failure and clears when target resolution throws', () => {
    const overlay = new PageOverlay(
      () => {
        throw new Error('registry exploded');
      },
      { document, window: globalThis as unknown as Window },
    );
    expect(overlay.apply('a1B2c3')).toBe(false);
    expect(h.markers()).toHaveLength(0);
  });
});

describe('locate', () => {
  it('scrolls the target to centre and arms a re-measure', () => {
    const scrollIntoView = vi.fn();
    (h.leaf as unknown as { scrollIntoView: unknown }).scrollIntoView = scrollIntoView;
    h.overlay.apply('a1B2c3', true);
    expect(scrollIntoView).toHaveBeenCalledWith(
      expect.objectContaining({ block: 'center', behavior: 'smooth' }),
    );
    expect(h.timers.some((timer) => timer.delay === 0)).toBe(true);
  });

  it('does not scroll when scroll was not requested', () => {
    const scrollIntoView = vi.fn();
    (h.leaf as unknown as { scrollIntoView: unknown }).scrollIntoView = scrollIntoView;
    h.overlay.apply('a1B2c3');
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('survives an element that cannot scroll', () => {
    (h.leaf as unknown as { scrollIntoView: unknown }).scrollIntoView = () => {
      throw new Error('detached');
    };
    expect(h.overlay.apply('a1B2c3', true)).toBe(true);
  });
});

describe('label placement', () => {
  it('stacks colliding labels downward instead of hiding one behind another', () => {
    // happy-dom reports zero-size rects, so every label starts at the same
    // slot — exactly the collision the stacking rule exists for.
    h.overlay.apply(HIGHLIGHT_ALL);
    const tops = h.labels().map((label) => Number.parseInt(label.style.top, 10));
    expect(new Set(tops).size).toBe(tops.length);
    expect([...tops].sort((a, b) => a - b)).toEqual(tops);
  });

  it('clamps labels inside the viewport', () => {
    h.overlay.apply(HIGHLIGHT_ALL);
    for (const label of h.labels()) {
      expect(Number.parseInt(label.style.left, 10)).toBeGreaterThanOrEqual(0);
      expect(Number.parseInt(label.style.top, 10)).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('scope-addressed highlight', () => {
  it('outlines one x-data element and labels it with its x-data name', () => {
    expect(h.overlay.apply('a1B2c3', false, 's9')).toBe(true);
    expect(h.outlines()).toHaveLength(1);
    // Name then short component id, the same two parts every overlay label has.
    expect(h.labels()[0]!.textContent).toBe('invoiceTaxesa1B2c3');
  });

  it('refuses a scope that is no longer on the page instead of falling back to its component', () => {
    expect(h.overlay.apply('a1B2c3', false, 'sGone')).toBe(false);
    expect(h.markers()).toHaveLength(0); // never the whole component instead
    expect(h.overlay.asserted).toBeNull();
  });

  it('expires like any single highlight, so a dead panel leaves nothing behind', () => {
    h.overlay.apply('a1B2c3', false, 's9');
    expect(h.overlay.asserted).not.toBeNull();
    h.fire(HOVER_TTL_MS);
    expect(h.markers()).toHaveLength(0);
  });
});
