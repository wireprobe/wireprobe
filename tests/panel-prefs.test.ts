import { describe, expect, it } from 'vitest';
import {
  coercePrefs,
  DEFAULT_PREFS,
  PrefsStore,
  SLOW_REQUEST_MAX_MS,
  SLOW_REQUEST_MIN_MS,
  type PrefsBackend,
} from '../src/entrypoints/panel/prefs';

function memoryBackend(seed?: Record<string, string>): PrefsBackend & { store: Map<string, string> } {
  const store = new Map<string, string>(Object.entries(seed ?? {}));
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
  };
}

describe('panel prefs coercion', () => {
  it('falls back to defaults for a missing or non-object store', () => {
    expect(coercePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(coercePrefs('nope')).toEqual(DEFAULT_PREFS);
    expect(coercePrefs([1, 2])).toEqual(DEFAULT_PREFS);
  });

  it('keeps every valid field when one neighbour is corrupt', () => {
    const prefs = coercePrefs({
      timestampMode: 'absolute',
      showLifecycleEvents: 'yes',
      slowRequestMs: 250,
    });
    expect(prefs.timestampMode).toBe('absolute');
    expect(prefs.showLifecycleEvents).toBe(false);
    expect(prefs.slowRequestMs).toBe(250);
  });

  it('clamps split positions and the slow-request threshold', () => {
    const low = coercePrefs({ splitComponents: 1, slowRequestMs: 1 });
    expect(low.splitComponents).toBe(180);
    expect(low.slowRequestMs).toBe(SLOW_REQUEST_MIN_MS);

    const high = coercePrefs({ splitRequests: 99_999, slowRequestMs: 10 ** 9 });
    expect(high.splitRequests).toBe(900);
    expect(high.slowRequestMs).toBe(SLOW_REQUEST_MAX_MS);
  });

  it('drops unknown timeline kinds and de-duplicates the rest', () => {
    const prefs = coercePrefs({ timelineKinds: ['commits', 'commits', 'nope', 'dom'] });
    expect(prefs.timelineKinds).toEqual(['commits', 'dom']);
  });

  it('accepts an empty timeline-kind selection (filter everything out)', () => {
    expect(coercePrefs({ timelineKinds: [] }).timelineKinds).toEqual([]);
  });

  it('only accepts a real theme override', () => {
    expect(coercePrefs({ themeOverride: 'dark' }).themeOverride).toBe('dark');
    expect(coercePrefs({ themeOverride: 'sepia' }).themeOverride).toBeNull();
  });
});

describe('PrefsStore', () => {
  it('round-trips through a working backend and reports persistence', () => {
    const backend = memoryBackend();
    const store = new PrefsStore(backend);
    expect(store.isPersistent()).toBe(true);

    store.set('timestampMode', 'absolute');
    store.set('slowRequestMs', 1500);

    const reopened = new PrefsStore(backend);
    expect(reopened.get('timestampMode')).toBe('absolute');
    expect(reopened.get('slowRequestMs')).toBe(1500);
  });

  it('degrades to in-memory when storage is unavailable', () => {
    const store = new PrefsStore(null);
    expect(store.isPersistent()).toBe(false);
    store.set('showLifecycleEvents', true);
    expect(store.get('showLifecycleEvents')).toBe(true);
    // A second store shares no state — the degrade is per panel lifetime.
    expect(new PrefsStore(null).get('showLifecycleEvents')).toBe(false);
  });

  it('survives corrupt stored JSON', () => {
    const store = new PrefsStore(memoryBackend({ 'wireprobe:panel-prefs:v1': '{oops' }));
    expect(store.all()).toEqual(DEFAULT_PREFS);
  });

  it('keeps working when the backend turns read-only mid-session', () => {
    const backend = memoryBackend();
    let writable = true;
    const store = new PrefsStore({
      getItem: backend.getItem,
      setItem: (key, value) => {
        if (!writable) throw new Error('QuotaExceededError');
        backend.setItem(key, value);
      },
    });
    store.set('timestampMode', 'absolute');
    writable = false;
    store.set('slowRequestMs', 2000);
    expect(store.get('slowRequestMs')).toBe(2000);
  });

  it('re-validates on write, so a caller cannot store an out-of-bounds value', () => {
    const store = new PrefsStore(memoryBackend());
    store.set('splitEvents', 5000);
    expect(store.get('splitEvents')).toBe(900);
  });
});
