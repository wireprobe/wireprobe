/**
 * The companion payload reader — one per page agent, shared by both version
 * adapters, with no Livewire version knowledge of its own.
 *
 * Pipeline, per payload: extract → strip → validate → cap → normalize → emit.
 *
 * - EXTRACT reads the `__wireprobe` key off the response object Livewire
 *   already parsed (channel A, `update`), or the text of a `data-wireprobe`
 *   block (channel B, `boot`).
 * - STRIP means removed from what the extension MEASURES AND STORES: the
 *   member's bytes come out of the reported response size and become the
 *   payload's own cost. It never means deleting the key from the object
 *   Livewire handed over — the agent observes, it does not edit the
 *   application's data.
 * - VALIDATE is the contract's structure without its caps
 *   (`isCompanionPayloadShape`); CAP and NORMALIZE build a fresh, bounded
 *   copy (`projectPayload`), which must then pass the contract itself before
 *   anything is emitted.
 *
 * The payload is untrusted page-origin input. Every failure — wrong types, a
 * stranger's object under the key, a getter that throws, a cycle — drops the
 * payload silently and leaves everything else exactly as it was. Nothing in a
 * payload changes what the agent captures or measures (M6 rule 3).
 */

import {
  COMPANION_NAME_MAX_CHARS,
  COMPANION_PAYLOAD_MAX_BYTES,
  COMPANION_UNSUPPORTED_MAX,
  companionData,
  companionState,
  isCompanionPayload,
  isCompanionPayloadShape,
  type CompanionPayload,
  type CompanionPhase,
  type CompanionState,
  type NormalizedEvent,
} from '../protocol';
import { randomId } from '../shared/messaging/random-id';
import {
  COMPANION_BOOT_BLOCKS_MAX,
  COMPANION_PAYLOAD_KEY,
  COMPANION_SCRIPT_SELECTOR,
  contractVerdict,
} from './detect';
import { projectPayload } from './normalize';

/**
 * What a successfully read update payload cost the response. The adapter
 * subtracts `bytes` from the response size it reports, so server data never
 * inflates a Livewire response. `approximate` is set when the member could
 * not be located in the response text and was measured by re-serializing it.
 */
export interface CompanionStrip {
  bytes: number;
  approximate: boolean;
}

export interface CompanionReaderServices {
  emit: (event: NormalizedEvent) => void;
  epochNow?: () => number;
  newId?: () => string;
}

/** Boot payload ids remembered for dedupe — a `wire:navigate` swap re-reads
 * the block, and the same payload must not be emitted twice. */
const SEEN_BOOT_IDS_MAX = 64;

const utf8 = new TextEncoder();

/** UTF-8 byte length. */
export const utf8Bytes = (text: string): number => utf8.encode(text).length;

const isWhitespace = (char: string | undefined): boolean =>
  char === ' ' || char === '\n' || char === '\r' || char === '\t';

const KEY_TOKEN = `"${COMPANION_PAYLOAD_KEY}"`;

/**
 * Locates the `__wireprobe` member in a response body, when it is the LAST
 * member of the top-level object — which is where the companion puts it (it
 * appends the key after Livewire built the response).
 *
 * The candidate value must run from the key to the object's closing brace
 * and parse as JSON on its own. A key nested deeper, or one that is not the
 * last member, cannot satisfy that — the slice would carry unbalanced braces
 * or a following member — so a match is unambiguous. An unescaped
 * `"__wireprobe"` cannot occur inside a JSON string, where quotes are escaped.
 *
 * Returns the member's span including its leading comma: exactly the bytes
 * the companion added.
 */
export function locateTailMember(text: string): { start: number; end: number } | null {
  let close = text.length - 1;
  while (close >= 0 && isWhitespace(text[close])) close -= 1;
  if (close < 0 || text[close] !== '}') return null;
  let end = close;
  while (end > 0 && isWhitespace(text[end - 1])) end -= 1;

  let from = text.length;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const at = text.lastIndexOf(KEY_TOKEN, from - 1);
    if (at < 0) return null;
    from = at;
    let colon = at + KEY_TOKEN.length;
    while (isWhitespace(text[colon])) colon += 1;
    if (text[colon] !== ':') continue;
    try {
      JSON.parse(text.slice(colon + 1, end));
    } catch {
      continue;
    }
    let before = at - 1;
    while (before >= 0 && isWhitespace(text[before])) before -= 1;
    if (text[before] === ',') return { start: before, end };
    if (text[before] === '{') return { start: at, end };
  }
  return null;
}

