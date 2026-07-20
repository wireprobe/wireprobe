/**
 * Recorded Livewire 4.3.3 interceptor fixture.
 *
 * Shapes mirror the pinned runtime: global action/message/request
 * registration; message onSuccess owns onSync/onEffect/onMorph/onRender;
 * message.actions and request.messages are Sets; all()/find() return $wire
 * proxies exposing the raw component through documented __instance.
 */

export interface FakeV4Component {
  id: string;
  name?: string;
  el: Element | null;
  $wire: Record<string, unknown>;
  ephemeral?: Record<string, unknown>;
}

export interface FakeV4Action {
  component: FakeV4Component;
  name: string;
  params: unknown[];
}

type Callback = (payload?: unknown) => void;
type Interceptor = (payload: unknown) => void;

interface RegistrarCallbacks {
  send: Callback[];
  cancel: Callback[];
  success: Callback[];
  error: Callback[];
  failure: Callback[];
  finish: Callback[];
}

const callbacks = (): RegistrarCallbacks => ({
  send: [], cancel: [], success: [], error: [], failure: [], finish: [],
});

const registrationPayload = (owner: Record<string, unknown>, cbs: RegistrarCallbacks) => ({
  ...owner,
  onSend: (cb: Callback) => cbs.send.push(cb),
  onCancel: (cb: Callback) => cbs.cancel.push(cb),
  onSuccess: (cb: Callback) => cbs.success.push(cb),
  onError: (cb: Callback) => cbs.error.push(cb),
  onFailure: (cb: Callback) => cbs.failure.push(cb),
  onFinish: (cb: Callback) => cbs.finish.push(cb),
});

export interface FakeActionHandle {
  action: FakeV4Action;
  send: () => void;
  cancel: () => void;
  success: (result?: unknown) => void;
  error: (payload?: unknown) => void;
  failure: (payload?: unknown) => void;
}

export interface FakeMessageHandle {
  message: { component: FakeV4Component; actions: Set<FakeV4Action> };
  send: () => void;
  skipped: () => void;
  error: (payload?: unknown) => void;
  failure: (payload?: unknown) => void;
  success: (payload: unknown) => {
    sync: () => void;
    effect: () => void;
    morph: () => Promise<void>;
    render: () => void;
  };
}

export class FakeV4Livewire {
  private actionInterceptors: Interceptor[] = [];
  private messageInterceptors: Interceptor[] = [];
  private requestInterceptors: Interceptor[] = [];
  private hooks = new Map<string, Interceptor[]>();
  components: FakeV4Component[] = [];

  interceptAction = (callback: Interceptor): (() => void) => {
    this.actionInterceptors.push(callback);
    return () => this.actionInterceptors.splice(this.actionInterceptors.indexOf(callback), 1);
  };

  interceptMessage = (callback: Interceptor): (() => void) => {
    this.messageInterceptors.push(callback);
    return () => this.messageInterceptors.splice(this.messageInterceptors.indexOf(callback), 1);
  };

  interceptRequest = (callback: Interceptor): (() => void) => {
    this.requestInterceptors.push(callback);
    return () => this.requestInterceptors.splice(this.requestInterceptors.indexOf(callback), 1);
  };

  hook = (name: string, callback: Interceptor): (() => void) => {
    const list = this.hooks.get(name) ?? [];
    list.push(callback);
    this.hooks.set(name, list);
    return () => list.splice(list.indexOf(callback), 1);
  };

  all = (): unknown[] => this.components.map((component) => this.proxy(component));

  find = (id: string): unknown => {
    const component = this.components.find((item) => item.id === id);
    return component ? this.proxy(component) : undefined;
  };

  proxy(component: FakeV4Component): Record<string, unknown> {
    return new Proxy(component.$wire, {
      get(target, property) {
        if (property === '__instance') return component;
        return Reflect.get(target, property);
      },
    });
  }

  interceptorCount(kind: 'action' | 'message' | 'request'): number {
    return kind === 'action'
      ? this.actionInterceptors.length
      : kind === 'message'
        ? this.messageInterceptors.length
        : this.requestInterceptors.length;
  }

  hookCount(name: string): number {
    return this.hooks.get(name)?.length ?? 0;
  }

  addActionInterceptor(callback: Interceptor): void {
    this.actionInterceptors.push(callback);
  }

  triggerComponentInit(component: FakeV4Component): { cleanup: () => void } {
    const cleanups: (() => void)[] = [];
    for (const hook of this.hooks.get('component.init') ?? []) {
      hook({ component, cleanup: (cb: () => void) => cleanups.push(cb) });
    }
    return { cleanup: () => cleanups.forEach((cleanup) => cleanup()) };
  }

  triggerAction(
    component: FakeV4Component,
    name: string,
    params: unknown[] = [],
  ): FakeActionHandle {
    const action: FakeV4Action = { component, name, params };
    const cbs = callbacks();
    for (const interceptor of [...this.actionInterceptors]) {
      interceptor(registrationPayload({ action }, cbs));
    }
    return {
      action,
      send: () => cbs.send.forEach((cb) => cb({ call: { method: name, params } })),
      cancel: () => cbs.cancel.forEach((cb) => cb()),
      success: (result) => cbs.success.forEach((cb) => cb(result)),
      error: (payload = {}) => cbs.error.forEach((cb) => cb(payload)),
      failure: (payload = {}) => cbs.failure.forEach((cb) => cb(payload)),
    };
  }

  triggerMessage(
    component: FakeV4Component,
    actions: readonly FakeV4Action[],
  ): FakeMessageHandle {
    const message = { component, actions: new Set(actions) };
    const cbs = callbacks();
    const skipped: Callback[] = [];
    for (const interceptor of this.messageInterceptors) {
      interceptor({
        ...registrationPayload({ message }, cbs),
        onSkipped: (cb: Callback) => skipped.push(cb),
      });
    }
    return {
      message,
      send: () => cbs.send.forEach((cb) => cb({ payload: {} })),
      skipped: () => skipped.forEach((cb) => cb()),
      error: (payload = {}) => cbs.error.forEach((cb) => cb(payload)),
      failure: (payload = {}) => cbs.failure.forEach((cb) => cb(payload)),
      success: (payload) => {
        const sync: Callback[] = [];
        const effect: Callback[] = [];
        const morph: Callback[] = [];
        const render: Callback[] = [];
        cbs.success.forEach((cb) => cb({
          payload,
          onSync: (nested: Callback) => sync.push(nested),
          onEffect: (nested: Callback) => effect.push(nested),
          onMorph: (nested: Callback) => morph.push(nested),
          onRender: (nested: Callback) => render.push(nested),
        }));
        return {
          sync: () => sync.forEach((cb) => cb()),
          effect: () => effect.forEach((cb) => cb()),
          morph: async () => { for (const cb of morph) await cb(); },
          render: () => render.forEach((cb) => cb()),
        };
      },
    };
  }

  triggerMalformed(kind: 'action' | 'message' | 'request', payload: unknown): void {
    const interceptors = kind === 'action'
      ? this.actionInterceptors
      : kind === 'message'
        ? this.messageInterceptors
        : this.requestInterceptors;
    interceptors.forEach((interceptor) => interceptor(payload));
  }
}

export function v4Response(
  id: string,
  data: Record<string, unknown>,
  effects: unknown = {},
  memo: Record<string, unknown> = {},
): { snapshot: Record<string, unknown>; effects: unknown } {
  return { snapshot: { data, memo: { id, ...memo }, checksum: 'x' }, effects };
}
