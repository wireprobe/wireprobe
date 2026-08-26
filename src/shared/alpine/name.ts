/**
 * Scope naming from the `x-data` expression (M5.2 §3, ADR-0005 §6).
 *
 * The panel has always had a scope's element descriptor and never its name,
 * which on a utility-CSS page is the difference between `fieldset` and
 * `invoiceTaxes`. Across one real app's 75 `x-data` attributes, 40 are a bare
 * identifier — the `Alpine.data()` registration idiom — so the attribute the
 * capture never read is, in the majority of scopes, exactly what the author
 * called the thing.
 *
 * Reading a page-authored attribute is a DOM read like every other one in the
 * capture path. It asserts nothing about runtime behaviour: this is what was
 * WRITTEN, never what Alpine resolved it to.
 *
 * What travels is the normalized expression, not a display string. Whether a
 * 90-character object literal is shown whole, elided, or as `{…}` is the
 * panel's call, and the panel needs the text to make it.
 */

const NAME_MAX_CHARS = 120;

/** `invoiceDetails`, `invoiceDetails()` — the registration idiom, which is
 * the form a reader recognises immediately and can be shown verbatim. */
const BARE_IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*(\s*\(\s*\))?$/;

export function isScopeIdentifier(name: string): boolean {
  return BARE_IDENTIFIER.test(name);
}

/**
 * The element's normalized `x-data` expression, or undefined when it has none
 * — a bare `x-data` names nothing, and inventing a name for it would be worse
 * than leaving the selector to speak.
 */
export function alpineScopeName(element: Element): string | undefined {
  let raw: string;
  try {
    raw = element.getAttribute('x-data') ?? '';
  } catch {
    return undefined;
  }
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (collapsed.length === 0) return undefined;
  return collapsed.length > NAME_MAX_CHARS
    ? `${collapsed.slice(0, NAME_MAX_CHARS)}…`
    : collapsed;
}