/** The key a re-serialized member would carry: `,"__wireprobe":`. */
const MEMBER_OVERHEAD_BYTES = utf8Bytes(`,${KEY_TOKEN}:`);

function measureMember(raw: unknown, text: string | null): CompanionStrip | null {
  if (text !== null) {
    const span = locateTailMember(text);
    if (span !== null) {
      return { bytes: utf8Bytes(text.slice(span.start, span.end)), approximate: false };
    }
  }
  try {
    const serialized = JSON.stringify(raw);
    if (typeof serialized !== 'string') return null;
    return { bytes: MEMBER_OVERHEAD_BYTES + utf8Bytes(serialized), approximate: true };
  } catch {
    return null;
  }
}

/** An id for a payload the reader refused before it could read one. */
function readableId(raw: unknown): string | undefined {
  try {
    const id = (raw as Record<string, unknown>)['id'];
    return typeof id === 'string' && id.length > 0 && id.length <= COMPANION_NAME_MAX_CHARS
      ? id
      : undefined;
  } catch {
    return undefined;
  }
}

function oversizedNote(bytes: number): string {
  const kb = (value: number) => `${Math.round(value / 1024)} KB`;
  return `companion payload of ${kb(bytes)} exceeds this extension's ${kb(COMPANION_PAYLOAD_MAX_BYTES)} limit and was not read`;
}

export class CompanionReader {
  private state: CompanionState = { observed: false };
  private readonly seenBootIds: string[] = [];
  private readonly seenBlocks = new WeakSet<object>();
  private readonly epochNow: () => number;
  private readonly newId: () => string;

  constructor(private readonly services: CompanionReaderServices) {
    this.epochNow = services.epochNow ?? (() => Date.now());
    this.newId = services.newId ?? randomId;
  }

  /** Current document state, for `sync:full`. */
  snapshot(): CompanionState {
    return this.copyState();
  }

  /**
   * Channel A. Called by an adapter at its success terminal with the
   * response object Livewire parsed, the response text when it has it, and
   * its own request id. Returns what to take out of the reported response
   * size, or null when no payload was read — in which case the adapter
   * reports exactly what it always has.
   */
  readUpdate(json: unknown, text: string | null, requestId: string): CompanionStrip | null {
    try {
      let raw: unknown;
      try {
        if (typeof json !== 'object' || json === null) return null;
        raw = (json as Record<string, unknown>)[COMPANION_PAYLOAD_KEY];
      } catch {
        return null;
      }
      if (raw === undefined) return null;
      const verdict = contractVerdict(raw);
      if (verdict.kind === 'foreign') return null;
      if (verdict.kind === 'unsupported') {
        this.noteUnsupported(verdict.v);
        return null;
      }
      const strip = measureMember(raw, text);
      if (strip === null) return null;
      if (strip.bytes > COMPANION_PAYLOAD_MAX_BYTES) {
        this.refuseOversized('update', readableId(raw) ?? this.newId(), strip.bytes, requestId);
        return strip;
      }
      return this.accept(raw, 'update', strip.bytes, requestId) ? strip : null;
    } catch {
      return null;
    }
  }

  /**
   * Channel B. Reads every `data-wireprobe` block under `root` that has not
   * been read before — at agent boot, and again after a `wire:navigate` swap
   * brings a new one. A block element is read once; a payload id is emitted
   * once, however many times it appears.
   */
  readDocument(root: ParentNode): void {
    let blocks: ArrayLike<Element>;
    try {
      blocks = root.querySelectorAll(COMPANION_SCRIPT_SELECTOR);
    } catch {
      return;
    }
    const count = Math.min(blocks.length, COMPANION_BOOT_BLOCKS_MAX);
    for (let index = 0; index < count; index += 1) {
      const block = blocks[index];
      if (block === undefined || this.seenBlocks.has(block)) continue;
      this.seenBlocks.add(block);
      this.readBlock(block);
    }
  }

