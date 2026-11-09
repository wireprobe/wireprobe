export interface CompanionFixtures {
  boot?: unknown;
  update?: unknown;
  /** Per called method: `provision` → the job payload, say. Falls back to `update`. */
  byCall?: Record<string, unknown>;
}
export declare function withFreshId(fixture: unknown, counter: number): unknown;
export declare function installCompanionRoutes(
  context: { route: (...args: never[]) => Promise<unknown> },
  fixtures: CompanionFixtures,
  options?: { freshIds?: boolean },
): Promise<void>;
