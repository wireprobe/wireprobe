import { describe, expect, it } from 'vitest';
import { RingBuffer } from '../src/shared/buffer/ring-buffer';

describe('RingBuffer', () => {
  it('holds up to capacity and reports oldest → newest', () => {
    const buf = new RingBuffer<number>(3);
    buf.push(1);
    buf.push(2);
    expect(buf.toArray()).toEqual([1, 2]);
    expect(buf.size).toBe(2);
  });

  it('overwrites the oldest entries past capacity (500-entry contract at §1.1)', () => {
    const buf = new RingBuffer<number>(3);
    [1, 2, 3, 4, 5].forEach((n) => buf.push(n));
    expect(buf.toArray()).toEqual([3, 4, 5]);
    expect(buf.size).toBe(3);
  });

  it('wraps repeatedly without losing order', () => {
    const buf = new RingBuffer<number>(2);
    for (let i = 1; i <= 7; i++) buf.push(i);
    expect(buf.toArray()).toEqual([6, 7]);
  });

  it('clears', () => {
    const buf = new RingBuffer<number>(2);
    buf.push(1);
    buf.clear();
    expect(buf.toArray()).toEqual([]);
    expect(buf.size).toBe(0);
  });

  it('rejects nonsensical capacities', () => {
    expect(() => new RingBuffer(0)).toThrow();
    expect(() => new RingBuffer(-1)).toThrow();
    expect(() => new RingBuffer(1.5)).toThrow();
  });
});
