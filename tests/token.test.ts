import { describe, expect, it } from 'vitest';
import { hello } from '../src/protocol';
import { acceptFramed, isPageMessage, PAGE_SOURCE } from '../src/shared/messaging/page-transport';

describe('bridge token handshake (spec §1.2 — anti-collision, schema-validated)', () => {
  const token = 'tok-1';

  it('accepts a well-formed framed message with the right token and direction', () => {
    const msg = { source: PAGE_SOURCE, dir: 'to-panel', token, frame: hello() };
    expect(acceptFramed(msg, token, 'to-panel')).toEqual(hello());
  });

  it('drops on token mismatch', () => {
    const msg = { source: PAGE_SOURCE, dir: 'to-panel', token: 'forged', frame: hello() };
    expect(acceptFramed(msg, token, 'to-panel')).toBeNull();
  });

  it('drops on direction mismatch', () => {
    const msg = { source: PAGE_SOURCE, dir: 'to-page', token, frame: hello() };
    expect(acceptFramed(msg, token, 'to-panel')).toBeNull();
  });

  it('drops schema-invalid frames even with a valid token', () => {
    const msg = { source: PAGE_SOURCE, dir: 'to-panel', token, frame: { kind: 'hello' } };
    expect(acceptFramed(msg, token, 'to-panel')).toBeNull();
  });

  it('drops unrelated window messages (no source marker)', () => {
    expect(acceptFramed({ anything: true }, token, 'to-panel')).toBeNull();
    expect(acceptFramed('string', token, 'to-panel')).toBeNull();
  });

  it('recognizes handshake message shapes', () => {
    expect(isPageMessage({ source: PAGE_SOURCE, dir: 'bridge-hello', token })).toBe(true);
    expect(isPageMessage({ source: PAGE_SOURCE, dir: 'bridge-ready', token })).toBe(true);
    expect(isPageMessage({ source: PAGE_SOURCE, dir: 'agent-probe' })).toBe(true);
    expect(isPageMessage({ source: PAGE_SOURCE, dir: 'bridge-hello' })).toBe(false); // no token
    expect(isPageMessage({ source: 'other', dir: 'agent-probe' })).toBe(false);
  });
});
