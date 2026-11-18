// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { NAV_PATH_MAX, PAGE_ORIGIN_MAX_CHARS, agentAnnounce, isFrame, isNormalizedEvent, pageNavigated } from '../src/protocol';
import { navigationPath, pageAddress } from '../src/shared/navigation';
import { navigationPathText } from '../src/entrypoints/panel/viewmodel/mask';
import { buildTimeline } from '../src/entrypoints/panel/viewmodel/timeline';

describe("a navigation's path", () => {
  it('is the path and the query string: no origin, no fragment', () => {
    expect(navigationPath('https://app.test/members?page=2&q=ada#row-7')).toBe('/members?page=2&q=ada');
    expect(navigationPath('https://app.test/')).toBe('/');
    expect(navigationPath('https://user:secret@app.test:8443/a/b')).toBe('/a/b');
  });

  it('says nothing for an address that does not parse, and cuts one past the cap', () => {
    expect(navigationPath('not a url')).toBeUndefined();
    const long = navigationPath(`https://app.test/${'a'.repeat(NAV_PATH_MAX * 2)}`)!;
    expect(long).toHaveLength(NAV_PATH_MAX);
    expect(long.endsWith('…')).toBe(true);
  });

  it('is optional on the event, a string within the cap when present', () => {
    expect(isNormalizedEvent(pageNavigated(1))).toBe(true);
    expect(pageNavigated(1)).toEqual({ type: 'page:navigated', ts: 1 });
    expect(isNormalizedEvent(pageNavigated(1, '/members'))).toBe(true);
    expect(isNormalizedEvent({ type: 'page:navigated', ts: 1, path: 7 })).toBe(false);
    expect(isNormalizedEvent({ type: 'page:navigated', ts: 1, path: 'a'.repeat(NAV_PATH_MAX + 1) })).toBe(false);
  });

  it('reaches the Timeline boundary, and its search text', () => {
    expect(buildTimeline([pageNavigated(50, '/members?page=2')])).toEqual([
      { kind: 'navigated', ts: 50, path: '/members?page=2' },
    ]);
  });

  it('keeps the path and hides the query string when values are masked', () => {
    expect(navigationPathText('/members?page=2&token=abc', false)).toBe('/members?page=2&token=abc');
    expect(navigationPathText('/members?page=2&token=abc', true)).toBe('/members?•••');
    expect(navigationPathText('/members', true)).toBe('/members');
  });
});

describe("the document's address on an announce", () => {
  it('is the origin and the path, apart', () => {
    expect(pageAddress('https://app.test:8443/members?page=2#top')).toEqual({ origin: 'https://app.test:8443', path: '/members?page=2' });
  });

  it('is absent where the document has no origin to speak of', () => {
    expect(pageAddress('about:blank')).toBeUndefined();
    expect(pageAddress('data:text/html,hi')).toBeUndefined();
    expect(pageAddress('not a url')).toBeUndefined();
  });

  it('is optional on the frame, and bounded when present', () => {
    expect(isFrame(agentAnnounce('s1', 4))).toBe(true);
    const page = { origin: 'https://app.test', path: '/login' };
    const frame = agentAnnounce('s1', 4, undefined, undefined, undefined, page);
    expect(frame.data.page).toEqual(page);
    expect(isFrame(frame)).toBe(true);
    const withPage = (value: unknown) => ({ ...frame, data: { ...frame.data, page: value } });
    expect(isFrame(withPage('https://app.test'))).toBe(false);
    expect(isFrame(withPage({ origin: '', path: '/' }))).toBe(false);
    expect(isFrame(withPage({ origin: 'https://app.test' }))).toBe(false);
    expect(isFrame(withPage({ origin: `https://${'a'.repeat(PAGE_ORIGIN_MAX_CHARS)}.test`, path: '/' }))).toBe(false);
    expect(isFrame(withPage({ origin: 'https://app.test', path: 'a'.repeat(NAV_PATH_MAX + 1) }))).toBe(false);
  });
});
