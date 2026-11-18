/**
 * Mask values (ADR-0002, M6.3 decisions B and C).
 *
 * One transform, applied at RENDER and nowhere else: the agent, the protocol
 * and the buffer never learn the toggle exists, so turning it off shows what
 * is already here without anything being captured again. Every captured leaf
 * value becomes the glyph; structure stays — keys, types, container sizes,
 * stub sizes, counts and timings.
 *
 * The glyph is three bullets and never anything shorter or longer, so it
 * cannot leak a value's length, and it cannot be read as `—` (empty) or as
 * `null`. Copy copies what is shown (decision C): a masked value copies as
 * the glyph, keys and structure intact.
 *
 * This is NOT a security boundary. The values are still in the buffer, the
 * browser's Network tab and the console; the toggle exists for screen shares
 * and screenshots, and the panel says so where the toggle lives.
 */

import type { CompanionPayload, CompanionQueryRow, JsonValue } from '../../../protocol';
import { isSerializedStub, type SerializedStub } from '../../../shared/serialization';

export const MASK_GLYPH = '•••';

/** A stub keeps its type, size, path and reason — they are structure — and
 * loses only the preview, which is the value's own text. */
export function maskStub(stub: SerializedStub): SerializedStub {
  return stub.preview === undefined ? stub : { ...stub, preview: MASK_GLYPH };
}

/** The value with every leaf scalar replaced by the glyph. */
export function maskJson(value: JsonValue): JsonValue {
  if (value === null || typeof value !== 'object') return MASK_GLYPH;
  if (isSerializedStub(value)) return maskStub(value);
  if (Array.isArray(value)) return value.map(maskJson);
  const out: Record<string, JsonValue> = {};
  for (const [key, child] of Object.entries(value)) out[key] = maskJson(child);
  return out;
}

/**
 * A navigation's path for display. Masked, the path stays — it is where the
 * reader is, like a request's address — and the query string, which carries
 * values, is replaced by the glyph.
 */
export function navigationPathText(path: string, masked: boolean): string {
  const at = path.indexOf('?');
  return masked && at >= 0 ? `${path.slice(0, at)}?${MASK_GLYPH}` : path;
}

/** `value` as JSON text, masked when asked. */
export function jsonText(value: JsonValue | undefined, masked: boolean): string {
  if (value === undefined) return '';
  try {
    return JSON.stringify(masked ? maskJson(value) : value) ?? '';
  } catch {
    return '';
  }
}

/** A scalar string shown on its own (a header value, a URL, a file name). */
export const maskText = (text: string, masked: boolean): string => (masked ? MASK_GLYPH : text);

/**
 * Split text into plain runs and glyph runs, so a line built as a string
 * (`manifest.0.qty = •••`) can draw each glyph in its box. Only called while
 * masking is on, when every value in the line already IS the glyph.
 */
export function maskSegments(text: string): { text: string; glyph: boolean }[] {
  const parts = text.split(MASK_GLYPH);
  const out: { text: string; glyph: boolean }[] = [];
  parts.forEach((part, index) => {
    if (index > 0) out.push({ text: MASK_GLYPH, glyph: true });
    if (part.length > 0) out.push({ text: part, glyph: false });
  });
  return out;
}

/**
 * A companion payload as the Server tab shows it while masked: bindings,
 * samples and validation messages become the glyph; the SQL shape, origins,
 * table and column names, counts and timings stay — they are structure.
 */
export function maskPayload(data: CompanionPayload): CompanionPayload {
  const rows = (list: CompanionQueryRow[] | undefined): CompanionQueryRow[] | undefined =>
    list?.map((row) =>
      row.withheld !== undefined
        ? row
        : {
            ...row,
            variants: row.variants.map((variant) => ({
              ...variant,
              bindings: variant.bindings.map(() => MASK_GLYPH),
              ...(variant.sample === undefined ? {} : { sample: MASK_GLYPH }),
            })),
          },
    );
  return {
    ...data,
    ...(data.queries === undefined ? {} : { queries: rows(data.queries) }),
    ...(data.components === undefined
      ? {}
      : {
          components: data.components.map((component) => ({
            ...component,
            ...(component.queries === undefined ? {} : { queries: rows(component.queries) }),
            ...(component.validation === undefined
              ? {}
              : {
                  validation: component.validation.map((entry) => ({
                    ...entry,
                    messages: entry.messages.map(() => MASK_GLYPH),
                  })),
                }),
          })),
        }),
  };
}
