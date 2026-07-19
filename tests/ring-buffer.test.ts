import { describe, expect, it } from 'vitest';
import {
  appendBoundedInPlace,
  boundByCountAndBytes,
  RingBuffer,
} from '../src/shared/buffer/ring-buffer';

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

  it('evicts whole oldest entries when the byte budget is exceeded and measures once', () => {
    let measurements = 0;
    const buf = new RingBuffer<string>(10, 7, (value) => {
      measurements += 1;
      return value.length;
    });
    buf.push('aaa');
    buf.push('bbbb');
    buf.push('cc');
    expect(buf.toArray()).toEqual(['bbbb', 'cc']);
    expect(buf.byteSize).toBe(6);
    expect(measurements).toBe(3);
  });

  it('uses the same count + byte bounding rule for panel history', () => {
    expect(boundByCountAndBytes(['aaa', 'bbbb', 'cc'], 10, 7, (v) => v.length)).toEqual(['bbbb', 'cc']);
    expect(boundByCountAndBytes([1, 2, 3], 2, 100)).toEqual([2, 3]);
  });

  it('drops an unmeasurable entry alone without poisoning later accounting', () => {
    const buf = new RingBuffer<string>(3, 10, (value) => value === 'bad' ? Infinity : value.length);
    buf.push('bad');
    buf.push('ok');
    expect(buf.toArray()).toEqual(['ok']);
    expect(buf.byteSize).toBe(2);
  });

  it('never evicts retained history for an item over the whole budget', () => {
    const buf = new RingBuffer<string>(
      5,
      10,
      (value) => (value === 'huge' ? 4096 : value === 'bad' ? Infinity : value.length),
    );
    buf.push('aaa');
    buf.push('bbb');
    buf.push('huge'); // over the whole budget — dropped alone
    buf.push('bad'); // unmeasurable — dropped alone
    expect(buf.toArray()).toEqual(['aaa', 'bbb']);
    expect(buf.byteSize).toBe(6);
  });

  it('boundByCountAndBytes skips an oversized newest value instead of wiping the rest', () => {
    expect(
      boundByCountAndBytes(['aa', 'bb', 'huge'], 10, 5, (v) => (v === 'huge' ? 4096 : v.length)),
    ).toEqual(['aa', 'bb']);
  });

  it('appendBoundedInPlace measures only incoming items and evicts oldest-first', () => {
    const items: string[] = ['aaa', 'bbb'];
    const sizes: number[] = [3, 3];
    let measured = 0;
    const measure = (value: string): number => {
      measured += 1;
      return value === 'huge' ? 4096 : value.length;
    };
    const bytes = appendBoundedInPlace(items, sizes, 6, ['cccc', 'huge', 'dd'], 10, 9, measure);
    expect(measured).toBe(3); // never re-measures retained history
    expect(items).toEqual(['bbb', 'cccc', 'dd']); // 'aaa' evicted, 'huge' dropped alone
    expect(sizes).toEqual([3, 4, 2]);
    expect(bytes).toBe(9);
  });
});
