/**
 * Livewire v4 adapter (interceptors) — STUB, not yet implemented.
 * See spec §2: Livewire.interceptRequest / interceptMessage /
 * interceptAction, plus component-level `$wire.intercept`.
 */

import type { LivewireAdapter } from '../contract';
import { unsupportedCommand } from '../commands';

export const v4Adapter: LivewireAdapter = {
  install() {
    // Later: interceptMessage → onSend/onSuccess/onError/onFailure/onSkipped/onMorph
  },
  execute: unsupportedCommand,
};
