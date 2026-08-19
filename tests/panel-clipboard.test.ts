import { describe, expect, it, vi } from 'vitest';
import { copyText } from '../src/entrypoints/panel/clipboard';
import {
  absoluteTime,
  absoluteTimeMs,
  bytes,
  duration,
  relativeTime,
  shortId,
  timestamp,
} from '../src/entrypoints/panel/viewmodel/format';

describe('copyText', () => {
  it('uses the async clipboard API when it resolves', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const execCopy = vi.fn().mockReturnValue(true);
    await expect(copyText('lNqXz7', { clipboard: { writeText }, execCopy })).resolves.toBe('copied');
    expect(writeText).toHaveBeenCalledWith('lNqXz7');
    expect(execCopy).not.toHaveBeenCalled();
  });

  it('falls back to execCommand when the async API rejects', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('not focused'));
    const execCopy = vi.fn().mockReturnValue(true);
    await expect(copyText('value', { clipboard: { writeText }, execCopy })).resolves.toBe('copied');
    expect(execCopy).toHaveBeenCalledWith('value');
  });

  it('falls back when the async API is absent entirely', async () => {
    const execCopy = vi.fn().mockReturnValue(true);
    await expect(copyText('value', { clipboard: {}, execCopy })).resolves.toBe('copied');
    expect(execCopy).toHaveBeenCalledWith('value');
  });

  it('reports failure when both paths fail — never a silent no-op', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    const execCopy = vi.fn().mockReturnValue(false);
    await expect(copyText('value', { clipboard: { writeText }, execCopy })).resolves.toBe('failed');
  });
});

describe('format helpers', () => {
  const base = Date.UTC(2026, 7, 19, 12, 0, 0);

  it('buckets relative time', () => {
    expect(relativeTime(base, base)).toBe('now');
    expect(relativeTime(base - 8_000, base)).toBe('8s ago');
    expect(relativeTime(base - 90_000, base)).toBe('1m ago');
    expect(relativeTime(base - 3 * 3_600_000, base)).toBe('3h ago');
    expect(relativeTime(base - 50 * 3_600_000, base)).toBe('2d ago');
  });

  it('never renders a negative age for a clock skew', () => {
    expect(relativeTime(base + 5_000, base)).toBe('now');
  });

  it('renders absolute time zero-padded, with and without milliseconds', () => {
    const ts = new Date(2026, 7, 19, 4, 5, 6, 7).getTime();
    expect(absoluteTime(ts)).toBe('04:05:06');
    expect(absoluteTimeMs(ts)).toBe('04:05:06.007');
  });

  it('switches format by timestamp mode and blanks a null', () => {
    expect(timestamp(base - 8_000, 'relative', base)).toBe('8s ago');
    expect(timestamp(base, 'absolute', base)).toBe(absoluteTime(base));
    expect(timestamp(null, 'relative', base)).toBe('');
  });

  it('formats durations, dropping to seconds above 1s', () => {
    expect(duration(null)).toBe('');
    expect(duration(3.14)).toBe('3.1 ms');
    expect(duration(486)).toBe('486 ms');
    expect(duration(2412)).toBe('2.4 s');
  });

  it('formats byte sizes and marks an unknown one honestly', () => {
    expect(bytes(undefined)).toBe('—');
    expect(bytes(512)).toBe('512 B');
    expect(bytes(4300)).toBe('4.2 KB');
    expect(bytes(245_760)).toBe('240 KB');
    expect(bytes(3 * 1024 * 1024)).toBe('3.0 MB');
  });

  it('abbreviates ids to the list form', () => {
    expect(shortId('lNqXz7pKm3rTbW9dVhAs')).toBe('lNqXz7');
  });
});
