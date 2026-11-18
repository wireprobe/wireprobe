/**
 * Panel-side connection controller (spec §1.4, §6).
 *
 * Connects with a Port named `wireprobe-panel:<tabId>` — tab routing lives in
 * the Port name, never in frames. The panel ALWAYS reconnects with backoff
 * (it exists only while devtools is open) and, unless its wake-exhaustion
 * latch is set, issues `hello`/`sync:request` after every (re)connect.
 *
 * The latch is panel-owned and per navigation epoch: cleared only by
 * navigation (`devtools.network.onNavigated`) or an explicit user retry.
 */

import type { CommandFrame, Frame, JsonValue } from '../../protocol';
import {
  cmdCall,
  cmdDispatch,
  cmdHighlight,
  cmdInspect,
  cmdSet,
  cmdRecapture,
  cmdWatch,
  hello,
  isCtlMessage,
  isFrame,
  syncRequest,
} from '../../protocol';
import { PanelHandshakePolicy } from '../../shared/messaging/panel-policy';
import { ReplayGate } from '../../shared/messaging/replay-gate';
import { randomId } from '../../shared/messaging/random-id';
import { useCommandsStore } from './stores/commands';
import { useConnectionStore } from './stores/connection';
import { useMirrorStore } from './stores/mirror';
import { useUiStore } from './stores/ui';
import { canDispatchCommands } from './viewmodel/editing';
import { deriveUncommitted } from './viewmodel/uncommitted';
import { HighlightDriver } from './highlight';
import { WatchDriver } from './watch';

type Port = ReturnType<typeof browser.runtime.connect>;

const RECONNECT_BACKOFF_MS = [250, 500, 1000, 2000];

/** How long a fresh Port may stay silent before it is treated as dead.
 * Port creation is not liveness: a wedged background (e.g. stuck STARTING
 * after a manual Stop) yields connectable-but-dead Ports that never fire
 * onDisconnect — without this, the panel hangs on "Connecting…" until
 * Chrome's watchdog reaps the worker (spec §6). The background acks every
 * fresh Port immediately (ctl:ack), so any healthy Port speaks well within
 * this window. */
const LIVENESS_TIMEOUT_MS = 2000;

export interface DispatchTargeting {
  componentId?: string;
  self?: boolean;
  targetName?: string;
}

/**
 * `throughSeq` is the one piece of protocol vocabulary that reaches a user's
 * eyes, and the two questions it actually prompts are "how many of what?" and
 * "does it line up with the other tabs?" — so the tooltip answers exactly
 * those, in that order.
 */
const THROUGH_SEQ_HINT =
  'The page agent sends events in batches; this is the last batch number this ' +
  'snapshot covers. It counts batches, not events, and is unrelated to the row ' +
  'counts in the other tabs. The panel syncs each time it reconnects, which ' +
  'on an idle page is whenever the browser stops the idle extension; a run ' +
  'of syncs is counted on one line, with the latest number.';

export interface PanelConnection {
  /** Explicit user retry: clears the latch and re-runs the handshake. */
  retry: () => void;
  set: (componentId: string, path: string, value: JsonValue) => boolean;
  call: (componentId: string, method: string, params: JsonValue[]) => boolean;
  /** `scope` addresses an Alpine scope key; without it the path is a Livewire
   * property path, exactly as it always was (M5.2 §2). */
  inspect: (componentId: string, path: string, scope?: string) => boolean;
  /**
   * Draw or clear the on-page overlay. Deliberately UNTRACKED: hover
   * re-asserts it about once a second, so recording it would evict real
   * command history within seconds. The agent still acks it; we ignore the
   * ack because the outcome is visible on the page itself.
   */
  highlight: (target: string, scroll?: boolean, scope?: string) => boolean;
  /** Replay a captured event. Tracked like every other active command. */
  dispatch: (name: string, params: JsonValue, targeting?: DispatchTargeting) => boolean;
  /**
   * Point the agent's live-state re-read at one component, or clear it with
   * `null` (M5.1 §1). UNTRACKED for the same reason `highlight` is: it is a
   * subscription, not an operation with an outcome the user is waiting on,
   * and recording it would spend bounded command history on selection
   * changes. The agent still acks it.
   */
  watch: (componentId: string | null) => boolean;
  /**
   * Re-capture one component's Alpine scopes now (M5.2 §6). UNTRACKED: its
   * whole result is the `alpine:scopes` event that follows, and the scopes
   * re-rendering says everything a command row could.
   */
  recapture: (componentId: string) => boolean;
}

/** Module handle so the UI can trigger the explicit retry (latch clear). */
export const panel: PanelConnection = {
  retry: () => {},
  set: () => false,
  call: () => false,
  inspect: () => false,
  highlight: () => false,
  dispatch: () => false,
  watch: () => false,
  recapture: () => false,
};