  private readBlock(block: Element): void {
    try {
      const text = block.textContent ?? '';
      // Measured before parsing: an oversized block is refused unparsed.
      const bytes = utf8Bytes(text);
      if (bytes > COMPANION_PAYLOAD_MAX_BYTES) {
        this.refuseOversized('boot', this.newId(), bytes);
        return;
      }
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        return;
      }
      const verdict = contractVerdict(raw);
      if (verdict.kind === 'foreign') return;
      if (verdict.kind === 'unsupported') {
        this.noteUnsupported(verdict.v);
        return;
      }
      this.accept(raw, 'boot', bytes);
    } catch {
      // A hostile block drops silently.
    }
  }

  /** validate → cap → normalize → emit. True when a payload was emitted. */
  private accept(raw: unknown, phase: CompanionPhase, bytes: number, requestId?: string): boolean {
    let shaped: CompanionPayload;
    try {
      if (!isCompanionPayloadShape(raw)) return false;
      shaped = raw;
      if (shaped.phase !== phase) return false;
    } catch {
      return false;
    }
    const { payload, truncated } = projectPayload(shaped);
    if (!isCompanionPayload(payload)) return false;
    if (phase === 'boot') {
      if (this.seenBootIds.includes(payload.id)) return false;
      this.seenBootIds.push(payload.id);
      if (this.seenBootIds.length > SEEN_BOOT_IDS_MAX) this.seenBootIds.shift();
    }
    const ts = this.epochNow();
    this.services.emit(companionData(ts, payload.id, bytes, payload, requestId));
    this.observe(payload, bytes, truncated, ts);
    return true;
  }

  private refuseOversized(
    phase: CompanionPhase,
    id: string,
    bytes: number,
    requestId?: string,
  ): void {
    const ts = this.epochNow();
    const data: CompanionPayload = {
      v: 1,
      id,
      phase,
      notes: [{ code: 'payload_oversized', reason: oversizedNote(bytes) }],
    };
    this.services.emit(companionData(ts, id, bytes, data, requestId));
    this.state = { ...this.state, dropped: (this.state.dropped ?? 0) + 1 };
    this.publish(ts);
  }

  private observe(payload: CompanionPayload, bytes: number, truncated: boolean, ts: number): void {
    const phases = new Set(this.state.phases ?? []);
    phases.add(payload.phase);
    const previous = this.state;
    this.state = {
      observed: true,
      lastSeenTs: ts,
      v: payload.v,
      // The latest payload decides; a field it omits keeps what an earlier
      // one established, because this is current knowledge, not a log.
      ...(payload.companion !== undefined
        ? { companion: payload.companion }
        : previous.companion !== undefined ? { companion: previous.companion } : {}),
      ...(payload.app !== undefined
        ? { app: payload.app }
        : previous.app !== undefined ? { app: previous.app } : {}),
      phases: (['boot', 'update'] as const).filter((known) => phases.has(known)),
      lastBytes: bytes,
      truncated,
      ...(payload.notes !== undefined && payload.notes.length > 0 ? { notes: payload.notes } : {}),
      ...(previous.dropped !== undefined ? { dropped: previous.dropped } : {}),
      ...(previous.unsupported !== undefined ? { unsupported: previous.unsupported } : {}),
    };
    this.publish(ts);
  }

  private noteUnsupported(v: number): void {
    const known = this.state.unsupported ?? [];
    if (known.includes(v) || known.length >= COMPANION_UNSUPPORTED_MAX) return;
    this.state = { ...this.state, unsupported: [...known, v] };
    this.publish(this.epochNow());
  }

  private publish(ts: number): void {
    this.services.emit(companionState(ts, this.copyState()));
  }

  private copyState(): CompanionState {
    const state = this.state;
    return {
      ...state,
      ...(state.phases !== undefined ? { phases: [...state.phases] } : {}),
      ...(state.unsupported !== undefined ? { unsupported: [...state.unsupported] } : {}),
      ...(state.notes !== undefined ? { notes: state.notes.map((note) => ({ ...note })) } : {}),
      ...(state.app !== undefined ? { app: { ...state.app } } : {}),
    };
  }
}
