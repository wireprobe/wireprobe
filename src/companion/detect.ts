/**
 * Companion payload detection: presence, and `v` compatibility, for both
 * channels — the `__wireprobe` key on a Livewire update response and the
 * `data-wireprobe` block in an HTML document.
 *
 * Passive only. The extension never asks the companion for anything and
 * never tells it anything (the extension's own version never travels
 * page-ward); it reads what the page already holds.
 *
 * Compatibility keys on the contract's `v` and nothing else — never on the
 * companion's package version (ADR-0012). An unknown `v` is a STATED
 * ABSENCE: nothing is read from it, it never counts as "observed", and
 * Diagnostics names the version so the developer knows to update the
 * extension.
 */

import { isAcceptedContractVersion, type CompanionContractVersion } from '../protocol';

export const COMPANION_PAYLOAD_KEY = '__wireprobe' as const;
export const COMPANION_SCRIPT_SELECTOR = 'script[type="application/json"][data-wireprobe]' as const;

/** Boot blocks read per scan. One is normal; a handful bounds a page that
 * repeats the tag without making the scan unbounded. */
export const COMPANION_BOOT_BLOCKS_MAX = 4;

export type ContractVerdict =
  | { kind: 'accepted'; v: CompanionContractVersion }
  /** A contract version this build does not know — from a newer companion. */
  | { kind: 'unsupported'; v: number }
  /** Not a companion payload at all: no `v`, or a `v` that is no version. */
  | { kind: 'foreign' };

/** Contract versions are small positive integers; anything else is not one. */
const MAX_PLAUSIBLE_CONTRACT_VERSION = 1000;

/**
 * Reads `v` off an untrusted value. Never throws: a hostile getter reads as
 * foreign.
 */
export function contractVerdict(raw: unknown): ContractVerdict {
  let v: unknown;
  try {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { kind: 'foreign' };
    v = (raw as Record<string, unknown>)['v'];
  } catch {
    return { kind: 'foreign' };
  }
  if (isAcceptedContractVersion(v)) return { kind: 'accepted', v };
  if (typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= MAX_PLAUSIBLE_CONTRACT_VERSION) {
    return { kind: 'unsupported', v };
  }
  return { kind: 'foreign' };
}
