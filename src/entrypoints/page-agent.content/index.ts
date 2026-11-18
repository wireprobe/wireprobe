/**
 * Page agent — MAIN world, document_start (spec §1.1).
 *
 * The only context allowed to touch `window.Livewire`. Tiny and inert on
 * non-Livewire pages: listener registration plus a single `agent-probe`
 * postMessage, nothing else. No browser.* APIs exist in this world — the
 * bridge's repeated ready/token handshake is the ONLY transport signal the
 * agent can observe (spec §6).
 *
 * Owns sequencing: random sessionId per document lifetime, `evt` batching
 * (100 ms / 64 KB) with per-batch seq, and force-flush before snapshotting.
 * Owns the component registry (M2): serialized into `sync:full` as the
 * authoritative current snapshot, after the force-flush.
 */

import { detectVersion } from '../../adapters/livewire/detect';
import { CompanionReader } from '../../companion/payload';
import { ComponentRegistry } from '../../adapters/livewire/registry';
import { unsupportedCommand } from '../../adapters/livewire/commands';
import { recaptureComponent } from '../../adapters/livewire/recapture';
import type { LivewireAdapter } from '../../adapters/livewire/contract';
import { createV3Adapter } from '../../adapters/livewire/v3';
import { createV4Adapter } from '../../adapters/livewire/v4';
import type {
  Frame,
  LivewireVersion,
  NormalizedEvent,
  RuntimeCoverageKey,
} from '../../protocol';
import {
  agentAnnounce,
  cmdResult,
  componentInit,
  isCommandFrame,
  registryScan,
  runtimeCoverage,
  syncFull,
} from '../../protocol';
import {
  EVENT_BUFFER_BYTE_BUDGET,
  EVENT_BUFFER_CAPACITY,
  RingBuffer,
} from '../../shared/buffer/ring-buffer';
import { pageAddress } from '../../shared/navigation';
import { RuntimeCoverage } from '../../shared/coverage';
import { AgentBatcher } from '../../shared/messaging/agent-batcher';
import { claimAgentSlot } from '../../shared/messaging/agent-slot';
import { isPageMessage, PAGE_SOURCE } from '../../shared/messaging/page-transport';
import { randomId } from '../../shared/messaging/random-id';
import {
  AlpineInteractionObserver,
  captureAlpineScopes,
  projectEventForReplay,
  readAlpineVersion,
  readScopePath,
  SCOPE_GONE,
} from '../../shared/alpine';
import { readLivewireAssetId, readLivewireBundleBytes } from '../../shared/bundle-identity';
import { installLifecycleListeners } from '../../shared/lifecycle';
import { PageOverlay } from '../../shared/overlay';

