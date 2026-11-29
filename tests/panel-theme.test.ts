import { describe, expect, it, vi } from 'vitest';
import { applyTheme, readThemeSignal, resolveTheme, themeFromName } from '../src/entrypoints/panel/theme';

describe('devtools theme mapping', () => {
  it('treats only "dark" as dark — Chrome "default" and Firefox "light" converge', () => {
    expect(themeFromName('dark')).toBe('dark');
    expect(themeFromName('default')).toBe('light');
    expect(themeFromName('light')).toBe('light');
    expect(themeFromName(undefined)).toBe('light');
    expect(themeFromName(42)).toBe('light');
  });
});

describe('readThemeSignal', () => {
  it('reads the Chrome shape: themeName only, no change event', () => {
    const signal = readThemeSignal({ themeName: 'dark' });
    expect(signal.hasSignal).toBe(true);
    expect(signal.theme).toBe('dark');
    expect(signal.subscribe(() => {})).toBe(false);
  });

  it('reads the Firefox shape and subscribes to onThemeChanged', () => {
    const listeners: ((name: unknown) => void)[] = [];
    const signal = readThemeSignal({
      themeName: 'light',
      onThemeChanged: { addListener: (callback) => void listeners.push(callback) },
    });
    expect(signal.hasSignal).toBe(true);
    expect(signal.theme).toBe('light');

    const onChange = vi.fn();
    expect(signal.subscribe(onChange)).toBe(true);
    listeners[0]?.('dark');
    expect(onChange).toHaveBeenCalledWith('dark');
  });

  it('reports no signal when themeName is absent — Auto is then light', () => {
    const signal = readThemeSignal({});
    expect(signal.hasSignal).toBe(false);
    expect(signal.theme).toBe('light');
    expect(signal.subscribe(() => {})).toBe(false);
  });

  it('reports no signal when the whole panels API is missing', () => {
    expect(readThemeSignal(undefined).hasSignal).toBe(false);
  });

  it('survives a throwing themeName getter', () => {
    const panels = {
      get themeName(): string {
        throw new Error('no');
      },
    };
    expect(readThemeSignal(panels).hasSignal).toBe(false);
  });

  it('never subscribes when there is no signal, even if an event exists', () => {
    const addListener = vi.fn();
    const signal = readThemeSignal({ onThemeChanged: { addListener } });
    expect(signal.subscribe(() => {})).toBe(false);
    expect(addListener).not.toHaveBeenCalled();
  });

  it('swallows a throwing addListener rather than breaking panel boot', () => {
    const signal = readThemeSignal({
      themeName: 'dark',
      onThemeChanged: {
        addListener: () => {
          throw new Error('nope');
        },
      },
    });
    expect(signal.subscribe(() => {})).toBe(false);
  });
});

describe('resolveTheme', () => {
  it('follows DevTools while the reader has chosen nothing (Auto)', () => {
    expect(resolveTheme(null, 'dark')).toBe('dark');
    expect(resolveTheme(null, 'light')).toBe('light');
  });

  it('lets the reader\'s choice win over DevTools, in both directions', () => {
    expect(resolveTheme('light', 'dark')).toBe('light');
    expect(resolveTheme('dark', 'light')).toBe('dark');
  });
});

describe('applyTheme', () => {
  it('writes data-theme onto the root', () => {
    const setAttribute = vi.fn();
    applyTheme({ setAttribute }, 'dark');
    expect(setAttribute).toHaveBeenCalledWith('data-theme', 'dark');
  });

  it('tolerates a missing root', () => {
    expect(() => applyTheme(null, 'light')).not.toThrow();
  });
});
