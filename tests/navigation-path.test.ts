// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { NAV_PATH_MAX, isNormalizedEvent, pageNavigated } from '../src/protocol';
import { navigationPath } from '../src/shared/navigation';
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
