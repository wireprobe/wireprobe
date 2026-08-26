/**
 * On-page component highlight overlay (M5 §2).
 *
 * Version-independent shared agent surface — it works off registry roots, the
 * same way the M4 Alpine capture does, and knows nothing about Livewire
 * versions.
 *
 * PASSIVITY. This draws extension-owned pixels and nothing else. It reads no
 * new page data and writes nothing to Livewire or Alpine state. Its hard
 * rules, each one asserted by a test:
 *
 * - every node it creates carries `data-wireprobe-overlay` and lives inside
 *   ONE container that is never inserted into a component subtree (so morph
 *   never sees a foreign node);
 * - no page element is ever mutated — not its styles, not its attributes,
 *   not its children;
 * - every node is `position: fixed` and `pointer-events: none`, so the
 *   overlay has zero layout impact and can never capture a click;
 * - scroll/resize listeners are PASSIVE and are removed with the container;
 * - after any clear, `document.querySelectorAll('[data-wireprobe-overlay]')`
 *   is empty.
 *
 * Lifecycle (exact, so it is testable):
 * - a single-component highlight EXPIRES after HOVER_TTL_MS unless the panel
 *   re-asserts it — a dead panel can never leave a stale outline;
 * - highlight-all persists until it is turned off, until navigation, or
 *   until the session ends;
 * - Locate scrolls the target to centre and flashes it.
 *
 * The visual language is deliberately theme-INDEPENDENT: it is drawn over a
 * page whose background we know nothing about, so the values here are fixed
 * rather than panel tokens.
 */

export const OVERLAY_MARKER = 'data-wireprobe-overlay';
export const HOVER_TTL_MS = 2000;
export const HIGHLIGHT_ALL = 'all';
export const HIGHLIGHT_NONE = 'none';

const ACCENT = '#1BA5BC';
/** Triple ring — a light halo inside AND outside the accent stroke, so the
 * outline stays visible over any colour or image. No red, no dashes: it must
 * read as "a tool is inspecting this", never as "this element is broken". */
const OUTLINE_SHADOW = `inset 0 0 0 1px rgba(255,255,255,.7), 0 0 0 2px ${ACCENT}, 0 0 0 3px rgba(255,255,255,.55)`;
/** Leaf components tint; containers stay outline-only so fills never stack. */
const LEAF_TINT = 'rgba(27,165,188,.05)';
const LABEL_SCRIM = 'rgba(17,20,23,.94)';
const LABEL_HEIGHT = 17;
const LABEL_GAP = 2;
/** A label is never narrower than its own padding, and measurement can be
 * unavailable (a display:none ancestor, a non-layout environment) — placement
 * must still treat it as occupying space, or two labels stack invisibly. */
const MIN_LABEL_WIDTH = 24;
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
/** A dozen nested components is realistic; a runaway registry is not our bug
 * to render. Anything past this is dropped rather than drawn. */
const MAX_TARGETS = 200;

export interface OverlayTarget {
  componentId: string;
  name: string;
  element: Element;
  /** Containers get outline only (nested tints would stack into mud). */
  isContainer: boolean;
  /** Tree order — labels that collide stack downward in this order. */
  order: number;
}

export interface OverlayHost {
  document?: Document;
  window?: Window;
  setTimer?: (callback: () => void, delay: number) => number;
  clearTimer?: (timer: number) => void;
}

interface Drawn {
  target: OverlayTarget;
  outline: HTMLElement;
  label: HTMLElement;
}

const px = (value: number): string => `${Math.round(value)}px`;

export class PageOverlay {
  private readonly doc: Document;
  private readonly win: Window;
  private readonly setTimer: (callback: () => void, delay: number) => number;
  private readonly clearTimer: (timer: number) => void;

  private container: HTMLElement | null = null;
  private drawn: Drawn[] = [];
  private expiry: number | null = null;
  private frame: number | null = null;
  private listening = false;
  /** What is currently asserted: a component id, 'all', or nothing. */
  private current: string | null = null;

  constructor(
    private readonly resolve: (target: string, scope?: string) => OverlayTarget[],
    host: OverlayHost = {},
  ) {
    this.doc = host.document ?? globalThis.document;
    this.win = host.window ?? (globalThis as unknown as Window);
    this.setTimer =
      host.setTimer ?? ((callback, delay) => this.win.setTimeout(callback, delay) as unknown as number);
    this.clearTimer = host.clearTimer ?? ((timer) => this.win.clearTimeout(timer));
  }

