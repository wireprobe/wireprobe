import { describe, expect, it } from 'vitest';
import { randomId } from '../src/shared/messaging/random-id';

describe('randomId (insecure-context-safe — no crypto.randomUUID dependency)', () => {
  it('produces 32 lowercase hex chars (128 bits)', () => {
    expect(randomId()).toMatch(/^[0-9a-f]{32}$/);
  });

  it('is unique across calls', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => randomId()));
    expect(ids.size).toBe(1000);
  });

  it('relies only on getRandomValues, never crypto.randomUUID', () => {
    const original = crypto.randomUUID;
    // @ts-expect-error — simulate an insecure context (http://app.test)
    crypto.randomUUID = undefined;
    try {
      expect(randomId()).toMatch(/^[0-9a-f]{32}$/);
    } finally {
      crypto.randomUUID = original;
    }
  });
});
