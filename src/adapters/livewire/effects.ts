/**
 * Response-effect capture (M5 §4) — shared by both request-capture paths so
 * v3 and v4 produce byte-identical entry shapes.
 *
 * Pinned from the shipped bundles of 3.8.2 and 4.3.3, which agree exactly:
 *
 *   `effects.html`                  the morph fragment — SIZE ONLY, plus a
 *                                   bounded excerpt (see below)
 *   `effects.redirect`              a URL string
 *   `effects.redirectUsingNavigate` a boolean flag
 *   `effects.download`              `{ content, contentType, name }`
 *
 * Two rules this module exists to enforce:
 *
 * 1. `download.content` is the base64 FILE BODY. It is dropped here and never
 *    measured, stubbed, or forwarded — it is payload, not identity. Only the
 *    filename and content type cross the boundary.
 * 2. The `html` excerpt is a DELIBERATE revision of M3's size-only decision:
 *    at most HTML_EFFECT_EXCERPT_CAP bytes, and it COUNTS AGAINST the same
 *    per-direction budget as everything else. `effects.htmlBytes` still
 *    carries the true full size, so when the budget is already spent the
 *    excerpt is simply absent and the entry behaves exactly as it did before.
 */

import {
  EFFECT_IDENTITY_MAX_CHARS,
  HTML_EFFECT_EXCERPT_CAP,
  type JsonRecord,
  type RequestDownloadIdentity,
  type RequestSuccessEntry,
} from '../../protocol';
import { serializeProperty } from '../../shared/serialization';

const utf8 = new TextEncoder();
export const byteLength = (text: string): number => utf8.encode(text).length;

const safeJson = (value: unknown): string => {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const read = (record: Record<string, unknown>, key: string): unknown => {
  try {
    return record[key];
  } catch {
    return undefined;
  }
};

const identity = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0
    ? value.slice(0, EFFECT_IDENTITY_MAX_CHARS)
    : undefined;

/**
 * Handled explicitly; these never reach the generic serializer.
 *
 * Exported because `scripts/verify-runtime-pins.mjs` checks each one still
 * EXISTS in the newest release of both majors. `effects` itself is an open
 * record — every key not named here is serialized generically, so a new one
 * needs no change — but a rename of one that IS named here is silent: we would
 * simply stop reporting redirects, or downloads, with nothing to say so.
 */
export const SPECIAL_KEYS = new Set(['html', 'redirect', 'redirectUsingNavigate', 'download']);

export interface CapturedEffects {
  /** Generic summary — `htmlBytes` plus every non-special effect. */
  effects: JsonRecord;
  /** The raw fragment, for the caller's excerpt budgeting pass ONLY. It is
   * never placed on an entry; only a bounded excerpt of it ever is. */
  html?: string;
  redirect?: string;
  redirectUsingNavigate?: boolean;
  download?: RequestDownloadIdentity;
}

export function captureEffects(value: unknown): CapturedEffects {
  const effects: JsonRecord = Object.create(null) as JsonRecord;
  const result: CapturedEffects = { effects };
  if (!isRecord(value)) return result;

  for (const key of Object.keys(value)) {
    if (SPECIAL_KEYS.has(key)) continue;
    effects[key] = serializeProperty(key, read(value, key));
  }

  const html = read(value, 'html');
  if (typeof html === 'string') {
    effects['htmlBytes'] = byteLength(html);
    result.html = html;
  }

  const redirect = identity(read(value, 'redirect'));
  if (redirect !== undefined) result.redirect = redirect;

  if (read(value, 'redirectUsingNavigate') === true) result.redirectUsingNavigate = true;

  const download = read(value, 'download');
  if (isRecord(download)) {
    const name = identity(read(download, 'name'));
    const contentType = identity(read(download, 'contentType'));
    // `content` is deliberately absent — see the module header.
    if (name !== undefined || contentType !== undefined) {
      result.download = {
        ...(name !== undefined ? { name } : {}),
        ...(contentType !== undefined ? { contentType } : {}),
      };
    }
  }

  return result;
}

/**
 * Second pass: spend whatever is left of the per-direction budget on HTML
 * excerpts, in entry order. Mutates `entries` in place.
 *
 * Order matters — everything else is already accounted for, so an excerpt can
 * only ever consume slack. When the slack runs out the remaining entries keep
 * the pre-M5 size-only shape rather than degrading anything else.
 */
export function applyHtmlExcerpts(
  entries: RequestSuccessEntry[],
  htmls: readonly (string | undefined)[],
  captureMaxBytes: number,
): void {
  let remaining = captureMaxBytes - byteLength(safeJson(entries));
  if (remaining <= 0) return;

  for (const [index, entry] of entries.entries()) {
    const html = htmls[index];
    if (html === undefined || html.length === 0) continue;
    const excerpt = boundedExcerpt(html, remaining);
    if (excerpt === undefined) return; // budget spent; the rest stay size-only
    entry.htmlExcerpt = excerpt;
    // Charge the JSON-encoded cost, escaping included, not the raw length.
    remaining -= byteLength(safeJson(excerpt));
    if (remaining <= 0) return;
  }
}

/**
 * Longest prefix satisfying BOTH bounds:
 *
 * - `HTML_EFFECT_EXCERPT_CAP` on the raw content — what the feature promises
 *   and what the protocol validator re-checks;
 * - `budget` on the JSON-ENCODED size — what the excerpt actually costs the
 *   per-direction budget. Escaping roughly doubles quote-heavy markup, so
 *   charging the raw length would let a fragment overrun its budget.
 *
 * A surrogate pair is never split: a lone half is an invalid string that
 * would render as a replacement character.
 */
function boundedExcerpt(html: string, budget: number): string | undefined {
  const contentCap = HTML_EFFECT_EXCERPT_CAP;
  const budgetCap = Math.floor(budget);
  if (budgetCap <= 0) return undefined;

  const fits = (end: number): boolean => {
    const candidate = html.slice(0, end);
    return byteLength(candidate) <= contentCap && byteLength(safeJson(candidate)) <= budgetCap;
  };

  if (fits(html.length)) return html;

  // Binary search the longest fitting prefix; both measures are monotonic in
  // prefix length, so the search is exact.
  let low = 0;
  let high = html.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(mid)) low = mid;
    else high = mid - 1;
  }

  let end = low;
  if (end > 0 && end < html.length) {
    const code = html.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  }
  return end > 0 ? html.slice(0, end) : undefined;
}
