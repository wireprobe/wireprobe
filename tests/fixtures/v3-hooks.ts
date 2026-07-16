/**
 * Recorded v3 hook fixtures (M2 §7): a fake `window.Livewire` whose trigger
 * helpers mimic the DOCUMENTED callback shapes exactly as the real bundle
 * fires them — `component.init` gets `{ component, cleanup }`, `commit` gets
 * `{ component, commit, succeed, fail, respond }` with callback registrars,
 * `succeed` later receives the parsed response `{ snapshot, effects }`
 * (snapshot as its JSON-string form), `fail` receives nothing, and
 * `morph`/`morphed` get `{ el, component }`.
 */

export interface FakeV3Component {
  id: string;
  name?: string;
  el: Element | null;
  $wire: Record<string, unknown>;
}

export interface CommitHandle {
  /** Deliver a successful parsed response to every registered succeed callback. */
  succeed: (response: unknown) => void;
  /** Deliver a failure to every registered fail callback (no arguments — as documented). */
  fail: () => void;
}

type HookCallback = (payload: never) => void;

export class FakeV3Livewire {
  private hooks = new Map<string, HookCallback[]>();
  components: FakeV3Component[] = [];

  hook = (name: string, callback: HookCallback): void => {
    const list = this.hooks.get(name) ?? [];
    list.push(callback);
    this.hooks.set(name, list);
  };

  all = (): unknown[] => [...this.components];

  /** How many callbacks are registered per hook — the install-once oracle. */
  hookCount(name: string): number {
    return this.hooks.get(name)?.length ?? 0;
  }

  private fire(name: string, payload: unknown): void {
    for (const callback of this.hooks.get(name) ?? []) {
      (callback as (p: unknown) => void)(payload);
    }
  }

  triggerComponentInit(component: FakeV3Component): { cleanup: () => void } {
    const cleanups: (() => void)[] = [];
    this.fire('component.init', {
      component,
      cleanup: (fn: () => void) => cleanups.push(fn),
    });
    return { cleanup: () => cleanups.forEach((fn) => fn()) };
  }

  triggerCommit(component: FakeV3Component): CommitHandle {
    const succeedCallbacks: ((response: unknown) => void)[] = [];
    const failCallbacks: (() => void)[] = [];
    this.fire('commit', {
      component,
      commit: { snapshot: '"raw-request-snapshot"', updates: {}, calls: [] },
      succeed: (cb: (response: unknown) => void) => succeedCallbacks.push(cb),
      fail: (cb: () => void) => failCallbacks.push(cb),
      respond: () => {},
    });
    return {
      succeed: (response) => succeedCallbacks.forEach((cb) => cb(response)),
      fail: () => failCallbacks.forEach((cb) => cb()),
    };
  }

  triggerMorph(component: FakeV3Component): void {
    this.fire('morph', { el: component.el, toEl: null, component });
  }

  triggerMorphed(component: FakeV3Component): void {
    this.fire('morphed', { el: component.el, component });
  }

  triggerMalformed(name: string, payload: unknown): void {
    this.fire(name, payload);
  }
}

/** A parsed commit response in its documented shape. */
export function v3Response(
  data: Record<string, unknown>,
  effects: unknown = {},
  memo: Record<string, unknown> = {},
): { snapshot: string; effects: unknown } {
  return { snapshot: JSON.stringify({ data, memo, checksum: 'x' }), effects };
}
