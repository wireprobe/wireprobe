import { describe, expect, it } from 'vitest';
import { popupPath, popupState } from '../src/entrypoints/popup/state';

const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0';

describe('popup state', () => {
  it('reads the version the background put in the address', () => {
    expect(popupState(`?${popupPath(3).split('?')[1]}`, LINUX).version).toBe(3);
    expect(popupState(`?${popupPath(4).split('?')[1]}`, LINUX).version).toBe(4);
  });

  it('is unlit on the plain address and on anything it does not know', () => {
    expect(popupState('', LINUX).version).toBeNull();
    expect(popupState('?v=2', LINUX).version).toBeNull();
    expect(popupState('?v=4abc', LINUX).version).toBeNull();
    expect(popupState('?version=4', LINUX).version).toBeNull();
  });

  it('names the DevTools key of the platform', () => {
    expect(popupState('', LINUX).shortcut).toBe('F12');
    expect(popupState('', MAC).shortcut).toBe('⌥⌘I');
  });
});
