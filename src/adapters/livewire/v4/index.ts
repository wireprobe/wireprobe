/** Livewire v4 adapter (pinned 4.4.11) — documented interceptor APIs only (M4). */

import {
  actionCancelled,
  actionError,
  actionStart,
  actionSuccess,
  commitError,
  commitSkipped,
  commitStart,
  commitSuccess,
  componentDestroy,
  componentInit,
  DISPATCH_NAME_MAX_CHARS,
  eventDispatched,
  morphDone,
  pageNavigated,
} from '../../../protocol';
import { navigationPath } from '../../../shared/navigation';
import { randomId } from '../../../shared/messaging/random-id';
import { serializeParams } from '../../../shared/serialization';
import { createV4CommandExecutor, unsupportedCommand } from '../commands';
import type { AdapterServices, LivewireAdapter } from '../contract';
import { readDispatchTarget } from '../dispatch-target';
import { metadataFromResponseSnapshot } from '../metadata';
import type { LiveComponent } from '../registry';
import { installV4RequestCapture } from './request-capture';

type Interceptor = (payload: unknown) => void;

interface V4Livewire {
  interceptAction?: (callback: Interceptor) => unknown;
  interceptMessage?: (callback: Interceptor) => unknown;
  interceptRequest?: (callback: Interceptor) => unknown;
  hook?: (name: string, callback: Interceptor) => unknown;
  all?: () => unknown[];
  find?: (componentId: string) => unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const objectKey = (value: unknown): object | null =>
  (typeof value === 'object' && value !== null) || typeof value === 'function'
    ? (value as object)
    : null;

/** `all()`/`find()` return documented `$wire` proxies in v4; component.init
 * supplies the raw component. Both converge through documented __instance. */
function asLiveComponent(value: unknown): LiveComponent | null {
  let candidate = value;
  try {
    if (isRecord(value) || typeof value === 'function') {
      const proxy = value as Record<string, unknown>;
      if (proxy['__instance'] !== undefined) candidate = proxy['__instance'];
    }
  } catch {
    return null;
  }
  if (!isRecord(candidate)) return null;
  const id = candidate['id'];
  if (typeof id !== 'string' || id.length === 0) return null;
  const el = candidate['el'];
  return {
    id,
    name: candidate['name'],
    el: typeof Element !== 'undefined' && el instanceof Element ? el : null,
    $wire: candidate['$wire'] ?? value,
    ephemeral: candidate['ephemeral'],
  };
}

const safeField = (record: Record<string, unknown>, key: string): unknown => {
  try {
    return record[key];
  } catch {
    return undefined;
  }
};

function registerCallback(
  payload: Record<string, unknown>,
  key: string,
  callback: (value?: unknown) => void,
): void {
  try {
    const registrar = payload[key];
    if (typeof registrar === 'function') registrar(callback);
  } catch {
    // A hostile interceptor payload must not escape into Livewire.
  }
}

function iterableValues(value: unknown): unknown[] {
  try {
    if (Array.isArray(value)) return [...value];
    if (value && typeof (value as { [Symbol.iterator]?: unknown })[Symbol.iterator] === 'function') {
      return Array.from(value as Iterable<unknown>);
    }
  } catch {
    // malformed iterable
  }
  return [];
}

export function createV4Adapter(): LivewireAdapter {
  let installed = false;
  let execute = unsupportedCommand;

  return {
    execute(command) {
      return execute(command);
    },
    install(services: AdapterServices): void {
      if (installed) return;
      const lw = services.livewire as V4Livewire | null;
      if (
        typeof lw?.interceptAction !== 'function' ||
        typeof lw.interceptMessage !== 'function' ||
        typeof lw.interceptRequest !== 'function' ||
        typeof lw.hook !== 'function'
      ) return;
      installed = true;
      execute = createV4CommandExecutor(lw);

      const { emit, registry } = services;
      const newId = services.newCorrelationId ?? randomId;
      const epochNow = services.epochNow ?? (() => Date.now());
      const monotonicNow =
        services.monotonicNow ??
        (typeof performance !== 'undefined' ? () => performance.now() : () => Date.now());
      const getHref = services.getHref ?? (() => location.href);

      const messageCommitIds = new WeakMap<object, string>();

      interface ActionSpan {
        actionId: string;
        triggerTs: number;
        startedAt: number;
        componentId: string;
        method: string;
        params?: ReturnType<typeof serializeParams>;
        commitId?: string;
        startEmitted: boolean;
        settled: boolean;
      }
      const actionSpans = new WeakMap<object, ActionSpan>();

      const emitActionStart = (span: ActionSpan): void => {
        if (span.startEmitted) return;
        span.startEmitted = true;
        emit(
          actionStart(
            span.triggerTs,
            span.actionId,
            span.componentId,
            span.method,
            span.commitId,
            span.params,
          ),
        );
      };

      const settleAction = (
        span: ActionSpan,
        terminal: 'success' | 'error' | 'cancelled',
        summary?: string,
      ): void => {
        if (span.settled) return;
        span.settled = true;
        emitActionStart(span);
        const ts = epochNow();
        const duration = Math.max(0, monotonicNow() - span.startedAt);
        if (terminal === 'success') {
          emit(actionSuccess(ts, span.actionId, span.componentId, span.method, duration, span.commitId));
        } else if (terminal === 'error') {
          emit(
            actionError(
              ts,
              span.actionId,
              span.componentId,
              span.method,
              duration,
              summary ?? 'action failed',
              span.commitId,
            ),
          );
        } else {
          emit(
            actionCancelled(
              ts,
              span.actionId,
              span.componentId,
              span.method,
              'cancelled',
              span.commitId,
              duration,
            ),
          );
        }
      };

      lw.interceptAction((rawPayload: unknown) => {
        if (!isRecord(rawPayload)) return;
        const action = safeField(rawPayload, 'action');
        const key = objectKey(action);
        if (!key || !isRecord(action)) return;
        const live = asLiveComponent(safeField(action, 'component'));
        if (!live) return;
        const methodValue = safeField(action, 'name');
        const method = typeof methodValue === 'string' ? methodValue.slice(0, 160) : '';
        let params: ReturnType<typeof serializeParams> | undefined;
        try {
          const rawParams = action['params'];
          if (rawParams !== undefined) params = serializeParams(rawParams);
        } catch {
          params = undefined;
        }
        const span: ActionSpan = {
          actionId: newId(),
          triggerTs: epochNow(),
          startedAt: monotonicNow(),
          componentId: live.id,
          method,
          ...(params !== undefined ? { params } : {}),
          startEmitted: false,
          settled: false,
        };
        actionSpans.set(key, span);
        registerCallback(rawPayload, 'onCancel', () => settleAction(span, 'cancelled'));
        registerCallback(rawPayload, 'onSuccess', () => settleAction(span, 'success'));
        registerCallback(rawPayload, 'onError', () => settleAction(span, 'error', 'action failed'));
        registerCallback(rawPayload, 'onFailure', () =>
          settleAction(span, 'error', 'action transport failed'));
      });

      // Morph boundaries on v4 come from the interceptor's own `onMorph`
      // callback, not from the `morphed` hook — so the 3.x availability
      // question does not arise here, and saying so beats leaving the row
      // unexplained on one major and not the other.
      services.reportCoverage?.('morphDurations', true);
      services.reportCoverage?.('requestCapture', true);

      installV4RequestCapture(lw.interceptRequest.bind(lw), {
        emit,
        newCorrelationId: newId,
        epochNow,
        monotonicNow,
        commitIdForMessage: (message) => {
          const key = objectKey(message);
          return key ? messageCommitIds.get(key) : undefined;
        },
        ...(services.readCompanion ? { readCompanion: services.readCompanion } : {}),
      });

      function register(raw: unknown): void {
        const live = asLiveComponent(raw);
        if (!live) return;
        if (registry.observe(live)) {
          const snap = registry.snapshotOf(live.id);
          if (snap) emit(componentInit(epochNow(), snap));
        }
      }

      function enumerate(): void {
        let components: unknown[] = [];
        try {
          if (typeof lw!.all === 'function') components = lw!.all() ?? [];
        } catch {
          components = [];
        }
        for (const raw of components) register(raw);
      }

      lw.hook('component.init', (payload: unknown) => {
        if (!isRecord(payload)) return;
        const raw = safeField(payload, 'component');
        const live = asLiveComponent(raw);
        if (!live) return;
        register(raw);
        const cleanup = safeField(payload, 'cleanup');
        if (typeof cleanup === 'function') {
          try {
            cleanup(() => {
              if (registry.remove(live.id)) emit(componentDestroy(epochNow(), live.id));
            });
          } catch {
            // cleanup registration is observational only
          }
        }
      });

      lw.interceptMessage((rawPayload: unknown) => {
        if (!isRecord(rawPayload)) return;
        const message = safeField(rawPayload, 'message');
        const messageKey = objectKey(message);
        if (!messageKey || !isRecord(message)) return;
        const live = asLiveComponent(safeField(message, 'component'));
        if (!live) return;

        const commitId = newId();
        messageCommitIds.set(messageKey, commitId);
        for (const action of iterableValues(safeField(message, 'actions'))) {
          const actionKey = objectKey(action);
          const span = actionKey ? actionSpans.get(actionKey) : undefined;
          if (!span || span.settled || span.startEmitted) continue;
          span.commitId = commitId;
          emitActionStart(span);
        }

        let startedAt: number | null = null;
        let settled = false;
        let morphStartedAt: number | null = null;
        registerCallback(rawPayload, 'onSend', () => {
          if (startedAt !== null || settled) return;
          startedAt = monotonicNow();
          emit(
            commitStart(
              epochNow(),
              commitId,
              live.id,
              registry.nameOf(live.id) ?? (typeof live.name === 'string' ? live.name : live.id),
            ),
          );
        });

        const duration = (): number =>
          startedAt === null ? 0 : Math.max(0, monotonicNow() - startedAt);
        const fail = (summary: string): void => {
          if (settled) return;
          settled = true;
          emit(commitError(epochNow(), commitId, live.id, duration(), summary));
        };
        registerCallback(rawPayload, 'onError', () => fail('commit failed'));
        registerCallback(rawPayload, 'onFailure', () => fail('commit transport failed'));
        registerCallback(rawPayload, 'onSkipped', () => {
          if (settled) return;
          settled = true;
          emit(commitSkipped(epochNow(), commitId, live.id));
        });

        registerCallback(rawPayload, 'onSuccess', (successPayload: unknown) => {
          if (!isRecord(successPayload)) return;
          const payload = safeField(successPayload, 'payload');
          let snapshot: unknown;
          let effects: unknown;
          if (isRecord(payload)) {
            snapshot = safeField(payload, 'snapshot');
            effects = safeField(payload, 'effects');
          }

          registerCallback(successPayload, 'onSync', () => {
            morphStartedAt = monotonicNow();
            if (settled) return;
            settled = true;
            const meta = metadataFromResponseSnapshot(snapshot);
            if (meta) registry.applyResponseMetadata(live.id, meta);
            const refreshed = registry.refreshState(live.id);
            emit(commitSuccess(epochNow(), commitId, live.id, duration(), refreshed ?? undefined));
            emitDispatches(commitId, live.id, effects);
          });
          registerCallback(successPayload, 'onMorph', () => {
            if (morphStartedAt === null) return;
            const start = morphStartedAt;
            morphStartedAt = null;
            emit(morphDone(epochNow(), live.id, Math.max(0, monotonicNow() - start)));
          });
        });
      });

      function emitDispatches(commitId: string, componentId: string, effects: unknown): void {
        if (!isRecord(effects)) return;
        const dispatches = safeField(effects, 'dispatches');
        if (!Array.isArray(dispatches)) return;
        for (const entry of dispatches) {
          if (!isRecord(entry)) continue;
          const name = safeField(entry, 'name');
          if (typeof name !== 'string' || name.length === 0) continue;
          emit(
            eventDispatched(
              epochNow(),
              commitId,
              componentId,
              name.slice(0, DISPATCH_NAME_MAX_CHARS),
              serializeParams(safeField(entry, 'params') ?? {}),
              readDispatchTarget(entry),
            ),
          );
        }
      }

      let lastHref = getHref();
      let sawNavigated = false;
      document.addEventListener('livewire:navigated', () => {
        const href = getHref();
        const isInitialLoadEcho = !sawNavigated && href === lastHref;
        sawNavigated = true;
        if (isInitialLoadEcho) {
          registry.rescan();
          return;
        }
        lastHref = href;
        emit(pageNavigated(epochNow(), navigationPath(href)));
        registry.clear();
        enumerate();
      });

      enumerate();
    },
  };
}
