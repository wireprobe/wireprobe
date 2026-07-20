/**
 * Fixed-capacity ring buffer (spec §1.1): holds the last N normalized events
 * so activity before the panel opens is not lost; replayed via `sync:full`.
 */

/** The agent's replay-buffer capacity. The panel bounds its mirrored event
 * history to the SAME number — it must not grow a larger second history
 * (M2 §5). */
export const EVENT_BUFFER_CAPACITY = 500;

/** Approximate JSON-byte ceiling shared by the agent replay buffer and the
 * panel's mirrored history (M3). */
export const EVENT_BUFFER_BYTE_BUDGET = 4 * 1024 * 1024;

const utf8 = new TextEncoder();

export function approximateJsonBytes(value: unknown): number {
  try {
    return utf8.encode(JSON.stringify(value)).length;
  } catch {
    // Protocol values are JSON-safe. A defensive infinity makes a malformed
    // local value self-evict instead of defeating the byte budget.
    return Number.POSITIVE_INFINITY;
  }
}

/** Shared panel/agent bounding rule: retain the newest values that fit both
 * limits. A value that alone exceeds the whole budget can never be retained
 * under any eviction order — it is dropped by itself and must not take the
 * rest of the history with it. */
export function boundByCountAndBytes<T>(
  values: readonly T[],
  capacity = EVENT_BUFFER_CAPACITY,
  byteBudget = EVENT_BUFFER_BYTE_BUDGET,
  measure: (value: T) => number = approximateJsonBytes,
): T[] {
  const countBounded = values.slice(-capacity);
  // Fast path for the overwhelmingly common case. The two array delimiters
  // and commas make this estimate slightly conservative, which is safe.
  if (measure === approximateJsonBytes && approximateJsonBytes(countBounded) <= byteBudget) {
    return [...countBounded];
  }
  const kept: T[] = [];
  let bytes = 0;
  for (let index = countBounded.length - 1; index >= 0; index -= 1) {
    const value = countBounded[index]!;
    const size = measure(value);
    if (size > byteBudget) continue; // unretainable alone — drop it, keep scanning
    if (bytes + size > byteBudget) break;
    kept.push(value);
    bytes += size;
  }
  return kept.reverse();
}

/**
 * Incremental variant for a live history: appends `incoming` to
 * `items`/`sizes` in place under both bounds and returns the updated byte
 * total. Only the incoming values are measured — retained history was
 * measured at its own insertion (M3 byte-budget contract), so per-batch cost
 * is O(batch), never O(history).
 */
export function appendBoundedInPlace<T>(
  items: T[],
  sizes: number[],
  totalBytes: number,
  incoming: readonly T[],
  capacity = EVENT_BUFFER_CAPACITY,
  byteBudget = EVENT_BUFFER_BYTE_BUDGET,
  measure: (value: T) => number = approximateJsonBytes,
): number {
  let bytes = totalBytes;
  for (const item of incoming) {
    const size = measure(item);
    if (size > byteBudget) continue; // unretainable alone — never evicts history
    items.push(item);
    sizes.push(size);
    bytes += size;
    while (items.length > capacity || bytes > byteBudget) {
      items.shift();
      bytes -= sizes.shift()!;
    }
  }
  return bytes;
}

export class RingBuffer<T> {
  private items: T[] = [];
  private sizes: number[] = [];
  private bytes = 0;

  constructor(
    readonly capacity: number,
    readonly byteBudget = Number.POSITIVE_INFINITY,
    private readonly measure: (item: T) => number = approximateJsonBytes,
  ) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new Error(`RingBuffer capacity must be a positive integer, got ${capacity}`);
    }
    if (!(byteBudget > 0)) {
      throw new Error(`RingBuffer byte budget must be positive, got ${byteBudget}`);
    }
  }

  push(item: T): void {
    // Measure exactly once at insertion (count-only buffers skip the walk).
    // Eviction never serializes an older item again (M3 byte-budget
    // contract).
    const size =
      this.byteBudget === Number.POSITIVE_INFINITY ? 0 : this.measure(item);
    // An item over the whole budget (Infinity for unmeasurable values) can
    // never be retained — drop it alone instead of evicting the entire
    // buffered history before it.
    if (size > this.byteBudget) return;
    this.items.push(item);
    this.sizes.push(size);
    this.bytes += size;
    while (this.items.length > this.capacity || this.bytes > this.byteBudget) {
      this.items.shift();
      this.bytes -= this.sizes.shift()!;
    }
  }

  /** Oldest → newest. */
  toArray(): T[] {
    return [...this.items];
  }

  get size(): number {
    return this.items.length;
  }

  clear(): void {
    this.items = [];
    this.sizes = [];
    this.bytes = 0;
  }

  get byteSize(): number {
    return this.bytes;
  }

  get remainingByteBudget(): number {
    return this.byteBudget === Number.POSITIVE_INFINITY
      ? Number.POSITIVE_INFINITY
      : Math.max(0, this.byteBudget - this.bytes);
  }
}
