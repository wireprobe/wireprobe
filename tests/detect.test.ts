import { describe, expect, it } from 'vitest';
import { detectVersion } from '../src/adapters/livewire/detect';
import { legacyGlobals, noLivewireGlobals, v3Globals, v4Globals } from './fixtures/livewire-globals';

describe('detectVersion (spec §2 detection order)', () => {
  it('detects v4 via interceptRequest, before the retained hook()', () => {
    expect(detectVersion(v4Globals)).toBe(4);
  });

  it('detects v3 via Livewire.hook', () => {
    expect(detectVersion(v3Globals)).toBe(3);
  });

  it("returns 'legacy' for window.livewire (v2 or older) — detection only, never throws", () => {
    expect(detectVersion(legacyGlobals)).toBe('legacy');
  });

  it('returns null without any Livewire global, without throwing', () => {
    expect(detectVersion(noLivewireGlobals)).toBeNull();
  });

  it('does not throw on odd shapes (Livewire present but not an object of functions)', () => {
    expect(detectVersion({ Livewire: {} } as never)).toBeNull();
    expect(detectVersion({ Livewire: { hook: 'not-a-fn' } } as never)).toBeNull();
  });
});
