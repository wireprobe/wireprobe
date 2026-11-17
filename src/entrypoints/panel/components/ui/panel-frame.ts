/**
 * The panel's frame, measured once by the shell (fresh look): whether the
 * panel is short (DevTools docked to the bottom). Details read it to fold
 * their heads onto one line. Outside the shell (unit tests) it stays roomy.
 */
import { reactive } from 'vue';

export const panelFrame = reactive({ short: false });