  /** Currently asserted target, or null. Exposed for tests and diagnostics. */
  get asserted(): string | null {
    return this.current;
  }

  /**
   * Apply one `cmd:highlight`. Throwing is not an option: the caller turns
   * the boolean into a `cmd:result`, and a broken page must never break the
   * agent.
   */
  apply(target: string, scroll = false, scope?: string): boolean {
    try {
      if (target === HIGHLIGHT_NONE) {
        this.clear();
        return true;
      }

      const targets = this.resolve(target, scope).slice(0, MAX_TARGETS);
      // An unresolvable scope is a scope that has left the page. Drawing
      // nothing and reporting failure is the honest outcome; drawing the
      // whole component instead would answer a question nobody asked.
      if (scope !== undefined && targets.length === 0) {
        this.clear();
        return false;
      }
      this.render(targets);
      this.current = scope === undefined ? target : `${target}\u0000${scope}`;

      // Only highlight-all persists unasserted; a single highlight (hover or
      // the detail-header toggle) must be re-sent by a living panel.
      this.armExpiry(target === HIGHLIGHT_ALL ? null : HOVER_TTL_MS);

      if (scroll && targets[0]) this.locate(targets[0]);
      return true;
    } catch {
      this.clear();
      return false;
    }
  }

  /** Removes every wireprobe node from the page and stops every listener. */
  clear(): void {
    this.armExpiry(null);
    this.stopListening();
    if (this.frame !== null) {
      this.win.cancelAnimationFrame?.(this.frame);
      this.frame = null;
    }
    try {
      this.container?.remove();
    } catch {
      // A detached document cannot leave a node behind either.
    }
    this.container = null;
    this.drawn = [];
    this.current = null;
  }

  /** Session end / navigation. Identical to clear — named for call sites. */
  destroy(): void {
    this.clear();
  }

  // -------------------------------------------------------------------------

  private armExpiry(ttl: number | null): void {
    if (this.expiry !== null) {
      this.clearTimer(this.expiry);
      this.expiry = null;
    }
    if (ttl !== null) this.expiry = this.setTimer(() => this.clear(), ttl);
  }

  /**
   * The container is appended to <body>, never inside a component subtree —
   * morph must never encounter a node it does not own. If <body> itself were
   * a component root (unusual but legal), it falls back to <html>.
   */
  private ensureContainer(): HTMLElement {
    if (this.container?.isConnected) return this.container;
    const container = this.doc.createElement('div');
    container.setAttribute(OVERLAY_MARKER, 'root');
    container.style.cssText =
      // layout/style containment only: paint containment would clip an
      // outline that legitimately sits at the very edge of the viewport.
      'position:fixed;inset:0;pointer-events:none;z-index:2147483647;contain:layout style;';
    const body = this.doc.body;
    const parent =
      body && !body.hasAttribute('wire:id') ? body : (this.doc.documentElement ?? body);
    parent?.appendChild(container);
    this.container = container;
    this.startListening();
    return container;
  }

  private render(targets: readonly OverlayTarget[]): void {
    const container = this.ensureContainer();
    container.textContent = '';
    this.drawn = [];

    for (const target of [...targets].sort((a, b) => a.order - b.order)) {
      const outline = this.doc.createElement('div');
      outline.setAttribute(OVERLAY_MARKER, 'outline');
      outline.style.cssText = `position:fixed;pointer-events:none;box-sizing:border-box;border-radius:2px;box-shadow:${OUTLINE_SHADOW};${
        target.isContainer ? '' : `background:${LEAF_TINT};`
      }`;

      const label = this.doc.createElement('div');
      label.setAttribute(OVERLAY_MARKER, 'label');
      label.style.cssText = `position:fixed;pointer-events:none;display:flex;align-items:center;gap:5px;height:${LABEL_HEIGHT}px;padding:0 5px;border-radius:2px;background:${LABEL_SCRIM};font:10px/1 ${MONO};white-space:nowrap;`;

      const name = this.doc.createElement('span');
      name.style.cssText = 'color:#FFFFFF;';
      name.textContent = target.name;
      const id = this.doc.createElement('span');
      id.style.cssText = 'color:#9AA1A8;';
      id.textContent = target.componentId.slice(0, 6);
      label.append(name, id);

      container.append(outline, label);
      this.drawn.push({ target, outline, label });
    }

    this.position();
  }