export default defineContentScript({
  matches: ['<all_urls>'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    // First thing, before a single listener: an agent already running in this
    // document keeps it, and this one does nothing at all (see agent-slot.ts).
    if (!claimAgentSlot(window as unknown as Record<string, unknown>)) return;

    // randomId(), not crypto.randomUUID(): the latter is secure-context-only
    // and Livewire dev sites commonly run on plain HTTP (http://app.test).
    const sessionId = randomId();
    const buffer = new RingBuffer<NormalizedEvent>(
      EVENT_BUFFER_CAPACITY,
      EVENT_BUFFER_BYTE_BUDGET,
    );
    let version: LivewireVersion = null;
    let adapter: LivewireAdapter | null = null;
    let alpineObserver: AlpineInteractionObserver | null = null;
    let token: string | null = null;
    const preTokenQueue: Frame[] = [];

    function post(frame: Frame): void {
      if (token === null) {
        preTokenQueue.push(frame);
        return;
      }
      window.postMessage({ source: PAGE_SOURCE, dir: 'to-panel', token, frame }, '*');
    }

    const batcher = new AgentBatcher({ sessionId, send: post });

    // One companion reader per document, shared by both adapters: channel A
    // reaches it through the adapter's success terminal, channel B through the
    // reads below. It holds no version knowledge, and it never writes to the
    // page — the payloads are read, never removed from what the page holds.
    const companion = new CompanionReader({ emit });

    function emit(event: NormalizedEvent): void {
      const replayEvent = projectEventForReplay(event, buffer.remainingByteBudget);
      if (replayEvent) buffer.push(replayEvent);
      batcher.push(event);
      alpineObserver?.observe(event);
      // A soft navigation replaces the DOM under every outline; clearing here
      // covers both adapters without either of them knowing about the overlay.
      if (event.type === 'page:navigated') {
        overlay.clear();
        // The swapped-in page may carry a new companion block (channel B).
        // One without leaves what this document already observed intact.
        companion.readDocument(document);
      }
    }

    /**
     * Channel B at boot. Livewire's script build dispatches `livewire:init`
     * from `DOMContentLoaded` (3.8.10 and 4.4.7), so the block — injected just
     * before `</body>`, after Livewire's own script tag — is already parsed by
     * then. An app that starts Livewire itself may do so earlier; the
     * `DOMContentLoaded` read covers that, and a block is read at most once.
     */
    function readBootBlock(): void {
      companion.readDocument(document);
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => companion.readDocument(document), {
          once: true,
        });
      }
    }

    // A later registration can reparent an earlier component (M2 §3); the
    // upserted snapshot keeps the mirrored tree correct between full syncs.
    const registry = new ComponentRegistry({
      onReparented: (ids) => {
        for (const id of ids) {
          const snap = registry.snapshotOf(id);
          if (snap) emit(componentInit(Date.now(), snap));
        }
      },
      // The census is a fact about the PAGE, not about one component, so it
      // travels as an event: a panel that attaches mid-session then learns
      // it from the batch stream without waiting for a reason to re-sync.
      onScan: (scan) => emit(registryScan(Date.now(), scan)),
    });

    // Version-independent, like the M4 Alpine capture: it works off registry
    // roots and never learns which Livewire version is running.
    // BOTH arguments, always. A narrowing arrow — `(target) => …` — is a
    // legal assignment to a two-parameter callback type, so dropping `scope`
    // here typechecked, passed a node-counting e2e, and silently outlined the
    // whole component for every scope Locate (field-reported 2026-08-26).
    const overlay = new PageOverlay((target, scope) =>
      registry.overlayTargets(target, scope),
    );

    // What this runtime was OBSERVED not to provide (M5.4 §7). Emitted only
    // when the set changes, so an adapter may report the same fact on every
    // morph without producing a stream of identical events.
    const coverage = new RuntimeCoverage();
    const reportCoverage = (key: RuntimeCoverageKey, available: boolean): void => {
      const changed = coverage.report(key, available);
      if (changed) emit(runtimeCoverage(Date.now(), changed));
    };

    function announce(): void {
      // Lazy re-detection catches legacy pages (no `livewire:init`) when the
      // panel asks — detection only, never hooks (spec §2).
      if (version === null) version = detectVersion(window as never);
      // Read on every announce, not once: the first announce can precede
      // Alpine's own boot, and the `livewire:init` announce that follows
      // then carries it.
      // Both reads happen on EVERY announce, not once. The first announce can
      // precede Alpine's boot, and the resource-timing entry for the bundle
      // only exists once the bundle has loaded — the `livewire:init` announce
      // that follows carries what the first one could not.
      post(
        agentAnnounce(
          sessionId,
          version,
          readAlpineVersion(window),
          readLivewireBundleBytes(window),
          readLivewireAssetId(window),
          // Where this document is: the panel tells another site in the same
          // tab from a reload of this one by it.
          pageAddress(location.href),
        ),
      );
    }

    window.addEventListener('message', (e: MessageEvent) => {
      if (e.source !== window) return;
      const msg: unknown = e.data;
      if (!isPageMessage(msg)) return;

      if (msg.dir === 'bridge-hello' || msg.dir === 'bridge-ready') {
        token = msg.token;
        while (preTokenQueue.length > 0) post(preTokenQueue.shift()!);
        // bridge-ready = a Port was (re-)established: transport-ready signal.
        if (msg.dir === 'bridge-ready') announce();
        return;
      }

      if (msg.dir === 'to-page' && msg.token === token) {
        const frame = msg.frame;
        if (frame.kind === 'hello') {
          announce();
        } else if (frame.kind === 'sync:request') {
          // Force-flush BEFORE snapshotting so throughSeq covers every event
          // the snapshot reflects (spec §6 — the pending-batch race); the
          // registry serialized after that is the authoritative current
          // snapshot (M2 §1).
          const throughSeq = batcher.forceFlush();
          alpineObserver?.rescan();
          post(
            syncFull(
              sessionId,
              throughSeq,
              buffer.toArray(),
              registry.snapshots(),
              registry.scanCensus(),
              coverage.snapshot(),
              companion.snapshot(),
            ),
          );
        } else if (frame.kind === 'cmd:watch') {
          // Version-independent like cmd:highlight, so it never reaches a
          // version adapter. Acked even with no observer installed (an
          // Alpine-less v2/legacy page): the watch is simply inert there,
          // which is a truthful "accepted, nothing to read" rather than an
          // error the panel would have to explain.
          alpineObserver?.setWatched(frame.data.componentId);
          post(cmdResult(frame.data.id, true));
        } else if (frame.kind === 'cmd:highlight') {
          // Version-independent, so it never reaches a version adapter. With a
          // scope key the outline narrows to that `x-data` element (M5.2 §3).
          const ok = overlay.apply(
            frame.data.target,
            frame.data.scroll === true,
            frame.data.scope,
          );
          post(
            ok
              ? cmdResult(frame.data.id, true)
              : cmdResult(
                  frame.data.id,
                  false,
                  undefined,
                  frame.data.scope === undefined ? 'highlight failed locally' : SCOPE_GONE,
                ),
          );
        } else if (frame.kind === 'cmd:recapture') {
          // "Read this component again, now" — BOTH halves of what the panel
          // shows for it (ADR-0007 decision 2). The reads the observer already
          // performs on interaction, on the user's schedule instead of the
          // page's. Version-independent, and never a polling surface.
          const outcome = recaptureComponent(registry, frame.data.componentId, Date.now());
          for (const event of outcome.events) emit(event);
          post(cmdResult(frame.data.id, outcome.ok, undefined, outcome.error));
        } else if (frame.kind === 'cmd:inspect' && frame.data.scope !== undefined) {
          // A scope-addressed inspect resolves through Alpine, not `$wire`,
          // so it is answered here and never reaches a version adapter
          // (ADR-0005 §3).
          const root = registry.rootOf(frame.data.componentId);
          const read = root
            ? readScopePath(
                root,
                frame.data.scope,
                frame.data.path,
                (window as { Alpine?: unknown }).Alpine as never,
              )
            : ({ ok: false, error: 'component not found' } as const);
          post(
            read.ok
              ? cmdResult(frame.data.id, true, read.value)
              : cmdResult(frame.data.id, false, undefined, read.error),
          );
        } else if (isCommandFrame(frame)) {
          // Connection-scoped commands bypass batching/replay entirely.
          const execute = adapter?.execute ?? unsupportedCommand;
          void execute(frame)
            .then(post)
            .catch(() => post(cmdResult(frame.data.id, false, undefined, 'command failed locally')));
        }
      }
    });

    /**
     * Installs nothing until Livewire is actually there, and installs at most
     * once however many signals arrive. Repeated bridge readiness / hello /
     * sync:request frames never reach it, and the adapter guards against
     * reinstallation regardless (M2 §4).
     *
     * Detection, not the event, is the gate: a no-detection call leaves the
     * agent uninstalled and still armed, so the `livewire:init` listener below
     * can boot it the moment Livewire does arrive.
     */
    let booted = false;
    function bootLivewire(): void {
      if (booted) return;
      const detected = detectVersion(window as never);
      if (detected === null) return;
      booted = true;
      version = detected;
      if (version === 3 || version === 4 || version === 'legacy') {
        emit({ type: 'livewire:detected', version, ts: Date.now() });
        // Before the announce, so the sync:full it prompts already carries
        // what the document block said.
        readBootBlock();
        announce();
      }
      if (version === 3 || version === 4) {
        // Installed only after detection, so an Alpine-only page never
        // produces lifecycle rows (M5 §3).
        installLifecycleListeners(document, emit);
        registry.setAlpineCapture((root, componentId) =>
          captureAlpineScopes(
            root,
            componentId,
            (window as { Alpine?: unknown }).Alpine as never,
          ),
        );
        alpineObserver = new AlpineInteractionObserver(registry, emit);
        alpineObserver.install();
        // Known as soon as the observer is up: either Alpine is there to hold
        // a reactive effect or it is not, and the pane's freshness depends on
        // which (M5.3 §3).
        reportCoverage('reactiveStateWatch', alpineObserver.reactiveWatchAvailable);
      }
      // Legacy stays detection-only forever.
      if (version === 3) {
        adapter = createV3Adapter();
        adapter.install({
          emit,
          registry,
          livewire: (window as { Livewire?: unknown }).Livewire,
          reportCoverage,
          readCompanion: (json, text, requestId) => companion.readUpdate(json, text, requestId),
        });
      } else if (version === 4) {
        adapter = createV4Adapter();
        adapter.install({
          emit,
          registry,
          livewire: (window as { Livewire?: unknown }).Livewire,
          reportCoverage,
          readCompanion: (json, text, requestId) => companion.readUpdate(json, text, requestId),
        });
      }
    }

    document.addEventListener('livewire:init', bootLivewire, { once: true });

    // A LATE INJECTION starts in a document where `livewire:init` fired long
    // ago and will never fire again — Firefox re-injects content scripts into
    // open tabs when a temporary add-on is reloaded. Livewire is already on
    // `window` there, which is the same signal `announce()` reads, so boot
    // from it directly. At document_start on a real page load nothing is
    // detected yet and this is a no-op, leaving the listener to do the work.
    //
    // A late install has still missed every hook that fired before it. The
    // adapter's own sweep (`Livewire.all()`) makes the component tree whole;
    // the history genuinely is empty, and stays honestly empty.
    bootLivewire();

    // Boot-order handshake: if the bridge loaded first, ask it to repeat
    // bridge-hello so we obtain the token.
    window.postMessage({ source: PAGE_SOURCE, dir: 'agent-probe' }, '*');
  },
});
