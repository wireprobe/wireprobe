/**
 * Livewire version detection (spec §2 detection order).
 *
 * Reads window properties — never a bare `Livewire` identifier, which throws
 * ReferenceError when undeclared (the no-console-errors criterion applies on
 * non-Livewire pages too).
 *
 * 'legacy' (v2 or older) is DETECTION ONLY: the panel shows "unsupported
 * version"; no adapter, no hooks, no badge — ever.
 */

import type { LivewireVersion } from '../../protocol';

interface LivewireGlobals {
  Livewire?: {
    interceptRequest?: unknown;
    hook?: unknown;
  };
  livewire?: unknown;
}

export function detectVersion(win: LivewireGlobals): LivewireVersion {
  const lw = win.Livewire;
  if (typeof lw?.interceptRequest === 'function') return 4;
  if (typeof lw?.hook === 'function') return 3;
  if (win.livewire) return 'legacy';
  return null;
}