  /**
   * Places every outline and label from live rects. Labels sit OUTSIDE the
   * outline, flush to its top-left corner — belonging is shown by contact,
   * not by leader lines or colour coding. A label flips inside when the
   * viewport top would clip it, clamps horizontally to stay on screen, and
   * stacks downward (in tree order) when it would cover one already placed.
   */
  private position(): void {
    const viewportWidth = this.win.innerWidth || 0;
    const viewportHeight = this.win.innerHeight || 0;
    const placed: { left: number; top: number; right: number; bottom: number }[] = [];

    for (const { target, outline, label } of this.drawn) {
      let rect: DOMRect;
      try {
        rect = target.element.getBoundingClientRect();
      } catch {
        continue;
      }

      outline.style.left = px(rect.left);
      outline.style.top = px(rect.top);
      outline.style.width = px(rect.width);
      outline.style.height = px(rect.height);

      const labelWidth = Math.max(label.offsetWidth || 0, MIN_LABEL_WIDTH);
      let left = rect.left;
      // Flip inside when the label would be clipped by the viewport top; it
      // then hugs the component's own top edge, one line tall.
      let top = rect.top - LABEL_HEIGHT - LABEL_GAP;
      if (top < 0) top = rect.top;

      if (viewportWidth > 0) {
        left = Math.min(Math.max(0, left), Math.max(0, viewportWidth - labelWidth));
      }

      // Collision: step down in tree order until the slot is free. Bounded —
      // a pathological pile-up stops stepping rather than running away.
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const box = { left, top, right: left + labelWidth, bottom: top + LABEL_HEIGHT };
        const overlaps = placed.some(
          (other) =>
            box.left < other.right &&
            box.right > other.left &&
            box.top < other.bottom &&
            box.bottom > other.top,
        );
        if (!overlaps) break;
        top += LABEL_HEIGHT + LABEL_GAP;
      }
      if (viewportHeight > 0) top = Math.min(top, Math.max(0, viewportHeight - LABEL_HEIGHT));

      label.style.left = px(left);
      label.style.top = px(top);
      placed.push({ left, top, right: left + labelWidth, bottom: top + LABEL_HEIGHT });
    }
  }

  /**
   * Locate: scroll the component to centre, then two 300ms outline pulses.
   * One of the two sanctioned motion exceptions — and it stands down entirely
   * under `prefers-reduced-motion`.
   */
  private locate(target: OverlayTarget): void {
    const reduced = this.prefersReducedMotion();
    try {
      (target.element as { scrollIntoView?: (options: unknown) => void }).scrollIntoView?.({
        block: 'center',
        inline: 'nearest',
        behavior: reduced ? 'auto' : 'smooth',
      });
    } catch {
      // A detached or exotic element simply does not scroll.
    }
    // Re-measure after the scroll settles; the rect moved under us.
    this.setTimer(() => this.reposition(), 0);
    if (reduced) return;

    const drawn = this.drawn.find((entry) => entry.target.componentId === target.componentId);
    const animate = (drawn?.outline as { animate?: (frames: unknown, options: unknown) => void })
      ?.animate;
    if (typeof animate !== 'function') return;
    try {
      animate.call(
        drawn!.outline,
        [
          { boxShadow: `${OUTLINE_SHADOW}, 0 0 0 12px rgba(27,165,188,.22)` },
          { boxShadow: OUTLINE_SHADOW },
        ],
        { duration: 300, iterations: 2, easing: 'ease-out' },
      );
    } catch {
      // Animation is decoration; its absence is not a failure.
    }
  }

  private prefersReducedMotion(): boolean {
    try {
      return this.win.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    } catch {
      return false;
    }
  }

  // --- passive repositioning -----------------------------------------------

  private readonly onViewportChange = (): void => this.reposition();

  /** rAF-coalesced so a scroll burst repositions once per frame, not per event. */
  private reposition(): void {
    if (this.container === null) return;
    const request = this.win.requestAnimationFrame;
    if (typeof request !== 'function') {
      this.position();
      return;
    }
    if (this.frame !== null) return;
    this.frame = request.call(this.win, () => {
      this.frame = null;
      if (this.container !== null) this.position();
    });
  }

  private startListening(): void {
    if (this.listening) return;
    this.listening = true;
    // capture:true catches scrolls in nested scroll containers too; passive
    // guarantees we can never delay the page's own scrolling.
    this.win.addEventListener?.('scroll', this.onViewportChange, { passive: true, capture: true });
    this.win.addEventListener?.('resize', this.onViewportChange, { passive: true });
  }

  private stopListening(): void {
    if (!this.listening) return;
    this.listening = false;
    this.win.removeEventListener?.('scroll', this.onViewportChange, { capture: true });
    this.win.removeEventListener?.('resize', this.onViewportChange);
  }
}
