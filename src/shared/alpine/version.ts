/**
 * Alpine's own version, read from its documented public global.
 *
 * Unlike Livewire — which publishes no version to the browser at all (see the
 * M5 pinning record) — Alpine exposes `Alpine.version`, and both pinned
 * runtimes returned `3.15.12` from it. Whatever `window.Alpine` is at the
 * time of the read IS the Alpine actually running, whether Livewire bundled
 * it or the app supplied its own; that ambiguity is the honest answer, not a
 * gap.
 *
 * Read defensively and bounded: `window.Alpine` is page-controlled, so a
 * throwing getter or a hostile value degrades to "not detected" rather than
 * breaking the announce.
 */

import { RUNTIME_VERSION_MAX_CHARS } from '../../protocol';

export function readAlpineVersion(win: unknown): string | undefined {
  try {
    const alpine = (win as { Alpine?: { version?: unknown } } | null | undefined)?.Alpine;
    const version = alpine?.version;
    if (typeof version !== 'string') return undefined;
    const trimmed = version.trim();
    return trimmed.length === 0 ? undefined : trimmed.slice(0, RUNTIME_VERSION_MAX_CHARS);
  } catch {
    return undefined;
  }
}
