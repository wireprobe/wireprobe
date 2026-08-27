/** Types for the comparison rules; the module itself must be plain JS because
 * `verify-runtime-pins.mjs` runs under node during `pnpm build`. */

export interface RuleOutcome {
  failures: string[];
  notes: string[];
}

export interface ClosedSetCheck<Release> {
  label: string;
  ours: ReadonlySet<string>;
  releases: Record<string, Release>;
  factOf: (release: Release) => readonly string[];
  majors?: number[];
  extras?: Record<string, string>;
}

export interface RegisteredHookCheck<Release> {
  names: readonly string[];
  releases: Record<string, Release>;
  major: number;
  source: string;
}

export declare const majorOf: (version: string) => number;
export declare const bySemver: (a: string, b: string) => number;
export declare function checkClosedSet<Release>(check: ClosedSetCheck<Release>): RuleOutcome;
export declare function checkRegisteredHooks<Release>(check: RegisteredHookCheck<Release>): RuleOutcome;
