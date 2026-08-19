/**
 * Bounded, defensive element descriptor — `div#cargo.panel`.
 *
 * Shared by the Alpine scope labels (M4) and the Components detail header's
 * element descriptor (M5 §2): both want the same "which element is this"
 * summary, and neither may throw on a hostile element wrapper.
 */

const LABEL_MAX_CHARS = 160;

const safeAttribute = (element: Element, name: string): string => {
  try {
    return element.getAttribute(name) ?? '';
  } catch {
    return '';
  }
};

export function elementLabel(element: Element): string {
  let tag = 'element';
  let id = '';
  let classes = '';
  try {
    tag = element.tagName.toLowerCase() || tag;
    const rawId = safeAttribute(element, 'id').trim();
    if (rawId) id = `#${rawId.replace(/\s+/g, '-')}`;
    const rawClasses = safeAttribute(element, 'class').trim();
    if (rawClasses) {
      classes = `.${rawClasses.split(/\s+/).filter(Boolean).slice(0, 3).join('.')}`;
    }
  } catch {
    // The bounded fallback label is enough for a hostile element wrapper.
  }
  return `${tag}${id}${classes}`.slice(0, LABEL_MAX_CHARS);
}
