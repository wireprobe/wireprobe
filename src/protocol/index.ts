/**
 * src/protocol/ — SINGLE SOURCE OF TRUTH for every frame, event, and
 * transport-control message crossing any boundary (hard constraint #2).
 * Never send an ad-hoc message; add/modify the type here first.
 *
 * Extracts to a shared package (`@wireprobe/protocol`) only if another repo
 * ever needs the contract (spec §5.1).
 */

export * from './json';
export * from './alpine';
export * from './component';
export * from './events';
export * from './requests';
export * from './companion';
export * from './frames';
export * from './ctl';
export * from './validate';
