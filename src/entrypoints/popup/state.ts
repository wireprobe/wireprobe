/**
 * What the toolbar popup says. The background sets the popup's address per
 * tab when it lights the icon (`popup.html?v=3` or `?v=4`); a tab whose icon
 * is gray opens the plain address. So the popup always agrees with the icon
 * and asks nothing of the page.
 */

/** The address the background gives a tab on which Livewire was detected. */
export const popupPath = (version: 3 | 4): string => `popup.html?v=${version}`;

export interface PopupState {
  /** The detected Livewire major version, or null where the icon is gray. */
  version: 3 | 4 | null;
  /** The key that opens DevTools on this platform. */
  shortcut: string;
}

export function popupState(search: string, userAgent: string): PopupState {
  const v = new URLSearchParams(search).get('v');
  return {
    version: v === '3' ? 3 : v === '4' ? 4 : null,
    shortcut: /\bMac/i.test(userAgent) ? '⌥⌘I' : 'F12',
  };
}
