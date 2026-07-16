/**
 * Companion payload detection — STUB until the companion ships.
 *
 * Later: presence + `v` compatibility check for both channels (the `__wireprobe`
 * response key and the `data-wireprobe` script tag). Passive only — the
 * extension never requests anything from the companion (hard constraint).
 */

export const COMPANION_PAYLOAD_KEY = '__wireprobe' as const;
export const COMPANION_SCRIPT_SELECTOR = 'script[type="application/json"][data-wireprobe]' as const;
