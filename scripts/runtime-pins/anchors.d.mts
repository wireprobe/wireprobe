/** Each major's first and last published release. Shared by the cache-warming
 * CI step and `e2e/specs/runtime-surface.spec.ts`, so they cannot disagree. */
export declare function anchorVersions(versions: readonly string[]): string[];
