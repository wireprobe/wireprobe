/**
 * Insecure-context-safe random identifier.
 *
 * `crypto.randomUUID()` is SECURE-CONTEXT-ONLY. Livewire dev sites commonly
 * run on plain-HTTP origins (http://app.test, http://*.local) where it is
 * undefined — a MAIN-world agent calling it there throws at document_start
 * and never installs its listeners. `crypto.getRandomValues` is available in
 * all contexts; 16 random bytes as hex match a UUID's entropy.
 */
export function randomId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
