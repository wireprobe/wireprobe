/**
 * The extension's own identity, for Diagnostics — the first of the three
 * version numbers a bug report needs (extension, companion package,
 * contract), and never compared with either of the others.
 *
 * The manifest version needs no permission on either browser. Read
 * defensively: outside an extension context (tests) there is no runtime.
 */

import { browser } from 'wxt/browser';

export function extensionVersion(): string | null {
  try {
    return browser?.runtime?.getManifest?.().version ?? null;
  } catch {
    return null;
  }
}

/** `chrome` or `firefox`, fixed at build time. */
export const BUILD_TARGET: string = import.meta.env.BROWSER ?? 'unknown';
