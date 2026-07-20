/** Version-adapter command execution surface (M3). */

import {
  cmdResult,
  type CmdResultFrame,
  type CommandFrame,
} from '../../protocol';
import {
  canonicalPathToLivewireDot,
  serializeValueAtPath,
} from '../../shared/serialization';

interface V3CommandLivewire {
  find?: (componentId: string) => unknown;
}

type CommandLivewire = V3CommandLivewire;

type WireProxy = Record<string, unknown>;

/** Sourced from the pinned Livewire 3.8.2 `$wire` properties + alias map.
 * `$refresh` is the sole intentional exception and is mapped explicitly. */
export const V3_RESERVED_CALL_NAMES = new Set([
  '__instance',
  'then',
  'on',
  'el',
  'id',
  'js',
  'get',
  'set',
  'call',
  'hook',
  'commit',
  'watch',
  'entangle',
  'toggle',
  'refresh',
  'dispatch',
  'dispatchTo',
  'dispatchSelf',
  'upload',
  'uploadMultiple',
  'removeUpload',
  'cancelUpload',
  'parent',
]);

/** Sourced independently from Livewire 4.3.3's `$wire` property/alias map.
 * Dollar-prefixed properties are rejected generically below; this set owns
 * the non-dollar aliases and reserved proxy properties. */
export const V4_RESERVED_CALL_NAMES = new Set([
  '__instance',
  'then',
  'toJSON',
  'on',
  'el',
  'id',
  'js',
  'get',
  'set',
  'refs',
  'call',
  'hook',
  'watch',
  'dirty',
  'effect',
  'commit',
  'errors',
  'island',
  'upload',
  'entangle',
  'dispatch',
  'intercept',
  'interceptAction',
  'interceptMessage',
  'interceptRequest',
  'dispatchTo',
  'dispatchSelf',
  'dispatchEl',
  'dispatchRef',
  'removeUpload',
  'cancelUpload',
  'uploadMultiple',
]);

const localError = (error: unknown, fallback: string): string => {
  let text = fallback;
  try {
    if (error instanceof Error && error.message) text = error.message;
    else if (typeof error === 'string' && error) text = error;
  } catch {
    // Host objects may throw while being inspected.
  }
  return text.replace(/[\r\n\t]+/g, ' ').slice(0, 160);
};

const unsupported = (id: string): CmdResultFrame =>
  cmdResult(id, false, undefined, 'commands unsupported on this Livewire version');

export function unsupportedCommand(command: CommandFrame): Promise<CmdResultFrame> {
  return Promise.resolve(unsupported(command.data.id));
}

function asWire(value: unknown): WireProxy | null {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
    ? (value as WireProxy)
    : null;
}

function swallowRejection(value: unknown): void {
  try {
    if (
      (typeof value === 'object' && value !== null) ||
      typeof value === 'function'
    ) {
      const then = (value as { then?: unknown }).then;
      if (typeof then === 'function') void Promise.resolve(value).catch(() => {});
    }
  } catch {
    // A hostile thenable cannot be allowed to create a second result.
  }
}

function createCommandExecutor(livewire: CommandLivewire, reservedNames: ReadonlySet<string>) {
  return async (command: CommandFrame): Promise<CmdResultFrame> => {
    const { id, componentId } = command.data;
    let wire: WireProxy | null = null;
    try {
      wire = asWire(livewire.find?.(componentId));
    } catch (error) {
      return cmdResult(id, false, undefined, localError(error, 'component lookup failed'));
    }
    if (!wire) return cmdResult(id, false, undefined, 'component not found');

    if (command.kind === 'cmd:set') {
      const dotPath = canonicalPathToLivewireDot(command.data.path);
      if (dotPath === null) {
        return cmdResult(id, false, undefined, 'path cannot be represented by Livewire');
      }
      try {
        const set = wire['$set'];
        if (typeof set !== 'function') return unsupported(id);
        const pending = set.call(wire, dotPath, command.data.value);
        swallowRejection(pending);
        return cmdResult(id, true);
      } catch (error) {
        return cmdResult(id, false, undefined, localError(error, 'set failed locally'));
      }
    }

    if (command.kind === 'cmd:call') {
      const method = command.data.method.trim();
      if (method.length === 0) return cmdResult(id, false, undefined, 'method name is required');
      if (method !== '$refresh' && (method.startsWith('$') || reservedNames.has(method))) {
        return cmdResult(id, false, undefined, 'reserved Livewire method name');
      }
      try {
        const fn = method === '$refresh' ? wire['$refresh'] : wire['$call'];
        if (typeof fn !== 'function') return unsupported(id);
        const pending =
          method === '$refresh'
            ? fn.call(wire)
            : fn.call(wire, method, ...command.data.params);
        // Command results acknowledge local dispatch only. Network/server
        // failures remain ordinary commit:error events.
        swallowRejection(pending);
        return cmdResult(id, true);
      } catch (error) {
        return cmdResult(id, false, undefined, localError(error, 'call failed locally'));
      }
    }

    const dotPath = canonicalPathToLivewireDot(command.data.path);
    if (dotPath === null) {
      return cmdResult(id, false, undefined, 'path cannot be represented by Livewire');
    }
    try {
      const get = wire['$get'];
      if (typeof get !== 'function') return unsupported(id);
      const liveValue = get.call(wire, dotPath);
      return cmdResult(id, true, serializeValueAtPath(command.data.path, liveValue));
    } catch (error) {
      return cmdResult(id, false, undefined, localError(error, 'inspect failed locally'));
    }
  };
}

export function createV3CommandExecutor(livewire: V3CommandLivewire) {
  return createCommandExecutor(livewire, V3_RESERVED_CALL_NAMES);
}

export function createV4CommandExecutor(livewire: CommandLivewire) {
  return createCommandExecutor(livewire, V4_RESERVED_CALL_NAMES);
}
