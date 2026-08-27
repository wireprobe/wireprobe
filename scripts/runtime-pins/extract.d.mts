/**
 * Types for the extractors. They live in a declaration file rather than in the
 * module because `build-corpus.mjs` runs under plain node during `pnpm build`,
 * before any TypeScript exists — the extractors have to be runnable JS.
 */

export interface RuntimeDetectFacts {
  /** Present only on v4 — the surface `detectVersion` tests first. */
  interceptRequest: boolean;
  /** True on every published release of both majors. */
  hook: boolean;
}

export interface RuntimeFacts {
  alpine: string;
  magics: string[];
  lifecycle: string[];
  hooks: string[];
  wireAliases: string[];
  wireProperties: string[];
  dispatchFields: string[];
  detect: RuntimeDetectFacts;
}

export declare class ExtractionError extends Error {
  constructor(what: string, detail: string);
}

export declare function extractAlpineVersion(source: string): string;
export declare function extractMagics(source: string): string[];
export declare function extractLifecycle(source: string): string[];
export declare function extractHooks(source: string): string[];
export declare function extractWireAliases(source: string): string[];
export declare function extractWireProperties(source: string): string[];
export declare function extractDispatchFields(source: string): string[];
export declare function extractDetect(source: string): RuntimeDetectFacts;
export declare function extractAll(source: string): RuntimeFacts;
