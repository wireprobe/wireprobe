export declare const COMPANION_PAYLOAD_KEY: '__wireprobe';
export declare const UPDATE_PATH: RegExp;
export declare function isUpdateRequest(method: string, url: string): boolean;
export declare function updateFixtureFor(
  fixtures: { update?: unknown; byCall?: Record<string, unknown> },
  requestBody: string | null | undefined,
): unknown;
export declare function injectUpdate<T>(body: T, fixture: unknown): T;
export declare function scriptSafeJson(value: unknown): string;
export declare function injectDocument<T>(html: T, fixture: unknown): T;
