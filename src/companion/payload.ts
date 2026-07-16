/**
 * Companion payload handling — STUB until the companion ships.
 *
 * Later: extract + strip the `__wireprobe` key, schema-validate and size-cap
 * BEFORE anything enters the protocol (untrusted page-origin input — hard
 * constraint #8), then normalize and emit `pro:data` events (ring-buffered
 * and sequenced like every normalized event, spec §6).
 */

export {};
