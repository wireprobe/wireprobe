/**
 * Fixed-capacity ring buffer (spec §1.1): holds the last N normalized events
 * so activity before the panel opens is not lost; replayed via `sync:full`.
 */

/** The agent's replay-buffer capacity. The panel bounds its mirrored event
 * history to the SAME number — it must not grow a larger second history
 * (M2 §5). */
export const EVENT_BUFFER_CAPACITY = 500;

export class RingBuffer<T> {
  private items: T[] = [];
  private head = 0;

  constructor(readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new Error(`RingBuffer capacity must be a positive integer, got ${capacity}`);
    }
  }

  push(item: T): void {
    if (this.items.length < this.capacity) {
      this.items.push(item);
    } else {
      this.items[this.head] = item;
      this.head = (this.head + 1) % this.capacity;
    }
  }

  /** Oldest → newest. */
  toArray(): T[] {
    return [...this.items.slice(this.head), ...this.items.slice(0, this.head)];
  }

  get size(): number {
    return this.items.length;
  }

  clear(): void {
    this.items = [];
    this.head = 0;
  }
}
