/**
 * Livewire v3 adapter (spec §2, M2 §4) — documented hooks only, installed
 * exactly once per page-agent lifetime:
 *
 * - `component.init` registers components; its supplied cleanup callback is
 *   the ONLY destroy signal (no standalone destroy hook exists).
 * - `commit` opens a span synchronously; `succeed`/`fail` close it — exactly
 *   one terminal event per lifecycle. The response is observed once for
 *   state refresh, type metadata, and `effects.dispatches`; HTTP-level
 *   bounded capture is handled separately by the documented `request` hook.
 * - component-level `morph`/`morphed` pair into `morph:done` durations
 *   (`morph.updated` fires per element — unusable as a span boundary).
 * - `livewire:navigated` is a soft reload: same session, cleared registry,
 *   re-enumeration. The navigate plugin also fires it once at initial page
 *   load — an unchanged URL means no navigation happened.
 *
 * Every payload field is narrowed defensively: a malformed hook payload
 * degrades silently, never throws into Livewire's dispatch.
 */

import {
  commitError,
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
import type { AdapterServices, LivewireAdapter } from '../contract';
import { createV3CommandExecutor, unsupportedCommand } from '../commands';
import { readDispatchTarget } from '../dispatch-target';
import { metadataFromResponseSnapshot } from '../metadata';
import type { LiveComponent } from '../registry';
import { installV3RequestCapture } from './request-capture';

interface V3Livewire {
  hook: (name: string, callback: (payload: never) => void) => void;
  all?: () => unknown[];
  find?: (componentId: string) => unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** Narrow a hook-supplied component object to its documented surface. */
function asLiveComponent(value: unknown): LiveComponent | null {
  if (!isRecord(value)) return null;
  const id = value['id'];
  if (typeof id !== 'string' || id.length === 0) return null;
  const el = value['el'];
  return {
    id,
    name: value['name'],
    el: typeof Element !== 'undefined' && el instanceof Element ? el : null,
    $wire: value['$wire'],
    ephemeral: value['ephemeral'],
  };
}

export function createV3Adapter(): LivewireAdapter {
  let installed = false;
  let execute = unsupportedCommand;

  return {
    execute(command) {
      return execute(command);
    },
    install(services: AdapterServices): void {
      // Exactly once per page-agent lifetime (M2 §4): repeated bridge
      // readiness / hello / sync:request never reach this, and a second
      // install call is a no-op.
      if (installed) return;
      const lw = services.livewire as V3Livewire | null;
      if (typeof lw?.hook !== 'function') return;
      installed = true;
      execute = createV3CommandExecutor(lw);

      const { emit, registry } = services;
      const newId = services.newCorrelationId ?? randomId;
      const epochNow = services.epochNow ?? (() => Date.now());
      const monotonicNow =
        services.monotonicNow ??
        (typeof performance !== 'undefined' ? () => performance.now() : () => Date.now());
      const getHref = services.getHref ?? (() => location.href);

      const reportCoverage = services.reportCoverage ?? ((): void => {});

      installV3RequestCapture(lw.hook.bind(lw), {
        emit,
        newCorrelationId: newId,
        epochNow,
        monotonicNow,
        ...(services.readCompanion ? { readCompanion: services.readCompanion } : {}),
      });
      // The `request` hook is the v3 capture path and has existed since 3.0.0.
      // Reaching here at all means `Livewire.hook` was callable, so the path
      // is installed — reported as evidence, not assumed from the version.
      reportCoverage('requestCapture', true);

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

      // --- component.init + its cleanup callback (the only destroy signal)
      lw.hook('component.init', (payload: unknown) => {
        if (!isRecord(payload)) return;
        const live = asLiveComponent(payload['component']);
        if (!live) return;
        register(payload['component']);
        const cleanup = payload['cleanup'];
        if (typeof cleanup === 'function') {
          cleanup(() => {
            if (registry.remove(live.id)) emit(componentDestroy(epochNow(), live.id));
          });
        }
      });

      // --- commit spans: one correlation ID per hook invocation (M2 §4).
      // Overlapping commits are independent — all span state lives in this
      // closure, keyed by invocation.
      lw.hook('commit', (payload: unknown) => {
        if (!isRecord(payload)) return;
        const live = asLiveComponent(payload['component']);
        if (!live) return;

        const commitId = newId();
        const startedAt = monotonicNow();
        let settled = false;

        emit(
          commitStart(
            epochNow(),
            commitId,
            live.id,
            registry.nameOf(live.id) ?? (typeof live.name === 'string' ? live.name : live.id),
          ),
        );

        const succeed = payload['succeed'];
        if (typeof succeed === 'function') {
          succeed((response: unknown) => {
            if (settled) return;
            settled = true;
            const durationMs = Math.max(0, monotonicNow() - startedAt);
            let effects: unknown;
            if (isRecord(response)) {
              // Observed once for metadata + dispatch summaries; the raw
              // response is never stored or forwarded (M2 §4).
              const meta = metadataFromResponseSnapshot(response['snapshot']);
              if (meta) registry.applyResponseMetadata(live.id, meta);
              effects = response['effects'] ?? response['effect'];
            }
            const refreshed = registry.refreshState(live.id);
            emit(
              commitSuccess(epochNow(), commitId, live.id, durationMs, refreshed ?? undefined),
            );
            emitDispatches(commitId, live.id, effects);
          });
        }

        const fail = payload['fail'];
        if (typeof fail === 'function') {
          fail(() => {
            if (settled) return;
            settled = true;
            const durationMs = Math.max(0, monotonicNow() - startedAt);
            // v3's fail() carries no detail; a fixed local summary is the
            // safe error shape (M2 §4 — no bodies, headers, or stacks).
            emit(commitError(epochNow(), commitId, live.id, durationMs, 'commit failed'));
          });
        }
      });

      function emitDispatches(commitId: string, componentId: string, effects: unknown): void {
        if (!isRecord(effects)) return;
        const dispatches = effects['dispatches'];
        if (!Array.isArray(dispatches)) return;
        for (const entry of dispatches) {
          if (!isRecord(entry)) continue;
          const name = entry['name'];
          if (typeof name !== 'string' || name.length === 0) continue;
          emit(
            eventDispatched(
              epochNow(),
              commitId,
              componentId,
              name.slice(0, DISPATCH_NAME_MAX_CHARS),
              serializeParams(entry['params'] ?? {}),
              readDispatchTarget(entry),
            ),
          );
        }
      }

      // --- component-level morph spans, keyed by component id. A second
      // `morph` before its `morphed` restarts the span (the orphan start is
      // dropped, never guessed at); an unpaired `morphed` emits nothing.
      //
      // `morphed` did not exist before Livewire 3.5.11, and `Livewire.hook()`
      // validates no names — the listener below is accepted on 3.0.0 and
      // simply never called, so durations never appear and nothing says why
      // (M5.4 §7, ADR-0009 §5). The unavailability is therefore OBSERVED
      // rather than inferred: after this many starts with no completion, the
      // hook is not there. Two would be within a plausible race; three is not.
      const MORPH_STARTS_BEFORE_UNAVAILABLE = 3;
      const morphStarts = new Map<string, number>();
      let starts = 0;
      let completions = 0;
      lw.hook('morph', (payload: unknown) => {
        const live = asLiveComponent(isRecord(payload) ? payload['component'] : null);
        if (!live) return;
        morphStarts.set(live.id, monotonicNow());
        starts += 1;
        if (completions === 0 && starts >= MORPH_STARTS_BEFORE_UNAVAILABLE) {
          reportCoverage('morphDurations', false);
        }
      });
      lw.hook('morphed', (payload: unknown) => {
        const live = asLiveComponent(isRecord(payload) ? payload['component'] : null);
        if (!live) return;
        completions += 1;
        reportCoverage('morphDurations', true);
        const start = morphStarts.get(live.id);
        if (start === undefined) return;
        morphStarts.delete(live.id);
        emit(morphDone(epochNow(), live.id, Math.max(0, monotonicNow() - start)));
      });

      // --- wire:navigate soft reload (M2 §3): same sessionId and history.
      // The navigate plugin also fires `livewire:navigated` once at initial
      // page load. Only the FIRST firing with an unchanged URL is that echo
      // — a later same-URL event is a real navigation (a wire:navigate link
      // can reload the current URL while still replacing the DOM) and gets
      // the full clear/re-enumerate treatment.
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

      // Hooks first, then the initial sweep: a component initializing in
      // between lands in both paths, and duplicate observation is safe.
      enumerate();
    },
  };
}
