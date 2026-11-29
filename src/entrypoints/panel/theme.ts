/**
 * Devtools theme following (M5 §1) — pinned surface, recorded before use:
 *
 * | | Chrome | Firefox ≥128 |
 * |---|---|---|
 * | `devtools.panels.themeName` | "default" \| "dark" | "light" \| "dark" |
 * | `devtools.panels.onThemeChanged` | absent | fires with the new name |
 *
 * Only `"dark"` means dark; every other value (Chrome's "default", Firefox's
 * "light") maps to light, so the two browsers converge without a version
 * branch. `onThemeChanged` is subscribed when present — Firefox follows the
 * theme live, Chrome updates on the next devtools open, which is the
 * documented ceiling.
 *
 * The reader can choose instead: Diagnostics → Extension has a theme control,
 * Auto | Light | Dark. Auto, the default, follows the signal; Light or Dark is
 * kept in the prefs store and wins over it. With no signal at all, Auto is
 * light.
 */

export type Theme = 'light' | 'dark';

/** The documented subset this module reads. Both fields are optional: the
 * absence of either is a supported state, not an error. */
export interface DevtoolsPanelsThemeApi {
  themeName?: unknown;
  onThemeChanged?: {
    addListener?: (callback: (themeName: unknown) => void) => void;
  };
}

export const themeFromName = (themeName: unknown): Theme =>
  themeName === 'dark' ? 'dark' : 'light';

/** The theme the panel wears: the reader's own choice, or else DevTools'. */
export const resolveTheme = (override: Theme | null, devtools: Theme): Theme => override ?? devtools;

export interface ThemeSignal {
  /** False when the browser exposed no usable `themeName` — Auto is then light. */
  hasSignal: boolean;
  theme: Theme;
  /** Registers for live changes; returns false when the browser has no event
   * (Chrome), which is not a failure — the value is still correct for this
   * devtools session. */
  subscribe: (onChange: (theme: Theme) => void) => boolean;
}

export function readThemeSignal(panels: DevtoolsPanelsThemeApi | undefined): ThemeSignal {
  let themeName: unknown;
  try {
    themeName = panels?.themeName;
  } catch {
    themeName = undefined;
  }
  const hasSignal = typeof themeName === 'string' && themeName.length > 0;

  return {
    hasSignal,
    theme: themeFromName(themeName),
    subscribe(onChange) {
      if (!hasSignal) return false;
      try {
        const add = panels?.onThemeChanged?.addListener;
        if (typeof add !== 'function') return false;
        add.call(panels!.onThemeChanged, (next: unknown) => onChange(themeFromName(next)));
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** The one place `data-theme` is written; every token override hangs off it. */
export function applyTheme(root: { setAttribute: (name: string, value: string) => void } | null, theme: Theme): void {
  try {
    root?.setAttribute('data-theme', theme);
  } catch {
    // A detached document root cannot break the panel.
  }
}