/** Shared by the shell (selection, visibility) and the re-sync path below. */
export const watched = new WatchDriver(panel);

/**
 * The ONE writer of the on-page overlay, shared by the shell's ambient
 * highlight and by every Locate — component or Alpine scope. Anything that
 * draws around it gets overwritten by this driver's heartbeat within a second
 * (see ./highlight.ts).
 */
export const highlights = new HighlightDriver(panel, {
  setTimer: (callback, delay) => globalThis.setTimeout(callback, delay) as unknown as number,
  clearTimer: (timer) => globalThis.clearTimeout(timer),
});

export function startPanelConnection(): PanelConnection {
  const connection = useConnectionStore();
  const mirror = useMirrorStore();
  const ui = useUiStore();
  const commands = useCommandsStore();
  const gate = new ReplayGate();
  const latch = new PanelHandshakePolicy();
  const tabId = browser.devtools.inspectedWindow.tabId;

  let port: Port | null = null;
  let backoffIndex = 0;
  let syncRequested = false;
  let recycleLogged = false;
  /** The document the agent last announced: its origin tells another site in
   * the tab from a reload, its path says where a reload landed. */
  let page: { origin: string; path: string } | undefined;
  /** The announce named a different origin than the one before it. */
  let siteChanged = false;

  function scheduleReconnect(): void {
    const delay = RECONNECT_BACKOFF_MS[Math.min(backoffIndex, RECONNECT_BACKOFF_MS.length - 1)]!;
    backoffIndex += 1;
    setTimeout(() => {
      latch.onReconnected(); // no-op by contract — reconnects never clear the latch
      connect();
    }, delay);
  }

  function send(frame: Frame): void {
    try {
      port?.postMessage(frame);
    } catch {
      // Port died between disconnect callback and this call; reconnect
      // machinery below handles it.
    }
  }

  function handshake(): void {
    if (!latch.canSendFrames) return; // latched frames would re-arm wake (spec §6)
    syncRequested = false;
    send(hello());
  }

  function requestSync(): void {
    if (!latch.canSendFrames || syncRequested) return;
    syncRequested = true;
    connection.beginSync();
    send(syncRequest());
  }

  function armTimeout(id: string): void {
    setTimeout(() => commands.timeout(id), 10_000);
  }

  function dispatch(command: CommandFrame, track = true): boolean {
    if (
      port === null ||
      !canDispatchCommands(connection.status, connection.syncing) ||
      !latch.canSendFrames
    ) {
      return false;
    }
    if (track) {
      commands.register(command);
      armTimeout(command.data.id);
    }
    send(command);
    return true;
  }

  function onFrame(frame: Frame): void {
    switch (frame.kind) {
      case 'agent:announce': {
        mirror.setAnnounce(frame.data);
        const v = frame.data.livewireVersion;
        if (v === null) {
          connection.setStatus('no-livewire');
        } else if (v === 'legacy') {
          connection.setStatus('unsupported');
          connection.log('Livewire v2 or older detected — unsupported (detection only)');
        } else {
          connection.setStatus('connected');
        }
        if (frame.data.page !== undefined) {
          if (page !== undefined && frame.data.page.origin !== page.origin) siteChanged = true;
          page = frame.data.page;
        }
        requestSync();
        break;
      }
      case 'sync:full': {
        const previousSessionId = gate.currentSessionId;
        // Only the watched component can carry marks — it is the only one a
        // local re-read ever touches — so the honesty check costs one diff.
        const selected = mirror.components.find((c) => c.id === ui.selectedComponentId);
        const hadUncommitted =
          selected !== undefined &&
          deriveUncommitted(selected.state, mirror.committedFor(selected.id)).values > 0;
        const { sessionChanged } = gate.acceptSyncFull(
          frame.data.sessionId,
          frame.data.throughSeq,
        );
        mirror.replaceFromSync(frame.data);
        // Panel-local state survives the replacement; only references that
        // no longer resolve are pruned (M2 §5).
        ui.pruneAgainst(mirror.components);
        const reissues = commands.prepareAfterSync(
          previousSessionId,
          frame.data.sessionId,
          mirror.components,
          randomId,
        );
        syncRequested = false;
        connection.endSync();
        for (const command of reissues) {
          send(command);
          armTimeout(command.data.id);
        }
        if (sessionChanged) {
          // Another site in the same tab: the log starts over with it, as
          // every other tab does. The same site reloaded: one more line.
          if (siteChanged && page !== undefined) connection.startOver(page.origin, page.path);
          else connection.logSessionReplaced(page?.path);
          siteChanged = false;
        }
        // Visits the buffer holds that the log has not seen (the panel was
        // closed, or disconnected, when they happened).
        connection.logNavigations(frame.data.events);
        if (!sessionChanged) connection.logSync(frame.data.throughSeq, THROUGH_SEQ_HINT);
        // Only a REPLACED SESSION resets the marks now: the baseline survives
        // the routine reconnect-driven re-sync (see the mirror store). When it
        // does reset, say so rather than showing a pane that merely looks
        // clean while the values are still unsent (M5.1 §2).
        if (sessionChanged && hadUncommitted) {
          connection.log('page reloaded — uncommitted marks reset until the next commit');
        }
        // Re-assert the watch: a replaced session has no memory of it.
        watched.reassert(ui.selectedComponentId);
        // Batches that arrived while this sync was in flight.
        for (const queued of mirror.drainQueued()) {
          if (gate.decideBatch(queued.data.sessionId, queued.data.seq) === 'apply') {
            mirror.appendEvents(queued.data.events);
            connection.logNavigations(queued.data.events);
          }
        }
        break;
      }
      case 'cmd:result':
        commands.resolve(frame.data);
        break;
      case 'evt': {
        const decision = gate.decideBatch(frame.data.sessionId, frame.data.seq);
        if (decision === 'apply') {
          mirror.appendEvents(frame.data.events);
          connection.logNavigations(frame.data.events);
        } else if (decision === 'queue') {
          // Unknown session — a reload happened; queue and re-sync.
          mirror.queueBatch(frame);
          requestSync();
        }
        // 'drop': duplicate of snapshot/replay — discarded (spec §6)
        break;
      }
      default:
        break; // hello/sync:request never arrive panel-side
    }
  }

  function connect(): void {
    const thisPort = browser.runtime.connect({ name: `wireprobe-panel:${tabId}` });
    port = thisPort;
    let alive = false;
    if (latch.canSendFrames) connection.setStatus('connecting');

    // Liveness watchdog: the background acks instantly (ctl:ack); a Port
    // that stays silent is dead — recycle it and keep retrying with backoff.
    setTimeout(() => {
      if (port !== thisPort || alive) return;
      if (!recycleLogged) {
        connection.log('background unresponsive — recycling connection');
        recycleLogged = true;
      }
      try {
        thisPort.disconnect(); // self-disconnect fires no own onDisconnect
      } catch {
        // already gone
      }
      port = null;
      scheduleReconnect();
    }, LIVENESS_TIMEOUT_MS);

    thisPort.onMessage.addListener((msg: unknown) => {
      alive = true; // any message (ctl:ack included) proves the background lives
      recycleLogged = false;
      backoffIndex = 0; // healthy traffic resets backoff
      if (isCtlMessage(msg)) {
        if (msg.ctl === 'wake-exhausted') {
          latch.onWakeExhausted();
          connection.latch();
          connection.log('page inaccessible or not connected — open or reload a supported page');
        }
        return; // ctl:ack and friends carry no application data
      }
      if (isFrame(msg)) onFrame(msg);
    });

    thisPort.onDisconnect.addListener(() => {
      if (port !== thisPort) return; // a recycled Port's late disconnect
      port = null;
      if (latch.canSendFrames) connection.setStatus('disconnected');
      scheduleReconnect();
    });

    handshake();
  }

  // Navigation = new epoch: clear the latch and re-handshake (spec §6).
  //
  // It is NOT logged from here. Browsers disagree on what raises this signal
  // — Chrome raises it for a `wire:navigate` visit's history changes (twice a
  // visit), Firefox only for a real document load — and on when. The log's
  // lines come from the page agent instead: its events for a visit, its
  // announce for the document a reload or another site landed on.
  browser.devtools.network.onNavigated.addListener(() => {
    latch.onNavigated();
    connection.clearLatch();
    connection.setStatus('connecting');
    handshake();
  });

  connect();

  panel.retry = () => {
    latch.onRetry();
    connection.clearLatch();
    connection.setStatus('connecting');
    connection.log('manual retry');
    handshake();
  };
  panel.set = (componentId, path, value) => dispatch(cmdSet(randomId(), componentId, path, value));
  panel.call = (componentId, method, params) =>
    dispatch(cmdCall(randomId(), componentId, method, params));
  panel.inspect = (componentId, path, scope) =>
    dispatch(cmdInspect(randomId(), componentId, path, scope));
  panel.highlight = (target, scroll, scope) =>
    dispatch(cmdHighlight(randomId(), target, scroll, scope), false);
  panel.dispatch = (name, params, targeting = {}) =>
    dispatch(cmdDispatch(randomId(), name, params, targeting));
  panel.watch = (componentId) => dispatch(cmdWatch(randomId(), componentId), false);
  panel.recapture = (componentId) =>
    dispatch(cmdRecapture(randomId(), componentId), false);
  return panel;
}
